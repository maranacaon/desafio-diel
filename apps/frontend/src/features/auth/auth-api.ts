export interface AuthUser {
  id: string;
  nome: string;
  perfil: 'admin_diel' | 'gestor_cliente' | 'gerente_loja';
  cliente_id: string | null;
}

export class AuthApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'AuthApiError';
  }
}

export const apiBase = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== 'object' || value === null) return false;

  const user = value as Record<string, unknown>;

  return typeof user.id === 'string' && typeof user.nome === 'string' &&
    (user.perfil === 'admin_diel' || user.perfil === 'gestor_cliente' || user.perfil === 'gerente_loja') &&
    (typeof user.cliente_id === 'string' || user.cliente_id === null);
}

export async function request(path: string, options: RequestInit = {}): Promise<Response> {
  let response: Response;

  try {
    response = await fetch(`${apiBase}${path}`, { ...options, credentials: 'include', cache: 'no-store' });
  } catch (error) {
    if (options.signal?.aborted) throw error;

    throw new AuthApiError('Não foi possível conectar à API. Verifique se o backend está em execução.');
  }

  if (!response.ok) {
    throw new AuthApiError('Não foi possível concluir a solicitação. Tente novamente.', response.status);
  }

  return response;
}

async function userFromResponse(response: Response): Promise<AuthUser> {
  let body: unknown;

  try {
    body = await response.json();
  } catch {
    throw new AuthApiError('A API retornou uma resposta inválida.');
  }

  if (typeof body !== 'object' || body === null || !('usuario' in body) || !isAuthUser(body.usuario)) {
    throw new AuthApiError('A API retornou uma resposta inválida.');
  }

  return body.usuario;
}

export async function getSession(signal?: AbortSignal): Promise<AuthUser | null> {
  try {
    return await userFromResponse(await request('/auth/sessao', { signal }));
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 401) return null;

    throw error;
  }
}

export async function login(email: string, senha: string): Promise<AuthUser> {
  try {
    await userFromResponse(await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, senha }),
    }));

    const user = await getSession();

    if (!user) {
      throw new AuthApiError('A sessão não foi salva. Confira se frontend e API usam o mesmo hostname e se os cookies estão habilitados.');
    }

    return user;
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 401) {
      throw new AuthApiError('E-mail ou senha inválidos.', 401);
    }

    throw error;
  }
}

export async function logout(): Promise<void> {
  await request('/auth/logout', { method: 'POST' });
}