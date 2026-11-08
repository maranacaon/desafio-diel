import { useCallback, useState } from 'react';
import { useRefreshableRequest } from '../../hooks/use-refreshable-request';
import type { Period } from '../stores/stores-api';
import { getEnvironment } from './environment-api';

export function useEnvironment(id: string, onSessionExpired: () => void, revision: number) {
  const [period, setPeriod] = useState<Period>('dia');
  const load = useCallback((signal: AbortSignal) => getEnvironment(id, period, signal), [id, period]);
  const { state, retry } = useRefreshableRequest(load, revision, onSessionExpired, 'Não foi possível carregar o ambiente.');
  return { period, setPeriod, state, retry };
}
