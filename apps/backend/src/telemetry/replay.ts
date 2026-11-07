import { Pool } from 'pg';

export interface ReplaySnapshot {
  id: string;
  sequence: string;
  now: Date;
}

export async function replaySnapshot(
  pool: Pool, requested?: { id: string; sequence: string },
): Promise<ReplaySnapshot | null> {
  const result = requested
    ? await pool.query<{ id: string; sequence: string; now: Date }>(`
        SELECT reproducao_id AS id, sequencia AS sequence, referencia AS now
        FROM reproducao_lotes WHERE reproducao_id = $1 AND sequencia = $2
      `, [requested.id, requested.sequence])
    : await pool.query<{ id: string; sequence: string; now: Date }>(`
        SELECT l.reproducao_id AS id, l.sequencia AS sequence, l.referencia AS now
        FROM reproducao_atual a
        JOIN LATERAL (
          SELECT reproducao_id, sequencia, referencia FROM reproducao_lotes
          WHERE reproducao_id = a.reproducao_id ORDER BY sequencia DESC LIMIT 1
        ) l ON true
      `);

  return result.rows[0] ?? null;
}
