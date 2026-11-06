import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { AppModule } from '../app.module';
import { DATABASE, REDIS } from './tokens';

test('API filtra e pagina lojas, serve ambientes e valida solicitações', async () => {
  const connectionString = process.env.DATABASE_URL;
  const url = process.env.REDIS_URL;
  if (!connectionString || !url) throw new Error('DATABASE_URL e REDIS_URL são obrigatórias.');

  const suffix = randomUUID().replace(/-/g, '');
  const schema = `test_api_${suffix}`;
  const prefix = `test:api:${suffix}`;
  const previousPrefix = process.env.INGEST_CACHE_PREFIX;
  process.env.INGEST_CACHE_PREFIX = prefix;
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema},public` });
  const redis = createClient({ url });
  let appClosed = false;
  redis.on('error', (error) => console.error('Erro Redis no teste:', error));

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`
      CREATE TABLE clientes (id text PRIMARY KEY, nome text NOT NULL);
      CREATE TABLE lojas (id text PRIMARY KEY, nome text NOT NULL, cidade text NOT NULL, uf text NOT NULL,
        cliente_id text NOT NULL, latitude float8 NOT NULL, longitude float8 NOT NULL,
        fuso_horario text NOT NULL, horario_funcionamento jsonb NOT NULL);
      CREATE TABLE ambientes (id text PRIMARY KEY, nome text NOT NULL, loja_id text NOT NULL,
        conforto_min_c numeric NOT NULL, conforto_max_c numeric NOT NULL, horario_funcionamento jsonb NOT NULL);
      CREATE TABLE dispositivos (dev_id text PRIMARY KEY, ambiente_id text NOT NULL);
      CREATE TABLE telemetria_bruta (dev_id text NOT NULL, packet_ts timestamptz NOT NULL);
      CREATE TABLE leituras_tratadas (dev_id text NOT NULL, ts timestamptz NOT NULL, temperatura real NOT NULL);
      INSERT INTO clientes VALUES ('C1','Cliente Um'), ('C2','Cliente Dois');
      INSERT INTO lojas VALUES
        ('L1','Alfa','Recife','PE','C1',-8,-34,'America/Recife','{}'),
        ('L2','Beta','Curitiba','PR','C2',-25,-49,'America/Sao_Paulo','{}'),
        ('L3','Gama','Recife','PE','C1',-8,-34,'America/Recife','{}');
      INSERT INTO ambientes VALUES
        ('A1','Sala 1','L1',21,25,'{"seg":["09:00","10:00"]}'),
        ('A2','Sala 2','L2',21,25,'{"seg":["09:00","10:00"]}'),
        ('A3','Sala sem dispositivo','L3',21,25,'{"seg":["09:00","10:00"]}');
      INSERT INTO dispositivos VALUES ('D1','A1'), ('D2','A2');
      INSERT INTO telemetria_bruta VALUES ('D1','2026-01-12T12:59:00Z'), ('D2','2026-01-12T12:30:00Z');
      INSERT INTO leituras_tratadas VALUES ('D1','2026-01-12T12:00:00Z',23), ('D2','2026-01-12T12:00:00Z',28);
    `);
    await redis.connect();
    await redis.set(`${prefix}:clock`, '2026-01-12T13:00:00.000Z');

    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DATABASE).useValue(pool)
      .overrideProvider(REDIS).useValue(redis)
      .compile();
    const app = module.createNestApplication();

    try {
      await app.listen(0, '127.0.0.1');
      const port = (app.getHttpServer().address() as AddressInfo).port;
      const get = async (path: string) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`);
        return { status: response.status, body: await response.json() };
      };

      const first = await get('/lojas?limite=1&ordenar=nome&ordem=desc');
      assert.equal(first.status, 200);
      assert.equal(first.body.paginacao.total, 3);
      assert.equal(first.body.paginacao.paginas, 3);
      assert.equal(first.body.dados[0].id, 'L3');
      assert.equal(first.body.dados[0].status, 'sem_dados');

      const filtered = await get('/lojas?cliente=C1&busca=recife&status=online');
      assert.equal(filtered.body.paginacao.total, 1);
      assert.equal(filtered.body.dados[0].id, 'L1');
      assert.equal(filtered.body.dados[0].conforto.percentage, 100);
      assert.equal((await get('/lojas?status=offline')).body.dados[0].id, 'L2');
      assert.equal((await get('/lojas?limite=101')).status, 400);
      assert.equal((await get('/lojas?status=incorreto')).status, 400);
      assert.equal((await get('/lojas?busca=a&busca=b')).status, 400);
      assert.equal((await get('/lojas?desconhecido=1')).status, 400);

      const detail = await get('/ambientes/A1?periodo=dia');
      assert.equal(detail.status, 200);
      assert.equal(detail.body.ambiente.dev_id, 'D1');
      assert.equal(detail.body.indicadores.status, 'online');
      assert.equal(detail.body.periodo.referencia, '2026-01-12T13:00:00.000Z');

      const series = await get('/ambientes/A1/serie?periodo=semana');
      assert.equal(series.status, 200);
      assert.equal(series.body.intervalo_minutos, 30);
      assert.equal(series.body.dados[0].average, 23);
      assert.equal((await get('/ambientes/inexistente')).status, 404);
      assert.equal((await get('/ambientes/A1?periodo=mes')).status, 400);
      assert.equal((await get('/ambientes/A3')).body.indicadores.status, 'sem_dados');
      assert.equal((await get('/ambientes/A3')).body.indicadores.deviceId, null);

      const interval = await get('/ambientes/A1/serie?inicio=2026-01-12T12:00:00Z&fim=2026-01-12T12:30:00Z');
      assert.equal(interval.status, 200);
      assert.equal(interval.body.periodo.referencia, '2026-01-12T13:00:00.000Z');
      assert.equal(interval.body.intervalo_minutos, 5);
      assert.equal((await get('/ambientes/A1?inicio=2026-01-12T12:00:00Z')).status, 400);
      assert.equal((await get('/ambientes/A1?inicio=2026-02-30T12:00:00Z&fim=2026-03-01T12:00:00Z')).status, 400);
      assert.equal((await get('/ambientes/A1?inicio=2026-01-12T12:00:00Z&fim=2026-01-12T14:00:00Z')).status, 400);

      await redis.del(`${prefix}:clock`);
      assert.equal((await get('/lojas')).status, 503);
    } finally {
      await redis.del(`${prefix}:clock`);
      await app.close();
      appClosed = true;
    }
  } finally {
    if (!appClosed) {
      if (redis.isOpen) await redis.quit();
      await pool.end();
    }
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
    if (previousPrefix === undefined) delete process.env.INGEST_CACHE_PREFIX;
    else process.env.INGEST_CACHE_PREFIX = previousPrefix;
  }
});
