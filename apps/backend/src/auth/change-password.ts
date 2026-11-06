import { Pool } from 'pg';
import { hashPassword } from './password';

export async function changePassword(pool: Pool, id: string, password: string): Promise<void> {
  const hash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query('UPDATE usuarios SET senha_hash = $1 WHERE id = $2', [hash, id]);
    if (!result.rowCount) throw new Error('Usuário não encontrado.');
    await client.query('DELETE FROM sessoes WHERE usuario_id = $1', [id]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
