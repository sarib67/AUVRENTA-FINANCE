import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const normalized = hostHeader.trim().toLowerCase();
  if (normalized.startsWith('[')) {
    const end = normalized.indexOf(']');
    const ipv6 = end > 0 ? normalized.slice(0, end + 1) : normalized;
    return LOOPBACK_HOSTS.has(ipv6);
  }
  const hostname = normalized.split(':')[0] || '';
  return LOOPBACK_HOSTS.has(hostname);
}

export function sanitizeHostHeader(rawHost: string | undefined): string {
  const cleaned = (rawHost || '').trim();
  if (!cleaned) return 'localhost:3000';
  // Allow valid RFC hostname[:port] or bracketed IPv6[:port] only
  if (/^([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(:\d{1,5})?$/.test(cleaned)) {
    return cleaned;
  }
  return 'localhost:3000';
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function shouldForceHttps(params: {
  forwardedProto?: string;
  host?: string;
  originalUrl: string;
  secure?: boolean;
}): boolean {
  if (params.originalUrl.startsWith('/api/v1/health')) return false;
  if (isLoopbackHost(params.host)) return false;

  const proto = params.forwardedProto?.split(',')[0]?.trim().toLowerCase();
  if (proto === 'http') return true;
  if (!proto && params.secure === false && process.env.FORCE_HTTPS === 'true') return true;
  return false;
}

export function forceHttpsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const host = sanitizeHostHeader(typeof req.headers.host === 'string' ? req.headers.host : '');
  const forwardedProto =
    typeof req.headers['x-forwarded-proto'] === 'string' ? req.headers['x-forwarded-proto'] : undefined;

  if (
    shouldForceHttps({
      forwardedProto,
      host,
      originalUrl: req.originalUrl,
      secure: req.secure,
    })
  ) {
    res.redirect(301, `https://${host}${req.originalUrl}`);
    return;
  }

  const resolvedProto = forwardedProto?.split(',')[0]?.trim().toLowerCase();
  if (req.secure || resolvedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}

export const AURELIS_CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://maps.googleapis.com https://apis.google.com https://www.gstatic.com https://www.google.com https://www.recaptcha.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://maps.gstatic.com https://maps.googleapis.com https://*.googleapis.com https://*.gstatic.com https://www.google.com https://lh3.googleusercontent.com",
  "connect-src 'self' ws: wss: https://maps.googleapis.com https://places.googleapis.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://gmail.googleapis.com https://firebaseinstallations.googleapis.com https://content-firebaseappcheck.googleapis.com https://firebaseappcheck.googleapis.com https://www.google.com https://*.googleapis.com",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.google.com https://recaptcha.net https://www.recaptcha.net",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://*.google.com https://aistudio.google.com https://*.googleusercontent.com",
].join('; ');

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Content-Security-Policy', AURELIS_CSP_DIRECTIVES);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (process.env.ENFORCE_X_FRAME_OPTIONS === 'true') {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
}

export function apiNoStoreMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
}

export function parseAllowedOrigins(): string[] {
  const configured = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl && /^https?:\/\//i.test(appUrl) && !appUrl.includes('MY_APP_URL')) {
    configured.push(appUrl);
  }

  if (process.env.NODE_ENV !== 'production') {
    configured.push('http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:5173', 'http://127.0.0.1:5173');
  }

  return Array.from(new Set(configured));
}

export function isAllowedRequestOrigin(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader) return true;
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }

  const normalizedOrigin = parsed.origin.replace(/\/+$/, '');
  const sanitizedHost = sanitizeHostHeader(hostHeader);
  if (parsed.host.toLowerCase() === sanitizedHost.toLowerCase()) {
    return true;
  }

  const allowlist = parseAllowedOrigins();
  return allowlist.includes(normalizedOrigin);
}

