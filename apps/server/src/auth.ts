import { Injectable, HttpException, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { Infrastructure } from './infrastructure.js';
import { settings } from './config.js';

export type User = { id: string; name: string; email: string; avatar?: string | null; bio?: string };
type Session = { userId: string; csrf: string };
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function sessionToken(cookie: string | undefined) {
  const found = cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('retro_session='))?.slice(14);
  return found && /^[A-Za-z0-9_-]{43}$/.test(found) ? found : null;
}
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (err, key) => err ? reject(err) : resolve(key));
});
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$131072$8$1$${salt}$${(await derive(password, salt)).toString('hex')}`;
}
async function checkPassword(password: string, encoded: string | undefined) {
  const parts = encoded?.split('$');
  const salt = parts?.[4] ?? '00000000000000000000000000000000';
  const actual = await derive(password, salt);
  const expected = parts?.[5] ? Buffer.from(parts[5], 'hex') : Buffer.alloc(64);
  return !!encoded && expected.length === actual.length && timingSafeEqual(expected, actual);
}
const ttl = 7 * 24 * 3600;

@Injectable()
export class AuthService {
  constructor(private readonly infra: Infrastructure) {}
  async limit(key: string, max: number, seconds: number) {
    const count = await this.infra.redis.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n",
      { keys: [`limit:${key}`], arguments: [String(seconds)] },
    );
    if (Number(count) > max) throw new HttpException('Слишком много запросов. Повторите позже.', 429);
  }
  async session(cookie: string | undefined) {
    const token = sessionToken(cookie);
    if (!token) throw new UnauthorizedException('Войдите в аккаунт');
    const raw = await this.infra.redis.get(`session:${digest(token)}`);
    if (!raw) throw new UnauthorizedException('Сессия истекла. Войдите снова');
    return JSON.parse(raw) as Session;
  }
  async identity(req: Request, write = false): Promise<User> {
    const session = await this.session(req.headers.cookie);
    if (write && req.headers['x-csrf-token'] !== session.csrf) throw new ForbiddenException('Обновите страницу и повторите действие');
    const result = await this.infra.db.query<User>('SELECT id,name,email,avatar,bio FROM users WHERE id=$1', [session.userId]);
    if (!result.rows[0]) throw new UnauthorizedException('Аккаунт не найден');
    return result.rows[0];
  }
  private async issue(user: User, res: Response) {
    const token = randomBytes(32).toString('base64url');
    const csrf = randomBytes(24).toString('base64url');
    await this.infra.redis.set(`session:${digest(token)}`, JSON.stringify({ userId: user.id, csrf }), { EX: ttl });
    res.cookie('retro_session', token, { httpOnly: true, secure: settings.production, sameSite: 'lax', path: '/', maxAge: ttl * 1000 });
    res.setHeader('Cache-Control', 'no-store');
    return { user, csrf };
  }
  async register(body: { email: string; name: string; password: string; avatar?: string | null }, req: Request, res: Response) {
    await this.limit(`register:${digest(req.ip ?? 'unknown')}`, 10, 600);
    const hash = await hashPassword(body.password);
    try {
      const { rows } = await this.infra.db.query<User>('INSERT INTO users(id,email,name,password_hash,avatar) VALUES($1,$2,$3,$4,$5) RETURNING id,email,name,avatar,bio',
        [randomUUID(), body.email.toLowerCase(), body.name, hash, body.avatar ?? null]);
      return this.issue(rows[0]!, res);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new HttpException('Этот email уже зарегистрирован', 409);
      throw error;
    }
  }
  async login(body: { email: string; password: string }, req: Request, res: Response) {
    await this.limit(`login-ip:${digest(req.ip ?? 'unknown')}`, 30, 600);
    await this.limit(`login-email:${digest(body.email.toLowerCase())}`, 10, 600);
    const { rows } = await this.infra.db.query<User & { password_hash: string }>('SELECT id,email,name,password_hash,avatar,bio FROM users WHERE email=$1', [body.email.toLowerCase()]);
    const found = rows[0];
    if (!await checkPassword(body.password, found?.password_hash)) throw new UnauthorizedException('Неверный email или пароль');
    return this.issue({ id: found.id, name: found.name, email: found.email, avatar: found.avatar, bio: found.bio }, res);
  }
  async updateProfile(userId: string, input: { name: string; bio: string; avatar: string | null }) {
    const { rows } = await this.infra.db.query<User>('UPDATE users SET name=$1,bio=$2,avatar=$3 WHERE id=$4 RETURNING id,name,email,avatar,bio', [input.name, input.bio, input.avatar, userId]);
    if (!rows[0]) throw new UnauthorizedException('Аккаунт не найден');
    return { user: rows[0] };
  }
  async me(req: Request) {
    const [user, session] = await Promise.all([this.identity(req), this.session(req.headers.cookie)]);
    return { user, csrf: session.csrf };
  }
  async logout(req: Request, res: Response) {
    await this.identity(req, true);
    await this.infra.redis.del(`session:${digest(sessionToken(req.headers.cookie)!)}`);
    res.clearCookie('retro_session', { httpOnly: true, secure: settings.production, sameSite: 'lax', path: '/' });
    return { ok: true };
  }
}
