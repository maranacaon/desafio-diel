import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPool } from './db';

const MIGRATIONS_DIR = join(__dirname, '..', '..', 'src', 'database', 'migrations');

async function migrate(): Promise<void> {
  const pool = createPool();
  const client = await pool.connect();

  try {
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name TEXT PRIMARY KEY,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    );

    const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.name));

    const files = readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;

      await client.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      console.log(`migration aplicada: ${file}`);
    }

    console.log('banco atualizado');
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
