import { BadRequestException, Body, Controller, ForbiddenException, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthGuard, AuthRequest } from './auth.guard';
import { AuthService, cookie, sessionSeconds, sessionToken } from './auth.service';

function verifyOrigin(request: Request): void {
  const expected = process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173';
  if (request.headers.origin !== expected) throw new ForbiddenException('Origem não autorizada.');
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    res.setHeader('Cache-Control', 'no-store');
    verifyOrigin(req);
    if (!req.is('application/json') || typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Informe e-mail e senha em JSON.');
    }

    const data = body as Record<string, unknown>;
    if (typeof data.email !== 'string' || typeof data.senha !== 'string' ||
        data.email.length > 254 || !data.email.trim() || data.senha.length < 1 || data.senha.length > 256) {
      throw new BadRequestException('E-mail ou senha inválidos.');
    }

    const result = await this.auth.login(data.email.trim(), data.senha);
    res.setHeader('Set-Cookie', cookie(result.token, sessionSeconds));
    return { usuario: result.user };
  }

  @Get('sessao')
  @UseGuards(AuthGuard)
  session(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return { usuario: req.user };
  }

  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    verifyOrigin(req);
    await this.auth.logout(sessionToken(req.headers.cookie));
    res.setHeader('Set-Cookie', cookie('', 0));
    return { mensagem: 'Sessão encerrada.' };
  }
}
