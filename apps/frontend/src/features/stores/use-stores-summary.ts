import { useCallback } from 'react';
import { useRefreshableRequest } from '../../hooks/use-refreshable-request';
import { getStoresSummary } from './stores-api';
import type { StoreFilters } from './stores-api';

export function useStoresSummary(
  filters: Pick<StoreFilters, 'busca' | 'periodo'>, onSessionExpired: () => void, revision: number,
) {
  const { busca, periodo } = filters;
  const load = useCallback((signal: AbortSignal) => getStoresSummary({ busca, periodo }, signal), [busca, periodo]);

  return useRefreshableRequest(load, revision, onSessionExpired, 'Não foi possível carregar o resumo da rede.').state;
}
