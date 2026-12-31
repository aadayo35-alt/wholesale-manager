/**
 * API base URL resolution.
 *
 * The application must work on a local network without internet access, so the
 * API URL is derived from the location the browser is currently using:
 *  - `VITE_API_BASE_URL` overrides everything (advanced / custom setups)
 *  - otherwise the API is assumed to live on the same origin as the app
 *  - the Vite dev server proxies `/api` to the local backend
 */
const configuredBase = import.meta.env.VITE_API_BASE_URL as string | undefined;

export const API_BASE_URL: string = (() => {
  if (configuredBase && configuredBase.length > 0) {
    return configuredBase.replace(/\/$/, '');
  }
  if (import.meta.env.DEV) {
    // Dev server proxies /api to the backend.
    return '';
  }
  return window.location.origin;
})();

export const API_BASE_PATH = '/api/v1';

export function buildApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${API_BASE_PATH}${normalized}`;
}
