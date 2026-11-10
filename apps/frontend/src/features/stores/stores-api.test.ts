import { afterEach, describe, expect, it, vi } from 'vitest';
import { getStores } from './stores-api';
import type { StoreFilters } from './stores-api';

const filters: StoreFilters = {
  busca: 'Recife & centro', status: 'online', periodo: 'semana', ordenar: 'conforto',   ordem: 'desc',
};
const result = {
  dados: [{
    id: 'L1', nome: 'Loja', cidade: 'Recife', uf: 'PE', cliente_nome: 'Cliente', fuso_horario: 'America/Recife',
    status: 'online', conforto: { percentage: 80, coveragePercentage: 50, operatingComfortPercentage: 40 },
    ambientes: [{ environmentId: 'A1', nome: 'Sala', status: 'online',
      thermal: { operating: true, state: 'dentro', lastReadingAt: '2026-01-02T00:00:00Z', lastTemperature: 23 } }],
  }],
  paginacao: { pagina: 2, limite: 20, total: 21, paginas: 2 },
  periodo: { inicio: '2026-01-01T00:00:00Z', fim: '2026-01-02T00:00:00Z', referencia: '2026-01-02T00:00:00Z' },
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

describe('API de lojas', () => {
  it('envia filtros e credenciais e interpreta a resposta', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(result));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(getStores(filters, 2, controller.signal)).resolves.toEqual(result);
    const [url, options] = fetchMock.mock.calls[0];
    const params = new URL(url).searchParams;
    expect(Object.fromEntries(params)).toEqual({
      busca: filters.busca, status: 'online', periodo: 'semana',
      ordenar: 'conforto', ordem: 'desc', pagina: '2', limite: '50',
    });
    expect(options).toMatchObject({ credentials: 'include', signal: controller.signal });
  });

  it('omite busca vazia e preserva erro de sessão expirada', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(result)).mockResolvedValueOnce(json({}, 401));
    vi.stubGlobal('fetch', fetchMock);

    await getStores({ ...filters, busca: '' }, 1);
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.has('busca')).toBe(false);
    await expect(getStores(filters, 1)).rejects.toMatchObject({ status: 401 });
  });

  it('apresenta erro para dados indisponíveis e respostas inválidas', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({ ...result, dados: [{ ...result.dados[0], status: 'desconhecido' }] }))
      .mockResolvedValueOnce(json({ ...result, periodo: { ...result.periodo, referencia: 'inválida' } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getStores(filters, 1)).rejects.toThrow('Verifique a ingestão de telemetria');
    await expect(getStores(filters, 1)).rejects.toThrow('resposta inválida');
    await expect(getStores(filters, 1)).rejects.toThrow('resposta inválida');
  });

  it('rejeita situação térmica inválida', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      ...result, dados: [{ ...result.dados[0], ambientes: [{ ...result.dados[0].ambientes[0],
        thermal: { operating: true, state: 'fora', lastReadingAt: null, lastTemperature: null } }] }],
    })));
    await expect(getStores(filters, 1)).rejects.toThrow('resposta inválida');
  });
});
