import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TemperatureChart } from './temperature-chart';
import type { EnvironmentSeries } from '../environment-api';

const series: EnvironmentSeries = {
  dados: [{ timestamp: '2026-01-01T01:00:00Z', average: 23, minimum: 22, maximum: 24, samples: 2 }],
  temperatura_externa: [{ timestamp: '2026-01-01T02:00:00Z', temperature: 29 }],
  intervalo_minutos: 5,
  periodo: { inicio: '2026-01-01T00:00:00Z', fim: '2026-01-02T00:00:00Z', referencia: '2026-01-02T00:00:00Z',
    reproducao: '00000000-0000-4000-8000-000000000001', sequencia: '1' },
};

describe('gráfico de temperatura', () => {
  it('identifica os pontos, a faixa de conforto e o intervalo', () => {
    const markup = renderToStaticMarkup(<TemperatureChart series={series} min={21} max={25} timeZone="America/Recife" />);

    expect(markup).toContain('Temperatura média');
    expect(markup).toContain('Temperatura externa');
    expect(markup).toContain('Open-Meteo');
    expect(markup).toContain('Faixa de conforto');
    expect(markup).toContain('1 intervalo com leituras');
    expect(markup).toContain('A temperatura interna mostra a média');
    expect(markup).toContain('data-icon="circle-info"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('Ver leituras em tabela');
    expect(markup).toContain('23 °C');
  });

  it('informa quando não há dados', () => {
    const markup = renderToStaticMarkup(<TemperatureChart
      series={{ ...series, dados: [], temperatura_externa: [] }} min={21} max={25} timeZone="America/Recife" />);

    expect(markup).toContain('Não há leituras para este período.');
  });

  it('exibe temperatura externa mesmo sem leituras internas', () => {
    const markup = renderToStaticMarkup(
      <TemperatureChart series={{ ...series, dados: [] }} min={21} max={25} timeZone="America/Recife" />,
    );

    expect(markup).toContain('Temperatura externa');
    expect(markup).toContain('Não há leituras internas neste período.');
  });
});
