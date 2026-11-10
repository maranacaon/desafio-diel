import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { ingest, IngestProgress } from './ingest';
import { aggregateSeries, environmentMetrics } from '../metrics/metrics';
import { replaySnapshot } from './replay';
import { removeReplays } from './retention';
import { withReplayRead } from './replay-lock';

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
    await pool.query(readFileSync(join(__dirname, '../database/migrations/007_reproducao.sql'), 'utf8'));
    await pool.query(readFileSync(join(__dirname, '../database/migrations/008_fontes_reproducao.sql'), 'utf8'));

    await redis.connect();

    const makePacket = (timestamp: string, temperature: number) => JSON.stringify({
      dev_id: 'TEST', timestamp, GMT: -3, samplingTime: 30, Temperature: [temperature],
    });
    const newest = makePacket('2026-01-12T10:00:00', 24);
    const sameTimeDifferentValue = makePacket('2026-01-12T10:00:00', 25);
    const delayed = makePacket('2026-01-12T09:00:00', 20);

    await writeFile(file, [newest, newest, sameTimeDifferentValue, delayed].join('\n'));

    const progress: IngestProgress[] = [];
    const options = { path: file, batchSize: 2, delayMs: 0, cachePrefix: prefix };
    assert.equal(await ingest(pool, redis, { ...options, onProgress: (item) => progress.push(item) }), 4);
    assert.deepEqual(progress.map(({ batch, packets, processed }) => [batch, packets, processed]), [[1, 2, 2], [2, 2, 4]]);
    assert.ok(progress.every((item) => !Number.isNaN(Date.parse(item.reference))));

    await redis.del([`${prefix}:device:TEST`, `${prefix}:clock`, `${prefix}:replay`, `${prefix}:sequence`]);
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
      await redis.del([`${prefix}:device:TEST`, `${prefix}:clock`, `${prefix}:replay`, `${prefix}:sequence`]);
      await redis.quit();
    }

    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
    await rm(file, { force: true });
    await rmdir(directory);
  }
});

