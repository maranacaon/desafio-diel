import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Badge } from './badge';

describe('Badge', () => {
  it.each([
    ['success', 'bg-emerald-50', 'text-emerald-800'],
    ['danger', 'bg-rose-50', 'text-rose-800'],
    ['warning', 'bg-amber-50', 'text-amber-800'],
    ['neutral', 'bg-slate-100', 'text-slate-700'],
  ] as const)('renderiza o tom %s', (tone, background, text) => {
    const markup = renderToStaticMarkup(<Badge tone={tone} className="shrink-0">Status</Badge>);

    expect(markup).toContain(background);
    expect(markup).toContain(text);
    expect(markup).toContain('shrink-0');
    expect(markup).toContain('Status');
    expect(markup).not.toContain('bg-indigo-50');
    expect(markup).not.toContain('data-badge-dot');
  });

  it.each([
    ['success', 'bg-emerald-500'],
    ['danger', 'bg-rose-500'],
  ] as const)('exibe a bolinha do tom %s sem expô-la a leitores de tela', (tone, color) => {
    const markup = renderToStaticMarkup(<Badge tone={tone} dot>Status</Badge>);

    expect(markup).toContain('data-badge-dot');
    expect(markup).toContain(color);
    expect(markup).toContain('aria-hidden="true"');
  });
});
