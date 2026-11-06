import { AppShell } from './components/layout/app-shell';
import { Badge } from './components/ui/badge';
import { Card } from './components/ui/card';
import { Button } from './components/ui/button';
import { LoginPage } from './features/auth/login-page';
import { useAuth } from './features/auth/use-auth';

export function App() {
  const { session, busy, actionError, signIn, signOut, retry } = useAuth();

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
        <Button type="button" onClick={() => void signOut()} disabled={busy}>
          {busy ? 'Saindo...' : 'Sair'}
        </Button>
      </div>
      {actionError && <p role="alert" className="mb-4 text-sm text-red-700">{actionError}</p>}
      <div className="mb-8">
        <p className="mb-2 text-sm font-semibold text-brand-700">Celsius 360</p>
        <h1 className="text-3xl font-semibold tracking-tight text-brand-950 sm:text-4xl">
          Monitoramento da rede
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base">
          Acompanhe os ambientes e a temperatura dos seus equipamentos em um só lugar.
        </p>
      </div>

      <Card>
        <Badge>Em desenvolvimento</Badge>
        <h2 className="mt-5 text-xl font-semibold text-brand-950">
          O dashboard está sendo preparado
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Nas próximas etapas, você poderá consultar lojas, indicadores de conforto e
          histórico de temperatura por ambiente.
        </p>
      </Card>
    </AppShell>
  );
}
