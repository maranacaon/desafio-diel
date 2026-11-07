import { useEffect, useState } from 'react';
import { AuthApiError } from '../auth/auth-api';
import type { Period } from '../stores/stores-api';
import { getEnvironment } from './environment-api';

type EnvironmentData = Awaited<ReturnType<typeof getEnvironment>>;
type EnvironmentState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: EnvironmentData };

export function useEnvironment(id: string, onSessionExpired: () => void) {
  const [period, setPeriod] = useState<Period>('dia');
  const [state, setState] = useState<EnvironmentState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });

    getEnvironment(id, period, controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ status: 'ready', data });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof AuthApiError && error.status === 401) {
        onSessionExpired();
      } else {
        setState({ status: 'error', message: error instanceof AuthApiError ? error.message : 'Não foi possível carregar o ambiente.' });
      }
    });

    return () => controller.abort();
  }, [id, period, attempt, onSessionExpired]);

  return { period, setPeriod, state, retry: () => setAttempt((value) => value + 1) };
}
