// A negative filter only. A hit always goes through the ordinary live query.
// No visitor history, room details, or management credentials are cached.
const REFRESH_MS = 30_000;
const RETRY_MS = 5_000;
const MAX_PENDING = 2048;

export function createManagedLookup(database, record = () => {}, now = Date.now) {
  let version, snapshot, refreshing, retryAt = 0;
  const pending = new Map();

  async function refresh(start) {
    try {
      const { results } = await database.prepare(
        'SELECT creator_ip_hash, expires_at FROM blacksmith_inboxes WHERE creator_ip_hash IS NOT NULL AND expires_at>?'
      ).bind(start).all();
      const hashes = new Set();
      let until = start + REFRESH_MS;
      for (const row of results) {
        hashes.add(row.creator_ip_hash);
        until = Math.min(until, row.expires_at);
      }
      record('refresh');
      return { hashes, until };
    } catch {
      record('refreshError');
      return null;
    }
  }

  return async function lookup(hash, load) {
    const current = database.membershipVersion;
    if (current !== version) {
      version = current;
      snapshot = refreshing = null;
      pending.clear();
      retryAt = 0;
    }
    const start = now();
    if ((!snapshot || start >= snapshot.until) && start >= retryAt) {
      refreshing ??= refresh(start).then(next => {
        // A committed insert/delete may have overtaken this read.
        if (current !== database.membershipVersion) return;
        refreshing = null;
        snapshot = next;
        if (!next) retryAt = now() + RETRY_MS;
      });
      await refreshing;
    }
    if (current !== database.membershipVersion) return lookup(hash, load);
    if (snapshot && now() < snapshot.until && !snapshot.hashes.has(hash)) {
      record('filtered');
      return null;
    }
    const existing = pending.get(hash);
    if (existing) {
      record('joined');
      return existing;
    }
    record('lookup');
    if (pending.size >= MAX_PENDING) return load();
    const task = load().finally(() => {
      if (pending.get(hash) === task) pending.delete(hash);
    });
    pending.set(hash, task);
    return task;
  };
}
