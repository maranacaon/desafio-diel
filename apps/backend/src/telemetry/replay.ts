import { Pool, PoolClient } from 'pg';

export interface ReplaySnapshot {
  id: string;
  sourceId: string;
  sequence: string;
  now: Date;
}

export async function replaySnapshot(
  pool: Pool | PoolClient, requested?: { id: string; sequence: string },
): Promise<ReplaySnapshot | null> {
  const result = requested
    ? await pool.query<{ id: string; sourceId: string; sequence: string; now: Date }>(`
        SELECT l.reproducao_id AS id, COALESCE(r.fonte_id, r.id) AS "sourceId",
          l.sequencia AS sequence, l.referencia AS now
        FROM reproducao_lotes l JOIN reproducoes r ON r.id = l.reproducao_id
        WHERE l.reproducao_id = $1 AND l.sequencia = $2
      `, [requested.id, requested.sequence])
    : await pool.query<{ id: string; sourceId: string; sequence: string; now: Date }>(`
        SELECT l.reproducao_id AS id, COALESCE(r.fonte_id, r.id) AS "sourceId",
          l.sequencia AS sequence, l.referencia AS now
        FROM reproducao_atual a
        JOIN reproducoes r ON r.id = a.reproducao_id
        JOIN LATERAL (
          SELECT reproducao_id, sequencia, referencia FROM reproducao_lotes
          WHERE reproducao_id = a.reproducao_id ORDER BY sequencia DESC LIMIT 1
        ) l ON true
      `);

  return result.rows[0] ?? null;
}
