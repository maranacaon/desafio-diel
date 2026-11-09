import { createPool } from '../database/db';
import { ingestWeather } from './weather';

async function main(): Promise<void> {
  const pool = createPool();

  try {
    const count = await ingestWeather(pool);
    console.log(`Temperaturas externas carregadas: ${count} observações horárias.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('Falha ao carregar temperatura externa:', error);
  process.exitCode = 1;
});
