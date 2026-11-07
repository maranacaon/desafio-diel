import { useCallback, useEffect, useState } from 'react';
import * as authApi from './auth-api';
import type { AuthUser } from './auth-api';

type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; user: AuthUser }
  | { status: 'error'; message: string };

function errorMessage(error: unknown): string {
  return error instanceof authApi.AuthApiError
    ? error.message
    : 'Ocorreu um erro inesperado. Tente novamente.';
}

export function useAuth() {
  const [session, setSession] = useState<SessionState>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    setSession({ status: 'loading' });

    authApi.getSession(controller.signal).then((user) => {
      if (!controller.signal.aborted) {
        setSession(user ? { status: 'authenticated', user } : { status: 'anonymous' });
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setSession({ status: 'error', message: errorMessage(error) });
    });

    return () => controller.abort();
  }, [attempt]);

  const signIn = useCallback(async (email: string, password: string) => {
    setBusy(true);
    setActionError('');

    try {
      const user = await authApi.login(email, password);
      setSession({ status: 'authenticated', user });
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setBusy(true);
    setActionError('');

    try {
      await authApi.logout();
      setSession({ status: 'anonymous' });
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }, []);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const expireSession = useCallback(() => {
    setActionError('Sua sessão expirou. Entre novamente para continuar.');
    setSession({ status: 'anonymous' });
  }, []);

  return { session, busy, actionError, signIn, signOut, retry, expireSession };
}