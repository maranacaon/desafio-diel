import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthApiError } from '../auth/auth-api';
import { getStores } from './stores-api';
import type { Store, StoreFilters, StoresResponse } from './stores-api';

const initialFilters: StoreFilters = {
  busca: '', status: 'todos', periodo: 'dia', ordenar: 'nome', ordem: 'asc',
};
const LOAD_ERROR = 'Não foi possível carregar as lojas.';

export interface StoresList {
  stores: Store[];
  total: number;
  periodo: StoresResponse['periodo'];
  hasMore: boolean;
  loadingMore: boolean;
  moreError: string | null;
}

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: StoresList };

function merge(current: Store[], incoming: Store[]): Store[] {
  const known = new Set(current.map((store) => store.id));
  return [...current, ...incoming.filter((store) => !known.has(store.id))];
}

export function useStores(onSessionExpired: () => void, revision: number) {
  const [filters, setFilters] = useState(initialFilters);
  const [search, setSearch] = useState('');
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const loadedPages = useRef(0);
  const fetching = useRef(false);
  const lastRevision = useRef(revision);
  const latest = useRef({ filters, state, onSessionExpired });
  latest.current = { filters, state, onSessionExpired };

  const failure = useCallback((error: unknown): string | null => {
    if (error instanceof AuthApiError && error.status === 401) {
      latest.current.onSessionExpired();
      return null;
    }
    return error instanceof AuthApiError ? error.message : LOAD_ERROR;
  }, []);

  useEffect(() => {
    const current = new AbortController();
    controller.current = current;
    loadedPages.current = 0;
    fetching.current = false;
    setState({ status: 'loading' });

    getStores(filters, 1, current.signal).then((response) => {
      if (current.signal.aborted) return;
      loadedPages.current = 1;
      setState({
        status: 'ready',
        data: {
          stores: response.dados, total: response.paginacao.total, periodo: response.periodo,
          hasMore: response.paginacao.paginas > 1, loadingMore: false, moreError: null,
        },
      });
    }).catch((error: unknown) => {
      if (current.signal.aborted) return;
      const message = failure(error);
      if (message) setState({ status: 'error', message });
    });

    return () => current.abort();
  }, [filters, attempt, failure]);

  // Uma atualização ao vivo recarrega as páginas já carregadas sem esconder a lista.
  useEffect(() => {
    if (revision === lastRevision.current) return;
    lastRevision.current = revision;
    if (latest.current.state.status !== 'ready') return;

    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    fetching.current = false;
    const pages = Math.max(loadedPages.current, 1);

    void (async () => {
      try {
        let stores: Store[] = [];
        let last: StoresResponse | null = null;
        for (let page = 1; page <= pages; page += 1) {
          last = await getStores(latest.current.filters, page, current.signal);
          stores = merge(stores, last.dados);
        }
        if (current.signal.aborted || !last) return;
        setState({
          status: 'ready',
          data: {
            stores, total: last.paginacao.total, periodo: last.periodo,
            hasMore: pages < last.paginacao.paginas, loadingMore: false, moreError: null,
          },
        });
      } catch (error) {
        if (!current.signal.aborted) failure(error);
      }
    })();
  }, [revision, failure]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((previous) => previous.busca === search.trim() ? previous : { ...previous, busca: search.trim() });
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const loadMore = useCallback(() => {
    const { state: snapshot, filters: currentFilters } = latest.current;
    const current = controller.current;
    if (!current || fetching.current || snapshot.status !== 'ready' || !snapshot.data.hasMore) return;

    fetching.current = true;
    setState({ status: 'ready', data: { ...snapshot.data, loadingMore: true, moreError: null } });

    getStores(currentFilters, loadedPages.current + 1, current.signal).then((response) => {
      if (current.signal.aborted) return;
      loadedPages.current = response.paginacao.pagina;
      setState((previous) => previous.status !== 'ready' ? previous : {
        status: 'ready',
        data: {
          ...previous.data,
          stores: merge(previous.data.stores, response.dados),
          total: response.paginacao.total,
          hasMore: response.paginacao.pagina < response.paginacao.paginas,
          loadingMore: false,
        },
      });
    }).catch((error: unknown) => {
      if (current.signal.aborted) return;
      const message = failure(error);
      if (message) {
        setState((previous) => previous.status !== 'ready' ? previous
          : { status: 'ready', data: { ...previous.data, loadingMore: false, moreError: message } });
      }
    }).finally(() => {
      if (!current.signal.aborted) fetching.current = false;
    });
  }, [failure]);

  function updateFilters(update: Partial<Omit<StoreFilters, 'busca'>>) {
    setFilters((previous) => ({ ...previous, ...update }));
  }

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { filters, search, setSearch, state, updateFilters, loadMore, retry };
}
