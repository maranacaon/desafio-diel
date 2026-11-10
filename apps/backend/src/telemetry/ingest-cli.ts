import { resolve } from 'node:path';
import { createClient } from 'redis';
import { createPool } from '../database/db';
import { createScriptLogger } from '../observability/script-logger';
import { ingest, IngestProgress } from './ingest';

const log = createScriptLogger('celsius-360-ingest');

function integerSetting(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;

  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} deve ser um inteiro entre ${min} e ${max}.`);
  }

  return value;
}

async function main(): Promise<void> {
  const path = process.env.TELEMETRIA_PATH;
  const url = process.env.REDIS_URL;

  if (!path || !url) throw new Error('Configure TELEMETRIA_PATH e REDIS_URL no .env.');

  const options = {
    path: resolve(path),
    batchSize: integerSetting('INGEST_BATCH_SIZE', 500, 1, 5000),
    delayMs: integerSetting('INGEST_DELAY_MS', 0, 0, 60000),
    cachePrefix: process.env.INGEST_CACHE_PREFIX ?? 'celsius:telemetry',
    onProgress: ({ batch, packets, processed, reference }: IngestProgress) =>
      log.info(`Lote ${batch}: ${packets} pacotes (${processed} no total), referência ${reference}`, {
        'event.action': 'ingest-batch', 'celsius.batch': batch, 'celsius.packets': packets,
        'celsius.processed': processed, 'celsius.reference': reference,
      }),
  };

  if (!options.cachePrefix) throw new Error('INGEST_CACHE_PREFIX não pode estar vazio.');

  const pool = createPool();
  const redis = createClient({ url });

  redis.on('error', (error) => log.error('Erro Redis', error));

  try {
    await redis.connect();
    const count = await ingest(pool, redis, options);
    log.info(`Ingestão concluída: ${count} pacotes processados.`, { 'event.action': 'ingest-done', 'celsius.processed': count });
  } finally {
    if (redis.isOpen) await redis.quit();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  log.error('Falha na ingestão', error);
  process.exitCode = 1;
});
