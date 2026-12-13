const REFRESH_MS = 10_000;
const MAX_AGE_MS = 120_000;

// One public aggregate per VM server. Never retain a request, room or visitor identity.
export function createAvailableCountCache(now = Date.now) {
  let sample = null, pending = null, retryAt = 0;

  async function refresh(load) {
    try {
      const count = await load();
      if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid available count');
      sample = { count, at: now() };
      retryAt = 0;
    } catch {
      // Concurrent failures and subsequent arrivals must not hammer a busy database.
      retryAt = now() + REFRESH_MS;
    }
  }

  return async load => {
    const time = now();
    if ((!sample || time - sample.at >= REFRESH_MS) && time >= retryAt) {
      pending ??= refresh(load).finally(() => { pending = null; });
      await pending;
    }
    if (!sample) return null;
    const ageMs = now() - sample.at;
    if (ageMs < 0 || ageMs >= MAX_AGE_MS) return null;
    return { availableCount: sample.count, ageMs, stale: ageMs >= REFRESH_MS };
  };
}
