import { Injectable, ForbiddenException, NotFoundException, ConflictException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { Infrastructure } from './infrastructure.js';
import { digest, type User } from './auth.js';
import { applyCommand, createRoom, roomView, type Room, type Command, type TemplateId, type Member } from './domain/room.js';

type Team = { id: string; name: string; owner_id: string; role: string };
@Injectable()
export class RetroService {
  constructor(private readonly infra: Infrastructure) {}
  async teams(userId: string) {
    const result = await this.infra.db.query('SELECT t.id,t.name,t.owner_id AS "ownerId",m.role FROM teams t JOIN team_members m ON m.team_id=t.id WHERE m.user_id=$1 ORDER BY t.created_at', [userId]);
    return result.rows;
  }
  async membership(teamId: string, userId: string, client: PoolClient | Infrastructure['db'] = this.infra.db): Promise<Team> {
    const { rows } = await client.query<Team>('SELECT t.id,t.name,t.owner_id,m.role FROM teams t JOIN team_members m ON m.team_id=t.id WHERE t.id=$1 AND m.user_id=$2', [teamId, userId]);
    if (!rows[0]) throw new ForbiddenException('Нет доступа к команде'); return rows[0];
  }
  async createTeam(user: User, name: string) {
    return this.infra.transaction(async client => {
      await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id]);
      const { rows } = await client.query('SELECT count(*)::int AS count FROM teams WHERE owner_id=$1', [user.id]);
      if (rows[0].count >= 20) throw new ConflictException('Достигнут лимит команд');
      const id = randomUUID();
      await client.query('INSERT INTO teams(id,name,owner_id) VALUES($1,$2,$3)', [id, name, user.id]);
      await client.query("INSERT INTO team_members(team_id,user_id,role) VALUES($1,$2,'facilitator')", [id, user.id]);
      return { id, name, ownerId: user.id, role: 'facilitator' };
    });
  }
  async invitation(teamId: string, userId: string) {
    const team = await this.membership(teamId, userId);
    if (team.owner_id !== userId) throw new ForbiddenException('Приглашения создаёт владелец команды');
    const token = randomBytes(32).toString('base64url');
    await this.infra.db.query("UPDATE teams SET invite_hash=$1,invite_expires_at=now()+interval '7 days' WHERE id=$2", [digest(token), teamId]);
    return { token, expiresInDays: 7 };
  }
  async join(userId: string, token: string) {
    return this.infra.transaction(async client => {
      const { rows } = await client.query('SELECT id FROM teams WHERE invite_hash=$1 AND invite_expires_at>now() FOR UPDATE', [digest(token)]);
      if (!rows[0]) throw new NotFoundException('Приглашение истекло или отозвано');
      const teamId: string = rows[0].id;
      const members = await client.query('SELECT count(*)::int AS count FROM team_members WHERE team_id=$1', [teamId]);
      const existing = await client.query('SELECT 1 FROM team_members WHERE team_id=$1 AND user_id=$2', [teamId, userId]);
      if (!existing.rowCount && members.rows[0].count >= 50) throw new ConflictException('В команде уже 50 участников');
      await client.query("INSERT INTO team_members(team_id,user_id,role) VALUES($1,$2,'participant') ON CONFLICT DO NOTHING", [teamId, userId]);
      return { teamId };
    });
  }
  async members(teamId: string, client: PoolClient | Infrastructure['db'] = this.infra.db) {
    return (await client.query<Member & { avatar: string | null; bio: string; role: 'facilitator' | 'participant' }>('SELECT u.id,u.name,u.avatar,u.bio,m.role FROM users u JOIN team_members m ON m.user_id=u.id WHERE m.team_id=$1 ORDER BY u.created_at', [teamId])).rows;
  }
  async dashboard(teamId: string, userId: string) {
    const team = await this.membership(teamId, userId);
    const [members, result] = await Promise.all([this.members(teamId), this.infra.db.query<{ state: Room; created_at: Date }>('SELECT state,created_at FROM rooms WHERE team_id=$1 ORDER BY created_at DESC LIMIT 200', [teamId])]);
    const rooms = result.rows.map(({ state, created_at }) => ({ id: state.id, title: state.title, templateId: state.templateId,
      stage: state.stage, createdAt: created_at, isFacilitator: state.facilitatorId === userId,
      actions: state.actions.length, done: state.actions.filter(a => a.status === 'done').length }));
    const actions = result.rows.flatMap(({ state }) => state.actions.map(a => ({ ...a, roomId: state.id, roomTitle: state.title, canEdit: a.assigneeId === userId || state.facilitatorId === userId })));
    const mood = result.rows.filter(({ state }) => state.stage !== 'collection' && Object.keys(state.moods).length >= 3).map(({ state, created_at }) => {
      const values = Object.values(state.moods); return { title: state.title, createdAt: created_at,
        value: values.reduce((a, b) => a + b, 0) / values.length, responses: values.length };
    }).reverse();
    const stop = new Set(['который','которые','этого','чтобы','нужно','очень','было','были','будет','также','после','перед','больше','можно','команды','команда','спринта','спринт','надо','есть','когда','если','только','каждый','через','между','нашего','нашей','этот','этом','всего','the','and','with','that','this','from']);
    const counts = new Map<string, number>();
    for (const { state } of result.rows) if (state.stage !== 'collection') for (const card of state.cards) {
      const words = new Set(card.text.toLowerCase().replaceAll('ё', 'е').match(/[а-яa-z]{4,}/g) ?? []);
      for (const word of words) if (!stop.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    const done = actions.filter(a => a.status === 'done').length;
    return { team: { id: team.id, name: team.name, ownerId: team.owner_id, role: team.role }, members, rooms, actions,
      analytics: { mood, actionCount: actions.length, doneCount: done, completion: actions.length ? Math.round(done / actions.length * 100) : null,
        themes: [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru')).slice(0, 12).map(([word, count]) => ({ word, count })) } };
  }
  async newRoom(teamId: string, user: User, input: { title: string; templateId: TemplateId }) {
    return this.infra.transaction(async client => {
      const team = await this.membership(teamId, user.id, client);
      if (team.role !== 'facilitator') throw new ForbiddenException('Встречу создаёт ведущий команды');
      await client.query('SELECT id FROM teams WHERE id=$1 FOR UPDATE', [teamId]);
      const count = await client.query('SELECT count(*)::int AS count FROM rooms WHERE team_id=$1', [teamId]);
      if (count.rows[0].count >= 200) throw new ConflictException('Лимит MVP: 200 встреч на команду');
      const room = createRoom({ ...input, teamId, facilitator: user, members: await this.members(teamId, client) });
      await client.query('INSERT INTO rooms(id,team_id,state) VALUES($1,$2,$3)', [room.id, teamId, JSON.stringify(room)]);
      return { id: room.id };
    });
  }
  async read(roomId: string, userId: string) {
    const { rows } = await this.infra.db.query<{ state: Room; team_id: string }>('SELECT state,team_id FROM rooms WHERE id=$1', [roomId]);
    if (!rows[0]) throw new NotFoundException('Встреча не найдена');
    await this.membership(rows[0].team_id, userId);
    const room = rows[0].state;
    const members = await this.members(room.teamId);
    room.members = members.map(({ id, name }) => ({ id, name }));
    const view = roomView(room, userId);
    const online = await this.infra.redis.zRangeByScore(`presence:${roomId}`, Date.now() - 90000, '+inf');
    const previous = await this.infra.db.query<{ id: string; state: Room }>('SELECT id,state FROM rooms WHERE team_id=$1 AND id<>$2 ORDER BY created_at DESC LIMIT 200', [room.teamId, room.id]);
    const previousActions = previous.rows.flatMap(({ id, state }) => state.actions.filter(action => action.status === 'todo').map(action => ({
      ...action, roomId: id, roomTitle: state.title, canEdit: state.facilitatorId === userId || action.assigneeId === userId,
    })));
    return { ...view, members, online, previousActions };
  }
  async command(roomId: string, userId: string, commandId: string, command: Command) {
    return this.infra.transaction(async client => {
      const { rows } = await client.query<{ state: Room; team_id: string }>('SELECT state,team_id FROM rooms WHERE id=$1 FOR UPDATE', [roomId]);
      if (!rows[0]) throw new NotFoundException('Встреча не найдена');
      const room = rows[0].state;
      await this.membership(room.teamId, userId, client);
      room.members = (await this.members(room.teamId, client)).map(({ id, name }) => ({ id, name }));
      const hash = digest(JSON.stringify(command));
      const receipt = await client.query<{ payload_hash: string }>('SELECT payload_hash FROM room_commands WHERE room_id=$1 AND actor_id=$2 AND command_id=$3', [roomId, userId, commandId]);
      if (receipt.rows[0]) {
        if (receipt.rows[0].payload_hash !== hash) throw new ConflictException('Идентификатор команды уже использован');
        return { version: room.version, replayed: true };
      }
      const updated = applyCommand(room, userId, command);
      await client.query('UPDATE rooms SET state=$1,updated_at=now() WHERE id=$2', [JSON.stringify(updated), roomId]);
      await client.query('INSERT INTO room_commands(room_id,actor_id,command_id,payload_hash) VALUES($1,$2,$3,$4)', [roomId, userId, commandId, hash]);
      return { version: updated.version, replayed: false };
    });
  }
  async touchPresence(roomId: string, userId: string) {
    const key = `presence:${roomId}`;
    await this.infra.redis.multi().zAdd(key, { score: Date.now(), value: userId }).zRemRangeByScore(key, 0, Date.now() - 90000).expire(key, 120).exec();
  }
}
