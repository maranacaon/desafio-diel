import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError, getSession, login, logout } from './auth-api';

const user = { id: 'U1', nome: 'Pessoa Teste', perfil: 'admin_diel', cliente_id: null };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('API de autenticação', () => {
  it('verifica sessão e trata ausência ou expiração como não autenticado', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ usuario: user })).mockResolvedValueOnce(json({}, 401));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getSession()).resolves.toEqual(user);
    await expect(getSession()).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/auth/sessao', expect.objectContaining({ credentials: 'include' }));
  });

  it('envia credenciais e confirma que o cookie de sessão foi aceito', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ usuario: user }, 201)).mockResolvedValueOnce(json({ usuario: user }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(login('teste@example.test', 'senha-teste')).resolves.toEqual(user);
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'http://localhost:3000/auth/login', expect.objectContaining({
      method: 'POST', credentials: 'include', body: JSON.stringify({ email: 'teste@example.test', senha: 'senha-teste' }),
    }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('informa credenciais inválidas ou cookie recusado', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({ usuario: user }, 201)).mockResolvedValueOnce(json({}, 401));
    vi.stubGlobal('fetch', fetchMock);

    await expect(login('teste@example.test', 'errada')).rejects.toThrow('E-mail ou senha inválidos.');
    await expect(login('teste@example.test', 'senha')).rejects.toThrow('A sessão não foi salva.');
  });

  it('reporta falhas de conexão, servidor e respostas inválidas', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('network'))
      .mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json({ usuario: {} }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getSession()).rejects.toThrow('Não foi possível conectar à API');
    await expect(getSession()).rejects.toMatchObject({ status: 500 });
    await expect(getSession()).rejects.toThrow('resposta inválida');
  });

  it('envia logout com cookie e não oculta erro do servidor', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ mensagem: 'Sessão encerrada.' }))
      .mockResolvedValueOnce(json({}, 503));
    vi.stubGlobal('fetch', fetchMock);

    await expect(logout()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/auth/logout', expect.objectContaining({
      method: 'POST', credentials: 'include',
    }));
    await expect(logout()).rejects.toBeInstanceOf(AuthApiError);
  });
});
