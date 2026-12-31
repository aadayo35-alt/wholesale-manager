/**
 * Optimistic active / inactive toggle.
 *
 * Activating or deactivating a product, customer or supplier is a safe local
 * change: the badge in the list changes straight away and is rolled back if
 * the server refuses the request. The list is reloaded afterwards so the
 * server stays the source of truth.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiSendData, ApiError } from '@/lib/apiClient';
import { patchCachedLists } from '@/lib/optimistic';

interface ToggleOptions<T> {
  /** Query key prefixes of the cached lists, for example `[['customers']]`. */
  queryKeys: readonly (readonly unknown[])[];
  /** API path of the single record, for example `/customers/abc`. */
  path: string;
  /** The record that is being toggled. */
  record: T;
  /** The next state the record should move to. */
  isActive: boolean;
  /** Called when the request fails, for example to show a message. */
  onError?: (message: string) => void;
}

export function useOptimisticToggle<T extends { id: string; isActive: boolean }>(
  options: ToggleOptions<T>,
) {
  const queryClient = useQueryClient();
  const { record, isActive, queryKeys, path } = options;

  return useMutation({
    mutationFn: async () => {
      await apiSendData(path, 'PUT', { isActive });
    },
    onMutate: async () => {
      // The badge flips immediately; the previous list is kept so it can be
      // restored when the request fails.
      const restore = patchCachedLists<T>(queryClient, queryKeys, (item) =>
        item.id === record.id ? { ...item, isActive } : item,
      );
      return { restore };
    },
    onError: (caught, _variables, context) => {
      context?.restore();
      options.onError?.(
        caught instanceof ApiError ? caught.message : 'The change could not be saved.',
      );
    },
    onSettled: () => {
      // The server response is the source of truth, so the lists are reloaded
      // once the optimistic change has been confirmed or rolled back.
      for (const queryKey of queryKeys) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}
