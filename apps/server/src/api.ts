import { ArgumentsHost, Body, Catch, Controller, ExceptionFilter, Get, HttpException, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import { AuthService } from './auth.js';
import { RetroService } from './retro.js';
import { RealtimeService } from './realtime.js';
import { Infrastructure } from './infrastructure.js';
import { DomainError, TEMPLATES } from './domain/room.js';
import { uid, registration, credentials, profileInput, teamInput, roomInput, tokenInput, commandInput } from './validation.js';

@Catch()
export class ApiErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof ZodError) return res.status(400).json({ message: 'Проверьте поля: ' + error.issues.map(i => i.path.join('.') || 'запрос').join(', ') });
    if (error instanceof DomainError) return res.status(error.code === 'FORBIDDEN' ? 403 : error.code === 'NOT_FOUND' ? 404 : 409).json({ message: error.message, code: error.code });
    if (error instanceof HttpException) {
      const detail = error.getResponse(); return res.status(error.getStatus()).json(typeof detail === 'string' ? { message: detail } : detail);
    }
    console.error('Request failed:', error instanceof Error ? error.name : 'UnknownError');
    return res.status(503).json({ message: 'Сервис временно недоступен. Повторите действие.' });
  }
}

@Controller('api')
export class ApiController {
  constructor(private readonly auth: AuthService, private readonly retro: RetroService,
    private readonly realtime: RealtimeService, private readonly infra: Infrastructure) {}
  @Get('health') async health() {
    await Promise.all([this.infra.db.query('SELECT 1'), this.infra.redis.ping()]);
    return { status: 'ok', databaseChecked: true, redisChecked: true, version: '0.2.0' };
  }
  @Get('templates') templates() { return Object.entries(TEMPLATES).map(([id, value]) => ({ id, ...value })); }
  @Post('auth/register') register(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.auth.register(registration.parse(body), req, res); }
  @Post('auth/login') login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.auth.login(credentials.parse(body), req, res); }
  @Get('auth/me') me(@Req() req: Request) { return this.auth.me(req); }
  @Post('auth/profile') async profile(@Body() body: unknown, @Req() req: Request) {
    const user = await this.auth.identity(req, true);
    return this.auth.updateProfile(user.id, profileInput.parse(body));
  }
  @Post('auth/logout') logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.auth.logout(req, res); }
  @Get('teams') async teams(@Req() req: Request) { return this.retro.teams((await this.auth.identity(req)).id); }
  @Post('teams') async createTeam(@Body() body: unknown, @Req() req: Request) { return this.retro.createTeam(await this.auth.identity(req, true), teamInput.parse(body).name); }
  @Post('teams/join') async join(@Body() body: unknown, @Req() req: Request) { return this.retro.join((await this.auth.identity(req, true)).id, tokenInput.parse(body).token); }
  @Get('teams/:id') async dashboard(@Param('id') id: string, @Req() req: Request) { return this.retro.dashboard(uid.parse(id), (await this.auth.identity(req)).id); }
  @Post('teams/:id/invite') async invite(@Param('id') id: string, @Req() req: Request) { return this.retro.invitation(uid.parse(id), (await this.auth.identity(req, true)).id); }
  @Post('teams/:id/rooms') async createRoom(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) { return this.retro.newRoom(uid.parse(id), await this.auth.identity(req, true), roomInput.parse(body)); }
  @Get('rooms/:id') async room(@Param('id') id: string, @Req() req: Request) { return this.retro.read(uid.parse(id), (await this.auth.identity(req)).id); }
  @Post('rooms/:id/commands') async command(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const actor = await this.auth.identity(req, true); const parsed = commandInput.parse(body); const roomId = uid.parse(id);
    const result = await this.retro.command(roomId, actor.id, parsed.commandId, parsed.command);
    this.realtime.changed(roomId, result.version); return result;
  }
}
