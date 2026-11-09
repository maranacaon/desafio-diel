import { Pool, PoolClient } from 'pg';
import { ReplaySnapshot } from '../telemetry/replay';

export type DeviceStatus = 'online' | 'offline' | 'sem_dados';

export interface ComfortSummary {
  coveredSeconds: number;
  comfortableSeconds: number;
  operatingSeconds: number;
  percentage: number | null;
  coveragePercentage: number | null;
  operatingComfortPercentage: number | null;
}

export interface EnvironmentMetrics {
  environmentId: string;
  deviceId: string | null;
  status: DeviceStatus;
  lastPacketAt: string | null;
  thermal: {
    operating: boolean;
    state: 'dentro' | 'fora' | 'desconhecido';
    lastReadingAt: string | null;
    lastTemperature: number | null;
  };
  comfort: ComfortSummary;
}

export interface SeriesBucket {
  timestamp: string;
  average: number;
  minimum: number;
  maximum: number;
  samples: number;
}

export function deviceStatus(lastPacket: Date | null, now: Date): DeviceStatus {
  if (!Number.isFinite(now.getTime()) || (lastPacket && !Number.isFinite(lastPacket.getTime()))) {
    throw new Error('Horário de referência ou do pacote inválido.');
  }

  if (!lastPacket) return 'sem_dados';
  if (lastPacket.getTime() > now.getTime()) throw new Error('Pacote posterior ao horário de referência.');

  return now.getTime() - lastPacket.getTime() <= 15 * 60 * 1000 ? 'online' : 'offline';
}

export function summarizeComfort(coveredSeconds: number, comfortableSeconds: number, operatingSeconds: number): ComfortSummary {
  if (![coveredSeconds, comfortableSeconds, operatingSeconds].every(Number.isFinite) ||
      comfortableSeconds < 0 || comfortableSeconds > coveredSeconds ||
      coveredSeconds > operatingSeconds || operatingSeconds < 0) {
    throw new Error('Durações de conforto inválidas.');
  }

  return {
    coveredSeconds,
    comfortableSeconds,
    operatingSeconds,
    percentage: coveredSeconds > 0 ? comfortableSeconds / coveredSeconds * 100 : null,
    coveragePercentage: operatingSeconds > 0 ? coveredSeconds / operatingSeconds * 100 : null,
    operatingComfortPercentage: coveredSeconds > 0 ? comfortableSeconds / operatingSeconds * 100 : null,
  };
}

export function combineComfort(summaries: ComfortSummary[]): ComfortSummary {
  return summarizeComfort(
    summaries.reduce((sum, item) => sum + item.coveredSeconds, 0),
    summaries.reduce((sum, item) => sum + item.comfortableSeconds, 0),
    summaries.reduce((sum, item) => sum + item.operatingSeconds, 0),
  );
}

function validatePeriod(start: Date, end: Date, now: Date): void {
  if (![start, end, now].every((date) => Number.isFinite(date.getTime())) ||
      start >= end || end > now) {
    throw new Error('Período inválido: início deve ser anterior ao fim, que não pode superar o horário de referência.');
  }
}

export async function environmentMetrics(
  pool: Pool | PoolClient, environmentId: string, start: Date, end: Date, snapshot: ReplaySnapshot,
): Promise<EnvironmentMetrics> {
  const metrics = await environmentsMetrics(pool, [environmentId], start, end, snapshot);
  return metrics[0];
}

