import { createPool } from '../database/db';
import { changePassword } from './change-password';
import { readPassword } from './read-password';

async function main(): Promise<void> {
  const [id] = process.argv.slice(2);
  if (!id || process.argv.length !== 3) throw new Error('Uso: npm run auth:senha -- <id-do-usuario>');

  const password = await readPassword('Nova senha (mínimo 12 caracteres, entrada oculta): ');
  const confirmation = await readPassword('Confirme a senha (entrada oculta): ');
  if (password.length < 12 || password.length > 256 || password !== confirmation) {
    throw new Error('Senhas diferentes ou fora do limite de 12 a 256 caracteres.');
  }

  const pool = createPool();
  try {
    await changePassword(pool, id, password);
    console.log('Senha atualizada; sessões anteriores foram encerradas.');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('Falha ao definir senha:', error);
  process.exitCode = 1;
});
