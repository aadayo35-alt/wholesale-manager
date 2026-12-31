/**
 * Helpers for optimistic cache updates.
 *
 * An optimistic update changes the cached list immediately so the screen reacts
 * without waiting for the server round trip. The previous cache content is
 * always returned so it can be restored when the request fails - a failed
 * mutation must never leave a wrong number on the screen.
 */
import type { QueryClient } from '@tanstack/react-query';
import type { Paginated } from '@wholesale/types';

/** A list stored directly in the cache, for example `Customer[]`. */
export type PlainList<T> = T[];

/** A list stored in a paginated envelope, for example `Paginated<Product>`. */
export type PagedList<T> = Paginated<T>;

/**
 * Applies `patch` to every item of a cached list.
 *
 * Both shapes used in this app are supported: a plain array and a paginated
 * envelope with an `items` array.
 */
function mapList<T>(data: unknown, patch: (item: T) => T): unknown {
  if (Array.isArray(data)) {
    return (data as T[]).map(patch);
  }
  if (data && typeof data === 'object' && 'items' in data) {
    const paged = data as PagedList<T>;
    return { ...paged, items: paged.items.map(patch) };
  }
  return data;
}

/**
 * Applies `patch` to every cached list that matches one of the given query
 * keys and returns a function that restores the previous content.
 *
 * Query keys are matched by prefix, so `['products']` also covers
 * `['products', 'abc123']`.
 */
export function patchCachedLists<T>(
  queryClient: QueryClient,
  queryKeys: readonly (readonly unknown[])[],
  patch: (item: T) => T,
): () => void {
  const snapshots: [readonly unknown[], unknown][] = [];

  for (const queryKey of queryKeys) {
    snapshots.push(...queryClient.getQueriesData<unknown>({ queryKey }));
    queryClient.setQueriesData<unknown>({ queryKey }, (data: unknown) => mapList<T>(data, patch));
  }

  return () => {
    for (const [key, value] of snapshots) {
      queryClient.setQueryData(key, value);
    }
  };
}

/**
 * Applies `patch` to a single cached list.
 */
export function patchCachedList<T>(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  patch: (item: T) => T,
): () => void {
  const previous = queryClient.getQueryData<unknown>(queryKey);
  queryClient.setQueryData<unknown>(queryKey, (data: unknown) => mapList<T>(data, patch));

  return () => {
    queryClient.setQueryData(queryKey, previous);
  };
}
