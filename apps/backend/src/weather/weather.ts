import { Pool } from 'pg';

export interface WeatherLocation {
  cidade: string;
  uf: string;
  latitude: number;
  longitude: number;
}

export interface WeatherObservation {
  timestamp: string;
  temperature: number;
}

interface OpenMeteoResponse {
  hourly: {
    time: string[];
    temperature_2m: (number | null)[];
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseWeatherResponse(value: unknown): WeatherObservation[] {
  if (!isObject(value) || !isObject(value.hourly) ||
      !Array.isArray(value.hourly.time) || !Array.isArray(value.hourly.temperature_2m) ||
      value.hourly.time.length !== value.hourly.temperature_2m.length) {
    throw new Error('Resposta da Open-Meteo sem séries horárias compatíveis.');
  }

  const observations: WeatherObservation[] = [];

  for (let index = 0; index < value.hourly.time.length; index++) {
    const time: unknown = value.hourly.time[index];
    const temperature: unknown = value.hourly.temperature_2m[index];

    if (typeof time !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(time)) {
      throw new Error('A Open-Meteo retornou um horário inválido.');
    }

    const date = new Date(`${time}:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 16) !== time) {
      throw new Error('A Open-Meteo retornou um horário inválido.');
    }

    if (observations.length && Date.parse(observations[observations.length - 1].timestamp) >= date.getTime()) {
      throw new Error('A Open-Meteo retornou horários fora de ordem.');
    }

    if (temperature === null) continue;
    if (typeof temperature !== 'number' || !Number.isFinite(temperature)) {
      throw new Error('A Open-Meteo retornou uma temperatura inválida.');
    }

    observations.push({ timestamp: date.toISOString(), temperature });
  }

  return observations;
}

async function fetchWeather(
  location: WeatherLocation,
  startDate: string,
  endDate: string,
  fetcher: typeof fetch,
): Promise<WeatherObservation[]> {
  const url = new URL('https://archive-api.open-meteo.com/v1/archive');
  url.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    start_date: startDate,
    end_date: endDate,
    hourly: 'temperature_2m',
    timezone: 'UTC',
  }).toString();

  const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    throw new Error(`Open-Meteo retornou HTTP ${response.status} para ${location.cidade}, ${location.uf}.`);
  }

  try {
    return parseWeatherResponse(await response.json() as OpenMeteoResponse);
  } catch (error) {
    throw new Error(`Não foi possível interpretar a resposta meteorológica de ${location.cidade}, ${location.uf}.`, { cause: error });
  }
}

export async function ingestWeather(pool: Pool, fetcher: typeof fetch = fetch): Promise<number> {
  const source = await pool.query<{ id: string | null }>(`
    SELECT COALESCE(r.fonte_id, r.id) AS id
    FROM reproducao_atual a
    JOIN reproducoes r ON r.id = a.reproducao_id
  `);
  const sourceId = source.rows[0]?.id;
  if (!sourceId) throw new Error('Não há reprodução de telemetria disponível.');

  const range = await pool.query<{ start_date: string | null; end_date: string | null }>(`
    SELECT to_char(min(ts) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS start_date,
      to_char(max(ts) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS end_date
    FROM reproducao_leituras
    WHERE reproducao_id = $1
  `, [sourceId]);
  const { start_date: startDate, end_date: endDate } = range.rows[0];
  if (!startDate || !endDate) throw new Error('A reprodução não contém leituras para definir o período meteorológico.');

  const locations = await pool.query<WeatherLocation>(`
    SELECT cidade, uf, avg(latitude)::double precision AS latitude, avg(longitude)::double precision AS longitude
    FROM lojas
    GROUP BY cidade, uf
    ORDER BY cidade, uf
  `);
  if (!locations.rowCount) throw new Error('Não há cidades cadastradas para consultar a temperatura externa.');

  const results = await Promise.all(locations.rows.map(async (location) => ({
    location,
    observations: await fetchWeather(location, startDate, endDate, fetcher),
  })));

  const client = await pool.connect();
  let count = 0;

  try {
    await client.query('BEGIN');
    for (const { location, observations } of results) {
      const saved = await client.query(`
        INSERT INTO temperatura_externa (cidade, uf, ts, temperatura)
        SELECT $1, $2, sample.ts, sample.temperature
        FROM unnest($3::timestamptz[], $4::double precision[]) AS sample(ts, temperature)
        ON CONFLICT (cidade, uf, ts) DO UPDATE SET temperatura = EXCLUDED.temperatura
      `, [
        location.cidade,
        location.uf,
        observations.map((item) => item.timestamp),
        observations.map((item) => item.temperature),
      ]);
      count += saved.rowCount ?? 0;
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return count;
}
