import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE } from '../api/tokens';
import { verifyPassword } from './password';

export interface AuthUser {
  id: string;
  nome: string;
  perfil: 'admin_diel' | 'gestor_cliente' | 'gerente_loja';
  cliente_id: string | null;
}

const cookieName = 'celsius_session';
const sessionSeconds = 8 * 60 * 60;
const dummyHash = `scrypt:${'0'.repeat(32)}:${'0'.repeat(128)}`;

function digest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionToken(cookieHeader: string | undefined): string | null {
  const cookies = (cookieHeader ?? '').split(';').map((part) => part.trim());
  const values = cookies.filter((part) => part.startsWith(`${cookieName}=`));
  if (values.length !== 1) return null;
  const value = values[0].slice(cookieName.length + 1);
  return /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export function cookie(token: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

@Injectable()
export class AuthService {
  constructor(@Inject(DATABASE) private readonly pool: Pool) {}

  async login(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query<AuthUser & { senha_hash: string | null }>(
        'SELECT id, nome, perfil, cliente_id, senha_hash FROM usuarios WHERE lower(email) = lower($1) FOR SHARE',
        [email],
      );
      const row = result.rows[0];
      const valid = await verifyPassword(password, row?.senha_hash ?? dummyHash);
      if (!row || !row.senha_hash || !valid) throw new UnauthorizedException('E-mail ou senha inválidos.');

      const token = randomBytes(32).toString('hex');
      await client.query(
        `INSERT INTO sessoes (token_hash, usuario_id, expira_em)
         VALUES ($1, $2, now() + $3 * interval '1 second')`,
        [digest(token), row.id, sessionSeconds],
      );
      await client.query('COMMIT');

      return { token, user: { id: row.id, nome: row.nome, perfil: row.perfil, cliente_id: row.cliente_id } };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async authenticate(token: string | null): Promise<AuthUser> {
    if (!token) throw new UnauthorizedException('Sessão ausente ou expirada.');
    const result = await this.pool.query<AuthUser>(
      `SELECT u.id, u.nome, u.perfil, u.cliente_id
       FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
       WHERE s.token_hash = $1 AND s.expira_em > now() AND u.senha_hash IS NOT NULL`,
      [digest(token)],
    );
    if (!result.rows[0]) throw new UnauthorizedException('Sessão ausente ou expirada.');
    return result.rows[0];
  }

  async logout(token: string | null): Promise<void> {
    if (token) await this.pool.query('DELETE FROM sessoes WHERE token_hash = $1', [digest(token)]);
  }
}

export { sessionSeconds };
