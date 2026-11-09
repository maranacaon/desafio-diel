import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { AppModule } from '../app.module';
import { DATABASE, REDIS } from '../api/tokens';
import { hashPassword } from '../auth/password';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  const url = process.env.REDIS_URL;
  if (!connectionString || !url) throw new Error('DATABASE_URL e REDIS_URL são obrigatórias para o E2E.');

  const schema = `test_e2e_${randomUUID().replace(/-/g, '')}`;
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema},public` });
  const redis = createClient({ url, socket: { reconnectStrategy: false } });
  let created = false;
  let app: INestApplication | undefined;
  redis.on('error', (error) => console.error('Erro Redis no E2E:', error));

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    await pool.query(`
      CREATE TABLE clientes (id text PRIMARY KEY, nome text NOT NULL);
      CREATE TABLE lojas (id text PRIMARY KEY, nome text NOT NULL, cidade text NOT NULL, uf text NOT NULL,
        cliente_id text NOT NULL, latitude float8 NOT NULL, longitude float8 NOT NULL,
        fuso_horario text NOT NULL, horario_funcionamento jsonb NOT NULL);
      CREATE TABLE ambientes (id text PRIMARY KEY, nome text NOT NULL, loja_id text NOT NULL,
        conforto_min_c numeric NOT NULL, conforto_max_c numeric NOT NULL, horario_funcionamento jsonb NOT NULL);
      CREATE TABLE dispositivos (dev_id text PRIMARY KEY, ambiente_id text NOT NULL);
      CREATE TABLE usuarios (id text PRIMARY KEY, nome text NOT NULL, email text NOT NULL,
        perfil text NOT NULL, cliente_id text, senha_hash text);
      CREATE TABLE usuario_lojas (usuario_id text NOT NULL, loja_id text NOT NULL);
      CREATE TABLE sessoes (token_hash text PRIMARY KEY, usuario_id text NOT NULL, expira_em timestamptz NOT NULL);
      CREATE TABLE temperatura_externa (
        cidade text NOT NULL, uf char(2) NOT NULL, ts timestamptz NOT NULL, temperatura real NOT NULL,
        PRIMARY KEY (cidade, uf, ts)
      );
      INSERT INTO clientes VALUES ('C1','Cliente Exemplo'), ('C2','Outro Cliente');
      INSERT INTO lojas VALUES
        ('L1','Loja Exemplo','Recife','PE','C1',-8,-34,'America/Recife','{}'),
        ('L2','Loja Restrita','Recife','PE','C2',-8,-34,'America/Recife','{}');
      INSERT INTO ambientes VALUES
        ('A1','Sala Principal','L1',21,25,'{"seg":["09:00","10:00"]}'),
        ('A2','Sala Restrita','L2',21,25,'{"seg":["09:00","10:00"]}');
      INSERT INTO dispositivos VALUES ('D1','A1'), ('D2','A2');
    `);

    for (const migration of ['007_reproducao.sql', '008_fontes_reproducao.sql']) {
      await pool.query(readFileSync(join(__dirname, '../database/migrations', migration), 'utf8'));
    }

    const replayId = randomUUID();
    await pool.query('INSERT INTO reproducoes (id) VALUES ($1)', [replayId]);
    await pool.query('INSERT INTO reproducao_atual (reproducao_id) VALUES ($1)', [replayId]);
    await pool.query("INSERT INTO reproducao_lotes VALUES ($1, 2, '2026-01-12T13:00:00Z')", [replayId]);
    await pool.query(`INSERT INTO reproducao_pacotes VALUES
      ($1, 1, 'D1', '2026-01-12T12:59:00Z'),
      ($1, 2, 'D2', '2026-01-12T12:30:00Z')`, [replayId]);
    await pool.query(`INSERT INTO reproducao_leituras VALUES
      ($1, 'D1', '2026-01-12T12:00:00Z', 1, 23),
      ($1, 'D1', '2026-01-12T12:59:00Z', 2, 22),
      ($1, 'D2', '2026-01-12T12:00:00Z', 2, 28)`, [replayId]);
    await pool.query("INSERT INTO temperatura_externa VALUES ('Recife','PE','2026-01-12T12:00:00Z',29)");
    const password = await hashPassword('senha-e2e-exemplo');
    await pool.query(`INSERT INTO usuarios VALUES
      ('U1','Usuário de Teste','gestor@example.test','gestor_cliente','C1',$1)`, [password]);

    await redis.connect();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DATABASE).useValue(pool)
      .overrideProvider(REDIS).useValue(redis)
      .compile();
    app = module.createNestApplication();
    process.env.FRONTEND_ORIGIN = 'http://127.0.0.1:5197';
    process.env.NODE_ENV = 'test';
    app.enableCors({ origin: process.env.FRONTEND_ORIGIN, credentials: true });
    await app.listen(3197, '127.0.0.1');

    if (!process.send) throw new Error('O servidor E2E deve ser iniciado pelo runner.');
    process.send('ready');
    await new Promise<void>((resolve) => {
      process.on('message', (message) => {
        if (message === 'shutdown') {
          resolve();
        } else if (message === 'advance') {
          void (async () => {
            const client = await pool.connect();
            try {
              await client.query('BEGIN');
              const last = await client.query<{ sequence: string }>(
                'SELECT max(sequencia) AS sequence FROM reproducao_lotes WHERE reproducao_id = $1', [replayId],
              );
              const sequence = Number(last.rows[0].sequence) + 1;
              if (sequence < 3 || sequence > 5) throw new Error('Lote E2E inesperado.');
              const minute = String((sequence - 3) * 5).padStart(2, '0');
              const referenceMinute = String((sequence - 3) * 5 + 1).padStart(2, '0');
              const reference = `2026-01-12T13:${referenceMinute}:00Z`;
              const timestamp = `2026-01-12T13:${minute}:30Z`;
              await client.query('INSERT INTO reproducao_pacotes VALUES ($1, $2, $3, $4)', [replayId, sequence, 'D1', timestamp]);
              await client.query('INSERT INTO reproducao_leituras VALUES ($1, $2, $3, $4, $5)', [replayId, 'D1', timestamp, sequence, sequence + 23]);
              await client.query('INSERT INTO reproducao_lotes VALUES ($1, $2, $3)', [replayId, sequence, reference]);
              await client.query('COMMIT');
              process.send?.('advanced');
            } catch (error) {
              await client.query('ROLLBACK');
              throw error;
            } finally {
              client.release();
            }
          })().catch((error: unknown) => {
            console.error('Falha ao avançar reprodução E2E:', error);
            process.send?.('advance-failed');
          });
        }
      });
      process.once('disconnect', resolve);
    });
  } finally {
    try {
      if (app) await app.close();
      else {
        if (redis.isOpen) await redis.quit();
        await pool.end();
      }
    } finally {
      try {
        if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      } finally {
        await admin.end();
      }
    }
  }
}

main()
  .catch((error: unknown) => {
    console.error('Falha no servidor E2E:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    if (process.connected) process.disconnect();
  });
