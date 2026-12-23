// Reads several things in the background, a few at once: the one on screen first, then the ones after it, in the order the arrows go.
// The one on screen never waits for a place.
export function readInTurn<T>({ count, together, read, heard }: { count: number; together: number; read: (i: number, signal: AbortSignal) => Promise<T>; heard: (i: number, answer: T) => void }) {
  const stop = new AbortController(), started = new Set<number>();
  let running = 0, at = 0;
  const start = (i: number) => {
    started.add(i);
    running++;
    void read(i, stop.signal).then((answer) => {
      running--;
      if (stop.signal.aborted) return;
      heard(i, answer);
      pump();
    });
  };
  const pump = () => {
    for (let step = 0; step < count && running < together; step++) { const i = (at + step) % count; if (!started.has(i)) start(i); }
  };
  return {
    show(i: number) { at = i; if (stop.signal.aborted) return; if (!started.has(i)) start(i); pump(); },
    close() { stop.abort(); },
  };
}
