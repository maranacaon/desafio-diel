import { AuthApiError, request } from '../auth/auth-api';
import type { Period } from '../stores/stores-api';

export interface EnvironmentDetail {
  ambiente: {
    id: string; nome: string; loja_nome: string; fuso_horario: string; dev_id: string | null;
    conforto_min_c: number; conforto_max_c: number;
  };
  indicadores: {
    status: 'online' | 'offline' | 'sem_dados'; lastPacketAt: string | null;
    comfort: { percentage: number | null; coveragePercentage: number | null; operatingComfortPercentage: number | null };
  };
  periodo: { inicio: string; fim: string; referencia: string; reproducao: string; sequencia: string };
}

export interface SeriesPoint {
  timestamp: string;
  average: number;
  minimum: number;
  maximum: number;
  samples: number;
}

export interface EnvironmentSeries {
  dados: SeriesPoint[];
  temperatura_externa: { timestamp: string; temperature: number }[];
  intervalo_minutos: number;
  periodo: { inicio: string; fim: string; referencia: string; reproducao: string; sequencia: string };
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function date(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function period(value: unknown): boolean {
  return object(value) && date(value.inicio) && date(value.fim) && date(value.referencia) &&
    Date.parse(value.inicio) < Date.parse(value.fim) &&
    typeof value.reproducao === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.reproducao) &&
    typeof value.sequencia === 'string' && /^[1-9]\d*$/.test(value.sequencia);
}

function percent(value: unknown): boolean {
  return value === null || (finite(value) && value >= 0 && value <= 100);
}

function timeZone(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isDetail(value: unknown): value is EnvironmentDetail {
  if (!object(value) || !object(value.ambiente) || !object(value.indicadores) || !object(value.indicadores.comfort)) return false;
  const { ambiente, indicadores } = value;
  const comfort = indicadores.comfort;
  if (!object(comfort)) return false;

  return typeof ambiente.id === 'string' && typeof ambiente.nome === 'string' &&
    typeof ambiente.loja_nome === 'string' && timeZone(ambiente.fuso_horario) &&
    (typeof ambiente.dev_id === 'string' || ambiente.dev_id === null) &&
    finite(ambiente.conforto_min_c) && finite(ambiente.conforto_max_c) &&
    ambiente.conforto_min_c < ambiente.conforto_max_c &&
    (indicadores.status === 'online' || indicadores.status === 'offline' || indicadores.status === 'sem_dados') &&
    (indicadores.lastPacketAt === null || date(indicadores.lastPacketAt)) &&
    percent(comfort.percentage) && percent(comfort.coveragePercentage) &&
    percent(comfort.operatingComfortPercentage) && period(value.periodo);
}

function isSeries(value: unknown): value is EnvironmentSeries {
  if (!object(value) || !Array.isArray(value.dados) || !Array.isArray(value.temperatura_externa) || !finite(value.intervalo_minutos) ||
      value.intervalo_minutos <= 0 || !period(value.periodo)) return false;

  return value.dados.every((point: unknown) => object(point) && date(point.timestamp) &&
    finite(point.average) && finite(point.minimum) && finite(point.maximum) &&
    point.minimum <= point.average && point.average <= point.maximum &&
    finite(point.samples) && Number.isInteger(point.samples) && point.samples > 0) &&
    value.dados.every((point: SeriesPoint, index: number, points: SeriesPoint[]) =>
      index === 0 || Date.parse(points[index - 1].timestamp) < Date.parse(point.timestamp)) &&
    value.temperatura_externa.every((point: unknown) => object(point) && date(point.timestamp) && finite(point.temperature)) &&
    value.temperatura_externa.every((point: { timestamp: string }, index: number, points: { timestamp: string }[]) =>
      index === 0 || Date.parse(points[index - 1].timestamp) < Date.parse(point.timestamp));
}

async function json(path: string, signal: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await request(path, { signal });
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 404) {
      throw new AuthApiError('Ambiente não encontrado ou indisponível para seu perfil.', 404);
    }
    if (error instanceof AuthApiError && error.status === 503) {
      throw new AuthApiError('Dados ou fotografia indisponíveis. Atualize a página ou verifique a ingestão de telemetria.', 503);
    }
    throw error;
  }

  try {
    return await response.json();
  } catch {
    throw new AuthApiError('A API retornou uma resposta inválida.');
  }
}

export async function getEnvironment(id: string, selectedPeriod: Period, signal: AbortSignal) {
  const path = `/ambientes/${encodeURIComponent(id)}`;
  const detail = await json(`${path}?periodo=${selectedPeriod}`, signal);
  if (!isDetail(detail) || detail.ambiente.id !== id) throw new AuthApiError('A API retornou uma resposta inválida.');

  const params = new URLSearchParams({
    inicio: detail.periodo.inicio,
    fim: detail.periodo.fim,
    reproducao: detail.periodo.reproducao,
    sequencia: detail.periodo.sequencia,
  });
  const series = await json(`${path}/serie?${params}`, signal);

  if (!isSeries(series) || series.periodo.inicio !== detail.periodo.inicio || series.periodo.fim !== detail.periodo.fim ||
      series.periodo.referencia !== detail.periodo.referencia || series.periodo.reproducao !== detail.periodo.reproducao ||
      series.periodo.sequencia !== detail.periodo.sequencia) {
    throw new AuthApiError('A API retornou uma série inválida.');
  }

  return { detail, series };
}
