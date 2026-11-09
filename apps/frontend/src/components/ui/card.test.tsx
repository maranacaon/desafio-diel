import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Card } from './card';

describe('Card', () => {
  it('renderiza uma seção com espaçamento padrão', () => {
    const markup = renderToStaticMarkup(<Card>Conteúdo</Card>);

    expect(markup).toMatch(/^<section /);
    expect(markup).toContain('p-6');
    expect(markup).toContain('Conteúdo');
  });

  it('permite semântica, espaçamento e classes personalizados', () => {
    const markup = renderToStaticMarkup(<Card as="article" padding="compact" className="custom" aria-label="Loja">Conteúdo</Card>);

    expect(markup).toMatch(/^<article /);
    expect(markup).toContain('p-5');
    expect(markup).not.toContain('p-6');
    expect(markup).toContain('custom');
    expect(markup).toContain('aria-label="Loja"');
  });
});
