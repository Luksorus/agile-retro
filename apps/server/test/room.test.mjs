import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, createRoom, roomView } from '../src/domain/room.ts';

const host = { id: 'host', name: 'Ведущий' };
const alice = { id: 'alice', name: 'Анна' };
const bob = { id: 'bob', name: 'Борис' };
const fixture = (voteLimit = 3) => createRoom({ teamId: 'team', title: 'Спринт 1', templateId: 'start-stop-continue', facilitator: host, members: [alice, bob], voteLimit });
const next = room => applyCommand(room, host.id, { type: 'next-stage' });
const add = (room, actor = alice.id, value = 'Улучшить ревью') => applyCommand(room, actor, { type: 'add-card', columnId: 'start', text: value });
const rejects = (fn, code) => assert.throws(fn, error => error.code === code);

test('hidden collection: another participant and the facilitator cannot read private cards', () => {
  const room = add(fixture());
  assert.equal(roomView(room, alice.id).cards.length, 1);
  assert.equal(roomView(room, bob.id).cards.length, 0);
  assert.equal(roomView(room, host.id).cards.length, 0);
  rejects(() => roomView(room, 'outsider'), 'FORBIDDEN');
});
test('only the author may edit or delete a card; rejected commands leave state unchanged', () => {
  const room = add(fixture()); const snapshot = structuredClone(room);
  rejects(() => applyCommand(room, bob.id, { type: 'edit-card', cardId: room.cards[0].id, text: 'Чужой текст' }), 'FORBIDDEN');
  rejects(() => applyCommand(room, host.id, { type: 'delete-card', cardId: room.cards[0].id }), 'FORBIDDEN');
  assert.deepEqual(room, snapshot);
  assert.equal(applyCommand(room, alice.id, { type: 'delete-card', cardId: room.cards[0].id }).cards.length, 0);
});
test('only the facilitator advances stages; closed meetings do not reopen', () => {
  let room = fixture(); rejects(() => applyCommand(room, alice.id, { type: 'next-stage' }), 'FORBIDDEN');
  for (let i = 0; i < 5; i++) room = next(room);
  assert.equal(room.stage, 'closed'); rejects(() => next(room), 'STAGE');
  rejects(() => add(room), 'STAGE');
});
test('voting enforces per-user budget, duplicate prevention and refunds', () => {
  let room = add(add(fixture(1)), bob.id, 'Улучшить документацию'); room = next(next(room));
  const [first, second] = room.cards;
  room = applyCommand(room, alice.id, { type: 'vote', cardId: first.id });
  rejects(() => applyCommand(room, alice.id, { type: 'vote', cardId: first.id }), 'DUPLICATE');
  rejects(() => applyCommand(room, alice.id, { type: 'vote', cardId: second.id }), 'LIMIT');
  assert.equal(roomView(room, alice.id).votesRemaining, 0);
  room = applyCommand(room, alice.id, { type: 'unvote', cardId: first.id });
  room = applyCommand(room, alice.id, { type: 'vote', cardId: second.id });
  assert.equal(room.votes.length, 1);
});
test('votes and author IDs never leak; totals are shown only after voting', () => {
  let room = next(next(add(fixture())));
  room = applyCommand(room, alice.id, { type: 'vote', cardId: room.cards[0].id });
  const voting = roomView(room, bob.id);
  assert.equal(voting.cards[0].votes, null);
  assert.equal(voting.cards[0].voted, false);
  assert.equal('authorId' in voting.cards[0], false);
  assert.equal('votes' in voting, false);
  assert.equal(roomView(next(room), bob.id).cards[0].votes, 1);
});
test('grouping validates all cards before changing the aggregate', () => {
  const room = next(add(add(fixture()), bob.id)); const snapshot = structuredClone(room);
  rejects(() => applyCommand(room, host.id, { type: 'group-cards', cardIds: [room.cards[0].id, 'missing'], title: 'Процесс' }), 'NOT_FOUND');
  assert.deepEqual(room, snapshot);
  const grouped = applyCommand(room, host.id, { type: 'group-cards', cardIds: room.cards.map(c => c.id), title: 'Процесс' });
  assert.equal(grouped.groups.length, 1);
  assert.equal(grouped.cards[0].groupId, grouped.cards[1].groupId);
});
test('mood average requires three answers; individual answers are never exposed', () => {
  let room = applyCommand(fixture(), alice.id, { type: 'mood', value: 5 });
  assert.equal(roomView(next(room), host.id).mood, null);
  room = applyCommand(room, bob.id, { type: 'mood', value: 3 });
  room = applyCommand(room, host.id, { type: 'mood', value: 4 });
  const view = roomView(next(room), alice.id);
  assert.equal(view.mood, 4); assert.equal('moods' in view, false);
});
test('actions retain accountability after closure, without allowing unrelated members to edit', () => {
  let room = fixture(); for (let i = 0; i < 4; i++) room = next(room);
  rejects(() => applyCommand(room, host.id, { type: 'add-action', text: 'Ревью', assigneeId: alice.id, dueDate: '2026-02-30' }), 'VALIDATION');
  room = applyCommand(room, host.id, { type: 'add-action', text: 'Подготовить чек-лист', assigneeId: alice.id, dueDate: '2026-12-11' });
  room = next(room); const actionId = room.actions[0].id;
  rejects(() => applyCommand(room, bob.id, { type: 'set-action-status', actionId, status: 'done' }), 'FORBIDDEN');
  room = applyCommand(room, alice.id, { type: 'set-action-status', actionId, status: 'done' });
  assert.equal(room.actions[0].status, 'done');
});
test('server timer uses an absolute deadline and rejects invalid values', () => {
  const room = applyCommand(fixture(), host.id, { type: 'set-timer', seconds: 60 }, 1000);
  assert.equal(room.timerEndsAt, 61000);
  rejects(() => applyCommand(room, host.id, { type: 'set-timer', seconds: -1 }), 'VALIDATION');
});
test('room view is detached: consumers cannot mutate stored state', () => {
  const room = fixture(); const view = roomView(room, host.id);
  view.members[0].name = 'Изменено'; view.columns[0].title = 'Изменено';
  assert.equal(room.members[0].name, 'Анна');
  assert.equal(roomView(room, host.id).columns[0].title, 'Начать');
});
