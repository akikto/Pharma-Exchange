import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient, clearTokens, refreshSession, setTokens, setUnauthorizedHandler } from '@/lib/api';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('API session handling', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const onUnauthorized = vi.fn();
  const callsTo = (path: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(path)).length;

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    onUnauthorized.mockReset();
    setUnauthorizedHandler(onUnauthorized);
    clearTokens();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reports wrong credentials as such, without ending a session', async () => {
    fetchMock.mockResolvedValue(json(401, { error: 'Invalid credentials' }));
    await expect(apiClient.post('/auth/login', {})).rejects.toThrow('Invalid credentials');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('refreshes once when several requests expire together', async () => {
    setTokens('old', 'refresh-1');
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/auth/refresh')) return json(200, { accessToken: 'new', refreshToken: 'refresh-2' });
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new' ? json(200, { ok: true }) : json(401, {});
    });
    const results = await Promise.all([apiClient.get('/cart'), apiClient.get('/orders'), apiClient.get('/notifications')]);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(callsTo('/auth/refresh')).toBe(1);
  });

  it('keeps the session when the server is down', async () => {
    setTokens('old', 'refresh-1');
    fetchMock.mockImplementation(async (url) =>
      String(url).endsWith('/auth/refresh') ? json(503, {}) : json(401, {}));
    await expect(apiClient.get('/cart')).rejects.toMatchObject({ code: 'NETWORK_ERROR' } satisfies Partial<ApiError>);
    expect(localStorage.getItem('pharmex_refresh')).toBe('refresh-1');
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(await refreshSession()).toBe('unavailable');
  });

  it('ends the session once when the refresh token is rejected', async () => {
    setTokens('old', 'refresh-1');
    fetchMock.mockImplementation(async () => json(401, {}));
    await expect(apiClient.get('/cart')).rejects.toThrow('Session expired');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('pharmex_refresh')).toBeNull();
  });
});
