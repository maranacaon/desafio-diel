import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { AppModule } from '../app.module';
import { DATABASE, REDIS } from './tokens';
import { hashPassword } from '../auth/password';
import { changePassword } from '../auth/change-password';
import { assertContract } from './openapi-contract';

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
      CREATE TABLE usuarios (id text PRIMARY KEY, nome text NOT NULL, email text NOT NULL,
        perfil text NOT NULL, cliente_id text, senha_hash text);
      CREATE TABLE usuario_lojas (usuario_id text NOT NULL, loja_id text NOT NULL);
      CREATE TABLE sessoes (token_hash text PRIMARY KEY, usuario_id text NOT NULL, expira_em timestamptz NOT NULL);
      CREATE TABLE telemetria_bruta (dev_id text NOT NULL, packet_ts timestamptz NOT NULL);
      CREATE TABLE leituras_tratadas (dev_id text NOT NULL, ts timestamptz NOT NULL, temperatura real NOT NULL);
      CREATE TABLE temperatura_externa (
        cidade text NOT NULL, uf char(2) NOT NULL, ts timestamptz NOT NULL, temperatura real NOT NULL,
        PRIMARY KEY (cidade, uf, ts)
      );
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
      INSERT INTO temperatura_externa VALUES ('Recife','PE','2026-01-12T12:00:00Z',29);
      INSERT INTO usuario_lojas VALUES ('U3','L1');
    `);

    await pool.query(readFileSync(join(__dirname, '../database/migrations/007_reproducao.sql'), 'utf8'));
    await pool.query(readFileSync(join(__dirname, '../database/migrations/008_fontes_reproducao.sql'), 'utf8'));
    const replayId = randomUUID();

    await pool.query('INSERT INTO reproducoes (id) VALUES ($1)', [replayId]);
    await pool.query('INSERT INTO reproducao_atual (reproducao_id) VALUES ($1)', [replayId]);
    await pool.query("INSERT INTO reproducao_lotes VALUES ($1, 2, '2026-01-12T13:00:00Z')", [replayId]);
    await pool.query('INSERT INTO reproducao_pacotes SELECT $1, row_number() OVER (), dev_id, packet_ts FROM telemetria_bruta', [replayId]);
    await pool.query('INSERT INTO reproducao_leituras SELECT $1, dev_id, ts, 1, temperatura FROM leituras_tratadas', [replayId]);

    const password = 'senha-de-teste-unica';
    const hash = await hashPassword(password);
    await pool.query(`INSERT INTO usuarios VALUES
      ('U1','Admin','admin@example.test','admin_diel',NULL,$1),
      ('U2','Gestor','gestor@example.test','gestor_cliente','C1',$1),
      ('U3','Gerente','gerente@example.test','gerente_loja','C1',$1)`, [hash]);
    await pool.query(readFileSync(join(__dirname, '../database/migrations/006_email_unico.sql'), 'utf8'));
    await assert.rejects(pool.query(
      `INSERT INTO usuarios VALUES ('U4','Duplicado','ADMIN@example.test','admin_diel',NULL,$1)`,
      [hash],
    ), { code: '23505' });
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
      const base = `http://127.0.0.1:${port}`;
      const login = async (email: string, senha: string, origin = 'http://localhost:5173') => fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ email, senha }),
      });

      assert.equal((await fetch(`${base}/lojas`)).status, 401);
      assert.equal((await fetch(`${base}/reproducao/eventos`)).status, 401);
      assert.equal((await fetch(`${base}/ambientes/A1/serie`)).status, 401);
      assert.equal((await fetch(`${base}/lojas`, { headers: { Cookie: 'celsius_session=invalid' } })).status, 401);
      const invalidLogin = await login('admin@example.test', 'senha-errada');
      assert.equal(invalidLogin.status, 401);
      assert.equal(invalidLogin.headers.get('cache-control'), 'no-store');
      assert.equal((await login('admin@example.test', password, 'http://invasor.example')).status, 403);
      const signedIn = await login('ADMIN@example.test', password);
      assert.equal(signedIn.status, 201);
      const setCookie = signedIn.headers.get('set-cookie');
      assert.ok(setCookie);
      assert.ok(setCookie?.includes('HttpOnly'));
      assert.ok(setCookie?.includes('SameSite=Strict'));
      const sessionCookie = setCookie.split(';')[0];
      const session = await fetch(`${base}/auth/sessao`, { headers: { Cookie: sessionCookie } });
      assert.equal(session.status, 200);
      assert.equal(session.headers.get('cache-control'), 'no-store');
      const sessionBody = await session.json();
      assert.equal(sessionBody.usuario.id, 'U1');
      assertContract('GET', '/auth/sessao', 200, sessionBody);
      assertContract('POST', '/auth/login', 201, { usuario: sessionBody.usuario });
      assertContract('POST', '/auth/login', 401, await invalidLogin.json());

      const streamLogin = await login('gestor@example.test', password);
      const streamCookie = streamLogin.headers.get('set-cookie')?.split(';')[0];
      assert.ok(streamCookie);
      const abortStream = new AbortController();
      const timeout = setTimeout(() => abortStream.abort(), 20000);
      try {
        const stream = await fetch(`${base}/reproducao/eventos`, {
          headers: { Cookie: streamCookie }, signal: abortStream.signal,
        });
        assert.equal(stream.status, 200);
        assert.match(stream.headers.get('content-type') ?? '', /text\/event-stream/);
        assert.ok(stream.body);
        const reader = stream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        const nextEvent = async (): Promise<string> => {
          while (true) {
            const end = buffer.indexOf('\n\n');
            if (end >= 0) {
              const event = buffer.slice(0, end);
              buffer = buffer.slice(end + 2);
              if (event.includes('event:')) return event;
            } else {
              const chunk = await reader.read();
              if (chunk.done) throw new Error('Fluxo encerrou antes do evento esperado.');
              buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, '\n');
            }
          }
        };
        assert.match(await nextEvent(), /event: atualizacao/);
        assert.match(await nextEvent(), /event: heartbeat/);
        const writer = await pool.connect();
        try {
          await writer.query('BEGIN');
          await writer.query("INSERT INTO reproducao_lotes VALUES ($1, 3, '2026-01-12T13:01:00Z')", [replayId]);
          assert.match(await nextEvent(), /event: heartbeat/);
          await writer.query('COMMIT');
        } catch (error) {
          await writer.query('ROLLBACK');
          throw error;
        } finally {
          writer.release();
        }
        assert.match(await nextEvent(), /event: atualizacao/);
        const otherReplay = randomUUID();
        await pool.query('INSERT INTO reproducoes (id) VALUES ($1)', [otherReplay]);
        await pool.query("INSERT INTO reproducao_lotes VALUES ($1, 3, '2026-01-12T13:01:00Z')", [otherReplay]);
        await pool.query('UPDATE reproducao_atual SET reproducao_id = $1', [otherReplay]);
        assert.match(await nextEvent(), /event: atualizacao/);
        await pool.query('UPDATE reproducao_atual SET reproducao_id = $1', [replayId]);
        await pool.query('DELETE FROM reproducao_lotes WHERE reproducao_id = $1', [otherReplay]);
        await pool.query('DELETE FROM reproducoes WHERE id = $1', [otherReplay]);
        await pool.query('DELETE FROM reproducao_lotes WHERE reproducao_id = $1 AND sequencia = 3', [replayId]);
        assert.equal((await fetch(`${base}/auth/logout`, {
          method: 'POST', headers: { Cookie: streamCookie, Origin: 'http://localhost:5173' },
        })).status, 201);
        let event = await nextEvent();
        while (!event.includes('event: sessao-expirada')) event = await nextEvent();
        assert.equal((await reader.read()).done, true);
      } finally {
        clearTimeout(timeout);
        abortStream.abort();
      }

      const get = async (path: string) => {
        const response = await fetch(`${base}${path}`, { headers: { Cookie: sessionCookie } });
        const body = await response.json();
        assertContract('GET', path, response.status, body);
        return { status: response.status, body };
      };

      const first = await get('/lojas?limite=1&ordenar=nome&ordem=desc');
      assert.equal(first.status, 200);
      assert.equal(first.body.paginacao.total, 3);
      assert.equal(first.body.paginacao.paginas, 3);
      assert.equal(first.body.dados[0].id, 'L3');
      assert.equal(first.body.dados[0].status, 'sem_dados');
      assert.equal(first.body.dados[0].ambientes[0].nome, 'Sala sem dispositivo');
      assert.equal(first.body.dados[0].ambientes[0].thermal.state, 'desconhecido');
      assert.equal(first.body.dados[0].ambientes[0].thermal.lastReadingAt, null);

      const allByCity = await get('/lojas?ordenar=cidade&ordem=desc');
      const secondByCity = await get('/lojas?ordenar=cidade&ordem=desc&pagina=2&limite=1');
      assert.deepEqual(secondByCity.body.dados, [allByCity.body.dados[1]]);
      assert.equal(secondByCity.body.paginacao.total, 3);
      const emptyPage = await get('/lojas?pagina=4&limite=1');
      assert.equal(emptyPage.body.paginacao.total, 3);
      assert.deepEqual(emptyPage.body.dados, []);
      const unfiltered = await get('/lojas?cliente=C1&busca=recife&limite=1');
      assert.equal(unfiltered.body.paginacao.total, 2);
      assert.equal(unfiltered.body.dados[0].id, 'L1');
      for (const query of ['ordenar=nome&ordem=asc', 'ordenar=nome&ordem=desc',
        'ordenar=cidade&ordem=asc', 'ordenar=cidade&ordem=desc',
        'ordenar=conforto&ordem=desc', 'status=offline']) {
        const all = await get(`/lojas?${query}`);
        const page = await get(`/lojas?${query}&pagina=1&limite=1`);
        assert.deepEqual(page.body.dados, all.body.dados.slice(0, 1));
        assert.equal(page.body.paginacao.total, all.body.paginacao.total);
      }
      await pool.query(`
        INSERT INTO lojas VALUES
          ('L4','Vazia','Recife','PE','C1',-8,-34,'America/Recife','{}'),
          ('L5','Empate','Recife','PE','C1',-8,-34,'America/Recife','{}');
        INSERT INTO ambientes VALUES ('A5','Sala empate','L5',21,25,'{"seg":["09:00","10:00"]}');
        INSERT INTO dispositivos VALUES ('D5','A5');
      `);
      await pool.query("INSERT INTO reproducao_leituras VALUES ($1, 'D5', '2026-01-12T12:00:00Z', 1, 23)", [replayId]);
      const allStores = await get('/lojas?ordenar=nome');
      for (const order of ['asc', 'desc']) {
        const byComfort = await get(`/lojas?ordenar=conforto&ordem=${order}`);
        const expected = [...allStores.body.dados].sort((a: { id: string; conforto: { percentage: number | null } },
          b: { id: string; conforto: { percentage: number | null } }) => {
          const left = a.conforto.percentage;
          const right = b.conforto.percentage;
          if (left === null || right === null) return left === right ? a.id.localeCompare(b.id) : left === null ? 1 : -1;
          return (order === 'asc' ? 1 : -1) * (left - right) || a.id.localeCompare(b.id);
        });
        assert.deepEqual(byComfort.body.dados, expected);
        for (let page = 1; page <= expected.length; page++) {
          const result = await get(`/lojas?ordenar=conforto&ordem=${order}&pagina=${page}&limite=1`);
          assert.equal(result.body.paginacao.total, expected.length);
          assert.deepEqual(result.body.dados, expected.slice(page - 1, page));
        }
      }
      await pool.query("DELETE FROM reproducao_leituras WHERE dev_id = 'D5'; DELETE FROM dispositivos WHERE dev_id = 'D5'; DELETE FROM ambientes WHERE id = 'A5'; DELETE FROM lojas WHERE id IN ('L4', 'L5')");
      const statusStores = await get('/lojas?ordenar=nome');
      const summary = await get('/lojas/resumo');
      assert.equal(summary.status, 200);
      const countBy = (status: string) => statusStores.body.dados.filter((store: { status: string }) => store.status === status).length;
      assert.deepEqual(summary.body.lojas, {
        total: statusStores.body.dados.length, online: countBy('online'), offline: countBy('offline'),
        parcial: countBy('parcial'), sem_dados: countBy('sem_dados'),
      });
      assert.equal(summary.body.ambientes.total, statusStores.body.dados.reduce(
        (sum: number, store: { ambientes: unknown[] }) => sum + store.ambientes.length, 0));
      assert.equal(summary.body.periodo.referencia, statusStores.body.periodo.referencia);
      const filteredSummary = await get('/lojas/resumo?cliente=C1&busca=recife');
      assert.equal(filteredSummary.body.lojas.total, 2);
      assert.equal((await get('/lojas/resumo?status=online')).status, 400);
      assert.equal((await get('/lojas/resumo?periodo=ano')).status, 400);
      for (const status of ['online', 'offline', 'parcial', 'sem_dados']) {
        const byStatus = await get(`/lojas?status=${status}&ordenar=nome&limite=1`);
        const expected = statusStores.body.dados.filter((store: { status: string }) => store.status === status);
        assert.equal(byStatus.body.paginacao.total, expected.length);
        assert.deepEqual(byStatus.body.dados, expected.slice(0, 1));
        const byStatusAndComfort = await get(`/lojas?status=${status}&ordenar=conforto`);
        assert.equal(byStatusAndComfort.body.paginacao.total, expected.length);
        assert.deepEqual(byStatusAndComfort.body.dados.map((store: { id: string }) => store.id).sort(),
          expected.map((store: { id: string }) => store.id).sort());
      }
      await pool.query(`
        INSERT INTO ambientes VALUES ('A4', 'Sem dispositivo', 'L1', 21, 25, '{}');
        INSERT INTO lojas VALUES ('L4','Vazia','Recife','PE','C1',-8,-34,'America/Recife','{}');
      `);
      const partial = await get('/lojas?status=parcial');
      assert.deepEqual(partial.body.dados.map((store: { id: string }) => store.id), ['L1']);
      const withoutData = await get('/lojas?status=sem_dados');
      assert.deepEqual(withoutData.body.dados.map((store: { id: string }) => store.id).sort(), ['L3', 'L4']);
      await pool.query("DELETE FROM ambientes WHERE id = 'A4'; DELETE FROM lojas WHERE id = 'L4'");
      await pool.query("INSERT INTO reproducao_pacotes VALUES ($1, 3, 'D2', '2026-01-12T12:59:00Z')", [replayId]);
      assert.equal((await get('/lojas?status=offline')).body.dados[0].id, 'L2');
      await pool.query('DELETE FROM reproducao_pacotes WHERE reproducao_id = $1 AND sequencia = 3', [replayId]);

      const { reproducao, sequencia, referencia } = statusStores.body.periodo;
      const cacheKeys = [`${prefix}:replay`, `${prefix}:sequence`, `${prefix}:device:D1`, `${prefix}:device:D2`];
      const recentPacket = new Date(new Date(referencia).getTime() - 60000).toISOString();
      const cachedState = (devId: string, timestamp: string) => JSON.stringify({ replayId: reproducao, devId, timestamp });
      try {
        await redis.mSet([
          [cacheKeys[0], reproducao], [cacheKeys[1], sequencia],
          [cacheKeys[2], cachedState('D1', recentPacket)], [cacheKeys[3], cachedState('D2', recentPacket)],
        ]);
        const fromCache = await get('/lojas?status=online');
        assert.deepEqual(fromCache.body.dados.map((store: { id: string }) => store.id).sort(), ['L1', 'L2']);
        assert.ok(fromCache.body.dados.every((store: { status: string }) => store.status === 'online'));

        await redis.set(cacheKeys[1], `${sequencia}0`);
        assert.equal((await get('/lojas?status=offline')).body.dados[0].id, 'L2');

        await redis.mSet([[cacheKeys[1], sequencia]]);
        await redis.del(cacheKeys[3]);
        assert.equal((await get('/lojas?status=offline')).body.dados[0].id, 'L2');
      } finally {
        await redis.del(cacheKeys);
      }
      const filtered = await get('/lojas?cliente=C1&busca=recife&status=online');
      assert.equal(filtered.body.paginacao.total, 1);
      assert.equal(filtered.body.dados[0].id, 'L1');
      assert.equal(filtered.body.dados[0].conforto.percentage, 100);
      assert.equal(filtered.body.dados[0].conforto.operatingComfortPercentage, 60 / 3600 * 100);
      assert.equal(filtered.body.dados[0].ambientes[0].thermal.state, 'desconhecido');
      await pool.query("INSERT INTO reproducao_leituras VALUES ($1, 'D1', '2026-01-12T12:59:00Z', 2, 26)", [replayId]);
      const recent = await get('/lojas?busca=alfa');
      assert.deepEqual(recent.body.dados[0].ambientes[0].thermal, {
        operating: false, state: 'fora', lastReadingAt: '2026-01-12T12:59:00.000Z', lastTemperature: 26,
      });
      await pool.query("DELETE FROM reproducao_leituras WHERE reproducao_id = $1 AND dev_id = 'D1' AND ts = '2026-01-12T12:59:00Z'", [replayId]);
      assert.equal((await get('/lojas?status=offline')).body.dados[0].id, 'L2');
      assert.equal((await get('/lojas?limite=101')).status, 400);
      assert.equal((await get('/lojas?status=incorreto')).status, 400);
      assert.equal((await get('/lojas?busca=a&busca=b')).status, 400);
      assert.equal((await get('/lojas?desconhecido=1')).status, 400);

      const detail = await get('/ambientes/A1?periodo=dia');
      assert.equal(detail.status, 200);
      assert.equal(detail.body.ambiente.dev_id, 'D1');
      assert.equal(detail.body.indicadores.status, 'online');
      assert.equal(detail.body.indicadores.comfort.operatingComfortPercentage, 60 / 3600 * 100);
      assert.equal(detail.body.periodo.referencia, '2026-01-12T13:00:00.000Z');

      const series = await get('/ambientes/A1/serie?periodo=semana');
      assert.equal(series.status, 200);
      assert.equal(series.body.intervalo_minutos, 30);
      assert.equal(series.body.dados[0].average, 23);
      assert.deepEqual(series.body.temperatura_externa, [
        { timestamp: '2026-01-12T12:00:00.000Z', temperature: 29 },
      ]);
      assert.equal(detail.body.periodo.reproducao, replayId);
      assert.equal(detail.body.periodo.sequencia, '2');

      await pool.query("INSERT INTO reproducao_leituras VALUES ($1, 'D1', '2026-01-12T12:00:00Z', 3, 29)", [replayId]);
      await pool.query("INSERT INTO reproducao_lotes VALUES ($1, 3, '2026-01-12T13:05:00Z')", [replayId]);

      const pinned = await get(`/ambientes/A1/serie?periodo=dia&reproducao=${replayId}&sequencia=2`);

      assert.equal(pinned.status, 200);
      assert.equal(pinned.body.periodo.referencia, detail.body.periodo.referencia);
      assert.equal(pinned.body.dados[0].average, 23);

      const current = await get('/ambientes/A1/serie?periodo=dia');

      assert.equal(current.body.dados[0].average, 29);
      assert.equal((await get(`/ambientes/A1/serie?reproducao=${replayId}`)).status, 400);
      assert.equal((await get(`/ambientes/A1/serie?reproducao=${replayId}&sequencia=9223372036854775808`)).status, 400);
      const missingSnapshot = await get(`/ambientes/A1/serie?reproducao=${replayId}&sequencia=4`);
      assert.equal(missingSnapshot.status, 503);
      assert.match(missingSnapshot.body.message, /Fotografia indisponível ou removida/);

      await pool.query("DELETE FROM reproducao_lotes WHERE reproducao_id = $1 AND sequencia = 3", [replayId]);
      await pool.query("DELETE FROM reproducao_leituras WHERE reproducao_id = $1 AND sequencia = 3", [replayId]);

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

      const manager = await login('gestor@example.test', password);
      const managerCookie = manager.headers.get('set-cookie')?.split(';')[0];
      assert.ok(managerCookie);
      const managerStores = await fetch(`${base}/lojas`, { headers: { Cookie: managerCookie } });
      assert.deepEqual((await managerStores.json()).dados.map((item: { id: string }) => item.id), ['L1', 'L3']);
      assert.equal((await fetch(`${base}/ambientes/A2`, { headers: { Cookie: managerCookie } })).status, 404);
      assert.equal((await fetch(`${base}/ambientes/A2/serie`, { headers: { Cookie: managerCookie } })).status, 404);

      const supervisor = await login('gerente@example.test', password);
      const supervisorCookie = supervisor.headers.get('set-cookie')?.split(';')[0];
      assert.ok(supervisorCookie);
      const supervisorStores = await fetch(`${base}/lojas`, { headers: { Cookie: supervisorCookie } });
      assert.deepEqual((await supervisorStores.json()).dados.map((item: { id: string }) => item.id), ['L1']);
      const supervisorSummary = await fetch(`${base}/lojas/resumo`, { headers: { Cookie: supervisorCookie } });
      assert.equal((await supervisorSummary.json()).lojas.total, 1);
      assert.equal((await fetch(`${base}/ambientes/A3`, { headers: { Cookie: supervisorCookie } })).status, 404);
      assert.equal((await fetch(`${base}/ambientes/A3/serie`, { headers: { Cookie: supervisorCookie } })).status, 404);
      const wrongClient = await fetch(`${base}/lojas?cliente=C2`, { headers: { Cookie: managerCookie } });
      assert.equal((await wrongClient.json()).paginacao.total, 0);

      await pool.query("UPDATE sessoes SET expira_em = now() - interval '1 second' WHERE usuario_id = 'U3'");
      assert.equal((await fetch(`${base}/lojas`, { headers: { Cookie: supervisorCookie } })).status, 401);
      const newSupervisorLogin = await login('gerente@example.test', password);
      const previousCookie = newSupervisorLogin.headers.get('set-cookie')?.split(';')[0];
      assert.ok(previousCookie);
      const newPassword = 'outra-senha-de-teste';
      await changePassword(pool, 'U3', newPassword);
      assert.equal((await fetch(`${base}/auth/sessao`, { headers: { Cookie: previousCookie } })).status, 401);
      assert.equal((await login('gerente@example.test', password)).status, 401);
      assert.equal((await login('gerente@example.test', newPassword)).status, 201);
      await assert.rejects(changePassword(pool, 'inexistente', newPassword), /Usuário não encontrado/);

      const resetClient = await pool.connect();
      try {
        await resetClient.query('BEGIN');
        const backend = await resetClient.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
        await resetClient.query('UPDATE usuarios SET senha_hash = $1 WHERE id = $2', [await hashPassword(password), 'U3']);
        await resetClient.query("DELETE FROM sessoes WHERE usuario_id = 'U3'");
        const concurrentLogin = login('gerente@example.test', newPassword);
        let blocked = false;
        for (let attempt = 0; attempt < 50 && !blocked; attempt++) {
          const waiting = await pool.query<{ waiting: boolean }>(
            'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting',
            [backend.rows[0].pid],
          );
          blocked = waiting.rows[0].waiting;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.ok(blocked, 'O login deve aguardar a troca de senha.');
        await resetClient.query('COMMIT');
        assert.equal((await concurrentLogin).status, 401);
      } finally {
        await resetClient.query('ROLLBACK');
        resetClient.release();
      }

      assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers: { Cookie: sessionCookie, Origin: 'http://invasor.example' } })).status, 403);
      assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers: { Cookie: sessionCookie, Origin: 'http://localhost:5173' } })).status, 201);
      assert.equal((await fetch(`${base}/lojas`, { headers: { Cookie: sessionCookie } })).status, 401);

      await pool.query('DELETE FROM reproducao_atual');
      assert.equal((await fetch(`${base}/lojas`, { headers: { Cookie: managerCookie } })).status, 503);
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
