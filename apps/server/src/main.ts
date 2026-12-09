import 'reflect-metadata';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { TEMPLATES } from './domain/room.js';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

@Controller('api')
class AppController {
  @Get('health')
  health() {
    return { status: 'ok', service: 'agile-retro-api', version: '0.1.0',
      milestone: 'foundation', databaseChecked: false, redisChecked: false };
  }

  @Get('templates')
  templates() {
    return Object.entries(TEMPLATES).map(([id, template]) => ({ id, ...template }));
  }
}

@Module({ controllers: [AppController] })
class AppModule {}

async function main() {
  const app = await NestFactory.create(AppModule, { bodyParser: true });
  app.use(helmet());
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173', credentials: true });
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  await app.listen(port, '127.0.0.1');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
