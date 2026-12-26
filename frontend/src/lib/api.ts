import { buildApiUrl, resolveApiBase } from '@/lib/api-base';

const API_BASE = resolveApiBase(
  import.meta.env.VITE_API_BASE_URL,
  import.meta.env.VITE_API_URL,
);

function apiUrl(path: string): string {
  return buildApiUrl(API_BASE, path);
}

export type ValidationDetail = { path: string; message: string };

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: ValidationDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const REFRESH_KEY = 'pharmex_refresh';

let accessToken: string | null = null;
let refreshToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setTokens(access: string, refresh: string) {
  accessToken = access;
  refreshToken = refresh;
  localStorage.setItem(REFRESH_KEY, refresh);
}

export function getAccessToken() { return accessToken; }

export function loadRefreshToken() {
  refreshToken = localStorage.getItem(REFRESH_KEY);
  return refreshToken;
}

export function clearTokens() {
  accessToken = null;
  refreshToken = null;
  localStorage.removeItem(REFRESH_KEY);
}

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

/** `rejected`: the server says the session is over. `unavailable`: it could not be asked. */
export type RefreshOutcome = 'refreshed' | 'rejected' | 'unavailable';

let pendingRefresh: Promise<RefreshOutcome> | null = null;

async function requestRefresh(): Promise<RefreshOutcome> {
  // Another tab may have rotated the token, so storage is newer than memory.
  const token = localStorage.getItem(REFRESH_KEY) || refreshToken;
  if (!token) return 'rejected';
  try {
    const res = await fetch(apiUrl('/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: token }),
    });
    if (res.ok) {
      const data = await res.json();
      setTokens(data.accessToken, data.refreshToken);
      return 'refreshed';
    }
    if (res.status !== 401 && res.status !== 403) return 'unavailable';
    const latest = localStorage.getItem(REFRESH_KEY);
    return latest && latest !== token ? requestRefresh() : 'rejected';
  } catch {
    return 'unavailable';
  }
}

/** Refresh tokens work once, so requests that expire together share one refresh. */
export function refreshSession(): Promise<RefreshOutcome> {
  pendingRefresh ??= requestRefresh().finally(() => { pendingRefresh = null; });
  return pendingRefresh;
}

/** A 401 from these means wrong credentials, not an expired session. */
const CREDENTIAL_PATHS = /^\/auth\/(login|demo-login|register|firebase|forgot-password|reset-password|refresh|logout)$/;

function networkError(): ApiError {
  return new ApiError(
    0,
    'Could not reach the server. Check your internet connection or refresh the page.',
    'NETWORK_ERROR',
  );
}

/** Send a request with the current session, renewing it once when it has expired. */
async function authorizedFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const send = async () => {
    const headers: Record<string, string> = { ...(options.headers as Record<string, string>) };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    try {
      return await fetch(apiUrl(path), { ...options, headers });
    } catch {
      throw networkError();
    }
  };

  let res = await send();
  if (res.status === 401 && !CREDENTIAL_PATHS.test(path)) {
    const outcome = await refreshSession();
    if (outcome === 'unavailable') throw networkError();
    if (outcome === 'refreshed') res = await send();
    if (res.status === 401) {
      clearTokens();
      onUnauthorized?.();
      throw new ApiError(401, 'Session expired');
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new ApiError(res.status, err.error || 'Request failed', err.code, err.details);
  }
  return res;
}

export async function api<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers as Record<string, string>),
  };
  const res = await authorizedFetch(path, { ...options, headers });
  if (res.status === 204) return undefined as T;
  return res.json();
}

async function apiText(path: string): Promise<string> {
  return (await authorizedFetch(path)).text();
}

async function apiBlob(path: string): Promise<{ blob: Blob; filename?: string }> {
  const res = await authorizedFetch(path);
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="?([^";\n]+)"?/i);
  return { blob: await res.blob(), filename: match?.[1] };
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export const apiClient = {
  get: <T>(path: string) => api<T>(path),
  getText: (path: string) => apiText(path),
  post: <T>(path: string, body?: unknown) =>
    api<T>(path, { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) =>
    api<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: <T>(path: string, body?: unknown) =>
    api<T>(path, { method: 'DELETE', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }),
  upload: <T>(path: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api<T>(path, { method: 'POST', body: form });
  },
  download: async (path: string, fallbackFilename: string) => {
    const { blob, filename } = await apiBlob(path);
    triggerBrowserDownload(blob, filename ?? fallbackFilename);
  },
};
