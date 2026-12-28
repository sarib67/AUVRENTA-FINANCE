import { randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { redactSensitiveText } from './errorTracking.ts';

export type LogLevel = 'info' | 'warn' | 'error';

export interface TraceContext {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  traceparent: string;
  requestId: string;
}

export interface TracedRequest extends Request {
  traceContext?: TraceContext;
}

const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i;
const ALL_ZEROS_32 = '0'.repeat(32);
const ALL_ZEROS_16 = '0'.repeat(16);

export function parseOrCreateTraceContext(
  traceparentHeader: string | undefined,
  requestIdHeader: string | undefined
): TraceContext {
  const spanId = randomBytes(8).toString('hex');
  const rawTraceparent = (traceparentHeader || '').trim();
  const match = TRACEPARENT_RE.exec(rawTraceparent);

  let traceId: string;
  let parentSpanId: string | undefined;

  if (match && match[1] !== ALL_ZEROS_32 && match[2] !== ALL_ZEROS_16) {
    traceId = match[1].toLowerCase();
    parentSpanId = match[2].toLowerCase();
  } else {
    traceId = randomBytes(16).toString('hex');
  }

  const rawReqId = (requestIdHeader || '').trim().replace(/[^A-Za-z0-9\-_.:]/g, '').slice(0, 64);
  const requestId = rawReqId || spanId;

  return {
    traceId,
    spanId,
    ...(parentSpanId ? { parentSpanId } : {}),
    traceparent: `00-${traceId}-${spanId}-01`,
    requestId,
  };
}

export function normalizeRoutePattern(rawPath: string): string {
  const clean = (rawPath || '/').split('?')[0] || '/';
  return clean
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:uuid')
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .slice(0, 100);
}

interface RouteMetricBucket {
  route: string;
  count: number;
  error_4xx: number;
  error_5xx: number;
  samples: number[];
  sampleCursor: number;
  totalDurationMs: number;
}

const MAX_SAMPLES_PER_ROUTE = 256;
const MAX_ROUTES_TRACKED = 120;

export function calculatePercentile(sortedValues: number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return Number(sortedValues[0].toFixed(2));
  const clamped = Math.max(0, Math.min(100, percentile));
  const rank = Math.ceil((clamped / 100) * sortedValues.length) - 1;
  const idx = Math.max(0, Math.min(sortedValues.length - 1, rank));
  return Number(sortedValues[idx].toFixed(2));
}

export interface LatencySummary {
  total_requests: number;
  total_errors_5xx: number;
  total_errors_4xx: number;
  global_p50_ms: number;
  global_p95_ms: number;
  global_p99_ms: number;
  global_avg_ms: number;
  routes: Array<{
    route: string;
    count: number;
    error_4xx: number;
    error_5xx: number;
    avg_ms: number;
    p50_ms: number;
    p95_ms: number;
    p99_ms: number;
  }>;
}

export class ApiLatencyTracker {
  private readonly buckets = new Map<string, RouteMetricBucket>();
  private readonly globalSamples: number[] = [];
  private globalCursor = 0;
  private totalRequests = 0;
  private totalErrors4xx = 0;
  private totalErrors5xx = 0;
  private totalDurationMs = 0;

  record(routeKey: string, durationMs: number, statusCode: number): void {
    const safeDuration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    this.totalRequests += 1;
    this.totalDurationMs += safeDuration;
    if (statusCode >= 500) this.totalErrors5xx += 1;
    else if (statusCode >= 400) this.totalErrors4xx += 1;

    if (this.globalSamples.length < MAX_SAMPLES_PER_ROUTE * 4) {
      this.globalSamples.push(safeDuration);
    } else {
      this.globalSamples[this.globalCursor] = safeDuration;
      this.globalCursor = (this.globalCursor + 1) % this.globalSamples.length;
    }

    let bucket = this.buckets.get(routeKey);
    if (!bucket) {
      if (this.buckets.size >= MAX_ROUTES_TRACKED) return;
      bucket = {
        route: routeKey,
        count: 0,
        error_4xx: 0,
        error_5xx: 0,
        samples: [],
        sampleCursor: 0,
        totalDurationMs: 0,
      };
      this.buckets.set(routeKey, bucket);
    }

    bucket.count += 1;
    bucket.totalDurationMs += safeDuration;
    if (statusCode >= 500) bucket.error_5xx += 1;
    else if (statusCode >= 400) bucket.error_4xx += 1;

    if (bucket.samples.length < MAX_SAMPLES_PER_ROUTE) {
      bucket.samples.push(safeDuration);
    } else {
      bucket.samples[bucket.sampleCursor] = safeDuration;
      bucket.sampleCursor = (bucket.sampleCursor + 1) % MAX_SAMPLES_PER_ROUTE;
    }
  }

  getSummary(): LatencySummary {
    const globalSorted = [...this.globalSamples].sort((a, b) => a - b);
    const routes = Array.from(this.buckets.values())
      .map((b) => {
        const sorted = [...b.samples].sort((a, b2) => a - b2);
        return {
          route: b.route,
          count: b.count,
          error_4xx: b.error_4xx,
          error_5xx: b.error_5xx,
          avg_ms: b.count > 0 ? Number((b.totalDurationMs / b.count).toFixed(2)) : 0,
          p50_ms: calculatePercentile(sorted, 50),
          p95_ms: calculatePercentile(sorted, 95),
          p99_ms: calculatePercentile(sorted, 99),
        };
      })
      .sort((a, b) => b.p95_ms - a.p95_ms)
      .slice(0, 30);

    return {
      total_requests: this.totalRequests,
      total_errors_5xx: this.totalErrors5xx,
      total_errors_4xx: this.totalErrors4xx,
      global_p50_ms: calculatePercentile(globalSorted, 50),
      global_p95_ms: calculatePercentile(globalSorted, 95),
      global_p99_ms: calculatePercentile(globalSorted, 99),
      global_avg_ms: this.totalRequests > 0 ? Number((this.totalDurationMs / this.totalRequests).toFixed(2)) : 0,
      routes,
    };
  }

  reset(): void {
    this.buckets.clear();
    this.globalSamples.length = 0;
    this.globalCursor = 0;
    this.totalRequests = 0;
    this.totalErrors4xx = 0;
    this.totalErrors5xx = 0;
    this.totalDurationMs = 0;
  }
}

export const apiLatencyTracker = new ApiLatencyTracker();

function sanitizeMetaValue(value: unknown): unknown {
  if (typeof value === 'string') return redactSensitiveText(value, 240);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 10).map(sanitizeMetaValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      if (/(password|secret|token|cookie|authorization|api_?key)/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeMetaValue(v);
      }
    }
    return out;
  }
  return String(value);
}

