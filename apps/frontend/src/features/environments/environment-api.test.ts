import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEnvironment } from './environment-api';

const period = {
  inicio: '2026-01-01T00:00:00.000Z',
  fim: '2026-01-02T00:00:00.000Z',
  referencia: '2026-01-02T00:00:00.000Z',
  reproducao: '00000000-0000-4000-8000-000000000001',
  sequencia: '5',
};
const detail = {
  ambiente: { id: 'A1', nome: 'Sala', loja_nome: 'Loja', fuso_horario: 'America/Recife', dev_id: 'D1', conforto_min_c: 21, conforto_max_c: 25 },
  indicadores: { status: 'online', lastPacketAt: null, comfort: { percentage: 80, coveragePercentage: 50, operatingComfortPercentage: 40 } },
  periodo: period,
};
const series = {
  dados: [{ timestamp: '2026-01-01T01:00:00.000Z', average: 23, minimum: 22, maximum: 24, samples: 2 }],
  temperatura_externa: [{ timestamp: '2026-01-01T01:00:00.000Z', temperature: 29 }],
  intervalo_minutos: 5, periodo: period,
};
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

describe('API de ambientes', () => {
  it('usa o mesmo intervalo do detalhe para consultar a série', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response(series));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(getEnvironment('A1', 'dia', controller.signal)).resolves.toEqual({ detail, series });
    expect(fetchMock.mock.calls[0][0]).toContain('/ambientes/A1?periodo=dia');
    const url = new URL(fetchMock.mock.calls[1][0]);
    expect(url.searchParams.get('inicio')).toBe(period.inicio);
    expect(url.searchParams.get('fim')).toBe(period.fim);
    expect(url.searchParams.get('reproducao')).toBe(period.reproducao);
    expect(url.searchParams.get('sequencia')).toBe(period.sequencia);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ credentials: 'include', signal: controller.signal });
  });

  it('permite série vazia e informa erros de sessão e ambiente indisponível', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({ ...series, dados: [] }))
      .mockResolvedValueOnce(response({}, 401)).mockResolvedValueOnce(response({}, 404));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;

    await expect(getEnvironment('A1', 'dia', signal)).resolves.toMatchObject({ series: { dados: [] } });
    await expect(getEnvironment('A1', 'dia', signal)).rejects.toMatchObject({ status: 401 });
    await expect(getEnvironment('A1', 'dia', signal)).rejects.toThrow('Ambiente não encontrado');
  });

  it('orienta atualizar quando a fotografia da série estiver indisponível', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({}, 503));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getEnvironment('A1', 'dia', new AbortController().signal))
      .rejects.toThrow('fotografia indisponíveis');
  });

  it('rejeita respostas inválidas e intervalos divergentes', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ ...detail, ambiente: { ...detail.ambiente, fuso_horario: 'inválido' } }))
      .mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({ ...series, periodo: { ...period, fim: '2026-01-03T00:00:00.000Z' } }))
      .mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({ ...series, dados: [{ ...series.dados[0], average: 99 }] }))
      .mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({ ...series, periodo: { ...period, sequencia: '6' } }));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;

    await expect(getEnvironment('A1', 'dia', signal)).rejects.toThrow('resposta inválida');
    await expect(getEnvironment('A1', 'dia', signal)).rejects.toThrow('série inválida');
    await expect(getEnvironment('A1', 'dia', signal)).rejects.toThrow('série inválida');
    await expect(getEnvironment('A1', 'dia', signal)).rejects.toThrow('série inválida');
  });

  it('rejeita temperatura externa fora de ordem ou não numérica', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({
        ...series,
        temperatura_externa: [
          { timestamp: '2026-01-01T02:00:00Z', temperature: 29 },
          { timestamp: '2026-01-01T01:00:00Z', temperature: 28 },
        ],
      }))
      .mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({
        ...series, temperatura_externa: [{ timestamp: '2026-01-01T01:00:00Z', temperature: '29' }],
      }));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;

    await expect(getEnvironment('A1', 'dia', signal)).rejects.toThrow('série inválida');
    await expect(getEnvironment('A1', 'dia', signal)).rejects.toThrow('série inválida');
  });
});
