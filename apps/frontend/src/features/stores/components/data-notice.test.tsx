import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DataNotice } from './data-notice';

describe('aviso sobre os dados', () => {
  it('exibe o texto com um ícone de informação decorativo', () => {
    const markup = renderToStaticMarkup(<DataNotice />);

    expect(markup).toContain('data-icon="circle-info"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('Conforto considera o tempo com leituras válidas');
    expect(markup).toContain('Os dados vêm de uma reprodução histórica, não de sensores ao vivo.');
  });
});
