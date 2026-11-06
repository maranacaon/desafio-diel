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
