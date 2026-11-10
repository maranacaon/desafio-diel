import { createPool } from '../database/db';
import { createScriptLogger } from '../observability/script-logger';
import { ingestWeather } from './weather';

const log = createScriptLogger('celsius-360-weather');

async function main(): Promise<void> {
  const pool = createPool();

  try {
    const count = await ingestWeather(pool);
    log.info(`Temperaturas externas carregadas: ${count} observações horárias.`, {
      'event.action': 'weather-done', 'celsius.observations': count,
    });
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  log.error('Falha ao carregar temperatura externa', error);
  process.exitCode = 1;
});
