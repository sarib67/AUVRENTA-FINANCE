import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { db, initSchema } from './server/db.ts';
import { ensureDemoSeed } from './server/seed.ts';
import { apiRouter, purgeStalePrivacyRecords } from './server/routes/api.ts';
import { purgeExpiredOtpChallenges } from './server/otpService.ts';
import { wsManager } from './server/ws.ts';
import { BACKUP_INTERVAL_MS, runScheduledBackupIfDue } from './server/backups.ts';
import { recordErrorLog } from './server/errorTracking.ts';
import {
  processDueAutomationJobs,
  recoverInterruptedAndOverdueJobs,
  runDueScheduledAutomations,
} from './server/automationsEngine.ts';
import { appCache } from './server/cache.ts';
import { isFeatureFlagEnabled } from './server/featureFlags.ts';
import { backgroundJobQueue } from './server/jobQueue.ts';
import { logStructured, observabilityMiddleware } from './server/observability.ts';
import {
  apiNoStoreMiddleware,
  corsMiddleware,
  escapeXml,
  forceHttpsMiddleware,
  responseCompressionMiddleware,
  sanitizeHostHeader,
  securityHeadersMiddleware,
} from './server/middleware/security.ts';

const PUBLIC_SITEMAP_ROUTES = [
  { path: '/login', priority: '1.0', changefreq: 'weekly' },
  { path: '/register', priority: '0.9', changefreq: 'monthly' },
  { path: '/privacy', priority: '0.8', changefreq: 'monthly' },
  { path: '/terms', priority: '0.8', changefreq: 'monthly' },
  { path: '/', priority: '0.9', changefreq: 'daily' },
  { path: '/accounts', priority: '0.8', changefreq: 'daily' },
  { path: '/transactions', priority: '0.8', changefreq: 'daily' },
  { path: '/payments', priority: '0.8', changefreq: 'daily' },
  { path: '/investments', priority: '0.8', changefreq: 'daily' },
  { path: '/clients', priority: '0.7', changefreq: 'weekly' },
  { path: '/analytics', priority: '0.8', changefreq: 'daily' },
  { path: '/workspace', priority: '0.7', changefreq: 'daily' },
  { path: '/network', priority: '0.7', changefreq: 'weekly' },
  { path: '/mail', priority: '0.7', changefreq: 'weekly' },
  { path: '/assistant', priority: '0.8', changefreq: 'daily' },
  { path: '/tools', priority: '0.8', changefreq: 'weekly' },
  { path: '/help', priority: '0.8', changefreq: 'weekly' },
  { path: '/settings', priority: '0.6', changefreq: 'monthly' },
];

function resolveOrigin(req: express.Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured.replace(/\/+$/, '');
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const rawProto =
    typeof protoHeader === 'string' && protoHeader.trim()
      ? protoHeader.split(',')[0].trim().toLowerCase()
      : (req.protocol || 'https').toLowerCase();
  const proto = rawProto === 'http' ? 'http' : 'https';
  const host = sanitizeHostHeader(typeof req.headers.host === 'string' ? req.headers.host : '');
  return `${proto}://${host}`;
}

