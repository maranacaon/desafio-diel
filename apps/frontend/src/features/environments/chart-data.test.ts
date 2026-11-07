import { describe, expect, it } from 'vitest';
import { chartData } from './chart-data';

describe('dados do gráfico de temperatura', () => {
  it('mantém pontos consecutivos e interrompe a linha em intervalos ausentes', () => {
    const point = (timestamp: string, average: number) => ({ timestamp, average, minimum: average, maximum: average, samples: 1 });
    const points = [
      point('2026-01-01T00:00:00Z', 20),
      point('2026-01-01T00:05:00Z', 21),
      point('2026-01-01T00:20:00Z', 22),
    ];

    expect(chartData(points, 5)).toEqual([
      { time: Date.parse(points[0].timestamp), average: 20 },
      { time: Date.parse(points[1].timestamp), average: 21 },
      { time: Date.parse('2026-01-01T00:10:00Z'), average: null },
      { time: Date.parse(points[2].timestamp), average: 22 },
    ]);
  });

  it('aceita série sem leituras', () => {
    expect(chartData([], 5)).toEqual([]);
  });
});
