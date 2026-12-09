import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Server, type Socket } from 'socket.io';
import type { Server as HttpServer } from 'node:http';
import { AuthService } from './auth.js';
import { RetroService } from './retro.js';
import { settings } from './config.js';
import { uid } from './validation.js';
import { allowedHandshake } from './domain/origin.js';

@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private server?: Server;
  constructor(private readonly auth: AuthService, private readonly retro: RetroService) {}
  attach(http: HttpServer) {
    this.server = new Server(http, {
      cors: { origin: settings.origin, credentials: true }, maxHttpBufferSize: 16384,
      pingInterval: 25000, pingTimeout: 20000,
      allowRequest: (req, callback) => callback(null, allowedHandshake(req, settings.origin)),
    });
    this.server.use((socket, next) => {
      this.auth.session(socket.handshake.headers.cookie).then(session => {
        socket.data.userId = session.userId; next();
      }).catch(() => next(new Error('Войдите в аккаунт')));
    });
    this.server.on('connection', socket => {
      socket.on('room:watch', (raw: unknown, ack: unknown) => {
        if (typeof ack !== 'function') return;
        void this.watch(socket, raw).then(result => ack({ ok: true, ...result })).catch(() => ack({ ok: false, message: 'Не удалось открыть встречу' }));
      });
      socket.on('room:heartbeat', () => {
        void (async () => {
          const session = await this.auth.session(socket.handshake.headers.cookie);
          const roomId: string | undefined = socket.data.roomId;
          if (roomId) {
            await this.auth.limit(`presence:${session.userId}`, 12, 60);
            await this.retro.read(roomId, session.userId);
            await this.retro.touchPresence(roomId, session.userId);
          }
        })().catch(() => socket.disconnect(true));
      });
    });
  }
  private async watch(socket: Socket, raw: unknown) {
    const roomId = uid.parse(raw); const session = await this.auth.session(socket.handshake.headers.cookie);
    await this.auth.limit(`watch:${session.userId}`, 60, 60);
    const room = await this.retro.read(roomId, session.userId);
    if (socket.data.roomId) await socket.leave(`room:${socket.data.roomId}`);
    await socket.join(`room:${roomId}`); socket.data.roomId = roomId;
    await this.retro.touchPresence(roomId, session.userId);
    return { version: room.version };
  }
  changed(roomId: string, version: number) {
    // Invalidation only: clients must fetch their own authorized projection.
    this.server?.to(`room:${roomId}`).emit('room:changed', { roomId, version });
  }
  async onModuleDestroy() {
    if (this.server) await new Promise<void>(resolve => this.server!.close(() => resolve()));
  }
}
