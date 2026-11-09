import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { DATABASE } from './tokens';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString || !process.env.REDIS_URL) throw new Error('DATABASE_URL e REDIS_URL são obrigatórias.');

  const stores = Number(process.env.BENCH_STORES ?? 200);
  const samples = Number(process.env.BENCH_SAMPLES ?? 3);

  if (!Number.isInteger(stores) || stores < 1 || stores > 1000 ||
      !Number.isInteger(samples) || samples < 1 || samples > 20) {
    throw new Error('BENCH_STORES deve estar entre 1 e 1000 e BENCH_SAMPLES entre 1 e 20.');
  }

  const schema = `bench_stores_${randomUUID().replace(/-/g, '')}`;
  const replayId = randomUUID();
  const token = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(token).digest('hex');

  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema},public` });

  let schemaCreated = false;
  let server: INestApplication | undefined;

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;

    await pool.query(`
      CREATE TABLE clientes (id text PRIMARY KEY, nome text NOT NULL);
      CREATE TABLE lojas (id text PRIMARY KEY, nome text NOT NULL, cidade text NOT NULL, uf text NOT NULL,
        cliente_id text NOT NULL, latitude float8 NOT NULL, longitude float8 NOT NULL,
        fuso_horario text NOT NULL, horario_funcionamento jsonb NOT NULL);
      CREATE INDEX lojas_cliente_idx ON lojas (cliente_id);
      CREATE TABLE ambientes (id text PRIMARY KEY, nome text NOT NULL, loja_id text NOT NULL,
        conforto_min_c numeric NOT NULL, conforto_max_c numeric NOT NULL, horario_funcionamento jsonb NOT NULL);
      CREATE INDEX ambientes_loja_idx ON ambientes (loja_id);
      CREATE TABLE dispositivos (dev_id text PRIMARY KEY, ambiente_id text NOT NULL UNIQUE);
      CREATE TABLE usuarios (id text PRIMARY KEY, nome text NOT NULL, perfil text NOT NULL,
        cliente_id text, senha_hash text);
      CREATE TABLE usuario_lojas (usuario_id text NOT NULL, loja_id text NOT NULL);
      CREATE TABLE sessoes (token_hash text PRIMARY KEY, usuario_id text NOT NULL, expira_em timestamptz NOT NULL);
      CREATE TABLE temperatura_externa (
        cidade text NOT NULL, uf char(2) NOT NULL, ts timestamptz NOT NULL, temperatura real NOT NULL,
        PRIMARY KEY (cidade, uf, ts)
      );
    `);

    await pool.query(readFileSync(join(__dirname, '../database/migrations/007_reproducao.sql'), 'utf8'));
    await pool.query(readFileSync(join(__dirname, '../database/migrations/008_fontes_reproducao.sql'), 'utf8'));

    await pool.query("INSERT INTO clientes VALUES ('C1', 'Cliente A'), ('C2', 'Cliente B')");

    await pool.query(`
      INSERT INTO lojas
      SELECT 'L' || n, 'Loja ' || lpad(n::text, 4, '0'), 'Recife', 'PE',
        CASE WHEN n % 2 = 0 THEN 'C1' ELSE 'C2' END, -8, -34, 'America/Recife', '{}'::jsonb
      FROM generate_series(1, $1::int) n;
    `, [stores]);

    await pool.query(`
      INSERT INTO ambientes
      SELECT 'A' || n || '-' || a, 'Ambiente ' || a, 'L' || n, 21, 25,
        '{"dom":["09:00","18:00"],"seg":["09:00","18:00"],"ter":["09:00","18:00"],
          "qua":["09:00","18:00"],"qui":["09:00","18:00"],"sex":["09:00","18:00"],
          "sab":["09:00","18:00"]}'::jsonb
      FROM generate_series(1, $1::int) n CROSS JOIN generate_series(1, 3) a;
    `, [stores]);

    await pool.query("INSERT INTO dispositivos SELECT 'D' || substring(id from 2), id FROM ambientes");

    await pool.query('INSERT INTO reproducoes (id) VALUES ($1)', [replayId]);
    await pool.query('INSERT INTO reproducao_atual (reproducao_id) VALUES ($1)', [replayId]);
    await pool.query("INSERT INTO reproducao_lotes VALUES ($1, $2, '2026-02-11T00:00:00Z')", [replayId, stores * 3]);

    await pool.query(`
      INSERT INTO reproducao_pacotes
        SELECT $1, row_number() OVER (ORDER BY dev_id), dev_id, '2026-02-10T23:59:00Z'
        FROM dispositivos;
    `, [replayId]);

    await pool.query(`
      INSERT INTO reproducao_leituras
        SELECT $1, d.dev_id, t.ts, 1,
          CASE WHEN substring(d.dev_id from 2 for 1)::int % 2 = 0 THEN 23 ELSE 27 END
        FROM dispositivos d CROSS JOIN generate_series(
          '2026-01-12T00:00:00Z'::timestamptz, '2026-02-10T23:00:00Z'::timestamptz, '1 hour'::interval
        ) t(ts);
    `, [replayId]);

    await pool.query('INSERT INTO usuarios VALUES ($1, $2, $3, NULL, $4)', ['U1', 'Admin', 'admin_diel', 'fixture']);
    await pool.query("INSERT INTO sessoes VALUES ($1, 'U1', now() + interval '1 hour')", [tokenHash]);

    for (const table of ['clientes', 'lojas', 'ambientes', 'dispositivos', 'reproducao_pacotes', 'reproducao_leituras']) {
      await pool.query(`ANALYZE ${table}`);
    }

    const app = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DATABASE).useValue(pool).compile();

    server = app.createNestApplication();
    await server.listen(0, '127.0.0.1');

    const port = (server.getHttpServer().address() as AddressInfo).port;
    const scenarios = [
      { name: 'nome / dia', query: 'ordenar=nome&periodo=dia', total: stores },
      { name: 'cliente / semana', query: 'cliente=C1&periodo=semana', total: Math.floor(stores / 2) },
      { name: 'status online / dia', query: 'status=online&periodo=dia', total: stores },
      { name: 'conforto / 30 dias', query: 'ordenar=conforto&periodo=30dias', total: stores },
    ];

    console.log(`Fixture: ${stores} lojas, ${stores * 3} ambientes, 30 dias, 1 leitura/hora/ambiente.`);
    console.log(`HTTP autenticado em sequência: 1 aquecimento e ${samples} medições por cenário.`);

    for (const scenario of scenarios) {
      const timings: number[] = [];

      for (let iteration = 0; iteration <= samples; iteration++) {
        const start = performance.now();
        const response = await fetch(`http://127.0.0.1:${port}/lojas?${scenario.query}`, {
          headers: { Cookie: `celsius_session=${token}` },
        });
        const body = await response.json() as { paginacao?: { total: number }; dados?: unknown[] };
        const elapsed = performance.now() - start;

        assert.equal(response.status, 200, JSON.stringify(body));
        assert.equal(body.paginacao?.total, scenario.total);
        assert.equal(body.dados?.length, Math.min(20, scenario.total));

        if (iteration > 0) timings.push(elapsed);
      }

      timings.sort((a, b) => a - b);
      console.log(`${scenario.name}: ${timings.map((value) => `${value.toFixed(0)} ms`).join(', ')}`);
    }

    console.log('Resumo da rede (GET /lojas/resumo):');

    for (const [name, periodo] of [['resumo / dia', 'dia'], ['resumo / 30 dias', '30dias']]) {
      const timings: number[] = [];

      for (let iteration = 0; iteration <= samples; iteration++) {
        const start = performance.now();
        const response = await fetch(`http://127.0.0.1:${port}/lojas/resumo?periodo=${periodo}`, {
          headers: { Cookie: `celsius_session=${token}` },
        });
        const body = await response.json() as { lojas?: { total: number }; ambientes?: { total: number } };
        const elapsed = performance.now() - start;

        assert.equal(response.status, 200, JSON.stringify(body));
        assert.equal(body.lojas?.total, stores);
        assert.equal(body.ambientes?.total, stores * 3);

        if (iteration > 0) timings.push(elapsed);
      }

      timings.sort((a, b) => a - b);
      console.log(`${name}: ${timings.map((value) => `${value.toFixed(0)} ms`).join(', ')}`);
    }

    console.log('Detalhe do ambiente em 30 dias (A1-1, 720 leituras sintéticas):');

    const detailUrl = `http://127.0.0.1:${port}/ambientes/A1-1?periodo=30dias`;
    const headers = { Cookie: `celsius_session=${token}` };
    const detailTimings: number[] = [];

    for (let iteration = 0; iteration <= samples; iteration++) {
      const start = performance.now();
      const response = await fetch(detailUrl, { headers });
      const body = await response.json() as {
        ambiente?: { id?: string };
        indicadores?: { comfort?: { percentage?: number | null } };
        periodo?: { inicio?: string; fim?: string; reproducao?: string; sequencia?: string };
      };

      assert.equal(response.status, 200, JSON.stringify(body));
      assert.equal(body.ambiente?.id, 'A1-1');
      assert.ok(body.indicadores?.comfort);
      assert.ok(body.periodo?.reproducao);
      assert.ok(body.periodo?.sequencia);

      if (iteration > 0) detailTimings.push(performance.now() - start);
    }

    detailTimings.sort((a, b) => a - b);
    console.log(`indicadores: ${detailTimings.map((value) => `${value.toFixed(0)} ms`).join(', ')}`);

    const seriesTimings: number[] = [];

    for (let iteration = 0; iteration <= samples; iteration++) {
      const start = performance.now();
      const response = await fetch(`http://127.0.0.1:${port}/ambientes/A1-1/serie?periodo=30dias`, { headers });
      const body = await response.json() as { dados?: unknown[]; intervalo_minutos?: number };

      assert.equal(response.status, 200, JSON.stringify(body));
      assert.equal(body.intervalo_minutos, 120);
      assert.equal(body.dados?.length, 360);

      if (iteration > 0) seriesTimings.push(performance.now() - start);
    }

    seriesTimings.sort((a, b) => a - b);
    console.log(`série agregada: ${seriesTimings.map((value) => `${value.toFixed(0)} ms`).join(', ')}`);

    const pageTimings: number[] = [];

    for (let iteration = 0; iteration <= samples; iteration++) {
      const start = performance.now();
      const detailResponse = await fetch(detailUrl, { headers });
      const detail = await detailResponse.json() as {
        periodo?: { inicio?: string; fim?: string; reproducao?: string; sequencia?: string };
      };

      assert.equal(detailResponse.status, 200, JSON.stringify(detail));
      assert.ok(detail.periodo?.inicio && detail.periodo.fim && detail.periodo.reproducao && detail.periodo.sequencia);

      const params = new URLSearchParams({
        inicio: detail.periodo.inicio,
        fim: detail.periodo.fim,
        reproducao: detail.periodo.reproducao,
        sequencia: detail.periodo.sequencia,
      });

      const seriesResponse = await fetch(`http://127.0.0.1:${port}/ambientes/A1-1/serie?${params}`, { headers });
      const series = await seriesResponse.json() as { dados?: unknown[] };

      assert.equal(seriesResponse.status, 200, JSON.stringify(series));
      assert.equal(series.dados?.length, 360);

      if (iteration > 0) pageTimings.push(performance.now() - start);
    }

    pageTimings.sort((a, b) => a - b);
    console.log(`carregamento da tela (indicadores + série sequenciais): ${pageTimings.map((value) => `${value.toFixed(0)} ms`).join(', ')}`);
  } finally {
    try {
      if (server) await server.close();
      else await pool.end();
    } finally {
      try {
        if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      } finally {
        await admin.end();
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error('Falha no benchmark:', error);
  process.exitCode = 1;
});
