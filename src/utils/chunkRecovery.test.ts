import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  attemptChunkRecoveryReload,
  CHUNK_RECOVERY_COOLDOWN_MS,
  CHUNK_RECOVERY_STORAGE_KEY,
  clearExpiredRecoveryFlag,
  getChunkRecoveryState,
  isChunkLoadError,
  type StorageLike,
} from './chunkRecovery.ts';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

describe('Deployment chunk-load error recovery & 10s cooldown protection', () => {
  it('recognizes Vite, React lazy, Chromium, Firefox, and Safari chunk-load errors', () => {
    assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: https://app/assets/Dash-abc.js')), true);
    assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
    assert.equal(isChunkLoadError(new Error('ChunkLoadError: Loading chunk 12 failed.')), true);
    assert.equal(isChunkLoadError({ type: 'vite:preloadError', payload: new Error('network 404') }), true);
    assert.equal(isChunkLoadError(new Error('Validation error: Amount must be positive')), false);
  });

  it('allows one automatic reload, blocks rapid retries inside 10 seconds, and permits retry after 10 seconds', () => {
    const storage = createMemoryStorage();
    let reloadCount = 0;
    const t0 = 1_700_000_000_000;

    // 1. Initial stale chunk failure triggers automatic reload once and writes timestamp
    const first = attemptChunkRecoveryReload({
      storage,
      nowMs: t0,
      reloadFn: () => {
        reloadCount += 1;
      },
    });
    assert.equal(first.triggered, true);
    assert.equal(first.withinCooldown, false);
    assert.equal(reloadCount, 1);
    assert.equal(storage.getItem(CHUNK_RECOVERY_STORAGE_KEY), String(t0));

    // 2. Repeated failure 4s later is blocked (prevents infinite reload loop)
    const second = attemptChunkRecoveryReload({
      storage,
      nowMs: t0 + 4_000,
      reloadFn: () => {
        reloadCount += 1;
      },
    });
    assert.equal(second.triggered, false);
    assert.equal(second.withinCooldown, true);
    assert.equal(second.retryAfterMs, 6_000);
    assert.equal(reloadCount, 1);

    // 3. Clearing flag inside cooldown must keep the marker intact
    clearExpiredRecoveryFlag(storage, t0 + 5_000);
    assert.equal(storage.getItem(CHUNK_RECOVERY_STORAGE_KEY), String(t0));

    // 4. Failure after >= 10 seconds clears cooldown and triggers recovery again
    const third = attemptChunkRecoveryReload({
      storage,
      nowMs: t0 + CHUNK_RECOVERY_COOLDOWN_MS,
      reloadFn: () => {
        reloadCount += 1;
      },
    });
    assert.equal(third.triggered, true);
    assert.equal(third.withinCooldown, false);
    assert.equal(reloadCount, 2);

    const state = getChunkRecoveryState(storage, t0 + CHUNK_RECOVERY_COOLDOWN_MS + 100);
    assert.equal(state.withinCooldown, true);
  });

  it('refuses automatic reload when sessionStorage is unavailable so loops cannot happen', () => {
    let reloadCount = 0;
    const res = attemptChunkRecoveryReload({
      storage: null,
      nowMs: 1_700_000_000_000,
      reloadFn: () => {
        reloadCount += 1;
      },
    });
    assert.equal(res.triggered, false);
    assert.equal(res.withinCooldown, true);
    assert.equal(reloadCount, 0);
  });
});