export async function environmentsMetrics(
  pool: Pool | PoolClient, environmentIds: string[], start: Date, end: Date, snapshot: ReplaySnapshot,
): Promise<EnvironmentMetrics[]> {
  const { now } = snapshot;
  validatePeriod(start, end, now);

  const result = await pool.query<{
    environment_id: string;
    dev_id: string | null;
    last_packet: Date | null;
    operating_seconds: number;
    covered_seconds: number;
    comfortable_seconds: number;
    operating: boolean;
    last_reading_at: Date | null;
    last_temperature: number | null;
    comfort_min: number;
    comfort_max: number;
  }>(`
    SELECT requested.id AS environment_id, metric.*
    FROM unnest($1::text[]) WITH ORDINALITY AS requested(id, position)
    CROSS JOIN LATERAL (
    WITH ambiente AS (
      SELECT a.*, l.fuso_horario, d.dev_id
      FROM ambientes a
      JOIN lojas l ON l.id = a.loja_id
      LEFT JOIN dispositivos d ON d.ambiente_id = a.id
      WHERE a.id = requested.id
    ), dias AS (
      SELECT a.*, dia::date AS dia
      FROM ambiente a
      CROSS JOIN LATERAL generate_series(
        (($2::timestamptz AT TIME ZONE a.fuso_horario)::date - 1)::timestamp,
        ($3::timestamptz AT TIME ZONE a.fuso_horario)::date::timestamp,
        INTERVAL '1 day'
      ) AS dia
    ), horarios AS (
      SELECT *, horario_funcionamento -> (ARRAY['dom','seg','ter','qua','qui','sex','sab'])[EXTRACT(DOW FROM dia)::int + 1] AS horario
      FROM dias
    ), janelas AS (
      SELECT GREATEST($2::timestamptz, (dia + (horario->>0)::time) AT TIME ZONE fuso_horario) AS inicio,
        LEAST($3::timestamptz,
          (dia + (horario->>1)::time + CASE WHEN (horario->>1)::time <= (horario->>0)::time
            THEN INTERVAL '1 day' ELSE INTERVAL '0' END) AT TIME ZONE fuso_horario) AS fim
      FROM horarios WHERE jsonb_typeof(horario) = 'array'
    ), funcionamento AS (
      SELECT inicio, fim FROM janelas WHERE fim > inicio
    ), funcionamento_atual AS (
      SELECT EXISTS (
        SELECT 1
        FROM ambiente a
        CROSS JOIN LATERAL generate_series(
          (($4::timestamptz AT TIME ZONE a.fuso_horario)::date - 1)::timestamp,
          ($4::timestamptz AT TIME ZONE a.fuso_horario)::date::timestamp, INTERVAL '1 day'
        ) AS dia
        CROSS JOIN LATERAL (
          SELECT a.horario_funcionamento -> (ARRAY['dom','seg','ter','qua','qui','sex','sab'])[EXTRACT(DOW FROM dia)::int + 1] AS horario
        ) h
        WHERE jsonb_typeof(h.horario) = 'array'
          AND $4::timestamptz >= (dia::date + (h.horario->>0)::time) AT TIME ZONE a.fuso_horario
          AND $4::timestamptz < (dia::date + (h.horario->>1)::time +
            CASE WHEN (h.horario->>1)::time <= (h.horario->>0)::time THEN INTERVAL '1 day' ELSE INTERVAL '0' END)
            AT TIME ZONE a.fuso_horario
      ) AS operating
    ), intervalos AS (
      SELECT r.temperatura,
        GREATEST(r.ts, f.inicio) AS inicio,
        LEAST(r.ts + INTERVAL '60 seconds', COALESCE(r.proxima, $3::timestamptz), f.fim) AS fim
      FROM funcionamento f
      CROSS JOIN LATERAL (
        SELECT v.ts, v.temperatura, LEAD(v.ts) OVER (ORDER BY v.ts) AS proxima
        FROM (
          SELECT DISTINCT ON (r.ts) r.ts, r.temperatura
          FROM reproducao_leituras r
          JOIN ambiente a ON a.dev_id = r.dev_id
          WHERE r.reproducao_id = $5::uuid AND r.sequencia <= $6::bigint
            AND r.ts >= GREATEST($2::timestamptz, f.inicio) - INTERVAL '60 seconds'
            AND r.ts < f.fim
          ORDER BY r.ts, r.sequencia DESC
        ) v
      ) r
      WHERE r.ts + INTERVAL '60 seconds' > f.inicio
    ), duracoes AS (
      SELECT temperatura, EXTRACT(EPOCH FROM (fim - inicio))::double precision AS segundos
      FROM intervalos WHERE fim > inicio
    )
    SELECT a.dev_id,
      (SELECT operating FROM funcionamento_atual) AS operating,
      ultima.ts AS last_reading_at,
      ultima.temperatura::double precision AS last_temperature,
      a.conforto_min_c::double precision AS comfort_min,
      a.conforto_max_c::double precision AS comfort_max,
      (SELECT max(b.packet_ts) FROM reproducao_pacotes b
       WHERE b.reproducao_id = $5::uuid AND b.sequencia <= $6::bigint
         AND b.dev_id = a.dev_id AND b.packet_ts <= $4::timestamptz) AS last_packet,
      COALESCE((SELECT sum(EXTRACT(EPOCH FROM (fim - inicio))) FROM funcionamento), 0)::double precision AS operating_seconds,
      COALESCE((SELECT sum(segundos) FROM duracoes), 0)::double precision AS covered_seconds,
      COALESCE((SELECT sum(segundos) FROM duracoes
        WHERE temperatura >= a.conforto_min_c AND temperatura <= a.conforto_max_c), 0)::double precision AS comfortable_seconds
    FROM ambiente a
    LEFT JOIN LATERAL (
      SELECT r.ts, r.temperatura FROM reproducao_leituras r
      WHERE r.reproducao_id = $5::uuid AND r.sequencia <= $6::bigint
        AND r.dev_id = a.dev_id AND r.ts <= $4::timestamptz
      ORDER BY r.ts DESC, r.sequencia DESC LIMIT 1
    ) ultima ON true
    ) metric
    ORDER BY requested.position
  `, [environmentIds, start, end, now, snapshot.sourceId, snapshot.sequence]);

  if (result.rows.length !== environmentIds.length) {
    const found = new Set(result.rows.map((row) => row.environment_id));
    throw new Error(`Ambiente não encontrado: ${environmentIds.find((id) => !found.has(id))}`);
  }

  return result.rows.map((row) => ({
    environmentId: row.environment_id,
    deviceId: row.dev_id,
    status: deviceStatus(row.last_packet, now),
    lastPacketAt: row.last_packet?.toISOString() ?? null,
    thermal: {
      operating: row.operating,
      state: row.last_reading_at === null || row.last_temperature === null ||
        now.getTime() - row.last_reading_at.getTime() > 12 * 60 * 1000
        ? 'desconhecido'
        : row.last_temperature < row.comfort_min || row.last_temperature > row.comfort_max ? 'fora' : 'dentro',
      lastReadingAt: row.last_reading_at?.toISOString() ?? null,
      lastTemperature: row.last_temperature,
    },
    comfort: summarizeComfort(row.covered_seconds, row.comfortable_seconds, row.operating_seconds),
  }));
}

