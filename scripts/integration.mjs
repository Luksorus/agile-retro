import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { io } from 'socket.io-client';
import { config } from 'dotenv';
import { performance } from 'node:perf_hooks';
import { writeFile, mkdir } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { pngAvatar } from './fixtures/avatar.mjs';

config({ path: new URL('../.env', import.meta.url), quiet: true });
const port = 3101;
const base = `http://127.0.0.1:${port}/api`;
const origin = process.env.WEB_ORIGIN ?? 'http://localhost:5173';
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000 });
const redis = createClient({ url: process.env.REDIS_URL }); redis.on('error', () => {});
const users = []; const teams = []; const sockets = []; const results = [];
let server; let logs = ''; let success = false;
const record = (name, detail) => { results.push({ name, detail, passed: true }); console.log('PASS:', name, detail ?? ''); };
async function request(path, actor, body, expected = 200, extra = {}) {
  const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST',
    headers: { Origin: origin, ...(actor ? { Cookie: actor.cookie, 'X-CSRF-Token': actor.csrf } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  const value = await response.json();
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(value)}`);
  return { value, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
async function register(name, avatar = null) {
  const email = `test-${randomUUID()}@example.test`;
  const password = 'Test-only-' + randomUUID();
  const { value, cookie } = await request('/auth/register', null, { email, name, password, passwordConfirmation: password, avatar }, 201);
  const actor = { ...value.user, csrf: value.csrf, cookie }; users.push(actor); return actor;
}
async function command(room, actor, payload, expected = 201, id = randomUUID()) {
  return (await request(`/rooms/${room}/commands`, actor, { commandId: id, command: payload }, expected)).value;
}
async function snapshot(room, actor) { return (await request(`/rooms/${room}`, actor)).value; }
async function watch(room, actor) {
  const socket = io(`http://127.0.0.1:${port}`, { autoConnect: false, transports: ['websocket'], reconnection: false,
    extraHeaders: { Cookie: actor.cookie, Origin: origin }, timeout: 5000 });
  sockets.push(socket);
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); socket.connect(); });
  const ack = await socket.timeout(5000).emitWithAck('room:watch', room); assert.equal(ack.ok, true); return socket;
}
try {
  await redis.connect();
  server = spawn(process.execPath, ['apps/server/dist/main.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', chunk => { logs += chunk; }); server.stderr.on('data', chunk => { logs += chunk; });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw new Error('API exited: ' + logs);
    try { const r = await fetch(base + '/health', { signal: AbortSignal.timeout(500) }); if (r.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(ready, 'API did not start: ' + logs);
  async function handshakeStatus(headers) {
    return new Promise((resolve, reject) => {
      const req = httpRequest(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`, { headers }, response => {
        response.resume(); response.once('end', () => resolve(response.statusCode));
      });
      req.setTimeout(5000, () => req.destroy(new Error('Handshake timeout'))); req.on('error', reject); req.end();
    });
  }
  const sameOriginHeaders = { Host: new URL(origin).host, 'Sec-Fetch-Site': 'same-origin' };
  assert.equal(await handshakeStatus(sameOriginHeaders), 200);
  assert.equal(await handshakeStatus({ ...sameOriginHeaders, Origin: 'https://other.invalid' }), 403);
  assert.equal(await handshakeStatus({ Host: new URL(origin).host }), 403);
  record('browser same-origin polling without Origin; foreign or unproven origin rejected');
  await request('/teams', null, undefined, 401);
  await request('/auth/register', null, { email: 'x@example.test', name: 'X', password: 'Test-only-1234567' }, 403, { Origin: 'https://other.invalid' });
  const invalidRegistration = { email: `test-${randomUUID()}@example.test`, name: 'Validation', password: 'Test-only-1234567', passwordConfirmation: 'Different-1234567' };
  await request('/auth/register', null, invalidRegistration, 400);
  await request('/auth/register', null, { ...invalidRegistration, passwordConfirmation: invalidRegistration.password, avatar: 'data:image/svg+xml;base64,PHN2Zy8+' }, 400);
  const avatar = pngAvatar();
  const host = await register('Ведущий проверки', avatar); const alice = await register('Анна проверки'); const bob = await register('Борис проверки'); const outsider = await register('Вне команды');
  assert.equal(host.avatar, avatar);
  assert.equal((await request('/auth/me', host)).value.user.avatar, avatar);
  assert.equal(alice.avatar, null);
  record('password confirmation and avatar validation; avatar persists in session identity');
  const profile = { name: 'Updated participant', bio: 'QA engineer. Feedback and teamwork.', avatar: pngAvatar({ width: 120 }) };
  await request('/auth/profile', null, profile, 401);
  await request('/auth/profile', alice, profile, 403, { 'X-CSRF-Token': 'bad' });
  await request('/auth/profile', alice, { ...profile, id: bob.id }, 400);
  await request('/auth/profile', alice, { ...profile, name: ' ' }, 400);
  await request('/auth/profile', alice, { ...profile, bio: 'x'.repeat(501) }, 400);
  await request('/auth/profile', alice, { ...profile, avatar: 'data:image/svg+xml;base64,PHN2Zy8+' }, 400);
  const edited = (await request('/auth/profile', alice, profile, 201)).value.user;
  assert.equal(edited.id, alice.id); assert.equal(edited.email, alice.email);
  assert.equal(edited.name, profile.name); assert.equal(edited.bio, profile.bio); assert.equal(edited.avatar, profile.avatar);
  assert(!('password_hash' in edited));
  assert.equal((await request('/auth/me', alice)).value.user.bio, profile.bio);
  assert.equal((await request('/auth/me', bob)).value.user.name, bob.name);
  const removed = (await request('/auth/profile', alice, { ...profile, avatar: null }, 201)).value.user;
  assert.equal(removed.avatar, null);
  await request('/auth/profile', alice, profile, 201);
  record('existing account edits own name, biography and avatar; removal, authorization, CSRF and validation');
  const team = (await request('/teams', host, { name: '__integration__' }, 201)).value; teams.push(team.id);
  await request('/teams', host, { name: 'Denied CSRF' }, 403, { 'X-CSRF-Token': 'bad' });
  const invite = (await request(`/teams/${team.id}/invite`, host, {}, 201)).value.token;
  for (const actor of [alice, bob]) await request('/teams/join', actor, { token: invite }, 201);
  const dashboardMembers = (await request(`/teams/${team.id}`, alice)).value.members;
  assert.equal(dashboardMembers.find(member => member.id === host.id).avatar, avatar);
  assert.equal(dashboardMembers.find(member => member.id === host.id).role, 'facilitator');
  assert.equal(dashboardMembers.find(member => member.id === alice.id).role, 'participant');
  assert.equal(dashboardMembers.find(member => member.id === alice.id).bio, profile.bio);
  assert.equal(dashboardMembers.find(member => member.id === bob.id).bio, '');
  assert(dashboardMembers.every(member => Object.keys(member).sort().join(',') === 'avatar,bio,id,name,role'));
  await request(`/teams/${team.id}`, outsider, undefined, 403);
  await request(`/teams/${team.id}/rooms`, alice, { title: 'Denied', templateId: 'mad-sad-glad' }, 403);
  record('accounts, invitation, membership, origin and CSRF');
  const roomId = (await request(`/teams/${team.id}/rooms`, host, { title: 'Проверка цикла', templateId: 'start-stop-continue' }, 201)).value.id;
  await request(`/rooms/${roomId}`, outsider, undefined, 403);
  const socket = await watch(roomId, bob);
  const change = new Promise(resolve => socket.once('room:changed', resolve));
  const repeated = randomUUID(); const payload = { type: 'add-card', columnId: 'start', text: 'Чек-лист ревью' };
  await Promise.all([command(roomId, alice, payload, 201, repeated), command(roomId, alice, payload, 201, repeated)]);
  const event = await change;
  assert.deepEqual(Object.keys(event).sort(), ['roomId', 'version']);
  let view = await snapshot(roomId, alice); assert.equal(view.cards.length, 1);
  assert.equal(view.members.find(member => member.id === host.id).avatar, avatar);
  assert.equal(view.members.find(member => member.id === alice.id).bio, profile.bio);
  const storedMembers = (await db.query('SELECT state FROM rooms WHERE id=$1', [roomId])).rows[0].state.members;
  assert(storedMembers.every(member => !('avatar' in member) && !('bio' in member)));
  record('teammates can view profile details in dashboard and room; outsiders denied; no email or credentials exposed');
  assert.equal((await snapshot(roomId, host)).cards.length, 0); assert.equal((await snapshot(roomId, bob)).cards.length, 0);
  await command(roomId, bob, { type: 'edit-card', cardId: view.cards[0].id, text: 'Запрещено' }, 403);
  await command(roomId, alice, { type: 'next-stage' }, 403);
  for (let i = 0; i < 3; i++) await command(roomId, bob, { type: 'add-card', columnId: 'continue', text: `Полезная практика ${i}` });
  for (const actor of [host, alice, bob]) await command(roomId, actor, { type: 'mood', value: 4 });
  await command(roomId, host, { type: 'next-stage' });
  view = await snapshot(roomId, bob); assert.equal(view.cards.length, 4); assert.equal(view.mood, 4);
  assert(view.cards.every(card => !('authorId' in card))); assert(!('moods' in view));
  await command(roomId, host, { type: 'group-cards', cardIds: view.cards.slice(0, 2).map(c => c.id), title: 'Процесс' });
  await command(roomId, host, { type: 'next-stage' });
  const voteResults = await Promise.all(view.cards.map(card => command(roomId, alice, { type: 'vote', cardId: card.id }).then(() => true).catch(error => {
    if (!String(error).includes('409')) throw error; return false;
  })));
  assert.equal(voteResults.filter(Boolean).length, 3);
  view = await snapshot(roomId, alice); assert.equal(view.votesRemaining, 0); assert(view.cards.every(c => c.votes === null));
  await command(roomId, host, { type: 'next-stage' });
  view = await snapshot(roomId, host); assert.equal(view.cards.reduce((sum, card) => sum + card.votes, 0), 3);
  await command(roomId, host, { type: 'add-action', text: 'Подготовить чек-лист', assigneeId: alice.id, dueDate: '2026-12-11' });
  await command(roomId, host, { type: 'next-stage' }); await command(roomId, host, { type: 'next-stage' });
  view = await snapshot(roomId, alice); assert.equal(view.stage, 'closed');
  await command(roomId, bob, { type: 'set-action-status', actionId: view.actions[0].id, status: 'done' }, 403);
  await command(roomId, alice, { type: 'set-action-status', actionId: view.actions[0].id, status: 'done' });
  assert.equal((await request(`/teams/${team.id}`, host)).value.analytics.completion, 100);
  record('full retrospective, hidden cards, anonymous votes, actions and analytics');
  record('idempotent parallel command and concurrent vote budget');

  const loadRoom = (await request(`/teams/${team.id}/rooms`, host, { title: 'Нагрузка 15 клиентов', templateId: 'mad-sad-glad' }, 201)).value.id;
  const actionId = view.actions[0].id;
  await command(roomId, alice, { type: 'set-action-status', actionId, status: 'todo' });
  assert((await snapshot(loadRoom, host)).previousActions.some(action => action.id === actionId));
  await command(roomId, alice, { type: 'set-action-status', actionId, status: 'done' });
  assert(!(await snapshot(loadRoom, host)).previousActions.some(action => action.id === actionId));
  record('open actions from earlier retrospectives remain visible without duplication');
  const clients = [];
  for (let i = 0; i < 15; i++) {
    const id = randomUUID(); const token = randomUUID().replaceAll('-', '') + 'abcdefghijk'; const csrf = randomUUID();
    await db.query('INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4)', [id, `test-${id}@example.test`, `Load ${i}`, 'test-fixture-unusable-password']);
    const actor = { id, cookie: 'retro_session=' + token, csrf }; users.push(actor); clients.push(actor);
    await db.query("INSERT INTO team_members(team_id,user_id,role) VALUES($1,$2,'participant')", [team.id, id]);
    await redis.set('session:' + createHash('sha256').update(token).digest('hex'), JSON.stringify({ userId: id, csrf }), { EX: 600 });
  }
  const liveSockets = await Promise.all(clients.map(actor => watch(loadRoom, actor)));
  const latencies = [];
  // Reveal for observer visibility before measuring add-free commands in grouping.
  await Promise.all(clients.map((actor, index) => command(loadRoom, actor, { type: 'add-card', columnId: 'mad', text: `Карточка ${index}` })));
  assert.equal((await snapshot(loadRoom, host)).cards.length, 0);
  await command(loadRoom, host, { type: 'next-stage' });
  for (const observer of clients) assert.equal((await snapshot(loadRoom, observer)).cards.length, 15);
  for (let iteration = 0; iteration < 10; iteration++) {
    const start = performance.now();
    const observations = liveSockets.map((client, index) => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Missing update')), 5000);
      client.once('room:changed', () => { void snapshot(loadRoom, clients[index]).then(value => {
        clearTimeout(timeout); latencies.push(performance.now() - start); resolve(value);
      }).catch(reject); });
    }));
    await command(loadRoom, host, { type: 'set-timer', seconds: iteration + 60 }); await Promise.all(observations);
  }
  latencies.sort((a, b) => a - b);
  const stats = { clients: 15, samples: latencies.length, p50ms: Math.round(latencies[Math.ceil(latencies.length * .50) - 1]), p95ms: Math.round(latencies[Math.ceil(latencies.length * .95) - 1]), maxMs: Math.round(latencies.at(-1)), environment: `loopback Windows, Node ${process.version}; timers changed over HTTP, invalidation + authorized snapshot over WebSocket/HTTP` };
  record('15 authenticated clients, concurrent cards, snapshot delivery', stats);
  const lost = liveSockets[0]; lost.disconnect(); await command(loadRoom, host, { type: 'next-stage' });
  const restored = await watch(loadRoom, clients[0]); assert(restored.connected); assert.equal((await snapshot(loadRoom, clients[0])).stage, 'voting');
  record('reconnect restores current room snapshot');
  await request('/auth/logout', alice, {}, 201); await request('/auth/me', alice, undefined, 401);
  record('logout invalidates session');
  await mkdir('test-results', { recursive: true });
  await writeFile('test-results/integration.json', JSON.stringify({ createdAt: new Date().toISOString(), results }, null, 2));
  success = true;
} catch (error) { console.error(error); process.exitCode = 1; }
finally {
  sockets.forEach(socket => socket.disconnect());
  for (const user of users) if (user.cookie && redis.isOpen) await redis.del('session:' + createHash('sha256').update(user.cookie.split('=')[1]).digest('hex')).catch(() => {});
  if (teams.length) await db.query('DELETE FROM teams WHERE id=ANY($1::uuid[])', [teams]).catch(() => {});
  if (users.length) await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [users.map(u => u.id)]).catch(() => {});
  await db.end(); if (redis.isOpen) await redis.quit();
  if (server) { server.kill(); await new Promise(resolve => { if (server.exitCode !== null) return resolve(); server.once('exit', resolve); setTimeout(resolve, 2000).unref(); }); }
  if (success) console.log('Integration checks passed. Only generated test fixtures were removed.');
}
