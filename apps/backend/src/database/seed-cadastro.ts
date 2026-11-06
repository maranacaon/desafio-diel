import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPool } from './db';

type Horario = Record<string, [string, string] | null>;

interface Cadastro {
  clientes: { id: string; nome: string; segmento: string }[];
  lojas: {
    id: string;
    cliente_id: string;
    nome: string;
    tipo: string;
    cidade: string;
    uf: string;
    latitude: number;
    longitude: number;
    fuso_horario: string;
    horario_funcionamento: Horario;
  }[];
  ambientes: {
    id: string;
    loja_id: string;
    nome: string;
    faixa_conforto_c: { min: number; max: number };
    horario_funcionamento: Horario;
    dev_id: string;
  }[];
  usuarios: {
    id: string;
    nome: string;
    email: string;
    perfil: string;
    cliente_id: string | null;
    lojas: string[] | null;
  }[];
}

async function seed(): Promise<void> {
  const path = resolve(process.env.CADASTRO_PATH ?? 'dados/cadastro.json');
  const cadastro: Cadastro = JSON.parse(readFileSync(path, 'utf-8'));

  const pool = createPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    for (const c of cadastro.clientes) {
      await client.query(
        `INSERT INTO clientes (id, nome, segmento) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome, segmento = EXCLUDED.segmento`,
        [c.id, c.nome, c.segmento],
      );
    }

    for (const l of cadastro.lojas) {
      await client.query(
        `INSERT INTO lojas (id, cliente_id, nome, tipo, cidade, uf, latitude, longitude, fuso_horario, horario_funcionamento)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO UPDATE SET cliente_id = EXCLUDED.cliente_id, nome = EXCLUDED.nome,
           tipo = EXCLUDED.tipo, cidade = EXCLUDED.cidade, uf = EXCLUDED.uf, latitude = EXCLUDED.latitude,
           longitude = EXCLUDED.longitude, fuso_horario = EXCLUDED.fuso_horario,
           horario_funcionamento = EXCLUDED.horario_funcionamento`,
        [l.id, l.cliente_id, l.nome, l.tipo, l.cidade, l.uf, l.latitude, l.longitude, l.fuso_horario, l.horario_funcionamento],
      );
    }

    for (const a of cadastro.ambientes) {
      await client.query(
        `INSERT INTO ambientes (id, loja_id, nome, conforto_min_c, conforto_max_c, horario_funcionamento)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE SET loja_id = EXCLUDED.loja_id, nome = EXCLUDED.nome,
           conforto_min_c = EXCLUDED.conforto_min_c, conforto_max_c = EXCLUDED.conforto_max_c,
           horario_funcionamento = EXCLUDED.horario_funcionamento`,
        [a.id, a.loja_id, a.nome, a.faixa_conforto_c.min, a.faixa_conforto_c.max, a.horario_funcionamento],
      );

      await client.query(
        `INSERT INTO dispositivos (dev_id, ambiente_id) VALUES ($1, $2)
         ON CONFLICT (dev_id) DO UPDATE SET ambiente_id = EXCLUDED.ambiente_id`,
        [a.dev_id, a.id],
      );
    }

    for (const u of cadastro.usuarios) {
      await client.query(
        `INSERT INTO usuarios (id, nome, email, perfil, cliente_id) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome, email = EXCLUDED.email,
           perfil = EXCLUDED.perfil, cliente_id = EXCLUDED.cliente_id`,
        [u.id, u.nome, u.email, u.perfil, u.cliente_id],
      );

      await client.query('DELETE FROM usuario_lojas WHERE usuario_id = $1', [u.id]);

      for (const lojaId of u.lojas ?? []) {
        await client.query('INSERT INTO usuario_lojas (usuario_id, loja_id) VALUES ($1, $2)', [u.id, lojaId]);
      }
    }

    await client.query('COMMIT');

    console.log(
      `cadastro carregado: ${cadastro.clientes.length} clientes, ${cadastro.lojas.length} lojas, ` +
        `${cadastro.ambientes.length} ambientes, ${cadastro.usuarios.length} usuários`,
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
