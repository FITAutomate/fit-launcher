// The one owner of which Windows scan is current. A cached read never joins
// or returns a scan that began before the last invalidate(), and when scans
// overlap the newest to finish does not lose to an older one.
export function scanCache<T>(
  scan: () => Promise<T>,
  maxAge: number,
  now: () => number = Date.now,
) {
  let epoch = 0,
    started = 0,
    written = 0,
    at = -Infinity,
    value: T | undefined,
    active: { seq: number; epoch: number; promise: Promise<T> } | undefined;
  function start() {
    const seq = ++started,
      began = epoch;
    const promise = scan()
      .then((v) => {
        if (began === epoch && seq > written) {
          value = v;
          written = seq;
          at = now();
        }
        return v;
      })
      .finally(() => {
        if (active?.seq === seq) active = undefined;
      });
    return (active = { seq, epoch: began, promise });
  }
  return {
    // fresh always starts its own scan and answers with that scan's result.
    async read(fresh = false): Promise<T> {
      if (fresh) return start().promise;
      if (now() - at < maxAge) return value as T;
      for (;;) {
        const run = active && active.epoch === epoch ? active : start();
        const outcome = await run.promise.then(
          (v) => ({ ok: true as const, v }),
          (error: unknown) => ({ ok: false as const, error }),
        );
        if (run.epoch !== epoch) continue;
        if (outcome.ok) return outcome.v;
        throw outcome.error;
      }
    },
    // Windows may have changed: the next cached read scans again.
    invalidate() {
      epoch++;
      at = -Infinity;
    },
  };
}