export function formatStructuredLog(
  level: LogLevel,
  message: string,
  meta: Record<string, unknown> = {}
): string {
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    service: 'auvrenta',
    message: redactSensitiveText(message, 320),
    ...(sanitizeMetaValue(meta) as Record<string, unknown>),
  };
  return JSON.stringify(payload);
}

export function logStructured(level: LogLevel, message: string, meta: Record<string, unknown> = {}): void {
  if (process.env.NODE_ENV === 'test' && process.env.LOG_IN_TESTS !== 'true') return;
  const line = formatStructuredLog(level, message, meta);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function observabilityMiddleware(req: TracedRequest, res: Response, next: NextFunction): void {
  const startedNs = process.hrtime.bigint();
  const trace = parseOrCreateTraceContext(
    typeof req.headers.traceparent === 'string' ? req.headers.traceparent : undefined,
    typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'] : undefined
  );
  req.traceContext = trace;
  res.setHeader('traceparent', trace.traceparent);
  res.setHeader('X-Request-Id', trace.requestId);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedNs) / 1_000_000;
    const rawPath = req.originalUrl || req.path || '/';
    if (!rawPath.startsWith('/api/')) return;

    const normalized = normalizeRoutePattern(rawPath);
    const routeKey = `${req.method.toUpperCase()} ${normalized}`;
    apiLatencyTracker.record(routeKey, durationMs, res.statusCode);

    const level: LogLevel = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    if (rawPath.startsWith('/api/v1/health') && res.statusCode < 400) return;

    logStructured(level, 'http_request', {
      trace_id: trace.traceId,
      span_id: trace.spanId,
      request_id: trace.requestId,
      method: req.method.toUpperCase(),
      route: normalized,
      status: res.statusCode,
      duration_ms: Number(durationMs.toFixed(2)),
    });
  });

  next();
}
