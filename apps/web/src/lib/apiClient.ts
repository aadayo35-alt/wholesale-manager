/**
 * Typed API client.
 *
 * Handles JSON parsing, error normalisation and the session token. All network
 * errors are converted into `ApiError` so the UI can render consistent
 * messages instead of raw exceptions.
 */
import { buildApiUrl } from './apiConfig';
import type { ApiErrorPayload } from '@wholesale/types';

const TOKEN_STORAGE_KEY = 'wm_token';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, string[]> | null;

  constructor(status: number, code: string, message: string, details: Record<string, string[]> | null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Field-level messages keyed by field name, if the API returned any. */
  get fieldErrors(): Record<string, string[]> {
    return this.details ?? {};
  }
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    /* Storage may be unavailable in private mode - the cookie session still works. */
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  /** Skip the Authorization header (used for the login request). */
  anonymous?: boolean;
}

function buildQuery(query: RequestOptions['query']): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, signal, anonymous = false } = options;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  if (!anonymous) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${buildApiUrl(path)}${buildQuery(query)}`, {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Cannot reach the server. Check that the main computer is running and that you are on the shop Wi-Fi.',
      null,
    );
  }

  const isJson = response.headers.get('content-type')?.includes('application/json') ?? false;
  const payload = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const errorPayload = payload as ApiErrorPayload | null;
    throw new ApiError(
      response.status,
      errorPayload?.error?.code ?? 'REQUEST_FAILED',
      errorPayload?.error?.message ?? `Request failed with status ${response.status}`,
      errorPayload?.error?.details ?? null,
    );
  }

  return payload as T;
}

/** Convenience wrapper returning the `data` property of a successful response. */
export async function apiGetData<T>(path: string, query?: RequestOptions['query']): Promise<T> {
  const response = await apiRequest<{ data: T }>(path, { query });
  return response.data;
}

/** Sends a body and returns the `data` property of the response. */
export async function apiSendData<T>(
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: unknown,
): Promise<T> {
  const response = await apiRequest<{ data: T }>(path, { method, body });
  return response.data;
}

/**
 * Downloads a file from the API (used for the Excel and PDF exports).
 *
 * The response is a binary stream, so it cannot go through `apiRequest`.
 */
export async function apiDownload(path: string, query?: RequestOptions['query']): Promise<Blob> {
  const headers: Record<string, string> = {};
  const token = getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${buildApiUrl(path)}${buildQuery(query)}`, {
    headers,
    credentials: 'include',
  });

  if (!response.ok) {
    throw new ApiError(
      response.status,
      'DOWNLOAD_FAILED',
      'The export could not be generated',
      null,
    );
  }

  return response.blob();
}

/**
 * Starts a download that the browser performs itself.
 *
 * The file is fetched by a plain link instead of a blob, because a link can
 * be handed over to the browser itself. That keeps the download working
 * inside a preview frame and on a phone, where a blob URL created by the
 * page is not reachable.
 *
 * The link carries a short lived token, so the file can be fetched even when
 * the request is relayed by another host.
 */
export function startDownload(path: string, query: RequestOptions['query']): void {
  const url = `${buildApiUrl(path)}${buildQuery(query)}`;
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Triggers a browser download for a generated blob. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The link is removed straight away, so the object URL has to stay alive
  // for a moment, otherwise the browser cannot read the file.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
