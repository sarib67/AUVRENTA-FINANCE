export class ApiError extends Error {
  status: number;
  detail: string;
  code?: string;

  constructor(status: number, detail: string, code?: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
    this.code = code;
  }
}

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const DEFAULT_TIMEOUT_MS = 20_000;

interface CachedEntry {
  data: unknown;
  expiresAt: number;
}

/**
 * Safe read-only reference/summary TTL rules (in milliseconds).
 * Transactional balances and ledger writes are intentionally NEVER cached across mutations.
 */
const SAFE_GET_CACHE_TTL_MS: Array<{ prefix: string; ttlMs: number }> = [
  { prefix: '/tools/fx-rates', ttlMs: 60_000 },
  { prefix: '/tools/fx-sparklines', ttlMs: 120_000 },
  { prefix: '/tools/fx-history', ttlMs: 120_000 },
  { prefix: '/workspaces', ttlMs: 15_000 },
  { prefix: '/investments', ttlMs: 15_000 },
  { prefix: '/analytics/overview', ttlMs: 15_000 },
  { prefix: '/analytics/revenue', ttlMs: 15_000 },
  { prefix: '/analytics/cashflow', ttlMs: 15_000 },
  { prefix: '/payments', ttlMs: 10_000 },
  { prefix: '/clients', ttlMs: 15_000 },
  { prefix: '/accounts', ttlMs: 10_000 },
];

function getSafeCacheTtl(path: string): number {
  if (path.includes('refresh=1') || path.includes('refresh=true')) return 0;
  for (const rule of SAFE_GET_CACHE_TTL_MS) {
    if (path.startsWith(rule.prefix)) return rule.ttlMs;
  }
  return 0;
}

class ApiClient {
  private accessToken: string | null = null;
  private onUnauthorized: (() => void) | null = null;
  private inFlightGets = new Map<string, Promise<unknown>>();
  private getCache = new Map<string, CachedEntry>();
  private refreshPromise: Promise<string | null> | null = null;

  setToken(token: string | null) {
    if (this.accessToken !== token) {
      this.clearCache();
    }
    this.accessToken = token;
  }

  getToken(): string | null {
    return this.accessToken;
  }

  setUnauthorizedHandler(handler: () => void) {
    this.onUnauthorized = handler;
  }

  clearCache() {
    this.getCache.clear();
    this.inFlightGets.clear();
  }

  invalidatePrefix(prefix: string) {
    for (const key of this.getCache.keys()) {
      if (key.startsWith(prefix)) this.getCache.delete(key);
    }
  }

  async request<T>(
    path: string,
    options: RequestInit & { timeoutMs?: number } = {},
    allowRefresh = true
  ): Promise<T> {
    const method = (options.method || 'GET').toUpperCase();

    // Serve safe cached GET entries immediately (skipped when caller supplies custom AbortSignal)
    if (method === 'GET' && !options.signal) {
      const ttl = getSafeCacheTtl(path);
      if (ttl > 0) {
        const hit = this.getCache.get(path);
        if (hit && hit.expiresAt > Date.now()) {
          return hit.data as T;
        }
      }

      // Deduplicate concurrent identical GET requests
      const existing = this.inFlightGets.get(path);
      if (existing) {
        return existing as Promise<T>;
      }
    }

    const execute = async (): Promise<T> => {
      const headers = new Headers(options.headers || {});
      if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
        headers.set('Content-Type', 'application/json');
      }
      if (this.accessToken) {
        headers.set('Authorization', `Bearer ${this.accessToken}`);
      }

      const timeoutCtrl = new AbortController();
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const timer = window.setTimeout(() => timeoutCtrl.abort(), timeoutMs);
      const callerSignal = options.signal;
      const onCallerAbort = () => timeoutCtrl.abort();
      if (callerSignal) {
        if (callerSignal.aborted) timeoutCtrl.abort();
        else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      }

      let res: Response;
      try {
        res = await fetch(`${API_BASE}${path}`, {
          ...options,
          headers,
          credentials: 'include',
          signal: timeoutCtrl.signal,
        });
      } finally {
        window.clearTimeout(timer);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
      }

      if (res.status === 401 && allowRefresh && !path.startsWith('/auth/')) {
        try {
          const refreshed = await this.refreshAccessToken();
          if (refreshed) {
            return this.request<T>(path, options, false);
          }
        } catch {
          // Refresh failed
        }
        this.accessToken = null;
        this.clearCache();
        this.onUnauthorized?.();
        throw new ApiError(401, 'Your session has expired. Please sign in again.');
      }

      if (!res.ok) {
        let detail = `Request failed (${res.status})`;
        let code: string | undefined;
        try {
          const body = await res.json();
          detail = body?.detail || body?.message || detail;
          if (typeof body?.code === 'string') code = body.code;
        } catch {
          // Ignore parse failure
        }
        throw new ApiError(res.status, detail, code);
      }

      const contentType = res.headers.get('content-type') || '';
      const parsed = contentType.includes('text/csv')
        ? ((await res.text()) as unknown as T)
        : ((await res.json()) as T);

      if (method === 'GET') {
        const ttl = getSafeCacheTtl(path);
        if (ttl > 0) {
          this.getCache.set(path, { data: parsed, expiresAt: Date.now() + ttl });
        }
      } else {
        // Any mutation clears read caches so subsequent views never show stale data
        this.getCache.clear();
      }

      return parsed;
    };

    if (method === 'GET' && !options.signal) {
      const promise = execute().finally(() => {
        this.inFlightGets.delete(path);
      });
      this.inFlightGets.set(path, promise);
      return promise;
    }

    return execute();
  }

  async refreshAccessToken(): Promise<string | null> {
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { access_token?: string };
        if (data.access_token) {
          this.accessToken = data.access_token;
          return data.access_token;
        }
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();
    return this.refreshPromise;
  }

  get<T>(path: string, options: RequestInit = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  post<T>(path: string, body?: unknown, options: { timeoutMs?: number; headers?: HeadersInit } = {}): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  }
}

export const apiClient = new ApiClient();
