// Runs only the newest question, after the typing pauses. An older answer never replaces a newer one, and one that takes too long has failed.
export function latest<A, T>(ask: (about: A) => Promise<T>, { pause = 150, limit = 15000 } = {}) {
  let turn = 0;
  return {
    async run(about: A, { started, answered, failed }: { started?: () => void; answered: (answer: T) => void; failed: () => void }) {
      const mine = ++turn;
      await new Promise((done) => setTimeout(done, pause));
      if (mine !== turn) return;
      started?.();
      let timer: ReturnType<typeof setTimeout> | undefined, answer: T;
      try {
        answer = await Promise.race([ask(about), new Promise<never>((_, late) => { timer = setTimeout(() => late(Error("timeout")), limit); })]);
      } catch {
        if (mine === turn) failed();
        return;
      } finally { clearTimeout(timer); }
      if (mine === turn) answered(answer);
    },
    stop() { turn++; },
  };
}
