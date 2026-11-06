import { Pool } from 'pg';

export function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error('DATABASE_URL não definida. Copie .env.example para .env.');
  }

  return new Pool({ connectionString });
}
