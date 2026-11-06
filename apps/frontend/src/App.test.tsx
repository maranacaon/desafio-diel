import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('fundação do dashboard', () => {
  it('apresenta a identidade e informa que a tela ainda está em desenvolvimento', () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain('alt="Celsius 360"');
    expect(markup).toContain('alt="Diel Energia"');
    expect(markup).toContain('Monitoramento da rede');
    expect(markup).toContain('Em desenvolvimento');
  });
});
