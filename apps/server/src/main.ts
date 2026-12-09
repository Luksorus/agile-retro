import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { settings } from './config.js';
import { Infrastructure } from './infrastructure.js';
import { AuthService, digest } from './auth.js';
import { RetroService } from './retro.js';
import { RealtimeService } from './realtime.js';
import { ApiController, ApiErrors } from './api.js';

@Module({ controllers: [ApiController], providers: [Infrastructure, AuthService, RetroService, RealtimeService] })
class AppModule {}

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.use(helmet());
  app.useBodyParser('json', { limit: '256kb' });
  app.enableCors({ origin: settings.origin, credentials: true });
  if (settings.production) app.useStaticAssets(fileURLToPath(new URL('../../../public/', import.meta.url)));
  app.useGlobalFilters(new ApiErrors());
  const auth = app.get(AuthService);
  app.use((req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.path.startsWith('/api/')) return next();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && (req.headers.origin !== settings.origin || !req.is('application/json'))) {
      return res.status(403).json({ message: 'Недопустимый источник или формат запроса' });
    }
    if (req.method === 'OPTIONS') return next();
    void auth.limit(`http:${digest(req.ip ?? 'unknown')}`, 1800, 60).then(() => next()).catch(error => {
      res.status(error instanceof Error && 'status' in error ? Number(error.status) : 503).json({ message: 'Слишком много запросов или сервис недоступен' });
    });
  });
  app.get(RealtimeService).attach(app.getHttpServer());
  app.enableShutdownHooks();
  if (!Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) throw new Error('Invalid PORT');
  await app.listen(settings.port, settings.host);
}
main().catch(error => { console.error('Startup failed:', error instanceof Error ? error.message.replace(/postgres(?:ql)?:\/\/[^\s]+/g, '[database]') : 'unknown error'); process.exitCode = 1; });