test('reprodução preserva versões e progresso confirmado mesmo em reingestão e falhas', async () => {
  const connectionString = process.env.DATABASE_URL;
  const redisUrl = process.env.REDIS_URL;

  if (!connectionString || !redisUrl) throw new Error('DATABASE_URL e REDIS_URL são obrigatórias.');

  const id = randomUUID().replace(/-/g, '');
  const schema = `test_replay_${id}`;
  const prefix = `test:replay:${id}`;
  const directory = await mkdtemp(join(tmpdir(), 'celsius-replay-'));
  const file = join(directory, 'packets.jsonl');
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema},public` });
  const redis = createClient({ url: redisUrl });

  redis.on('error', (error) => console.error('Erro Redis no teste:', error));

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`
      CREATE TABLE lojas (id text PRIMARY KEY, fuso_horario text NOT NULL);
      CREATE TABLE ambientes (id text PRIMARY KEY, loja_id text NOT NULL, conforto_min_c numeric NOT NULL,
        conforto_max_c numeric NOT NULL, horario_funcionamento jsonb NOT NULL);
      CREATE TABLE dispositivos (dev_id text PRIMARY KEY, ambiente_id text NOT NULL);
      CREATE TABLE telemetria_bruta (packet_ts timestamptz NOT NULL, dev_id text NOT NULL, payload_hash text NOT NULL,
        gmt smallint NOT NULL, sampling_time smallint NOT NULL, temperaturas real[] NOT NULL,
        saved_data boolean NOT NULL, seq bigint NOT NULL, payload_original text NOT NULL,
        PRIMARY KEY (dev_id, packet_ts, payload_hash));
      CREATE TABLE leituras_tratadas (ts timestamptz NOT NULL, dev_id text NOT NULL, temperatura real NOT NULL,
        sequencia_origem bigint NOT NULL DEFAULT 0, PRIMARY KEY (dev_id, ts));
      INSERT INTO lojas VALUES ('L1', 'UTC');
      INSERT INTO ambientes VALUES ('A1', 'L1', 21, 25, '{"seg":["12:00","16:00"]}');
      INSERT INTO dispositivos VALUES ('TEST','A1');
    `);

    await pool.query(readFileSync(join(__dirname, '../database/migrations/007_reproducao.sql'), 'utf8'));
    await pool.query(readFileSync(join(__dirname, '../database/migrations/008_fontes_reproducao.sql'), 'utf8'));
    await redis.connect();

    const packet = (timestamp: string, value: number) => JSON.stringify({
      dev_id: 'TEST', timestamp, GMT: 0, samplingTime: 30, Temperature: [value, value],
    });
    const first = packet('2026-01-12T13:00:00', 20);
    const correction = packet('2026-01-12T13:00:00', 25);
    const delayed = packet('2026-01-12T12:00:00', 23);
    const options = { path: file, batchSize: 1, delayMs: 0, cachePrefix: prefix };

    await writeFile(file, [first, correction, first, delayed].join('\n'));

    const locker = await pool.connect();

    try {
      await locker.query("SELECT pg_advisory_lock(hashtext('celsius-telemetry-ingest'))");
      await assert.rejects(ingest(pool, redis, options), /Já existe uma ingestão/);
      await assert.rejects(removeReplays(pool, [randomUUID()], true), /durante uma ingestão/);
      assert.equal(await replaySnapshot(pool), null);
    } finally {
      await locker.query("SELECT pg_advisory_unlock(hashtext('celsius-telemetry-ingest'))");
      locker.release();
    }

    assert.equal(await ingest(pool, redis, options), 4);

    const completed = await replaySnapshot(pool);

    assert.ok(completed);
    assert.equal(completed.sequence, '4');
    assert.equal(completed.now.toISOString(), '2026-01-12T12:00:00.000Z');
    assert.equal(await redis.get(`${prefix}:replay`), completed.id);
    assert.equal(await redis.get(`${prefix}:sequence`), completed.sequence);

    const one = await replaySnapshot(pool, { id: completed.id, sequence: '1' });
    const two = await replaySnapshot(pool, { id: completed.id, sequence: '2' });
    const three = await replaySnapshot(pool, { id: completed.id, sequence: '3' });

    assert.ok(one && two && three);

    const start = new Date('2026-01-12T12:00:00Z');
    const end = new Date('2026-01-12T13:00:00Z');

    assert.equal((await aggregateSeries(pool, 'A1', start, end, one))[0].average, 20);
    assert.equal((await aggregateSeries(pool, 'A1', start, end, two))[0].average, 25);
    assert.equal((await aggregateSeries(pool, 'A1', start, end, three))[0].average, 20);
    assert.equal((await environmentMetrics(pool, 'A1', start, end, one)).comfort.percentage, 0);
    assert.equal((await environmentMetrics(pool, 'A1', start, end, two)).comfort.percentage, 100);
    assert.equal((await environmentMetrics(pool, 'A1', new Date('2026-01-12T11:00:00Z'), start, completed)).lastPacketAt,
      '2026-01-12T12:00:00.000Z');

    const beforeReuse = await pool.query<{ packets: string; readings: string }>(`
      SELECT (SELECT count(*) FROM reproducao_pacotes) AS packets,
        (SELECT count(*) FROM reproducao_leituras) AS readings
    `);

    assert.equal(await ingest(pool, redis, { ...options, batchSize: 2 }), 4);
    const reused = await replaySnapshot(pool);
    assert.ok(reused);
    assert.notEqual(reused.id, completed.id);
    assert.equal(reused.sourceId, completed.id);
    const reusedFirst = await replaySnapshot(pool, { id: reused.id, sequence: '2' });
    assert.ok(reusedFirst);
    assert.equal((await aggregateSeries(pool, 'A1', start, end, reusedFirst))[0].average, 25);
    const afterReuse = await pool.query<{ packets: string; readings: string }>(`
      SELECT (SELECT count(*) FROM reproducao_pacotes) AS packets,
        (SELECT count(*) FROM reproducao_leituras) AS readings
    `);
    assert.deepEqual(afterReuse.rows[0], beforeReuse.rows[0]);

    await assert.rejects(removeReplays(pool, [reused.id], false), /atual/);
    await assert.rejects(removeReplays(pool, [completed.id], false), /usada por outras reproduções/);
    assert.equal(await ingest(pool, redis, options), 4);
    const newest = await replaySnapshot(pool);
    assert.ok(newest);
    const preview = await removeReplays(pool, [reused.id], false);
    assert.equal(preview.removido, false);
    assert.equal(preview.pacotes, '0');
    assert.ok(await replaySnapshot(pool, { id: reused.id, sequence: '2' }));

    let releaseRead!: () => void;
    let startedRead!: (pid: number) => void;
    const readStarted = new Promise<number>((resolve) => { startedRead = resolve; });
    const allowRead = new Promise<void>((resolve) => { releaseRead = resolve; });
    const reader = withReplayRead(pool, async (client) => {
      const backend = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      startedRead(backend.rows[0].pid);
      await allowRead;
      assert.ok(await replaySnapshot(client, { id: reused.id, sequence: '2' }));
    });

    try {
      const readerPid = await readStarted;
      const removal = removeReplays(pool, [reused.id], true);
      let blocked = false;
      for (let attempt = 0; attempt < 50 && !blocked; attempt++) {
        const waiting = await pool.query<{ waiting: boolean }>(`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))
          ) AS waiting
        `, [readerPid]);
        blocked = waiting.rows[0].waiting;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.ok(blocked, 'A remoção deve aguardar a consulta.');
      releaseRead();
      await reader;
      assert.equal((await removal).removido, true);
    } finally {
      releaseRead();
      await reader;
    }

    assert.equal(await replaySnapshot(pool, { id: reused.id, sequence: '2' }), null);
    assert.equal((await aggregateSeries(pool, 'A1', start, end, two))[0].average, 25);
    assert.equal((await replaySnapshot(pool))?.id, newest.id);

    await writeFile(file, [correction, first, first, delayed].join('\n'));
    assert.equal(await ingest(pool, redis, options), 4);
    const reordered = await replaySnapshot(pool);
    assert.ok(reordered);
    assert.notEqual(reordered.sourceId, completed.id);

    await writeFile(file, `${first}\ninvalid JSON`);
    await assert.rejects(ingest(pool, redis, options), /Linha 2/);

    const partial = await replaySnapshot(pool);

    assert.ok(partial);
    assert.notEqual(partial.id, completed.id);
    assert.equal(partial.sequence, '1');
    assert.equal(await redis.get(`${prefix}:replay`), partial.id);
    assert.equal(await redis.get(`${prefix}:sequence`), partial.sequence);
    assert.equal((await aggregateSeries(pool, 'A1', start, end, partial))[0].average, 20);
    assert.equal((await aggregateSeries(pool, 'A1', start, end, two))[0].average, 25);

    await pool.query('ALTER TABLE reproducao_leituras ADD CONSTRAINT test_replay_limit CHECK (temperatura < 30)');
    await writeFile(file, packet('2026-01-12T13:00:00', 40));
    await assert.rejects(ingest(pool, redis, options), /test_replay_limit/);
    assert.equal(await replaySnapshot(pool), null);

    const failed = await pool.query<{ count: string }>(`
      SELECT count(*) FROM reproducao_pacotes p
      JOIN reproducao_atual a ON a.reproducao_id = p.reproducao_id
    `);

    assert.equal(failed.rows[0].count, '0');
    assert.equal((await aggregateSeries(pool, 'A1', start, end, partial))[0].average, 20);

    const recoverable = [packet('2026-01-12T13:10:00', 24), packet('2026-01-12T13:11:00', 40)];
    await writeFile(file, recoverable.join('\n'));
    await assert.rejects(ingest(pool, redis, options), /test_replay_limit/);
    const interrupted = await replaySnapshot(pool);
    assert.ok(interrupted);
    assert.equal(interrupted.sequence, '1');
    await pool.query('ALTER TABLE reproducao_leituras DROP CONSTRAINT test_replay_limit');
    assert.equal(await ingest(pool, redis, options), 2);
    const recovered = await replaySnapshot(pool);
    assert.ok(recovered);
    assert.equal(recovered.sourceId, interrupted.id);
    assert.equal(recovered.sequence, '2');
    assert.equal((await pool.query<{ count: string }>(
      'SELECT count(*) FROM reproducao_pacotes WHERE reproducao_id = $1', [interrupted.id],
    )).rows[0].count, '2');

    await redis.quit();
    await writeFile(file, first);
    await assert.rejects(ingest(pool, redis, options));

    const afterCacheFailure = await replaySnapshot(pool);

    assert.ok(afterCacheFailure);
    assert.equal(afterCacheFailure.sequence, '1');
    assert.equal((await aggregateSeries(pool, 'A1', start, end, afterCacheFailure))[0].average, 20);
    const removed = await removeReplays(pool, [completed.id, newest.id], true);
    assert.equal(removed.pacotes, '4');
    assert.equal(await replaySnapshot(pool, { id: completed.id, sequence: '2' }), null);
  } finally {
    if (!redis.isOpen) await redis.connect();
    await redis.del([`${prefix}:device:TEST`, `${prefix}:clock`, `${prefix}:replay`, `${prefix}:sequence`]);
    await redis.quit();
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
    await pool.query(readFileSync(join(__dirname, '../database/migrations/007_reproducao.sql'), 'utf8'));
    await pool.query(readFileSync(join(__dirname, '../database/migrations/008_fontes_reproducao.sql'), 'utf8'));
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
