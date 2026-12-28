export const CHUNK_RECOVERY_STORAGE_KEY = 'aurelis_chunk_recovery_ts';
export const CHUNK_RECOVERY_COOLDOWN_MS = 10_000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ChunkRecoveryAttemptResult {
  triggered: boolean;
  withinCooldown: boolean;
  retryAfterMs: number;
}

export interface ChunkRecoveryState {
  withinCooldown: boolean;
  lastAttemptMs: number | null;
  retryAfterMs: number;
}

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /loading chunk [\w-]+ failed/i,
  /chunkloaderror/i,
  /loading css chunk [\w-]+ failed/i,
  /unable to preload css/i,
  /dynamically imported module/i,
  /vite:preloaderror/i,
];

export function extractErrorMessage(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (err instanceof Error) {
    return `${err.name}: ${err.message}`;
  }
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (typeof rec.message === 'string') return rec.message;
    if (rec.payload && typeof rec.payload === 'object') {
      return extractErrorMessage(rec.payload);
    }
    if (rec.reason) {
      return extractErrorMessage(rec.reason);
    }
  }
  return String(err);
}

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object' && err !== null) {
    const rec = err as Record<string, unknown>;
    if (rec.type === 'vite:preloadError') return true;
    const name = typeof rec.name === 'string' ? rec.name : '';
    if (name === 'ChunkLoadError') return true;
  }
  const msg = extractErrorMessage(err);
  if (!msg) return false;
  return CHUNK_ERROR_PATTERNS.some((re) => re.test(msg));
}

function getSafeSessionStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function getChunkRecoveryState(
  storage: StorageLike | null = getSafeSessionStorage(),
  nowMs = Date.now(),
  cooldownMs = CHUNK_RECOVERY_COOLDOWN_MS
): ChunkRecoveryState {
  if (!storage) {
    return { withinCooldown: false, lastAttemptMs: null, retryAfterMs: 0 };
  }
  try {
    const raw = storage.getItem(CHUNK_RECOVERY_STORAGE_KEY);
    if (!raw) {
      return { withinCooldown: false, lastAttemptMs: null, retryAfterMs: 0 };
    }
    const lastAttemptMs = Number(raw);
    if (!Number.isFinite(lastAttemptMs) || lastAttemptMs <= 0) {
      storage.removeItem(CHUNK_RECOVERY_STORAGE_KEY);
      return { withinCooldown: false, lastAttemptMs: null, retryAfterMs: 0 };
    }
    const elapsed = nowMs - lastAttemptMs;
    if (elapsed < 0) {
      // System clock moved backwards; reset marker rather than locking recovery
      storage.removeItem(CHUNK_RECOVERY_STORAGE_KEY);
      return { withinCooldown: false, lastAttemptMs: null, retryAfterMs: 0 };
    }
    if (elapsed < cooldownMs) {
      return {
        withinCooldown: true,
        lastAttemptMs,
        retryAfterMs: cooldownMs - elapsed,
      };
    }
    return { withinCooldown: false, lastAttemptMs, retryAfterMs: 0 };
  } catch {
    return { withinCooldown: false, lastAttemptMs: null, retryAfterMs: 0 };
  }
}

export function clearExpiredRecoveryFlag(
  storage: StorageLike | null = getSafeSessionStorage(),
  nowMs = Date.now(),
  cooldownMs = CHUNK_RECOVERY_COOLDOWN_MS
): void {
  if (!storage) return;
  try {
    const raw = storage.getItem(CHUNK_RECOVERY_STORAGE_KEY);
    if (!raw) return;
    const lastAttemptMs = Number(raw);
    if (!Number.isFinite(lastAttemptMs) || nowMs - lastAttemptMs >= cooldownMs) {
      storage.removeItem(CHUNK_RECOVERY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage read/write restrictions
  }
}

export function attemptChunkRecoveryReload(options?: {
  storage?: StorageLike | null;
  nowMs?: number;
  cooldownMs?: number;
  reloadFn?: () => void;
}): ChunkRecoveryAttemptResult {
  const storage = options?.storage === undefined ? getSafeSessionStorage() : options.storage;
  const nowMs = options?.nowMs ?? Date.now();
  const cooldownMs = options?.cooldownMs ?? CHUNK_RECOVERY_COOLDOWN_MS;
  const reloadFn =
    options?.reloadFn ??
    (() => {
      if (typeof window !== 'undefined' && window.location) {
        window.location.reload();
      }
    });

  const state = getChunkRecoveryState(storage, nowMs, cooldownMs);
  if (state.withinCooldown) {
    return {
      triggered: false,
      withinCooldown: true,
      retryAfterMs: state.retryAfterMs,
    };
  }

  if (!storage) {
    // Without persistent tab storage to enforce cooldown, fall back to manual reload screen
    return {
      triggered: false,
      withinCooldown: true,
      retryAfterMs: cooldownMs,
    };
  }

  try {
    storage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(nowMs));
  } catch {
    // If sessionStorage throws (e.g. quota or disabled), refuse automatic reload to prevent reload loops
    return {
      triggered: false,
      withinCooldown: true,
      retryAfterMs: cooldownMs,
    };
  }

  reloadFn();
  return {
    triggered: true,
    withinCooldown: false,
    retryAfterMs: 0,
  };
}

export function notifyRecoveryFallback(reason: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('aurelis:chunk-recovery-fallback', {
      detail: {
        message: reason,
        timestamp: Date.now(),
      },
    })
  );
}

let listenersRegistered = false;

export function registerChunkRecoveryHandlers(): () => void {
  if (typeof window === 'undefined' || listenersRegistered) {
    return () => {};
  }
  listenersRegistered = true;

  // Clean up stale cooldown flags only if > 10s have genuinely elapsed
  clearExpiredRecoveryFlag();

  const handleChunkFailure = (err: unknown, preventDefault?: () => void) => {
    if (!isChunkLoadError(err)) return;
    preventDefault?.();
    const result = attemptChunkRecoveryReload();
    if (!result.triggered) {
      notifyRecoveryFallback(extractErrorMessage(err) || 'Application update requires a manual refresh.');
    }
  };

  const onPreloadError = (event: Event) => {
    const customEvent = event as CustomEvent & { payload?: unknown };
    event.preventDefault();
    const result = attemptChunkRecoveryReload();
    if (!result.triggered) {
      notifyRecoveryFallback(
        extractErrorMessage(customEvent.payload) || 'A newer application deployment is active. Please reload.'
      );
    }
  };

  const onWindowError = (event: ErrorEvent) => {
    const target = event.target as HTMLElement | null;
    if (target && target.tagName === 'SCRIPT') {
      const src = (target as HTMLScriptElement).src || '';
      if (src.includes('/assets/') || src.endsWith('.js') || src.endsWith('.mjs')) {
        event.preventDefault();
        const result = attemptChunkRecoveryReload();
        if (!result.triggered) {
          notifyRecoveryFallback(`Failed to load updated module asset (${src.split('/').pop() || 'chunk'}).`);
        }
        return;
      }
    }
    handleChunkFailure(event.error || event.message, () => event.preventDefault());
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    handleChunkFailure(event.reason, () => event.preventDefault());
  };

  window.addEventListener('vite:preloadError', onPreloadError);
  window.addEventListener('error', onWindowError, true);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    window.removeEventListener('vite:preloadError', onPreloadError);
    window.removeEventListener('error', onWindowError, true);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    listenersRegistered = false;
  };
}
