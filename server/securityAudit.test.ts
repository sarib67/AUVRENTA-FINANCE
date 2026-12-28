import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auvrenta-audit-test-'));
process.env.AURELIS_DB_PATH = path.join(tmpDir, 'audit.db');
process.env.JWT_SECRET_KEY = 'audit-only-jwt-signing-secret-32chars';

const { initSchema, db } = await import('./db.ts');
const { hashPassword, signAccessToken } = await import('./auth.ts');
const { apiRouter } = await import('./routes/api.ts');
const {
  apiNoStoreMiddleware,
  corsMiddleware,
  securityHeadersMiddleware,
} = await import('./middleware/security.ts');

initSchema();

const app = express();
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(express.json({ limit: '1mb' }));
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
app.use('/api/v1', apiNoStoreMiddleware, corsMiddleware, apiRouter);
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const errorObj = err as { status?: number; type?: string } | null;
  if (errorObj?.type === 'entity.parse.failed' || (err instanceof SyntaxError && errorObj?.status === 400)) {
    res.status(400).json({ detail: 'Invalid JSON request payload.' });
    return;
  }
  res.status(500).json({ detail: 'An unexpected server error occurred.' });
});

let server: http.Server;
let baseUrl = '';

function seedAnalystUser(email: string) {
  const ins = db
    .prepare(
      `INSERT INTO users (email, full_name, company_name, role, password_hash, avatar_initials, email_verified, account_status)
       VALUES (?, 'Audit Analyst', 'Auvrenta Audit Co', 'Analyst', ?, 'AA', 1, 'active')`
    )
    .run(email, hashPassword('AuditPass#2026'));
  const userId = Number(ins.lastInsertRowid);
  db.prepare(
    'INSERT INTO workspaces (user_id, name, slug, role_label, is_current) VALUES (?, ?, ?, ?, 1)'
  ).run(userId, 'Auvrenta Audit Co', `audit-${userId}`, 'Analyst');
  return { userId, token: signAccessToken(userId, email) };
}

test.before(async () => {
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('blocks direct access to dotfiles, database files, and key artifacts with 404 + security headers', async () => {
  for (const sensitivePath of ['/.env', '/.git/config', '/app.db', '/server-cert.pem', '/private.key', '/backups/latest.db']) {
    const res = await fetch(`${baseUrl}${sensitivePath}`);
    assert.equal(res.status, 404, `Expected 404 for ${sensitivePath}`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-permitted-cross-domain-policies'), 'none');
    assert.ok(res.headers.get('content-security-policy'));
    assert.equal(res.headers.get('x-powered-by'), null);
  }
});

test('enforces auth, no-store caching, strict CORS, and safe JSON error handling on API routes', async () => {
  const unauthRes = await fetch(`${baseUrl}/api/v1/accounts`);
  assert.equal(unauthRes.status, 401);
  assert.match(unauthRes.headers.get('cache-control') || '', /no-store/);

  const corsBlocked = await fetch(`${baseUrl}/api/v1/accounts`, {
    headers: { Origin: 'https://evil-attacker.example' },
  });
  assert.equal(corsBlocked.status, 403);

  const malformed = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"email": ',
  });
  assert.equal(malformed.status, 400);
  const malformedBody = (await malformed.json()) as { detail?: string };
  assert.equal(malformedBody.detail, 'Invalid JSON request payload.');
});

test('blocks role self-escalation via PUT /api/v1/users/profile and records security event', async () => {
  const analyst = seedAnalystUser('analyst.audit@auvrenta.test');
  const res = await fetch(`${baseUrl}/api/v1/users/profile`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${analyst.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      full_name: 'Audit Analyst',
      company_name: 'Auvrenta Audit Co',
      role: 'Managing Director',
    }),
  });
  assert.equal(res.status, 403);

  const row = db.prepare('SELECT role FROM users WHERE id = ?').get(analyst.userId) as { role: string };
  assert.equal(row.role, 'Analyst');

  const evt = db
    .prepare("SELECT event_type FROM security_events WHERE user_id = ? AND event_type = 'role_escalation_blocked'")
    .get(analyst.userId) as { event_type?: string } | undefined;
  assert.equal(evt?.event_type, 'role_escalation_blocked');
});
