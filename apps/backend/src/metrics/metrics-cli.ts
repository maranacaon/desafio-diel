import { createPool } from '../database/db';
import { aggregateSeries, environmentMetrics, storeMetrics } from './metrics';

async function main(): Promise<void> {
  const [kind, id, startText, endText, nowText] = process.argv.slice(2);

  if ((kind !== 'ambiente' && kind !== 'loja') || !id || !startText || !endText || !nowText ||
      process.argv.length !== 7) {
    throw new Error('Uso: npm run metrics -- <ambiente|loja> <id> <início ISO> <fim ISO> <referência ISO>');
  }

  for (const value of [startText, endText, nowText]) {
    if (!/(Z|[+-]\d{2}:\d{2})$/i.test(value)) {
      throw new Error('Informe datas ISO com fuso explícito, por exemplo 2026-02-11T03:00:00Z.');
    }
  }

  const start = new Date(startText);
  const end = new Date(endText);
  const now = new Date(nowText);
  const pool = createPool();

  try {
    if (kind === 'ambiente') {
      const metrics = await environmentMetrics(pool, id, start, end, now);
      const series = await aggregateSeries(pool, id, start, end, now);
      console.log(JSON.stringify({ metrics, series }, null, 2));
    } else {
      const metrics = await storeMetrics(pool, id, start, end, now);
      console.log(JSON.stringify(metrics, null, 2));
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('Falha ao calcular métricas:', error);
  process.exitCode = 1;
});
