import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { LoginPage } from './features/auth/login-page';

describe('autenticação', () => {
  it('aguarda a verificação de sessão antes de mostrar o dashboard', () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain('Verificando sessão');
    expect(markup).not.toContain('Monitoramento da rede');
  });

  it('apresenta o formulário e a identidade visual', () => {
    const markup = renderToStaticMarkup(<LoginPage busy={false} error="E-mail ou senha inválidos." onLogin={async () => {}} />);

    expect(markup).toContain('alt="Celsius 360"');
    expect(markup).toContain('alt="Diel Energia"');
    expect(markup).toContain('type="email"');
    expect(markup).toContain('type="password"');
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('E-mail ou senha inválidos.');
    expect(markup).not.toContain('Esqueci minha senha</a>');
  });
});
