import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../../components/ui/button';
import { FormField } from '../../../components/ui/form-field';

interface LoginFormProps {
  busy: boolean;
  error: string;
  onLogin: (email: string, password: string) => Promise<void>;
}

export function LoginForm({ busy, error, onLogin }: LoginFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onLogin(email.trim(), password);
  }

  return (
    <form onSubmit={submit} className="w-full">
      <h1 className="mb-4 text-xl font-medium text-black">Entrar</h1>
      <div className="space-y-3">
        <FormField id="email" label="E-mail" type="email" placeholder="E-mail" autoComplete="username"
          value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required disabled={busy} />
        <FormField id="senha" label="Senha" type="password" placeholder="Senha" autoComplete="current-password"
          value={password} onChange={(event) => setPassword(event.target.value)} maxLength={256} required disabled={busy} />
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <Button type="submit" className="mt-3 w-full uppercase" disabled={busy}>
        {busy ? 'Entrando...' : 'Login'}
      </Button>
      <p className="mt-4 text-xs leading-5 text-muted">
        Esqueceu sua senha? Solicite a redefinição ao administrador local.
      </p>
    </form>
  );
}
