import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { LogLevel, writeLog } from './logger';

type RequestWithUser = Request & { user?: { id?: string; perfil?: string } };

function requestId(request: Request): string {
  const incoming = request.headers['x-request-id'];
  return typeof incoming === 'string' && /^[\w.-]{1,64}$/.test(incoming) ? incoming : randomUUID();
}

// Registra método, rota, status e duração. Query string, cookies e corpo nunca são gravados.
export function requestLogging(): RequestHandler {
  const slowRequestMs = Number(process.env.SLOW_REQUEST_MS ?? 1000);

  return (request: Request, response: Response, next: NextFunction) => {
    const started = process.hrtime.bigint();
    const id = requestId(request);
    response.setHeader('x-request-id', id);

    response.once('close', () => {
      const path = request.originalUrl.split('?')[0];
      const status = response.statusCode;
      const aborted = !response.writableFinished;
      if (path === '/health' && status < 400) return;

      const durationNs = process.hrtime.bigint() - started;
      const durationMs = Number(durationNs) / 1e6;
      const slow = durationMs >= slowRequestMs;
      const level: LogLevel = status >= 500 ? 'error' : status >= 400 || slow || aborted ? 'warn' : 'info';
      const user = (request as RequestWithUser).user;
      const route = request.route?.path as string | undefined;
      const reason = aborted ? 'client_aborted' : slow ? 'slow_request' : undefined;

      writeLog(level, `${request.method} ${path} ${status} ${durationMs.toFixed(0)}ms`, {
        'log.logger': 'http',
        'http.request.id': id,
        'http.request.method': request.method,
        'http.response.status_code': status,
        'url.path': path,
        ...(route ? { 'http.route': `${request.baseUrl}${route}` } : {}),
        'event.duration': Number(durationNs),
        'event.outcome': status >= 500 ? 'failure' : 'success',
        ...(reason ? { 'event.reason': reason } : {}),
        ...(user?.id ? { 'user.id': user.id } : {}),
        ...(user?.perfil ? { 'user.roles': [user.perfil] } : {}),
      });
    });

    next();
  };
}
