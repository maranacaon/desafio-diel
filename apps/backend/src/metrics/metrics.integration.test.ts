import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { aggregateSeries, environmentMetrics, environmentsMetrics, storeMetrics } from './metrics';

test('calcula conforto em horário local, lacunas, status e agregações no banco', async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL é obrigatória.');

  const schema = `test_metrics_${randomUUID().replace(/-/g, '')}`;
  const replayId = randomUUID();
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema},public` });

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`
      CREATE TABLE lojas (id text PRIMARY KEY, fuso_horario text NOT NULL);
      CREATE TABLE ambientes (id text PRIMARY KEY, loja_id text NOT NULL, conforto_min_c numeric NOT NULL,
        conforto_max_c numeric NOT NULL, horario_funcionamento jsonb NOT NULL);
      CREATE TABLE dispositivos (dev_id text PRIMARY KEY, ambiente_id text NOT NULL);
      CREATE TABLE telemetria_bruta (dev_id text NOT NULL, packet_ts timestamptz NOT NULL);
      CREATE TABLE leituras_tratadas (dev_id text NOT NULL, ts timestamptz NOT NULL, temperatura real NOT NULL);
      CREATE TABLE reproducao_pacotes (reproducao_id uuid NOT NULL, sequencia bigint NOT NULL, dev_id text NOT NULL, packet_ts timestamptz NOT NULL);
      CREATE TABLE reproducao_leituras (reproducao_id uuid NOT NULL, sequencia bigint NOT NULL, dev_id text NOT NULL, ts timestamptz NOT NULL, temperatura real NOT NULL);
    `);
    await pool.query(`
      INSERT INTO lojas VALUES ('L1', 'America/Sao_Paulo');
      INSERT INTO ambientes VALUES
        ('A1', 'L1', 21, 25, '{"seg":["09:00","10:00"]}'),
        ('A2', 'L1', 21, 25, '{"seg":["09:00","10:00"]}'),
        ('A3', 'L1', 21, 25, '{"seg":["09:00","10:00"]}');
      INSERT INTO dispositivos VALUES ('D1','A1'), ('D2','A2'), ('D3','A3');
      INSERT INTO telemetria_bruta VALUES
        ('D1','2026-01-12T12:59:00Z'), ('D2','2026-01-12T12:30:00Z'),
        ('D3','2026-01-12T13:05:00Z');
      INSERT INTO leituras_tratadas VALUES
        ('D1','2026-01-12T11:59:30Z',21),
        ('D1','2026-01-12T12:00:30Z',26),
        ('D1','2026-01-12T12:02:00Z',25),
        ('D1','2026-01-12T12:59:30Z',20),
        ('D1','2026-01-12T13:00:00Z',22),
        ('D2','2026-01-12T12:10:00Z',20);
    `);
    await pool.query('INSERT INTO reproducao_pacotes SELECT $1, 1, dev_id, packet_ts FROM telemetria_bruta', [replayId]);
    await pool.query('INSERT INTO reproducao_leituras SELECT $1, 1, dev_id, ts, temperatura FROM leituras_tratadas', [replayId]);

    const start = new Date('2026-01-12T12:00:00Z');
    const end = new Date('2026-01-12T13:00:00Z');
    const snapshot = { id: replayId, sourceId: replayId, sequence: '1', now: end };
    const environment = await environmentMetrics(pool, 'A1', start, end, snapshot);

    assert.equal(environment.status, 'online');
    assert.equal(environment.comfort.operatingSeconds, 3600);
    assert.equal(environment.comfort.coveredSeconds, 180);
    assert.equal(environment.comfort.comfortableSeconds, 90);
    assert.equal(environment.comfort.percentage, 50);
    assert.equal(environment.comfort.coveragePercentage, 5);
    assert.equal(environment.comfort.operatingComfortPercentage, 2.5);
    assert.deepEqual(environment.thermal, {
      operating: false, state: 'dentro', lastReadingAt: '2026-01-12T13:00:00.000Z', lastTemperature: 22,
    });
    const openRef = new Date('2026-01-12T12:59:59Z');
    const duringHours = await environmentMetrics(pool, 'A1', start, openRef, { ...snapshot, now: openRef });
    assert.equal(duringHours.thermal.operating, true);
    assert.equal(duringHours.thermal.state, 'fora');
    assert.equal(duringHours.thermal.lastTemperature, 20);

    await pool.query(`INSERT INTO reproducao_leituras VALUES
      ($1, 2, 'D1', '2026-01-12T13:00:00Z', 26),
      ($1, 3, 'D1', '2026-01-12T13:00:00Z', 25),
      ($1, 4, 'D1', '2026-01-12T13:13:00Z', 30)`, [replayId]);
    const ref = new Date('2026-01-12T13:12:00Z');
    const thermalSnapshot = { ...snapshot, sequence: '2', now: ref };
    const atLimit = await environmentMetrics(pool, 'A1', start, ref, thermalSnapshot);
    assert.equal(atLimit.thermal.state, 'fora');
    assert.equal(atLimit.thermal.lastTemperature, 26);
    const expiredRef = new Date(ref.getTime() + 1);
    const expired = await environmentMetrics(pool, 'A1', start, expiredRef, { ...thermalSnapshot, now: expiredRef });
    assert.equal(expired.thermal.state, 'desconhecido');
    assert.equal(expired.thermal.lastTemperature, 26);
    const corrected = await environmentMetrics(pool, 'A1', start, ref, { ...thermalSnapshot, sequence: '4' });
    assert.equal(corrected.thermal.state, 'dentro');
    assert.equal(corrected.thermal.lastTemperature, 25);
    const versionedBatch = await environmentsMetrics(pool, ['A1', 'A2'], start, ref, thermalSnapshot);
    assert.equal(versionedBatch[0].thermal.state, 'fora');
    assert.equal(versionedBatch[0].thermal.lastTemperature, 26);
    assert.deepEqual(versionedBatch[0], atLimit);
    const noReading = await environmentMetrics(pool, 'A3', start, end, snapshot);
    assert.equal(noReading.thermal.state, 'desconhecido');
    assert.equal(noReading.thermal.lastReadingAt, null);
    const batch = await environmentsMetrics(pool, ['A2', 'A3', 'A1'], start, end, snapshot);
    const separate = await Promise.all(['A2', 'A3', 'A1'].map((id) =>
      environmentMetrics(pool, id, start, end, snapshot)));
    assert.deepEqual(batch, separate);
    assert.deepEqual(await environmentsMetrics(pool, [], start, end, snapshot), []);
    await assert.rejects(environmentsMetrics(pool, ['A1', 'inexistente'], start, end, snapshot), /inexistente/);

    const store = await storeMetrics(pool, 'L1', start, end, snapshot);
    assert.deepEqual(store.environments.map((item) => item.status), ['online', 'offline', 'sem_dados']);
    assert.equal(store.comfort.operatingSeconds, 10800);
    assert.equal(store.comfort.coveredSeconds, 240);
    assert.equal(store.comfort.percentage, 37.5);
    assert.equal(store.comfort.operatingComfortPercentage, 90 / 10800 * 100);

    const series = await aggregateSeries(pool, 'A1', start, end, snapshot);
    assert.equal(series.length, 2);
    assert.equal(series[0].timestamp, '2026-01-12T12:00:00.000Z');
    assert.equal(series[0].samples, 2);
    assert.equal(series[0].average, 25.5);
    assert.equal(series[0].minimum, 25);
    assert.equal(series[0].maximum, 26);
    assert.equal(series[1].timestamp, '2026-01-12T12:55:00.000Z');

    const weekStart = new Date('2026-01-05T13:00:00Z');
    const week = await aggregateSeries(pool, 'A1', weekStart, end, snapshot);
    assert.equal(week[0].timestamp, '2026-01-12T11:30:00.000Z');
    assert.equal(week[1].timestamp, '2026-01-12T12:00:00.000Z');
    assert.equal(week[2].timestamp, '2026-01-12T12:30:00.000Z');

    const monthStart = new Date('2025-12-13T13:00:00Z');
    const month = await aggregateSeries(pool, 'A1', monthStart, end, snapshot);
    assert.equal(month[0].timestamp, '2026-01-12T10:00:00.000Z');
    assert.equal(month[1].timestamp, '2026-01-12T12:00:00.000Z');

    await pool.query(`
      UPDATE lojas SET fuso_horario = 'America/Recife' WHERE id = 'L1';
      UPDATE ambientes SET horario_funcionamento = '{"seg":["23:59","00:01"]}' WHERE id = 'A3';
      INSERT INTO telemetria_bruta VALUES ('D3', '2026-01-13T03:01:00Z');
      INSERT INTO leituras_tratadas VALUES
        ('D3', '2026-01-13T02:59:00Z', 21),
        ('D3', '2026-01-13T03:00:00Z', 25);
    `);
    await pool.query(`INSERT INTO reproducao_pacotes
      SELECT $1, 2, dev_id, packet_ts FROM telemetria_bruta WHERE dev_id = 'D3' AND packet_ts = '2026-01-13T03:01:00Z'`, [replayId]);
    await pool.query(`INSERT INTO reproducao_leituras
      SELECT $1, 2, dev_id, ts, temperatura FROM leituras_tratadas WHERE dev_id = 'D3'`, [replayId]);
    const overnightStart = new Date('2026-01-13T02:59:00Z');
    const overnightEnd = new Date('2026-01-13T03:01:00Z');
    const overnight = await environmentMetrics(pool, 'A3', overnightStart, overnightEnd,
      { id: replayId, sourceId: replayId, sequence: '2', now: overnightEnd });
    assert.equal(overnight.comfort.operatingSeconds, 120);
    assert.equal(overnight.comfort.coveredSeconds, 120);
    assert.equal(overnight.comfort.percentage, 100);
    assert.equal(overnight.thermal.operating, false);
    const middle = new Date('2026-01-13T03:00:00Z');
    const openOvernight = await environmentMetrics(pool, 'A3', overnightStart, middle,
      { id: replayId, sourceId: replayId, sequence: '2', now: middle });
    assert.equal(openOvernight.thermal.operating, true);
    assert.deepEqual(
      await environmentsMetrics(pool, ['A1', 'A3'], overnightStart, middle,
        { id: replayId, sourceId: replayId, sequence: '2', now: middle }),
      await Promise.all(['A1', 'A3'].map((id) => environmentMetrics(pool, id, overnightStart, middle,
        { id: replayId, sourceId: replayId, sequence: '2', now: middle }))),
    );

    await assert.rejects(environmentMetrics(pool, 'inexistente', start, end, snapshot), /não encontrado/);
    await assert.rejects(aggregateSeries(pool, 'A1', end, start, snapshot), /Período inválido/);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});
