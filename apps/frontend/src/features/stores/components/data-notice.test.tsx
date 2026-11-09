import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DataNotice } from './data-notice';

describe('aviso sobre os dados', () => {
  it('exibe o texto com um ícone de informação decorativo', () => {
    const markup = renderToStaticMarkup(<DataNotice />);

    expect(markup).toContain('data-icon="circle-info"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('a porcentagem do tempo com leituras válidas em que a temperatura esteve dentro da faixa esperada');
    expect(markup).toContain('A cobertura indica quanto desse horário possui leituras válidas.');
    expect(markup).toContain('Períodos sem leituras não são classificados como confortáveis ou desconfortáveis.');
    expect(markup).toContain('A situação atual usa a última leitura válida de até 12 minutos');
    expect(markup).toContain('Aberto e fechado referem-se ao horário de funcionamento de cada ambiente.');
  });
});
