import { Pool, PoolClient } from 'pg';

export async function withReplayRead<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let locked = false;

  try {
    await client.query("SELECT pg_advisory_lock_shared(hashtext('celsius-replay-retention'))");
    locked = true;
    return await action(client);
  } finally {
    try {
      if (locked) await client.query("SELECT pg_advisory_unlock_shared(hashtext('celsius-replay-retention'))");
    } finally {
      client.release();
    }
  }
}
