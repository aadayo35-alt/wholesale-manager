/**
 * Debounced value.
 *
 * Typing in a search box should not fire a request on every keystroke: on a
 * shop Wi-Fi that floods the local server and makes the list flicker. The
 * returned value only changes after the user stopped typing for `delay`
 * milliseconds.
 *
 * The input itself stays fully controlled by the caller, so the text appears
 * immediately - only the query is delayed.
 */
import { useEffect, useState } from 'react';

export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    // A pending timer is cleared on every change, so only the last value
    // survives the delay.
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}