export async function storeMetrics(
  pool: Pool | PoolClient, storeId: string, start: Date, end: Date, snapshot: ReplaySnapshot,
): Promise<{ environments: EnvironmentMetrics[]; comfort: ComfortSummary }> {
  validatePeriod(start, end, snapshot.now);

  const store = await pool.query('SELECT id FROM lojas WHERE id = $1', [storeId]);
  if (!store.rowCount) throw new Error(`Loja não encontrada: ${storeId}`);

  const result = await pool.query<{ id: string }>('SELECT id FROM ambientes WHERE loja_id = $1 ORDER BY id', [storeId]);
  const environments: EnvironmentMetrics[] = [];

  for (const row of result.rows) {
    environments.push(await environmentMetrics(pool, row.id, start, end, snapshot));
  }

  return { environments, comfort: combineComfort(environments.map((item) => item.comfort)) };
}

export async function aggregateSeries(
  pool: Pool | PoolClient, environmentId: string, start: Date, end: Date, snapshot: ReplaySnapshot,
): Promise<SeriesBucket[]> {
  validatePeriod(start, end, snapshot.now);
  const durationMs = end.getTime() - start.getTime();
  const bucket = durationMs <= 24 * 60 * 60 * 1000 ? '5 minutes'
    : durationMs <= 7 * 24 * 60 * 60 * 1000 ? '30 minutes' : '2 hours';

  const exists = await pool.query('SELECT id FROM ambientes WHERE id = $1', [environmentId]);
  if (!exists.rowCount) throw new Error(`Ambiente não encontrado: ${environmentId}`);

  const result = await pool.query<{ bucket: Date; average: number; minimum: number; maximum: number; samples: string }>(`
    WITH versoes AS (
      SELECT DISTINCT ON (r.ts) r.ts, r.temperatura
      FROM reproducao_leituras r
      JOIN dispositivos d ON d.dev_id = r.dev_id
      WHERE d.ambiente_id = $1 AND r.reproducao_id = $5::uuid
        AND r.sequencia <= $6::bigint AND r.ts >= $2 AND r.ts < $3
      ORDER BY r.ts, r.sequencia DESC
    )
    SELECT time_bucket($4::interval, r.ts) AS bucket,
      avg(r.temperatura)::double precision AS average,
      min(r.temperatura)::double precision AS minimum,
      max(r.temperatura)::double precision AS maximum,
      count(*) AS samples
    FROM versoes r
    GROUP BY bucket ORDER BY bucket
  `, [environmentId, start, end, bucket, snapshot.sourceId, snapshot.sequence]);

  return result.rows.map((row) => ({
    timestamp: row.bucket.toISOString(),
    average: row.average,
    minimum: row.minimum,
    maximum: row.maximum,
    samples: Number(row.samples),
  }));
}
