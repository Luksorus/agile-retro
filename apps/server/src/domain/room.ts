import { randomUUID } from 'node:crypto';

export const STAGES = ['collection', 'grouping', 'voting', 'discussion', 'decisions', 'closed'] as const;
export type Stage = typeof STAGES[number];
export const TEMPLATES = {
  'start-stop-continue': {
    title: 'Start · Stop · Continue',
    columns: [{ id: 'start', title: 'Начать' }, { id: 'stop', title: 'Прекратить' }, { id: 'continue', title: 'Продолжить' }],
  },
  'mad-sad-glad': {
    title: 'Mad · Sad · Glad',
    columns: [{ id: 'mad', title: 'Раздражает' }, { id: 'sad', title: 'Огорчает' }, { id: 'glad', title: 'Радует' }],
  },
} as const;
export type TemplateId = keyof typeof TEMPLATES;
export interface Member { id: string; name: string }
export interface Card { id: string; columnId: string; text: string; authorId: string; groupId: string | null }
export interface ActionItem { id: string; text: string; assigneeId: string; dueDate: string; status: 'todo' | 'done'; sourceCardId: string | null }
export interface Room {
  id: string; teamId: string; title: string; templateId: TemplateId; facilitatorId: string;
  stage: Stage; version: number; voteLimit: number; members: Member[]; cards: Card[];
  groups: { id: string; title: string }[]; votes: { userId: string; cardId: string }[];
  moods: Record<string, number>; actions: ActionItem[]; timerEndsAt: number | null;
}
export type Command =
  | { type: 'add-card'; columnId: string; text: string }
  | { type: 'edit-card'; cardId: string; text: string }
  | { type: 'delete-card'; cardId: string }
  | { type: 'next-stage' }
  | { type: 'group-cards'; cardIds: string[]; title: string }
  | { type: 'vote'; cardId: string }
  | { type: 'unvote'; cardId: string }
  | { type: 'mood'; value: number }
  | { type: 'set-timer'; seconds: number }
  | { type: 'add-action'; text: string; assigneeId: string; dueDate: string; sourceCardId?: string }
  | { type: 'set-action-status'; actionId: string; status: 'todo' | 'done' };

export class DomainError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.name = 'DomainError'; this.code = code; }
}
function requireRule(value: unknown, code: string, message: string): asserts value {
  if (!value) throw new DomainError(code, message);
}
function text(value: unknown, max: number): string {
  requireRule(typeof value === 'string', 'VALIDATION', 'Ожидался текст');
  const cleaned = value.trim();
  requireRule(cleaned.length > 0 && cleaned.length <= max, 'VALIDATION', `Введите от 1 до ${max} символов`);
  return cleaned;
}
function date(value: string) {
  requireRule(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 'VALIDATION', 'Укажите дату в формате ГГГГ-ММ-ДД');
  const parsed = new Date(`${value}T00:00:00Z`);
  requireRule(!Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value, 'VALIDATION', 'Некорректная дата');
  return value;
}
export function createRoom(input: { teamId: string; title: string; templateId: TemplateId; facilitator: Member; members?: Member[]; voteLimit?: number }): Room {
  requireRule(Object.hasOwn(TEMPLATES, input.templateId), 'VALIDATION', 'Неизвестный шаблон');
  const limit = input.voteLimit ?? 3;
  requireRule(Number.isInteger(limit) && limit >= 1 && limit <= 10, 'VALIDATION', 'Лимит голосов: от 1 до 10');
  const members = [...new Map([...(input.members ?? []), input.facilitator].map(m => [m.id, { id: m.id, name: text(m.name, 80) }])).values()];
  return { id: randomUUID(), teamId: input.teamId, title: text(input.title, 120), templateId: input.templateId,
    facilitatorId: input.facilitator.id, stage: 'collection', version: 1, voteLimit: limit,
    members, cards: [], groups: [], votes: [], moods: {}, actions: [], timerEndsAt: null };
}

