import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { ingest } from './ingest';

test('ingestão é idempotente e não substitui estado por pacote atrasado', async () => {
  const connectionString = process.env.DATABASE_URL;
  const redisUrl = process.env.REDIS_URL;

  if (!connectionString || !redisUrl) throw new Error('DATABASE_URL e REDIS_URL são obrigatórias.');

  const id = randomUUID().replace(/-/g, '');
  const schema = `test_ingest_${id}`;
  const prefix = `test:ingest:${id}`;
  const directory = await mkdtemp(join(tmpdir(), 'celsius-ingest-'));
  const file = join(directory, 'packets.jsonl');
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
  const redis = createClient({ url: redisUrl });

  redis.on('error', (error) => console.error('Erro Redis no teste:', error));

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`CREATE TABLE telemetria_bruta (
      packet_ts timestamptz NOT NULL, dev_id text NOT NULL, payload_hash text NOT NULL,
      gmt smallint NOT NULL, sampling_time smallint NOT NULL, temperaturas real[] NOT NULL,
      saved_data boolean NOT NULL, seq bigint NOT NULL, payload_original text NOT NULL,
      PRIMARY KEY (dev_id, packet_ts, payload_hash)
    )`);

    await pool.query(`CREATE TABLE leituras_tratadas (
      ts timestamptz NOT NULL, dev_id text NOT NULL, temperatura real NOT NULL,
      sequencia_origem bigint NOT NULL DEFAULT 0, PRIMARY KEY (dev_id, ts)
    )`);

    await redis.connect();

    const makePacket = (timestamp: string, temperature: number) => JSON.stringify({
      dev_id: 'TEST', timestamp, GMT: -3, samplingTime: 30, Temperature: [temperature],
    });
    const newest = makePacket('2026-01-12T10:00:00', 24);
    const sameTimeDifferentValue = makePacket('2026-01-12T10:00:00', 25);
    const delayed = makePacket('2026-01-12T09:00:00', 20);

    await writeFile(file, [newest, newest, sameTimeDifferentValue, delayed].join('\n'));

    const options = { path: file, batchSize: 2, delayMs: 0, cachePrefix: prefix };
    assert.equal(await ingest(pool, redis, options), 4);

    await redis.del([`${prefix}:device:TEST`, `${prefix}:clock`]);
    assert.equal(await ingest(pool, redis, options), 4);

    const result = await pool.query<{ count: string }>('SELECT count(*) FROM telemetria_bruta');
    assert.equal(result.rows[0].count, '3');

    const stored = await pool.query<{ payload_original: string }>(
      'SELECT payload_original FROM telemetria_bruta WHERE seq = 1',
    );
    assert.equal(stored.rows[0].payload_original, newest);

    const state = await redis.get(`${prefix}:device:TEST`);
    assert.ok(state);
    assert.equal(JSON.parse(state).temperature, 25);
    assert.equal(await redis.get(`${prefix}:clock`), '2026-01-12T12:00:00.000Z');

    const readings = await pool.query<{ ts: Date; temperatura: number }>(
      'SELECT ts, temperatura FROM leituras_tratadas ORDER BY ts',
    );
    assert.deepEqual(readings.rows.map((row) => [row.ts.toISOString(), row.temperatura]), [
      ['2026-01-12T12:00:00.000Z', 20],
      ['2026-01-12T13:00:00.000Z', 25],
    ]);

    await writeFile(file, `${newest}\ninvalid JSON`);
    await assert.rejects(ingest(pool, redis, options), /Linha 2/);
    assert.equal((await pool.query<{ count: string }>('SELECT count(*) FROM telemetria_bruta')).rows[0].count, '3');
  } finally {
    if (redis.isOpen) {
      await redis.del([`${prefix}:device:TEST`, `${prefix}:clock`]);
      await redis.quit();
    }

    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
    await rm(file, { force: true });
    await rmdir(directory);
  }
});

