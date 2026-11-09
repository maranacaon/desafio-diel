import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StoresSummaryBar } from './stores-summary';
import type { StoresSummary } from '../stores-api';

const summary: StoresSummary = {
  lojas: { total: 200, online: 150, offline: 30, parcial: 15, sem_dados: 5 },
  ambientes: { total: 600 },
  conforto: { percentage: 87.54, coveragePercentage: 90 },
  periodo: { inicio: '2026-01-11T13:00:00Z', fim: '2026-01-12T13:00:00Z', referencia: '2026-01-12T13:00:00Z' },
};

describe('resumo da rede', () => {
  it('exibe totais e conforto médio em uma região nomeada', () => {
    const markup = renderToStaticMarkup(<StoresSummaryBar summary={summary} />);

    expect(markup).toContain('aria-label="Resumo da rede"');
    expect(markup).toContain('>200<');
    expect(markup).toContain('>150<');
    expect(markup).toContain('>30<');
    expect(markup).toContain('87,5%');
  });

  it('indica ausência de dados de conforto', () => {
    const markup = renderToStaticMarkup(
      <StoresSummaryBar summary={{ ...summary, conforto: { percentage: null, coveragePercentage: null } }} />,
    );

    expect(markup).toContain('Sem dados');
  });
});
