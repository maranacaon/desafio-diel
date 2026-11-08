import { afterEach, describe, expect, it, vi } from 'vitest';
import { throttledCallback } from './throttled-callback';

afterEach(() => vi.useRealTimers());

describe('agrupamento de atualizações', () => {
  it('executa inicialmente e agrupa notificações em intervalos de cinco segundos', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const callback = vi.fn();
    const throttle = throttledCallback(callback, 5000);

    throttle.schedule();
    throttle.schedule();
    vi.advanceTimersByTime(0);
    expect(callback).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    throttle.schedule();
    throttle.schedule();
    vi.advanceTimersByTime(3999);
    expect(callback).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(2);

    throttle.schedule();
    throttle.cancel();
    vi.advanceTimersByTime(5000);
    expect(callback).toHaveBeenCalledTimes(2);
  });
});
