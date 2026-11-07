import type { SeriesPoint } from './environment-api';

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
