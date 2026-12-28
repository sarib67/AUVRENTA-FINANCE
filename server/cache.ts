import Redis from 'ioredis';

export interface CacheStats {
  backend: 'redis' | 'memory';
  redis_connected: boolean;
  entries: number;
  hits: number;
  misses: number;
  sets: number;
  invalidations: number;
  hit_rate: number;
}

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

const DEFAULT_MAX_ENTRIES = 1000;
const DEFAULT_PREFIX = 'auvrenta:cache:';

export class AppCache {
  private readonly memory = new Map<string, MemoryEntry>();
  private readonly maxEntries: number;
  private readonly prefix: string;
  private redis: Redis | null = null;
  private redisReady = false;
  private hits = 0;
  private misses = 0;
  private sets = 0;
  private invalidations = 0;

  constructor(options: { maxEntries?: number; prefix?: string; redisUrl?: string } = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.prefix = options.prefix ?? DEFAULT_PREFIX;
    const rawUrl = (options.redisUrl ?? process.env.REDIS_URL ?? '').trim();
    if (rawUrl && /^rediss?:\/\//i.test(rawUrl)) {
      this.initRedis(rawUrl);
    }
  }

  private initRedis(url: string): void {
    try {
      const client = new Redis(url, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2500,
        enableOfflineQueue: false,
        lazyConnect: true,
        retryStrategy: (times) => (times > 3 ? null : Math.min(times * 500, 2000)),
      });
      client.on('ready', () => {
        this.redisReady = true;
      });
      client.on('error', () => {
        this.redisReady = false;
      });
      client.on('end', () => {
        this.redisReady = false;
      });
      this.redis = client;
      void client.connect().catch(() => {
        this.redisReady = false;
      });
    } catch {
      this.redis = null;
      this.redisReady = false;
    }
  }

  private fullKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  private evictIfNeeded(nowMs = Date.now()): void {
    if (this.memory.size < this.maxEntries) return;
    for (const [k, entry] of this.memory.entries()) {
      if (entry.expiresAt <= nowMs) {
        this.memory.delete(k);
      }
    }
    while (this.memory.size >= this.maxEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey === undefined) break;
      this.memory.delete(oldestKey);
    }
  }

  async get<T>(key: string): Promise<T | null> {
    const namespaced = this.fullKey(key);
    if (this.redis && this.redisReady) {
      try {
        const raw = await this.redis.get(namespaced);
        if (raw !== null) {
          this.hits += 1;
          return JSON.parse(raw) as T;
        }
        this.misses += 1;
        return null;
      } catch {
        this.redisReady = false;
      }
    }

    const entry = this.memory.get(namespaced);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (entry.expiresAt <= Date.now()) {
      this.memory.delete(namespaced);
      this.misses += 1;
      return null;
    }
    // Refresh LRU order
    this.memory.delete(namespaced);
    this.memory.set(namespaced, entry);
    this.hits += 1;
    return JSON.parse(entry.value) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds = 30): Promise<void> {
    const ttl = Math.max(1, Math.floor(ttlSeconds));
    const namespaced = this.fullKey(key);
    const serialized = JSON.stringify(value);
    this.sets += 1;

    if (this.redis && this.redisReady) {
      try {
        await this.redis.set(namespaced, serialized, 'EX', ttl);
        return;
      } catch {
        this.redisReady = false;
      }
    }

    const nowMs = Date.now();
    this.evictIfNeeded(nowMs);
    this.memory.delete(namespaced);
    this.memory.set(namespaced, {
      value: serialized,
      expiresAt: nowMs + ttl * 1000,
    });
  }

  async getOrSet<T>(key: string, ttlSeconds: number, loader: () => T | Promise<T>): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) return cached;
    const loaded = await loader();
    await this.set(key, loaded, ttlSeconds);
    return loaded;
  }

  async del(key: string): Promise<void> {
    const namespaced = this.fullKey(key);
    this.invalidations += 1;
    this.memory.delete(namespaced);
    if (this.redis && this.redisReady) {
      try {
        await this.redis.del(namespaced);
      } catch {
        this.redisReady = false;
      }
    }
  }

  async delByPrefix(prefix: string): Promise<number> {
    const fullPrefix = this.fullKey(prefix);
    let removed = 0;

    for (const key of Array.from(this.memory.keys())) {
      if (key.startsWith(fullPrefix)) {
        this.memory.delete(key);
        removed += 1;
      }
    }

    if (this.redis && this.redisReady) {
      try {
        let cursor = '0';
        const matchPattern = `${fullPrefix}*`;
        do {
          const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', matchPattern, 'COUNT', 100);
          cursor = nextCursor;
          if (keys.length > 0) {
            removed += await this.redis.del(...keys);
          }
        } while (cursor !== '0');
      } catch {
        this.redisReady = false;
      }
    }

    if (removed > 0) this.invalidations += removed;
    return removed;
  }

  getStats(): CacheStats {
    const total = this.hits + this.misses;
    return {
      backend: this.redis && this.redisReady ? 'redis' : 'memory',
      redis_connected: Boolean(this.redis && this.redisReady),
      entries: this.memory.size,
      hits: this.hits,
      misses: this.misses,
      sets: this.sets,
      invalidations: this.invalidations,
      hit_rate: total > 0 ? Number((this.hits / total).toFixed(3)) : 0,
    };
  }

  async ping(): Promise<{ ok: boolean; backend: 'redis' | 'memory' }> {
    if (this.redis && this.redisReady) {
      try {
        const res = await this.redis.ping();
        return { ok: res === 'PONG', backend: 'redis' };
      } catch {
        this.redisReady = false;
      }
    }
    return { ok: true, backend: 'memory' };
  }

  async close(): Promise<void> {
    this.memory.clear();
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
      this.redis = null;
      this.redisReady = false;
    }
  }
}

export const appCache = new AppCache();

export function invalidateUserAnalyticsCache(userId: number): void {
  void appCache.delByPrefix(`analytics:${userId}:`);
}