/** Pure aggregate transition. Persistence must lock the room while applying it. */
export function applyCommand(original: Room, actorId: string, command: Command, now = Date.now()): Room {
  requireRule(original.members.some(m => m.id === actorId), 'FORBIDDEN', 'Нет доступа к встрече');
  const room = structuredClone(original);
  const host = () => requireRule(room.facilitatorId === actorId, 'FORBIDDEN', 'Действие доступно ведущему');
  const stage = (...allowed: Stage[]) => requireRule(allowed.includes(room.stage), 'STAGE', 'Действие недоступно на текущем этапе');
  const card = (id: string) => {
    const found = room.cards.find(c => c.id === id);
    requireRule(found, 'NOT_FOUND', 'Карточка не найдена'); return found;
  };
  switch (command.type) {
    case 'add-card':
      stage('collection');
      requireRule(TEMPLATES[room.templateId].columns.some(c => c.id === command.columnId), 'VALIDATION', 'Колонка не найдена');
      requireRule(room.cards.length < 500, 'LIMIT', 'Достигнут лимит карточек встречи');
      room.cards.push({ id: randomUUID(), columnId: command.columnId, text: text(command.text, 2000), authorId: actorId, groupId: null });
      break;
    case 'edit-card': {
      stage('collection'); const found = card(command.cardId);
      requireRule(found.authorId === actorId, 'FORBIDDEN', 'Можно изменять только свои карточки');
      found.text = text(command.text, 2000); break;
    }
    case 'delete-card': {
      stage('collection'); const found = card(command.cardId);
      requireRule(found.authorId === actorId, 'FORBIDDEN', 'Можно удалять только свои карточки');
      room.cards = room.cards.filter(c => c.id !== found.id); break;
    }
    case 'next-stage':
      host(); requireRule(room.stage !== 'closed', 'STAGE', 'Встреча уже завершена');
      room.stage = STAGES[STAGES.indexOf(room.stage) + 1]!; room.timerEndsAt = null; break;
    case 'group-cards': {
      host(); stage('grouping');
      requireRule(Array.isArray(command.cardIds), 'VALIDATION', 'Выберите карточки');
      const ids = [...new Set(command.cardIds)];
      requireRule(ids.length >= 2 && ids.length <= 100, 'VALIDATION', 'Выберите от 2 до 100 карточек');
      const selected = ids.map(card);
      requireRule(selected.every(c => c.groupId === null), 'VALIDATION', 'Карточка уже в группе');
      const group = { id: randomUUID(), title: text(command.title, 120) };
      room.groups.push(group); selected.forEach(c => { c.groupId = group.id; }); break;
    }
    case 'vote':
      stage('voting'); card(command.cardId);
      requireRule(!room.votes.some(v => v.userId === actorId && v.cardId === command.cardId), 'DUPLICATE', 'Вы уже голосовали за карточку');
      requireRule(room.votes.filter(v => v.userId === actorId).length < room.voteLimit, 'LIMIT', 'Голоса закончились');
      room.votes.push({ userId: actorId, cardId: command.cardId }); break;
    case 'unvote':
      stage('voting'); room.votes = room.votes.filter(v => !(v.userId === actorId && v.cardId === command.cardId)); break;
    case 'mood':
      stage('collection'); requireRule(Number.isInteger(command.value) && command.value >= 1 && command.value <= 5, 'VALIDATION', 'Оцените настроение от 1 до 5');
      room.moods[actorId] = command.value; break;
    case 'set-timer':
      host(); requireRule(room.stage !== 'closed', 'STAGE', 'Встреча завершена');
      requireRule(Number.isInteger(command.seconds) && command.seconds >= 0 && command.seconds <= 7200, 'VALIDATION', 'Таймер: от 0 до 7200 секунд');
      room.timerEndsAt = command.seconds === 0 ? null : now + command.seconds * 1000; break;
    case 'add-action':
      host(); stage('discussion', 'decisions');
      requireRule(room.members.some(m => m.id === command.assigneeId), 'VALIDATION', 'Ответственный не участвует во встрече');
      if (command.sourceCardId) card(command.sourceCardId);
      room.actions.push({ id: randomUUID(), text: text(command.text, 2000), assigneeId: command.assigneeId,
        dueDate: date(command.dueDate), status: 'todo', sourceCardId: command.sourceCardId ?? null }); break;
    case 'set-action-status': {
      const action = room.actions.find(a => a.id === command.actionId);
      requireRule(action, 'NOT_FOUND', 'Задача не найдена');
      requireRule(actorId === room.facilitatorId || actorId === action.assigneeId, 'FORBIDDEN', 'Статус изменяет ведущий или ответственный');
      requireRule(command.status === 'todo' || command.status === 'done', 'VALIDATION', 'Неизвестный статус');
      action.status = command.status; break;
    }
    default: throw new DomainError('VALIDATION', 'Неизвестная команда');
  }
  room.version++; return room;
}

/** The ONLY room representation allowed in client responses. Never send the aggregate. */
export function roomView(room: Room, viewerId: string) {
  requireRule(room.members.some(m => m.id === viewerId), 'FORBIDDEN', 'Нет доступа к встрече');
  const revealed = room.stage !== 'collection';
  const voteResults = ['discussion', 'decisions', 'closed'].includes(room.stage);
  const moods = Object.values(room.moods);
  return {
    id: room.id, teamId: room.teamId, title: room.title, templateId: room.templateId,
    stage: room.stage, version: room.version, voteLimit: room.voteLimit,
    isFacilitator: room.facilitatorId === viewerId,
    columns: TEMPLATES[room.templateId].columns.map(c => ({ ...c })),
    members: room.members.map(m => ({ id: m.id, name: m.name })),
    cards: room.cards.filter(c => revealed || c.authorId === viewerId).map(c => ({
      id: c.id, columnId: c.columnId, text: c.text, groupId: c.groupId, isOwn: c.authorId === viewerId,
      voted: room.votes.some(v => v.cardId === c.id && v.userId === viewerId),
      votes: voteResults ? room.votes.filter(v => v.cardId === c.id).length : null,
    })),
    groups: room.groups.map(g => ({ ...g })),
    votesRemaining: room.voteLimit - room.votes.filter(v => v.userId === viewerId).length,
    myMood: room.moods[viewerId] ?? null,
    mood: revealed && moods.length >= 3 ? moods.reduce((a, b) => a + b, 0) / moods.length : null,
    moodResponses: revealed ? moods.length : null,
    actions: room.actions.map(a => ({ ...a })), timerEndsAt: room.timerEndsAt,
  };
}
