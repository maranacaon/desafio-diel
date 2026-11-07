import { useEffect, useState } from 'react';
import { AuthApiError } from '../auth/auth-api';
import { getStores } from './stores-api';
import type { StoreFilters, StoresResponse } from './stores-api';

type StoreState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: StoresResponse };

const initialFilters: StoreFilters = {
  busca: '', status: 'todos', periodo: 'dia', ordenar: 'nome', ordem: 'asc', pagina: 1,
};

export function useStores(onSessionExpired: () => void) {
  const [filters, setFilters] = useState(initialFilters);
  const [search, setSearch] = useState('');
  const [state, setState] = useState<StoreState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) => current.busca === search.trim()
        ? current : { ...current, busca: search.trim(), pagina: 1 });
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });

    getStores(filters, controller.signal).then((data) => {
      if (controller.signal.aborted) return;

      if (data.paginacao.paginas > 0 && filters.pagina > data.paginacao.paginas) {
        setFilters((current) => ({ ...current, pagina: data.paginacao.paginas }));
      } else {
        setState({ status: 'ready', data });
      }
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;

      if (error instanceof AuthApiError && error.status === 401) {
        onSessionExpired();
      } else {
        setState({
          status: 'error',
          message: error instanceof AuthApiError ? error.message : 'Não foi possível carregar as lojas.',
        });
      }
    });

    return () => controller.abort();
  }, [filters, attempt, onSessionExpired]);

  function updateFilters(update: Partial<Omit<StoreFilters, 'busca' | 'pagina'>>) {
    setFilters((current) => ({ ...current, ...update, pagina: 1 }));
  }

  function setPage(pagina: number) {
    setFilters((current) => ({ ...current, pagina }));
  }

  return { filters, search, setSearch, state, updateFilters, setPage, retry: () => setAttempt((value) => value + 1) };
}
