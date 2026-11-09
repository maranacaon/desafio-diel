import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Pool } from 'pg';
import { ingestWeather } from './weather';

test('carrega temperatura horária por cidade, atualiza reingestões e não grava falha parcial', async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL é obrigatória.');

  const schema = `test_weather_${randomUUID().replace(/-/g, '')}`;
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema},public` });

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`
      CREATE TABLE reproducoes (id uuid PRIMARY KEY, fonte_id uuid);
      CREATE TABLE reproducao_atual (reproducao_id uuid NOT NULL);
      CREATE TABLE reproducao_leituras (reproducao_id uuid NOT NULL, ts timestamptz NOT NULL);
      CREATE TABLE lojas (
        cidade text NOT NULL, uf char(2) NOT NULL, latitude float8 NOT NULL, longitude float8 NOT NULL
      );
      CREATE TABLE temperatura_externa (
        cidade text NOT NULL, ts timestamptz NOT NULL, temperatura real NOT NULL,
        PRIMARY KEY (cidade, ts)
      );
    `);

    const replayId = randomUUID();
    await pool.query('INSERT INTO reproducoes VALUES ($1, NULL)', [replayId]);
    await pool.query('INSERT INTO reproducao_atual VALUES ($1)', [replayId]);
    await pool.query(`INSERT INTO reproducao_leituras VALUES
      ($1, '2026-01-12T00:30:00Z'), ($1, '2026-01-13T02:00:00Z')`, [replayId]);
    await pool.query(`INSERT INTO lojas VALUES
      ('Recife','PE',-8.1,-34.9), ('Recife','PE',-8.2,-34.8), ('Curitiba','PR',-25.4,-49.3)`);
    await pool.query("INSERT INTO temperatura_externa VALUES ('Recife','2026-01-11T00:00:00Z',24)");
    await pool.query(readFileSync(join(__dirname, '../database/migrations/009_temperatura_externa_uf.sql'), 'utf8'));

    const urls: URL[] = [];
    const fetcher: typeof fetch = async (input) => {
      const url = new URL(String(input));
      urls.push(url);
      return Response.json({
        hourly: {
          time: ['2026-01-12T00:00', '2026-01-12T01:00', '2026-01-12T02:00'],
          temperature_2m: [25, null, 27],
        },
      });
    };

    assert.equal(await ingestWeather(pool, fetcher), 4);
    assert.equal(urls.length, 2);
    for (const url of urls) {
      assert.equal(url.origin, 'https://archive-api.open-meteo.com');
      assert.equal(url.searchParams.get('start_date'), '2026-01-12');
      assert.equal(url.searchParams.get('end_date'), '2026-01-13');
      assert.equal(url.searchParams.get('hourly'), 'temperature_2m');
      assert.equal(url.searchParams.get('timezone'), 'UTC');
    }

    const saved = await pool.query<{ cidade: string; uf: string; ts: Date; temperatura: number }>(`
      SELECT cidade, uf, ts, temperatura FROM temperatura_externa ORDER BY cidade, ts
    `);
    assert.equal(saved.rows.length, 5);
    assert.deepEqual(saved.rows.map((row) => row.cidade), ['Curitiba', 'Curitiba', 'Recife', 'Recife', 'Recife']);
    assert.deepEqual(saved.rows.map((row) => row.temperatura), [25, 27, 24, 25, 27]);

    const updatedFetcher: typeof fetch = async () => Response.json({
      hourly: { time: ['2026-01-12T00:00', '2026-01-12T02:00'], temperature_2m: [26, 28] },
    });
    assert.equal(await ingestWeather(pool, updatedFetcher), 4);
    const updated = await pool.query<{ count: string; minimum: number; maximum: number }>(`
      SELECT count(*)::text, min(temperatura)::float8 AS minimum, max(temperatura)::float8 AS maximum
      FROM temperatura_externa
    `);
    assert.equal(updated.rows[0].count, '5');
    assert.equal(updated.rows[0].minimum, 24);
    assert.equal(updated.rows[0].maximum, 28);

    await assert.rejects(ingestWeather(pool, async () => new Response('indisponível', { status: 503 })),
      /Open-Meteo retornou HTTP 503/);
    assert.equal((await pool.query('SELECT count(*) FROM temperatura_externa')).rows[0].count, '5');
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});
