import { createPool } from '../database/db';
import { listReplays, removeReplays } from './retention';

async function main(): Promise<void> {
  const [action, ...args] = process.argv.slice(2);
  const pool = createPool();

  try {
    if (action === 'listar' && args.length === 0) {
      console.log(JSON.stringify(await listReplays(pool), null, 2));
    } else if (action === 'verificar' && args.length > 0) {
      console.log(JSON.stringify(await removeReplays(pool, args, false), null, 2));
    } else if (action === 'remover' && args[0] === '--confirmar' && args.length > 1) {
      console.log(JSON.stringify(await removeReplays(pool, args.slice(1), true), null, 2));
    } else {
      throw new Error('Uso: npm run telemetry:retention -- listar | verificar <ID...> | remover --confirmar <ID...>');
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('Falha na retenção:', error);
  process.exitCode = 1;
});
