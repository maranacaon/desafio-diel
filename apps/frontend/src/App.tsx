import { AppShell } from './components/layout/app-shell';
import { Button } from './components/ui/button';
import { LoginPage } from './features/auth/login-page';
import { useAuth } from './features/auth/use-auth';
import { StoresPage } from './features/stores/stores-page';
import { EnvironmentPage } from './features/environments/environment-page';

export function App() {
  const { session, busy, actionError, signIn, signOut, retry, expireSession } = useAuth();
  const [environmentId, setEnvironmentId] = useState<string | null>(null);

  useEffect(() => {
    if (session.status === 'anonymous') document.title = 'Entrar em Celsius 360';
    else if (session.status === 'authenticated') document.title = 'Celsius 360';
  }, [session.status]);

  const handleSessionExpired = useCallback(() => {
    setEnvironmentId(null);
    expireSession();
  }, [expireSession]);

  if (session.status === 'loading') {
    return <main className="flex min-h-screen items-center justify-center" role="status">Verificando sessão...</main>;
  }

  if (session.status === 'error') {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="max-w-md text-center">
          <p role="alert" className="mb-4 text-red-700">{session.message}</p>
          <Button type="button" onClick={retry}>Tentar novamente</Button>
        </div>
      </main>
    );
  }

  if (session.status === 'anonymous') {
    return <LoginPage busy={busy} error={actionError} onLogin={signIn} />;
  }

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted">Olá, {session.user.nome}</p>
        <Button type="button" onClick={() => { setEnvironmentId(null); void signOut(); }} disabled={busy}>
          {busy ? 'Saindo...' : 'Sair'}
        </Button>
      </div>
      {actionError && <p role="alert" className="mb-4 text-sm text-red-700">{actionError}</p>}
      <div hidden={environmentId !== null}>
        <StoresPage onSessionExpired={handleSessionExpired} onSelectEnvironment={setEnvironmentId} />
      </div>
      {environmentId !== null && (
        <EnvironmentPage key={environmentId} id={environmentId} onBack={() => setEnvironmentId(null)}
          onSessionExpired={handleSessionExpired} />
      )}
    </AppShell>
  );
}
import { useCallback, useEffect, useState } from 'react';
