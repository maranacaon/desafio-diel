import { useCallback, useEffect, useState } from 'react';
import { useRefreshableRequest } from '../../hooks/use-refreshable-request';
import { getStores } from './stores-api';
import type { StoreFilters } from './stores-api';

const initialFilters: StoreFilters = {
  busca: '', status: 'todos', periodo: 'dia', ordenar: 'nome', ordem: 'asc', pagina: 1,
};

export function useStores(onSessionExpired: () => void, revision: number) {
  const [filters, setFilters] = useState(initialFilters);
  const [search, setSearch] = useState('');
  const load = useCallback((signal: AbortSignal) => getStores(filters, signal), [filters]);
  const { state, retry } = useRefreshableRequest(load, revision, onSessionExpired, 'Não foi possível carregar as lojas.');

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) => current.busca === search.trim()
        ? current : { ...current, busca: search.trim(), pagina: 1 });
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (state.status === 'ready' && state.data.paginacao.paginas > 0 && filters.pagina > state.data.paginacao.paginas) {
      setFilters((current) => ({ ...current, pagina: state.data.paginacao.paginas }));
    }
  }, [state, filters.pagina]);

  function updateFilters(update: Partial<Omit<StoreFilters, 'busca' | 'pagina'>>) {
    setFilters((current) => ({ ...current, ...update, pagina: 1 }));
  }

  function setPage(pagina: number) {
    setFilters((current) => ({ ...current, pagina }));
  }

  return { filters, search, setSearch, state, updateFilters, setPage, retry };
}
