export type User = { id: string; name: string; email: string; avatar?: string | null; bio?: string };
export type Session = { user: User; csrf: string };
export type Team = { id: string; name: string; ownerId: string; role: 'facilitator' | 'participant' };
export type Member = { id: string; name: string; avatar?: string | null; bio?: string; role?: 'facilitator' | 'participant' };
export type Stage = 'collection' | 'grouping' | 'voting' | 'discussion' | 'decisions' | 'closed';
export const stageNames: Record<Stage, string> = { collection: 'Сбор карточек', grouping: 'Группировка', voting: 'Голосование', discussion: 'Обсуждение', decisions: 'Решения', closed: 'Завершена' };
export const stages = Object.keys(stageNames) as Stage[];
export type Card = { id: string; columnId: string; text: string; groupId: string | null; isOwn: boolean; voted: boolean; votes: number | null };
export type ActionItem = { id: string; text: string; assigneeId: string; dueDate: string; status: 'todo' | 'done'; sourceCardId: string | null };
export type Room = {
  id: string; teamId: string; title: string; templateId: string; stage: Stage; version: number; voteLimit: number;
  isFacilitator: boolean; columns: { id: string; title: string }[]; members: Member[]; cards: Card[];
  groups: { id: string; title: string }[]; votesRemaining: number; myMood: number | null; mood: number | null;
  moodResponses: number | null; actions: ActionItem[]; timerEndsAt: number | null; online: string[];
  previousActions: (ActionItem & { roomId: string; roomTitle: string; canEdit: boolean })[];
};
export type Dashboard = {
  team: Team; members: Member[];
  rooms: { id: string; title: string; templateId: string; stage: Stage; createdAt: string; actions: number; done: number; isFacilitator: boolean }[];
  actions: (ActionItem & { roomId: string; roomTitle: string; canEdit: boolean })[];
  analytics: { mood: { title: string; createdAt: string; value: number; responses: number }[]; actionCount: number; doneCount: number; completion: number | null; themes: { word: string; count: number }[] };
};
