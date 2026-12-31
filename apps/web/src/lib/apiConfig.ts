/**
 * API base URL resolution.
 *
 * The application must work on a local network without internet access, so the
 * API URL is derived from the location the browser is currently using:
 *  - `window.__WM_API_BASE_URL__` is injected by the Tauri desktop shell. The
 *    desktop app is loaded from `tauri://localhost`, which is never the API
 *    host, so an injected value always wins.
 *  - `VITE_API_BASE_URL` overrides everything (advanced / custom setups)
 *  - otherwise the API is assumed to live on the same origin as the app
 *  - the Vite dev server proxies `/api` to the local backend
 */
const configuredBase = import.meta.env.VITE_API_BASE_URL as string | undefined;

declare global {
  interface Window {
    __WM_API_BASE_URL__?: string;
  }
}

function resolveBaseUrl(): string {
  const injected = typeof window === 'undefined' ? undefined : window.__WM_API_BASE_URL__;
  if (injected && injected.length > 0) {
    return injected.replace(/\/$/, '');
  }
  if (configuredBase && configuredBase.length > 0) {
    return configuredBase.replace(/\/$/, '');
  }
  if (import.meta.env.DEV) {
    // Dev server proxies /api to the backend.
    return '';
  }
  return window.location.origin;
}

export const API_BASE_URL: string = resolveBaseUrl();

export const API_BASE_PATH = '/api/v1';

export function buildApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${API_BASE_PATH}${normalized}`;
}
