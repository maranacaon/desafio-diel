import { Pool } from 'pg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listReplays(pool: Pool) {
  const result = await pool.query<{
    id: string;
    iniciada_em: Date;
    fonte_id: string | null;
    atual: boolean;
    materializada_ate: string;
  }>(`
    SELECT r.id, r.iniciada_em, r.fonte_id, r.materializada_ate,
      (a.reproducao_id IS NOT NULL) AS atual
    FROM reproducoes r LEFT JOIN reproducao_atual a ON a.reproducao_id = r.id
    ORDER BY r.iniciada_em, r.id
  `);
  return result.rows;
}

export async function removeReplays(pool: Pool, ids: string[], confirm: boolean) {
  if (!ids.length || ids.some((id) => !UUID.test(id)) || new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) {
    throw new Error('Informe IDs de reprodução UUID válidos e sem repetição.');
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const lock = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtext('celsius-telemetry-ingest')) AS locked",
    );
    if (!lock.rows[0].locked) throw new Error('Não é possível limpar reproduções durante uma ingestão.');

    await client.query("SELECT pg_advisory_xact_lock(hashtext('celsius-replay-retention'))");
    const selected = await client.query<{ id: string; fonte_id: string | null; atual: boolean }>(`
      SELECT r.id, r.fonte_id, (a.reproducao_id IS NOT NULL) AS atual
      FROM reproducoes r LEFT JOIN reproducao_atual a ON a.reproducao_id = r.id
      WHERE r.id = ANY($1::uuid[]) ORDER BY r.id
    `, [ids]);

    if (selected.rows.length !== ids.length) throw new Error('Uma ou mais reproduções não existem.');
    if (selected.rows.some((row) => row.atual)) throw new Error('A reprodução atual não pode ser removida.');

    const dependents = await client.query<{ count: string }>(`
      SELECT count(*) FROM reproducoes
      WHERE fonte_id = ANY($1::uuid[]) AND NOT (id = ANY($1::uuid[]))
    `, [ids]);
    if (dependents.rows[0].count !== '0') {
      throw new Error('Uma fonte selecionada ainda é usada por outras reproduções. Preserve-a ou inclua todas as dependentes.');
    }

    const counts = await client.query<{ lotes: string; pacotes: string; leituras: string }>(`
      SELECT
        (SELECT count(*) FROM reproducao_lotes WHERE reproducao_id = ANY($1::uuid[])) AS lotes,
        (SELECT count(*) FROM reproducao_pacotes WHERE reproducao_id = ANY($1::uuid[])) AS pacotes,
        (SELECT count(*) FROM reproducao_leituras WHERE reproducao_id = ANY($1::uuid[])) AS leituras
    `, [ids]);

    if (confirm) {
      await client.query('DELETE FROM reproducao_lotes WHERE reproducao_id = ANY($1::uuid[])', [ids]);
      await client.query('DELETE FROM reproducao_pacotes WHERE reproducao_id = ANY($1::uuid[])', [ids]);
      await client.query('DELETE FROM reproducao_leituras WHERE reproducao_id = ANY($1::uuid[])', [ids]);
      await client.query('DELETE FROM reproducoes WHERE id = ANY($1::uuid[])', [ids]);
    }

    await client.query('COMMIT');
    return { reproducoes: selected.rows, ...counts.rows[0], removido: confirm };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
