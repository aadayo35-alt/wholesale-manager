/**
 * Tiny in-process TTL cache.
 *
 * A shop installation runs as a single Node process next to its own
 * PostgreSQL instance, so an external cache server (Redis, Memcached) would
 * only add an operational dependency without a real benefit. This cache lives
 * inside the process, needs no configuration and disappears on restart.
 *
 * It is used for data that is read on nearly every request and changes very
 * rarely - currently the shop profile / branding.
 */
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const store = new Map<string, CacheEntry<unknown>>();

/**
 * Returns the cached value, or computes it with `factory` and stores it for
 * `ttlMs` milliseconds.
 */
export async function cached<T>(key: string, ttlMs: number, factory: () => Promise<T>): Promise<T> {
  const existing = store.get(key) as CacheEntry<T> | undefined;
  if (existing && existing.expiresAt > Date.now()) {
    return existing.value;
  }

  const value = await factory();
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

/** Removes a single key from the cache. */
export function invalidate(key: string): void {
  store.delete(key);
}

/** Removes every cached entry. */
export function invalidateAll(): void {
  store.clear();
}
