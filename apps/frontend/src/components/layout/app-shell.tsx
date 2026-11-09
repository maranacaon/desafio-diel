import type { ReactNode } from 'react';
import celsiusLogo from '../../assets/celsius-logo.svg';
import dielLogo from '../../assets/diel-logo.svg';

interface AppShellProps {
  children: ReactNode;
  userName: string;
  busy: boolean;
  onSignOut: () => void;
}

export function AppShell({ children, userName, busy, onSignOut }: AppShellProps) {
  return (
    <div className="min-h-screen bg-surface">
      <header className="app-header text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-5 py-5 sm:px-8">
          <img src={celsiusLogo} alt="Celsius 360" className="h-7 w-auto" />
          <div className="flex items-center gap-4">
            <span className="text-xs font-medium text-indigo-100 sm:text-sm">Olá, {userName}</span>
            <button
              type="button"
              onClick={onSignOut}
              disabled={busy}
              className="rounded-full border border-white/30 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-60 sm:text-sm"
            >
              {busy ? 'Saindo...' : 'Sair'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-10 sm:px-8">{children}</main>

      <footer className="mx-auto flex max-w-7xl items-center gap-2 px-5 pb-8 text-xs text-muted sm:px-8">
        <span>Uma solução</span>
        <img src={dielLogo} alt="Diel Energia" className="h-5 w-auto" />
      </footer>
    </div>
  );
}
