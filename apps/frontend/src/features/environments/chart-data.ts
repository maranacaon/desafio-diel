import type { SeriesPoint } from './environment-api';

export interface ChartRow {
  time: number;
  average?: number | null;
  temperature?: number;
}

function interpolate(external: { time: number; temperature: number }[], time: number) {
  const next = external.findIndex((point) => point.time >= time);
  if (next === -1 || (next === 0 && external[0].time > time)) return undefined;
  const after = external[next];
  if (after.time === time || next === 0) return after.temperature;
  const before = external[next - 1];
  const ratio = (time - before.time) / (after.time - before.time);
  return before.temperature + (after.temperature - before.temperature) * ratio;
}

// Uma única lista por horário: o tooltip do Recharts casa as séries pelo índice, não pelo tempo.
export function mergeSeries(
  points: SeriesPoint[],
  intervalMinutes: number,
  externalPoints: { timestamp: string; temperature: number }[],
): ChartRow[] {
  const rows: ChartRow[] = chartData(points, intervalMinutes);
  const external = externalPoints.map((point) => ({ time: Date.parse(point.timestamp), temperature: point.temperature }));
  if (!external.length) return rows;
  if (!rows.length) return external;

  const first = rows[0].time;
  const last = rows[rows.length - 1].time;
  const inside = external.filter((point) => point.time >= first && point.time <= last);

  if (external.length === 1 && inside.length === 1) {
    const [{ time, temperature }] = inside;
    const nearest = rows.reduce((best, row) => (Math.abs(row.time - time) < Math.abs(best.time - time) ? row : best));
    nearest.temperature = temperature;
  } else if (external.length > 1) {
    for (const row of rows) {
      if (row.time >= external[0].time && row.time <= external[external.length - 1].time) {
        row.temperature = interpolate(external, row.time);
      }
    }
  }

  const outside = external.filter((point) => point.time < first || point.time > last);
  return [...rows, ...outside].sort((a, b) => a.time - b.time);
}

export function chartData(points: SeriesPoint[], intervalMinutes: number) {
  const result: { time: number; average: number | null }[] = [];
  const interval = intervalMinutes * 60_000;

  for (const point of points) {
    const time = Date.parse(point.timestamp);
    const previous = result[result.length - 1];
    if (previous && time - previous.time > interval) {
      result.push({ time: previous.time + interval, average: null });
    }
    result.push({ time, average: point.average });
  }

  return result;
}
