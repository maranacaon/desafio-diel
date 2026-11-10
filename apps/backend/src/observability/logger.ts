import { LoggerService } from '@nestjs/common';
import { traceIds } from './apm';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

const severity: Record<LogLevel | 'silent', number> = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50, silent: 100 };

function minimumLevel(): number {
  const configured = process.env.LOG_LEVEL?.toLowerCase();
  return configured !== undefined && configured in severity
    ? severity[configured as keyof typeof severity]
    : severity.info;
}

export function errorFields(error: unknown): Record<string, string> {
  if (error instanceof Error) {
    return { 'error.type': error.name, 'error.message': error.message, ...(error.stack ? { 'error.stack_trace': error.stack } : {}) };
  }
  return { 'error.message': String(error) };
}

// Linhas JSON no padrão ECS, uma por evento, prontas para o Filebeat ou Elastic Agent.
export function writeLog(level: LogLevel, message: string, fields: Record<string, unknown> = {}): void {
  if (severity[level] < minimumLevel()) return;

  const entry = {
    '@timestamp': new Date().toISOString(),
    'log.level': level,
    message,
    'service.name': process.env.ELASTIC_APM_SERVICE_NAME ?? 'celsius-360-api',
    'service.environment': process.env.ELASTIC_APM_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    'ecs.version': '8.11.0',
    ...traceIds(),
    ...fields,
  };
  process.stdout.write(`${JSON.stringify(entry)}\n`);
}

function describe(message: unknown): { text: string; fields: Record<string, string> } {
  if (message instanceof Error) return { text: message.message, fields: errorFields(message) };
  if (typeof message === 'string') return { text: message, fields: {} };
  return { text: JSON.stringify(message), fields: {} };
}

export class AppLogger implements LoggerService {
  log(message: unknown, ...params: unknown[]): void {
    this.write('info', message, params);
  }

  warn(message: unknown, ...params: unknown[]): void {
    this.write('warn', message, params);
  }

  debug(message: unknown, ...params: unknown[]): void {
    this.write('debug', message, params);
  }

  verbose(message: unknown, ...params: unknown[]): void {
    this.write('debug', message, params);
  }

  error(message: unknown, ...params: unknown[]): void {
    this.write('error', message, params);
  }

  fatal(message: unknown, ...params: unknown[]): void {
    this.write('fatal', message, params);
  }

  // O Nest envia (mensagem, contexto) e, em erros, (mensagem, stack, contexto).
  private write(level: LogLevel, message: unknown, params: unknown[]): void {
    const strings = params.filter((param): param is string => typeof param === 'string');
    const stack = level === 'error' || level === 'fatal' ? strings.find((param) => param.includes('\n    at ')) : undefined;
    const context = strings.filter((param) => param !== stack).at(-1);
    const { text, fields } = describe(message);

    writeLog(level, text, {
      ...(context ? { 'log.logger': context } : {}),
      ...fields,
      ...(stack ? { 'error.stack_trace': stack } : {}),
    });
  }
}