async function bootstrap() {
  initSchema();
  ensureDemoSeed();
  purgeExpiredOtpChallenges();
  purgeStalePrivacyRecords();
  if (isFeatureFlagEnabled('automated_backups')) {
    backgroundJobQueue.enqueue(
      { name: 'scheduled_backup_startup', idempotencyKey: 'backup-startup', maxRetries: 1 },
      () => {
        runScheduledBackupIfDue();
      }
    );
  }

  const otpPurgeTimer = setInterval(() => {
    purgeExpiredOtpChallenges();
  }, 60_000);
  otpPurgeTimer.unref();

  const privacyPurgeTimer = setInterval(() => {
    purgeStalePrivacyRecords();
  }, 3_600_000);
  privacyPurgeTimer.unref();

  const backupTimer = setInterval(() => {
    if (!isFeatureFlagEnabled('automated_backups')) return;
    backgroundJobQueue.enqueue(
      { name: 'scheduled_backup', idempotencyKey: 'scheduled-backup', maxRetries: 2 },
      () => {
        runScheduledBackupIfDue();
      }
    );
  }, BACKUP_INTERVAL_MS);
  backupTimer.unref();

  if (isFeatureFlagEnabled('automations_scheduler')) {
    backgroundJobQueue.enqueue(
      { name: 'automations_startup_recovery', idempotencyKey: 'automations-startup-recovery', maxRetries: 1 },
      () => {
        recoverInterruptedAndOverdueJobs();
      }
    );
  }

  const automationWorkerTimer = setInterval(() => {
    if (!isFeatureFlagEnabled('automations_scheduler')) return;
    backgroundJobQueue.enqueue(
      { name: 'automation_jobs_tick', idempotencyKey: 'automation-jobs-tick', maxRetries: 1 },
      () => {
        processDueAutomationJobs(15);
      }
    );
  }, 60_000);
  automationWorkerTimer.unref();

  const automationTimer = setInterval(() => {
    if (!isFeatureFlagEnabled('automations_scheduler')) return;
    backgroundJobQueue.enqueue(
      { name: 'scheduled_automations', idempotencyKey: 'scheduled-automations', maxRetries: 1 },
      () => {
        runDueScheduledAutomations();
      }
    );
  }, 15 * 60_000);
  automationTimer.unref();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(observabilityMiddleware);
  app.use(forceHttpsMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(responseCompressionMiddleware);
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Block direct requests targeting dotfiles, environment configs, or SQLite database artifacts
  app.use((req, res, next) => {
    const pathname = req.path.toLowerCase();
    if (
      /^\/\.(env|git|hg|svn|htaccess|npmrc|ds_store)(\/|$|\.)/.test(pathname) ||
      pathname === '/backups' ||
      pathname.startsWith('/backups/') ||
      /\.(db|sqlite|sqlite3|db-wal|db-shm|pem|key)$/.test(pathname)
    ) {
      res.status(404).json({ detail: 'Not found.' });
      return;
    }
    next();
  });

  app.get('/api/v1/health', async (_req, res) => {
    let dbOk = false;
    try {
      const row = db.prepare('SELECT 1 as ok').get() as { ok?: number } | undefined;
      dbOk = row?.ok === 1;
    } catch {
      dbOk = false;
    }
    const cacheStatus = await appCache.ping();
    const healthy = dbOk && cacheStatus.ok;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      service: 'auvrenta',
      checks: {
        database: dbOk ? 'ok' : 'error',
        cache: cacheStatus.ok ? 'ok' : 'degraded',
      },
      uptime_seconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/robots.txt', (req, res) => {
    const origin = resolveOrigin(req);
    res.type('text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const safeOrigin = escapeXml(resolveOrigin(req));
    const today = new Date().toISOString().slice(0, 10);
    const urls = PUBLIC_SITEMAP_ROUTES.map(
      (r) =>
        `  <url>\n    <loc>${safeOrigin}${r.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`
    ).join('\n');

    res.type('application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
    );
  });

  app.use('/api/v1', apiNoStoreMiddleware, corsMiddleware, apiRouter);
  app.use('/api/auth', apiNoStoreMiddleware, corsMiddleware, (req, res, next) => {
    req.url = `/auth${req.url === '/' ? '' : req.url}`;
    apiRouter(req, res, next);
  });

  const server = http.createServer(app);
  wsManager.attach(server);

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(hmrDisabled
          ? { hmr: false, ws: false }
          : { ws: { server, path: '/__vite_hmr' } }),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    const assetsDir = path.join(distDir, 'assets');
    if (fs.existsSync(assetsDir)) {
      app.use(
        '/assets',
        express.static(assetsDir, {
          immutable: true,
          maxAge: '1y',
          setHeaders(res) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          },
        })
      );
    }

    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );

    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Final global error handler: suppress stack traces, malformed JSON HTML errors, and internal details
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const errorObj = err as { status?: number; type?: string; message?: string } | null;
    if (errorObj?.type === 'entity.parse.failed' || (err instanceof SyntaxError && errorObj?.status === 400)) {
      res.status(400).json({ detail: 'Invalid JSON request payload.' });
      return;
    }
    if (errorObj?.type === 'entity.too.large') {
      res.status(413).json({ detail: 'Request payload exceeds the 1 MB size limit.' });
      return;
    }
    try {
      recordErrorLog({
        source: 'server',
        severity: 'error',
        message: errorObj?.message || 'Unhandled server error',
        context: errorObj?.type || req.method,
        route: req.path || '/',
      });
    } catch {
      // Never crash error handler if logging fails
    }
    if (process.env.NODE_ENV !== 'production') {
      console.error('Unhandled server error:', errorObj?.message || 'Unknown error');
    }
    if (!res.headersSent) {
      res.status(500).json({ detail: 'An unexpected server error occurred.' });
    }
  });

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    logStructured('info', 'server_started', { port: PORT, env: process.env.NODE_ENV || 'development' });
  });

  const shutdown = () => {
    clearInterval(otpPurgeTimer);
    clearInterval(privacyPurgeTimer);
    clearInterval(backupTimer);
    clearInterval(automationTimer);
    wsManager.close();
    server.close(() => {
      void Promise.allSettled([backgroundJobQueue.drain(3000), appCache.close()]).finally(() => {
        process.exit(0);
      });
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('Failed to start Auvrenta server:', err);
  process.exit(1);
});
