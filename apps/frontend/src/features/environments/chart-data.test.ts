import { describe, expect, it } from 'vitest';
import { chartData, mergeSeries } from './chart-data';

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

  it('alinha a temperatura externa ao horário das leituras internas', () => {
    const point = (timestamp: string, average: number) => ({ timestamp, average, minimum: average, maximum: average, samples: 1 });
    const rows = mergeSeries(
      [point('2026-01-01T00:00:00Z', 20), point('2026-01-01T00:30:00Z', 21), point('2026-01-01T01:00:00Z', 22)],
      30,
      [{ timestamp: '2026-01-01T00:00:00Z', temperature: 30 }, { timestamp: '2026-01-01T01:00:00Z', temperature: 32 },
        { timestamp: '2026-01-01T02:00:00Z', temperature: 34 }],
    );

    expect(rows.map((row) => row.time)).toEqual([...rows.map((row) => row.time)].sort((a, b) => a - b));
    expect(rows.find((row) => row.time === Date.parse('2026-01-01T00:30:00Z'))).toMatchObject({ average: 21, temperature: 31 });
    expect(rows.at(-1)).toEqual({ time: Date.parse('2026-01-01T02:00:00Z'), temperature: 34 });
    expect(new Set(rows.map((row) => row.time)).size).toBe(rows.length);
  });

  it('usa só a externa sem leituras internas e encaixa um único ponto externo', () => {
    const external = [{ timestamp: '2026-01-01T00:05:00Z', temperature: 29 }];
    expect(mergeSeries([], 5, external)).toEqual([{ time: Date.parse(external[0].timestamp), temperature: 29 }]);

    const reading = { timestamp: '2026-01-01T00:02:00Z', average: 20, minimum: 20, maximum: 20, samples: 1 };
    const rows = mergeSeries([reading, { ...reading, timestamp: '2026-01-01T00:07:00Z' }], 5, external);
    expect(rows.filter((row) => row.temperature === 29)).toHaveLength(1);
    expect(rows.find((row) => row.temperature === 29)).toMatchObject({ average: 20 });
  });
});
