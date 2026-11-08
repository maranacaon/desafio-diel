export function throttledCallback(callback: () => void, intervalMs: number) {
  let lastRun = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  return {
    schedule() {
      if (timer !== undefined) return;
      const delay = Math.max(0, intervalMs - (Date.now() - lastRun));
      timer = setTimeout(() => {
        timer = undefined;
        lastRun = Date.now();
        callback();
      }, delay);
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}
