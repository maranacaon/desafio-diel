import { request, AuthApiError } from '../auth/auth-api';

export type StoreStatus = 'online' | 'offline' | 'sem_dados' | 'parcial';
export type Period = 'dia' | 'semana' | '30dias';
export type Sort = 'nome' | 'cidade' | 'conforto';

export interface Store {
  id: string;
  nome: string;
  cidade: string;
  uf: string;
  cliente_nome: string;
  fuso_horario: string;
  status: StoreStatus;
  conforto: { percentage: number | null; coveragePercentage: number | null; operatingComfortPercentage: number | null };
  ambientes: {
    environmentId: string; nome: string; status: 'online' | 'offline' | 'sem_dados';
    thermal: {
      operating: boolean;
      state: 'dentro' | 'fora' | 'desconhecido';
      lastReadingAt: string | null;
      lastTemperature: number | null;
    };
  }[];
}

export interface StoresResponse {
  dados: Store[];
  paginacao: { pagina: number; limite: number; total: number; paginas: number };
  periodo: { inicio: string; fim: string; referencia: string };
}

export interface StoreFilters {
  busca: string;
  status: StoreStatus | 'todos';
  periodo: Period;
  ordenar: Sort;
  ordem: 'asc' | 'desc';
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function percentage(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100);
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

function isThermal(value: unknown): boolean {
  if (!record(value)) return false;
  const { operating, state, lastReadingAt, lastTemperature } = value;
  return typeof operating === 'boolean' &&
    (state === 'dentro' || state === 'fora' || state === 'desconhecido') &&
    ((lastReadingAt === null && lastTemperature === null && state === 'desconhecido') ||
      (typeof lastReadingAt === 'string' && Number.isFinite(Date.parse(lastReadingAt)) &&
        typeof lastTemperature === 'number' && Number.isFinite(lastTemperature)));
}

function isStore(value: unknown): value is Store {
  if (!record(value) || !record(value.conforto) || !Array.isArray(value.ambientes)) return false;

  return typeof value.id === 'string' && typeof value.nome === 'string' &&
    typeof value.cidade === 'string' && typeof value.uf === 'string' &&
    typeof value.cliente_nome === 'string' && timeZone(value.fuso_horario) &&
    (value.status === 'online' || value.status === 'offline' || value.status === 'sem_dados' || value.status === 'parcial') &&
    percentage(value.conforto.percentage) && percentage(value.conforto.coveragePercentage) &&
    percentage(value.conforto.operatingComfortPercentage) &&
    value.ambientes.every((item: unknown) => record(item) && typeof item.environmentId === 'string' && typeof item.nome === 'string' &&
      (item.status === 'online' || item.status === 'offline' || item.status === 'sem_dados') && isThermal(item.thermal));
}

function isResponse(value: unknown): value is StoresResponse {
  if (!record(value) || !Array.isArray(value.dados) || !record(value.paginacao) || !record(value.periodo)) return false;

  const { pagina, limite, total, paginas } = value.paginacao;
  const { inicio, fim, referencia } = value.periodo;

  return value.dados.every(isStore) &&
    typeof pagina === 'number' && Number.isInteger(pagina) && pagina >= 1 &&
    typeof limite === 'number' && Number.isInteger(limite) && limite >= 1 &&
    typeof total === 'number' && Number.isInteger(total) && total >= 0 &&
    typeof paginas === 'number' && Number.isInteger(paginas) && paginas >= 0 &&
    [inicio, fim, referencia].every((date) => typeof date === 'string' && Number.isFinite(Date.parse(date)));
}

export interface StoresSummary {
  lojas: { total: number; online: number; offline: number; parcial: number; sem_dados: number };
  ambientes: { total: number };
  conforto: { percentage: number | null; coveragePercentage: number | null };
  periodo: { inicio: string; fim: string; referencia: string };
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isSummary(value: unknown): value is StoresSummary {
  if (!record(value) || !record(value.lojas) || !record(value.ambientes) || !record(value.conforto) || !record(value.periodo)) {
    return false;
  }

  const { total, online, offline, parcial, sem_dados: semDados } = value.lojas;
  const { inicio, fim, referencia } = value.periodo;

  return [total, online, offline, parcial, semDados, value.ambientes.total].every(count) &&
    percentage(value.conforto.percentage) && percentage(value.conforto.coveragePercentage) &&
    [inicio, fim, referencia].every((date) => typeof date === 'string' && Number.isFinite(Date.parse(date)));
}

export async function getStoresSummary(
  filters: Pick<StoreFilters, 'busca' | 'periodo'>, signal?: AbortSignal,
): Promise<StoresSummary> {
  const params = new URLSearchParams({ periodo: filters.periodo });
  if (filters.busca) params.set('busca', filters.busca);

  const response = await request(`/lojas/resumo?${params}`, { signal });
  let body: unknown;

  try {
    body = await response.json();
  } catch {
    throw new AuthApiError('A API retornou uma resposta inválida.');
  }

  if (!isSummary(body)) throw new AuthApiError('A API retornou uma resposta inválida.');

  return body;
}

export const STORES_PAGE_SIZE = 50;

export async function getStores(filters: StoreFilters, pagina: number, signal?: AbortSignal): Promise<StoresResponse> {
  const params = new URLSearchParams({
    status: filters.status,
    periodo: filters.periodo,
    ordenar: filters.ordenar,
    ordem: filters.ordem,
    pagina: String(pagina),
    limite: String(STORES_PAGE_SIZE),
  });

  if (filters.busca) params.set('busca', filters.busca);

  let response: Response;

  try {
    response = await request(`/lojas?${params}`, { signal });
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 503) {
      throw new AuthApiError('Dados indisponíveis. Verifique a ingestão de telemetria e tente novamente.', 503);
    }

    throw error;
  }

  let body: unknown;

  try {
    body = await response.json();
  } catch {
    throw new AuthApiError('A API retornou uma resposta inválida.');
  }

  if (!isResponse(body)) throw new AuthApiError('A API retornou uma resposta inválida.');

  return body;
}
