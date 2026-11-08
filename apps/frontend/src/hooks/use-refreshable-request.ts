import { useEffect, useRef, useState } from 'react';
import { AuthApiError } from '../features/auth/auth-api';

type RequestState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T };

export function useRefreshableRequest<T>(
  load: (signal: AbortSignal) => Promise<T>,
  revision: number,
  onSessionExpired: () => void,
  fallback: string,
) {
  const [state, setState] = useState<RequestState<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const refresh = useRef<() => void>(() => {});
  const lastRevision = useRef(revision);

  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    let pending = false;
    setState({ status: 'loading' });

    async function run() {
      if (running) {
        pending = true;
        return;
      }
      running = true;
      do {
        pending = false;
        try {
          const data = await load(controller.signal);
          if (!controller.signal.aborted) setState({ status: 'ready', data });
        } catch (error) {
          if (controller.signal.aborted) break;
          if (error instanceof AuthApiError && error.status === 401) {
            onSessionExpired();
            break;
          }
          setState({ status: 'error', message: error instanceof AuthApiError ? error.message : fallback });
        }
      } while (pending && !controller.signal.aborted);
      running = false;
    }

    refresh.current = () => { void run(); };
    void run();

    return () => {
      controller.abort();
      refresh.current = () => {};
    };
  }, [load, attempt, onSessionExpired, fallback]);

  useEffect(() => {
    if (revision !== lastRevision.current) {
      lastRevision.current = revision;
      refresh.current();
    }
  }, [revision]);

  return { state, retry: () => setAttempt((value) => value + 1) };
}
