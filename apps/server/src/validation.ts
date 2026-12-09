import { z } from 'zod';
import { validAvatar } from './domain/avatar.js';
const text = (max: number) => z.string().trim().min(1).max(max);
export const uid = z.string().uuid();
export const profileInput = z.object({ name: text(80), bio: z.string().trim().max(500), avatar: z.custom<string>(validAvatar, 'Некорректный аватар').nullable() }).strict();
export const credentials = z.object({ email: z.string().trim().email().max(254), password: z.string().min(12).max(128) }).strict();
export const registration = credentials.extend({
  name: text(80), passwordConfirmation: z.string().min(12).max(128),
  avatar: z.custom<string>(validAvatar, 'Некорректный аватар').nullable().optional(),
}).refine(value => value.password === value.passwordConfirmation, { path: ['passwordConfirmation'], message: 'Пароли не совпадают' });
export const teamInput = z.object({ name: text(100) }).strict();
export const roomInput = z.object({ title: text(120), templateId: z.enum(['start-stop-continue', 'mad-sad-glad']) }).strict();
export const tokenInput = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
export const commandInput = z.object({ commandId: uid, command: z.discriminatedUnion('type', [
  z.object({ type: z.literal('add-card'), columnId: text(30), text: text(2000) }).strict(),
  z.object({ type: z.literal('edit-card'), cardId: uid, text: text(2000) }).strict(),
  z.object({ type: z.literal('delete-card'), cardId: uid }).strict(),
  z.object({ type: z.literal('next-stage') }).strict(),
  z.object({ type: z.literal('group-cards'), cardIds: z.array(uid).min(2).max(100), title: text(120) }).strict(),
  z.object({ type: z.literal('vote'), cardId: uid }).strict(),
  z.object({ type: z.literal('unvote'), cardId: uid }).strict(),
  z.object({ type: z.literal('mood'), value: z.number().int().min(1).max(5) }).strict(),
  z.object({ type: z.literal('set-timer'), seconds: z.number().int().min(0).max(7200) }).strict(),
  z.object({ type: z.literal('add-action'), text: text(2000), assigneeId: uid, dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), sourceCardId: uid.optional() }).strict(),
  z.object({ type: z.literal('set-action-status'), actionId: uid, status: z.enum(['todo', 'done']) }).strict(),
] ) }).strict();