export function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host : '';

  if (originHeader) {
    if (!isAllowedRequestOrigin(originHeader, hostHeader)) {
      if (req.method === 'OPTIONS') {
        res.status(403).json({ detail: 'CORS origin not permitted.' });
        return;
      }
      res.status(403).json({ detail: 'Cross-origin request rejected by CORS policy.' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', originHeader);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

export interface BotShieldResult {
  ok: boolean;
  reason?: string;
}

export function validateBotShield(
  body: Record<string, unknown> | undefined,
  options: { minElapsedMs?: number } = {}
): BotShieldResult {
  if (!body || typeof body !== 'object') return { ok: true };

  const honeypotFields = ['_gotcha', 'website_url', 'hp_token'] as const;
  for (const field of honeypotFields) {
    const val = body[field];
    if (typeof val === 'string' && val.trim().length > 0) {
      return { ok: false, reason: 'Automated submission rejected by spam protection.' };
    }
  }

  const startedAtRaw = body.form_started_at;
  if (typeof startedAtRaw === 'number' && Number.isFinite(startedAtRaw) && startedAtRaw > 0) {
    const minMs = options.minElapsedMs ?? 250;
    const elapsed = Date.now() - startedAtRaw;
    if (elapsed >= 0 && elapsed < minMs) {
      return { ok: false, reason: 'Submission occurred too rapidly. Please review and try again.' };
    }
  }

  return { ok: true };
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  keyPrefix: string;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : '') ||
      req.ip ||
      'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();

    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      if (buckets.size > 2000) {
        for (const [k, b] of buckets.entries()) {
          if (b.resetAt <= now) buckets.delete(k);
        }
      }
      next();
      return;
    }

    current.count += 1;
    if (current.count > options.max) {
      const retrySeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySeconds));
      res.status(429).json({
        detail: 'Rate limit exceeded. Please wait before submitting again.',
        retry_after_seconds: retrySeconds,
      });
      return;
    }

    next();
  };
}

const COMPRESSIBLE_RE =
  /^(text\/|application\/(json|javascript|xml|xhtml\+xml)|image\/svg\+xml)/i;

export function negotiateCompression(acceptEncoding: string | undefined): 'br' | 'gzip' | null {
  const lower = (acceptEncoding || '').toLowerCase();
  if (!lower) return null;
  if (/\bbr\b/.test(lower)) return 'br';
  if (/\bgzip\b/.test(lower)) return 'gzip';
  return null;
}

export function responseCompressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  const acceptEncoding = typeof req.headers['accept-encoding'] === 'string' ? req.headers['accept-encoding'] : '';
  const encoding = negotiateCompression(acceptEncoding);
  if (!encoding || req.path.startsWith('/ws')) {
    next();
    return;
  }

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const chunks: Buffer[] = [];
  let bypassed = false;

  const shouldCompress = () => {
    if (res.getHeader('Content-Encoding')) return false;
    const contentType = String(res.getHeader('Content-Type') || '');
    return COMPRESSIBLE_RE.test(contentType);
  };

  res.write = function patchedWrite(
    chunk: unknown,
    encodingOrCb?: BufferEncoding | ((error?: Error | null) => void),
    cb?: (error?: Error | null) => void
  ): boolean {
    if (bypassed) {
      return (origWrite as (...args: unknown[]) => boolean)(chunk, encodingOrCb, cb);
    }
    if (!shouldCompress()) {
      bypassed = true;
      return (origWrite as (...args: unknown[]) => boolean)(chunk, encodingOrCb, cb);
    }
    if (chunk) {
      const enc = typeof encodingOrCb === 'string' ? encodingOrCb : 'utf8';
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), enc));
    }
    if (typeof encodingOrCb === 'function') encodingOrCb();
    else if (typeof cb === 'function') cb();
    return true;
  } as Response['write'];

  res.end = function patchedEnd(
    chunk?: unknown,
    encodingOrCb?: BufferEncoding | (() => void),
    cb?: () => void
  ): Response {
    if (bypassed) {
      return (origEnd as (...args: unknown[]) => Response)(chunk, encodingOrCb, cb);
    }
    if (chunk) {
      const enc = typeof encodingOrCb === 'string' ? encodingOrCb : 'utf8';
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), enc));
    }
    const body = Buffer.concat(chunks);
    const doneCb = typeof encodingOrCb === 'function' ? encodingOrCb : cb;

    if (!shouldCompress() || body.length < 1024) {
      return (origEnd as (...args: unknown[]) => Response)(body, doneCb);
    }

    const onCompressed = (err: Error | null, compressed: Buffer) => {
      if (err || !compressed || res.headersSent) {
        (origEnd as (...args: unknown[]) => Response)(body, doneCb);
        return;
      }
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', 'Accept-Encoding');
      (origEnd as (...args: unknown[]) => Response)(compressed, doneCb);
    };

    if (encoding === 'br') {
      zlib.brotliCompress(
        body,
        {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length,
          },
        },
        onCompressed
      );
    } else {
      zlib.gzip(body, { level: 4 }, onCompressed);
    }
    return res;
  } as Response['end'];

  next();
}
