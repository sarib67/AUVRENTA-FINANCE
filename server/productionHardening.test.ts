import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { test } from 'node:test';
import express from 'express';
import {
  hashPassword,
  hashPasswordArgon2id,
  hasPermission,
  normalizeAppRole,
  requirePermission,
  signAccessToken,
  verifyPasswordAsync,
} from './auth.ts';
import { AppCache } from './cache.ts';
import { db, initSchema } from './db.ts';
import { evaluateAllFeatureFlags, isFeatureFlagEnabled, listFeatureFlags, setFeatureFlag } from './featureFlags.ts';
import { AsyncJobQueue } from './jobQueue.ts';
import { negotiateCompression, responseCompressionMiddleware } from './middleware/security.ts';
import {
  ApiLatencyTracker,
  calculatePercentile,
  formatStructuredLog,
  normalizeRoutePattern,
  observabilityMiddleware,
  parseOrCreateTraceContext,
} from './observability.ts';
import { getAuthCookieOptions } from './otpService.ts';
import { CircuitBreaker, CircuitBreakerOpenError } from './resilience.ts';
import { apiRouter } from './routes/api.ts';

initSchema();

function startTestServer(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('Argon2id hashing verifies cleanly and migrates legacy scrypt hashes', async () => {
  const argonHash = await hashPasswordArgon2id('Auvrenta!2026');
  assert.ok(argonHash.startsWith('$argon2id$v=19$m=65536,t=2,p=1$'));

  const okCheck = await verifyPasswordAsync('Auvrenta!2026', argonHash);
  assert.equal(okCheck.ok, true);
  assert.equal(okCheck.needsRehash, false);

  const badCheck = await verifyPasswordAsync('WrongPassword1!', argonHash);
  assert.equal(badCheck.ok, false);
  assert.equal(badCheck.needsRehash, false);

  const tamperedCheck = await verifyPasswordAsync('Auvrenta!2026', '$argon2id$broken');
  assert.equal(tamperedCheck.ok, false);

  const legacyScrypt = hashPassword('LegacyPass99');
  const legacyCheck = await verifyPasswordAsync('LegacyPass99', legacyScrypt);
  assert.equal(legacyCheck.ok, true);
  assert.equal(legacyCheck.needsRehash, true);

  const legacyWrong = await verifyPasswordAsync('Nope1234', legacyScrypt);
  assert.equal(legacyWrong.ok, false);
  assert.equal(legacyWrong.needsRehash, false);
});

test('AppCache supports LRU eviction, getOrSet, prefix invalidation, and stats', async () => {
  const cache = new AppCache({ maxEntries: 3, prefix: 'test:cache:', redisUrl: '' });
  let loads = 0;

  const first = await cache.getOrSet('analytics:1:overview', 60, () => {
    loads += 1;
    return { total: 42 };
  });
  const second = await cache.getOrSet('analytics:1:overview', 60, () => {
    loads += 1;
    return { total: 99 };
  });
  assert.deepEqual(first, { total: 42 });
  assert.deepEqual(second, { total: 42 });
  assert.equal(loads, 1);

  await cache.set('analytics:1:revenue', { total: 10 }, 60);
  await cache.set('analytics:2:overview', { total: 20 }, 60);
  // Adding 4th entry evicts oldest (analytics:1:overview)
  await cache.set('analytics:3:overview', { total: 30 }, 60);
  assert.equal(await cache.get('analytics:1:overview'), null);

  const removed = await cache.delByPrefix('analytics:2:');
  assert.equal(removed, 1);
  assert.equal(await cache.get('analytics:2:overview'), null);

  const stats = cache.getStats();
  assert.equal(stats.backend, 'memory');
  assert.ok(stats.hits >= 1);
  assert.ok(stats.misses >= 1);
  await cache.close();
});

test('Brotli compression is negotiated ahead of gzip and compresses large JSON responses', async () => {
  assert.equal(negotiateCompression('gzip, deflate, br'), 'br');
  assert.equal(negotiateCompression('gzip, deflate'), 'gzip');
  assert.equal(negotiateCompression('identity'), null);

  const app = express();
  app.use(responseCompressionMiddleware);
  app.get('/payload', (_req, res) => {
    res.json({ items: Array.from({ length: 120 }, (_, i) => ({ id: i, label: 'Auvrenta Treasury Entry' })) });
  });

  const { server, baseUrl } = await startTestServer(app);
  try {
    const brRes = await new Promise<{ encoding: string | undefined; decoded: string }>((resolve, reject) => {
      const req = http.request(`${baseUrl}/payload`, { headers: { 'Accept-Encoding': 'br, gzip' } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const decoded = zlib.brotliDecompressSync(buf).toString('utf8');
          resolve({ encoding: res.headers['content-encoding'], decoded });
        });
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(brRes.encoding, 'br');
    assert.equal(JSON.parse(brRes.decoded).items.length, 120);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test('CircuitBreaker transitions closed -> open -> half_open -> closed cleanly', async () => {
  let now = 1000;
  const breaker = new CircuitBreaker({ name: 'test-upstream', failureThreshold: 2, resetTimeoutMs: 5000 });

  assert.equal(breaker.getState(now), 'closed');
  await assert.rejects(() =>
    breaker.execute(async () => {
      throw new Error('boom1');
    }, () => now)
  );
  await assert.rejects(() =>
    breaker.execute(async () => {
      throw new Error('boom2');
    }, () => now)
  );
  assert.equal(breaker.getState(now), 'open');

  await assert.rejects(
    () => breaker.execute(async () => 'should not run', () => now),
    CircuitBreakerOpenError
  );

  now += 5001;
  assert.equal(breaker.getState(now), 'half_open');
  const recovered = await breaker.execute(async () => 'ok', () => now);
  assert.equal(recovered, 'ok');
  assert.equal(breaker.getState(now), 'closed');
  assert.equal(breaker.getSnapshot().total_short_circuits, 1);
});

test('Observability parses W3C traceparent, redacts structured logs, and computes p50/p95/p99', () => {
  const incomingTrace = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
  const ctx = parseOrCreateTraceContext(incomingTrace, 'req-abc-123');
  assert.equal(ctx.traceId, '4bf92f3577b34da6a3ce929d0e0e4736');
  assert.equal(ctx.parentSpanId, '00f067aa0ba902b7');
  assert.equal(ctx.requestId, 'req-abc-123');
  assert.match(ctx.traceparent, /^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);

  assert.equal(normalizeRoutePattern('/api/v1/payments/12345?foo=bar'), '/api/v1/payments/:id');
  assert.equal(calculatePercentile([1, 2, 3, 4, 5, 100], 95), 100);
  assert.equal(calculatePercentile([10, 20, 30, 40], 50), 20);

  const tracker = new ApiLatencyTracker();
  [5, 10, 15, 20, 25, 120].forEach((ms) => tracker.record('GET /api/v1/payments', ms, 200));
  tracker.record('GET /api/v1/payments', 200, 500);
  const summary = tracker.getSummary();
  assert.equal(summary.total_requests, 7);
  assert.equal(summary.total_errors_5xx, 1);
  assert.ok(summary.global_p95_ms >= 120);

  const jsonLine = formatStructuredLog('error', 'Bearer secret_tok_123 failed', {
    password: 'supersecretpassword',
    user_email: 'alice@example.com',
  });
  const parsed = JSON.parse(jsonLine) as Record<string, unknown>;
  assert.equal(parsed.service, 'auvrenta');
  assert.equal(parsed.password, '[REDACTED]');
  assert.ok(!jsonLine.includes('supersecretpassword'));
  assert.ok(!jsonLine.includes('alice@example.com'));
});

test('AsyncJobQueue enforces retries, idempotency deduplication, and drains cleanly', async () => {
  const queue = new AsyncJobQueue({ concurrency: 2 });
  let attempts = 0;

  const first = queue.enqueue(
    { name: 'flaky_job', idempotencyKey: 'job-key-1', maxRetries: 2, baseDelayMs: 25 },
    async () => {
      attempts += 1;
      if (attempts < 2) throw new Error('transient');
    }
  );
  const duplicate = queue.enqueue(
    { name: 'flaky_job', idempotencyKey: 'job-key-1', maxRetries: 2, baseDelayMs: 25 },
    async () => {
      attempts += 100;
    }
  );

  assert.equal(first.accepted, true);
  assert.equal(duplicate.accepted, false);

  await queue.drain(2000);
  assert.equal(attempts, 2);
  const stats = queue.getStats();
  assert.equal(stats.completed, 1);
  assert.equal(stats.retried, 1);
  assert.equal(stats.deduplicated, 1);
});

test('RBAC role permissions, secure cookie Partitioned flag, and feature flags work end-to-end', async () => {
  assert.equal(normalizeAppRole('Managing Director'), 'owner');
  assert.equal(normalizeAppRole('CFO'), 'admin');
  assert.equal(normalizeAppRole('Treasury Analyst'), 'analyst');
  assert.equal(normalizeAppRole('Read Only Guest'), 'viewer');
  assert.equal(hasPermission('Owner', 'ops:metrics'), true);
  assert.equal(hasPermission('Viewer', 'ops:metrics'), false);

  const httpsCookieOpts = getAuthCookieOptions(
    { secure: true, headers: { 'x-forwarded-proto': 'https' } } as never,
    1000
  );
  assert.equal(httpsCookieOpts.httpOnly, true);
  assert.equal(httpsCookieOpts.secure, true);
  assert.equal(httpsCookieOpts.sameSite, 'none');
  assert.equal((httpsCookieOpts as { partitioned?: boolean }).partitioned, true);

  // Unknown flag returns null
  assert.equal(setFeatureFlag('nonexistent_flag', false, null), null);
  assert.ok(setFeatureFlag('live_fx_rates', false, null));
  assert.equal(isFeatureFlagEnabled('live_fx_rates'), false);
  process.env.FF_LIVE_FX_RATES = 'true';
  assert.equal(isFeatureFlagEnabled('live_fx_rates'), true);
  assert.equal(listFeatureFlags().find((f) => f.key === 'live_fx_rates')?.source, 'env');
  delete process.env.FF_LIVE_FX_RATES;
  setFeatureFlag('live_fx_rates', true, null);
  assert.equal(evaluateAllFeatureFlags().live_fx_rates, true);

  // Integration check on apiRouter: viewer blocked (403) on /ops/metrics, owner allowed (200)
  const stamp = Date.now();
  const viewerEmail = `viewer-${stamp}@example.com`;
  const ownerEmail = `owner-${stamp}@example.com`;
  const viewerIns = db
    .prepare(
      `INSERT INTO users (email, full_name, company_name, role, password_hash, avatar_initials, email_verified)
       VALUES (?, 'Viewer User', 'Test Co', 'Viewer', ?, 'VU', 1)`
    )
    .run(viewerEmail, hashPassword('ViewerPass1!'));
  const ownerIns = db
    .prepare(
      `INSERT INTO users (email, full_name, company_name, role, password_hash, avatar_initials, email_verified)
       VALUES (?, 'Owner User', 'Test Co', 'Owner', ?, 'OU', 1)`
    )
    .run(ownerEmail, hashPassword('OwnerPass1!'));

  const viewerId = Number(viewerIns.lastInsertRowid);
  const ownerId = Number(ownerIns.lastInsertRowid);
  const viewerToken = signAccessToken(viewerId, viewerEmail);
  const ownerToken = signAccessToken(ownerId, ownerEmail);

  const app = express();
  app.use(express.json());
  app.use(observabilityMiddleware);
  app.use('/api/v1', apiRouter);

  const { server, baseUrl } = await startTestServer(app);
  try {
    const viewerMetrics = await fetch(`${baseUrl}/api/v1/ops/metrics`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
    });
    assert.equal(viewerMetrics.status, 403);
    assert.ok(viewerMetrics.headers.get('traceparent'));
    assert.ok(viewerMetrics.headers.get('x-request-id'));

    const ownerMetrics = await fetch(`${baseUrl}/api/v1/ops/metrics`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerMetrics.status, 200);
    const metricsJson = (await ownerMetrics.json()) as { latency: { total_requests: number }; cache: { backend: string } };
    assert.ok(typeof metricsJson.latency.total_requests === 'number');
    assert.equal(metricsJson.cache.backend, 'memory');

    const paginatedPayments = await fetch(`${baseUrl}/api/v1/payments?page=1&limit=5`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(paginatedPayments.status, 200);
    const payJson = (await paginatedPayments.json()) as { payments: unknown[]; pagination: { limit: number; has_more: boolean } };
    assert.ok(Array.isArray(payJson.payments));
    assert.equal(payJson.pagination.limit, 5);
    assert.equal(payJson.pagination.has_more, false);

    // Ensure middleware helper itself blocks unauthorized role directly
    let nextCalled = false;
    let statusSent = 0;
    requirePermission('ops:backups')(
      { user: { role: 'Viewer' } } as never,
      {
        status(code: number) {
          statusSent = code;
          return { json() {} };
        },
      } as never,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, false);
    assert.equal(statusSent, 403);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(viewerId, ownerId);
  }
});
