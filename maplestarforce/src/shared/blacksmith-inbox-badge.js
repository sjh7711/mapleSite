// Use a fresh delay on each tick, including after the tab becomes visible again.
export const nextCountDelay = () => 50_000 + Math.floor(Math.random() * 20_001);

export function countSnapshot(previous, data, requestedAt, now = Date.now()) {
  const age = data?.ageMs ?? 0;
  const valid = Number.isSafeInteger(data?.availableCount) && data.availableCount >= 0 &&
    Number.isFinite(age) && age >= 0;
  // Subtract the server sample's age, even on repeated fallback responses.
  // Using the request start also accounts conservatively for network delay.
  const expiresAt = requestedAt - age + 120_000;
  if (valid && expiresAt > now && (!previous || expiresAt >= previous.expiresAt)) {
    return { value: data.availableCount, expiresAt, stale: Boolean(data.stale) };
  }
  // A live directory refresh may be newer than the server's cached count.
  if (!previous || previous.expiresAt <= now) return null;
  return valid && !data.stale ? previous : { ...previous, stale: true };
}
