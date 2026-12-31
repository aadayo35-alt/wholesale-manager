/**
 * Turns an API error into a sentence the shop can act on.
 *
 * The generic "the data could not be loaded" text hides the real reason, so
 * a broken server, a stale database client and a lost connection all look
 * the same on screen. The message the API sent is shown instead, with the
 * generic text kept as the fallback.
 */
import { ApiError } from './apiClient';

const FALLBACK = 'The data could not be loaded. Check the connection to the shop server and try again.';

export function messageOfError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return 'Cannot reach the shop server. Check that it is running and that you are on the shop Wi-Fi.';
    }
    return error.message;
  }
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return FALLBACK;
}