test('expande amostras, descarta valores espúrios e resolve conflitos entre lotes', async () => {
  const connectionString = process.env.DATABASE_URL;
  const redisUrl = process.env.REDIS_URL;

  if (!connectionString || !redisUrl) throw new Error('DATABASE_URL e REDIS_URL são obrigatórias.');

  const id = randomUUID().replace(/-/g, '');
  const schema = `test_samples_${id}`;
  const prefix = `test:samples:${id}`;
  const directory = await mkdtemp(join(tmpdir(), 'celsius-samples-'));
  const file = join(directory, 'packets.jsonl');
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
  const redis = createClient({ url: redisUrl });

  redis.on('error', (error) => console.error('Erro Redis no teste:', error));

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`CREATE TABLE telemetria_bruta (
      packet_ts timestamptz NOT NULL, dev_id text NOT NULL, payload_hash text NOT NULL,
      gmt smallint NOT NULL, sampling_time smallint NOT NULL, temperaturas real[] NOT NULL,
      saved_data boolean NOT NULL, seq bigint NOT NULL, payload_original text NOT NULL,
      PRIMARY KEY (dev_id, packet_ts, payload_hash)
    )`);
    await pool.query(`CREATE TABLE leituras_tratadas (
      ts timestamptz NOT NULL, dev_id text NOT NULL, temperatura real NOT NULL,
      sequencia_origem bigint NOT NULL DEFAULT 0, PRIMARY KEY (dev_id, ts)
    )`);
    await redis.connect();

    const packet = (timestamp: string, temperatures: number[]) => JSON.stringify({
      dev_id: 'TEST', timestamp, GMT: -3, samplingTime: 30, Temperature: temperatures,
    });
    const packets = [
      packet('2026-01-12T10:01:00', [20, -127, 22]),
      packet('2026-01-12T10:00:30', [21, 23]),
      packet('2026-01-12T10:01:00', [85]),
      packet('2026-01-12T09:59:30', [19]),
      packet('2026-01-12T10:03:00', [85, -127]),
    ];
    await writeFile(file, packets.join('\n'));

    const options = { path: file, batchSize: 1, delayMs: 0, cachePrefix: prefix };
    assert.equal(await ingest(pool, redis, options), 5);
    assert.equal(await ingest(pool, redis, options), 5);
    assert.equal(await ingest(pool, redis, { ...options, batchSize: 10 }), 5);

    const result = await pool.query<{ ts: Date; temperatura: number; sequencia_origem: string }>(
      'SELECT ts, temperatura, sequencia_origem FROM leituras_tratadas ORDER BY ts',
    );
    assert.deepEqual(result.rows.map((row) => [row.ts.toISOString(), row.temperatura, row.sequencia_origem]), [
      ['2026-01-12T12:59:30.000Z', 19, '4'],
      ['2026-01-12T13:00:00.000Z', 21, '2'],
      ['2026-01-12T13:00:30.000Z', 23, '2'],
      ['2026-01-12T13:01:00.000Z', 22, '1'],
    ]);

    const raw = await pool.query<{ count: string }>('SELECT count(*) FROM telemetria_bruta');
    assert.equal(raw.rows[0].count, '5');

    await pool.query('ALTER TABLE leituras_tratadas ADD CONSTRAINT test_limite CHECK (temperatura < 30)');
    await writeFile(file, packet('2026-01-12T10:02:00', [40]));
    await assert.rejects(ingest(pool, redis, options), /test_limite/);

    const rawAfterFailure = await pool.query<{ count: string }>('SELECT count(*) FROM telemetria_bruta');
    assert.equal(rawAfterFailure.rows[0].count, '5');
  } finally {
    if (redis.isOpen) {
      await redis.del([`${prefix}:device:TEST`, `${prefix}:clock`]);
      await redis.quit();
    }

    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
    await rm(file, { force: true });
    await rmdir(directory);
  }
});
