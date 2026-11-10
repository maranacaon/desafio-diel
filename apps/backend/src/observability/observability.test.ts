import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { AppLogger, writeLog } from './logger';
import { requestLogging } from './request-logging';
import { createScriptLogger } from './script-logger';

const original = process.stdout.write;
const originalLevel = process.env.LOG_LEVEL;

function capture(run: () => void): Record<string, unknown>[] {
  const lines: string[] = [];
  process.stdout.write = ((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;

  try {
    run();
  } finally {
    process.stdout.write = original;
  }

  return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

afterEach(() => {
  process.stdout.write = original;
  if (originalLevel === undefined) delete process.env.LOG_LEVEL;
  else process.env.LOG_LEVEL = originalLevel;
});

describe('logger estruturado', () => {
  it('emite uma linha JSON com os campos ECS básicos', () => {
    const [entry] = capture(() => writeLog('info', 'olá', { 'log.logger': 'teste' }));

    assert.equal(entry['log.level'], 'info');
    assert.equal(entry.message, 'olá');
    assert.equal(entry['log.logger'], 'teste');
    assert.equal(entry['service.name'], 'celsius-360-api');
    assert.equal(entry['ecs.version'], '8.11.0');
    assert.ok(Number.isFinite(Date.parse(entry['@timestamp'] as string)));
  });

  it('registra logs de scripts com o nome do próprio serviço', () => {
    const [info, failure] = capture(() => {
      const log = createScriptLogger('celsius-360-ingest');
      log.info('Lote 1', { 'celsius.batch': 1 });
      log.error('Falha na ingestão', new TypeError('quebrou'));
    });

    assert.equal(info['service.name'], 'celsius-360-ingest');
    assert.equal(info['celsius.batch'], 1);
    assert.equal(failure['log.level'], 'error');
    assert.equal(failure['service.name'], 'celsius-360-ingest');
    assert.equal(failure['error.type'], 'TypeError');
    assert.equal(failure['error.message'], 'quebrou');
  });

  it('respeita LOG_LEVEL', () => {
    process.env.LOG_LEVEL = 'warn';
    assert.equal(capture(() => writeLog('info', 'ignorado')).length, 0);
    assert.equal(capture(() => writeLog('error', 'mantido')).length, 1);

    process.env.LOG_LEVEL = 'silent';
    assert.equal(capture(() => writeLog('fatal', 'ignorado')).length, 0);
  });

  it('separa contexto e stack no formato do Nest', () => {
    const [info, failure] = capture(() => {
      const logger = new AppLogger();
      logger.log('Aplicação iniciada', 'NestApplication');
      logger.error('Falha', 'Error: falha\n    at linha', 'ApiService');
    });

    assert.equal(info['log.logger'], 'NestApplication');
    assert.equal(failure['log.level'], 'error');
    assert.equal(failure['log.logger'], 'ApiService');
    assert.match(String(failure['error.stack_trace']), /at linha/);
  });

  it('serializa objetos Error com tipo, mensagem e stack', () => {
    const [entry] = capture(() => new AppLogger().error(new TypeError('quebrou')));

    assert.equal(entry.message, 'quebrou');
    assert.equal(entry['error.type'], 'TypeError');
    assert.match(String(entry['error.stack_trace']), /TypeError: quebrou/);
  });
});

function fakeExchange(options: { url: string; status: number; finished?: boolean; headers?: Record<string, string> }) {
  const headers: Record<string, string> = {};
  const response = Object.assign(new EventEmitter(), {
    statusCode: options.status,
    writableFinished: options.finished ?? true,
    setHeader: (name: string, value: string) => { headers[name.toLowerCase()] = value; },
  });
  const request = {
    method: 'GET',
    originalUrl: options.url,
    baseUrl: '',
    headers: options.headers ?? {},
    route: { path: '/lojas' },
    user: { id: 'U1', perfil: 'gestor_cliente' },
  };

  return { request: request as unknown as Request, response: response as unknown as Response & EventEmitter, headers };
}

describe('log de requisições', () => {
  it('registra rota, status, duração e usuário sem a query string nem cookies', () => {
    const { request, response, headers } = fakeExchange({
      url: '/lojas?busca=segredo', status: 200, headers: { cookie: 'celsius_session=token-secreto' },
    });
    const [entry] = capture(() => {
      requestLogging()(request, response, () => {});
      response.emit('close');
    });

    assert.equal(entry['log.level'], 'info');
    assert.equal(entry['http.request.method'], 'GET');
    assert.equal(entry['url.path'], '/lojas');
    assert.equal(entry['http.route'], '/lojas');
    assert.equal(entry['http.response.status_code'], 200);
    assert.equal(entry['event.outcome'], 'success');
    assert.equal(entry['user.id'], 'U1');
    assert.deepEqual(entry['user.roles'], ['gestor_cliente']);
    assert.ok(Number(entry['event.duration']) > 0);
    assert.equal(entry['http.request.id'], headers['x-request-id']);
    assert.doesNotMatch(JSON.stringify(entry), /segredo|token-secreto/);
  });

  it('aproveita um x-request-id válido e gera outro quando é inválido', () => {
    const valid = fakeExchange({ url: '/lojas', status: 200, headers: { 'x-request-id': 'abc-123' } });
    capture(() => requestLogging()(valid.request, valid.response, () => {}));
    assert.equal(valid.headers['x-request-id'], 'abc-123');

    const invalid = fakeExchange({ url: '/lojas', status: 200, headers: { 'x-request-id': 'a b\n{' } });
    capture(() => requestLogging()(invalid.request, invalid.response, () => {}));
    assert.match(invalid.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  });

  it('classifica 4xx como aviso, 5xx como erro e ignora /health saudável', () => {
    const levels = [['/lojas', 401], ['/lojas', 503]].map(([url, status]) => {
      const { request, response } = fakeExchange({ url: String(url), status: Number(status) });
      const [entry] = capture(() => {
        requestLogging()(request, response, () => {});
        response.emit('close');
      });
      return [entry['log.level'], entry['event.outcome']];
    });
    assert.deepEqual(levels, [['warn', 'success'], ['error', 'failure']]);

    const health = fakeExchange({ url: '/health', status: 200 });
    assert.equal(capture(() => {
      requestLogging()(health.request, health.response, () => {});
      health.response.emit('close');
    }).length, 0);
  });

  it('sinaliza requisições lentas e conexões interrompidas', () => {
    process.env.SLOW_REQUEST_MS = '0';
    try {
      const slow = fakeExchange({ url: '/lojas', status: 200 });
      const [slowEntry] = capture(() => {
        requestLogging()(slow.request, slow.response, () => {});
        slow.response.emit('close');
      });
      assert.equal(slowEntry['log.level'], 'warn');
      assert.equal(slowEntry['event.reason'], 'slow_request');
    } finally {
      delete process.env.SLOW_REQUEST_MS;
    }

    const aborted = fakeExchange({ url: '/reproducao/eventos', status: 200, finished: false });
    const [abortedEntry] = capture(() => {
      requestLogging()(aborted.request, aborted.response, () => {});
      aborted.response.emit('close');
    });
    assert.equal(abortedEntry['event.reason'], 'client_aborted');
  });
});
