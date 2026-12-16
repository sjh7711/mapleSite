// The VM supplies per-request IP policy flags and a server-scoped count cache.
interface InboxVmEnv {
  INBOX_DISCORD?: { clientId: string; redirect: string; salt: string };
  INBOX_RELAY_BLOCKED?: string;
  INBOX_FOREIGN_BLOCKED?: string;
  INBOX_MANAGED?: <T>(hash: string, load: () => Promise<T | null>) => Promise<T | null>;
  INBOX_AVAILABLE_COUNT?: (load: () => Promise<number | null>) =>
    Promise<{ availableCount: number; ageMs: number; stale: boolean } | null>;
}
interface Env extends InboxVmEnv {}
declare namespace Cloudflare {
  interface Env extends InboxVmEnv {}
}
