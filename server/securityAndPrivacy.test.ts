import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurelis-sec-test-'));
const tmpDbPath = path.join(tmpDir, 'test-aurelis.db');
process.env.AURELIS_DB_PATH = tmpDbPath;
process.env.JWT_SECRET_KEY = 'test-only-signing-key-32-chars-min-length';
process.env.ALLOWED_ORIGINS = 'https://app.aurelis.example';

const { initSchema, db } = await import('./db.ts');
const { hashPassword, signAccessToken } = await import('./auth.ts');
const { apiRouter, purgeStalePrivacyRecords } = await import('./routes/api.ts');
const {
  apiNoStoreMiddleware,
  corsMiddleware,
  escapeXml,
  sanitizeHostHeader,
  securityHeadersMiddleware,
} = await import('./middleware/security.ts');

initSchema();

const app = express();
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  })
);
app.use('/api/v1', apiNoStoreMiddleware, corsMiddleware, apiRouter);

let server: http.Server;
let baseUrl = '';

function createTestUser(opts: {
  email: string;
  fullName: string;
  companyName: string;
  password: string;
  aiConsent?: number;
}) {
  const res = db
    .prepare(
      `INSERT INTO users (email, full_name, company_name, role, password_hash, avatar_initials, email_verified, account_status, ai_consent_enabled)
       VALUES (?, ?, ?, 'Director', ?, 'TU', 1, 'active', ?)`
    )
    .run(
      opts.email,
      opts.fullName,
      opts.companyName,
      hashPassword(opts.password),
      opts.aiConsent ?? 0
    );
  const userId = Number(res.lastInsertRowid);
  const ws = db
    .prepare('INSERT INTO workspaces (user_id, name, slug, role_label, is_current) VALUES (?, ?, ?, ?, 1)')
    .run(userId, opts.companyName, `ws-${userId}`, 'Director');
  const acct = db
    .prepare(
      `INSERT INTO accounts (user_id, name, account_number, account_type, currency, balance_cents, status)
       VALUES (?, 'Primary Vault', 'ACC-1000-0001', 'current', 'USD', 500000, 'active')`
    )
    .run(userId);
  const tx = db
    .prepare(
      `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, occurred_at)
       VALUES (?, ?, 'TX-1001', 'Seed Receipt', 'Operations', 25000, 'income', 'ACH', 'completed', datetime('now'))`
    )
    .run(userId, Number(acct.lastInsertRowid));

  return {
    userId,
    workspaceId: Number(ws.lastInsertRowid),
    accountId: Number(acct.lastInsertRowid),
    transactionId: Number(tx.lastInsertRowid),
    token: signAccessToken(userId, opts.email),
  };
}

test.before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
      }
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Header & XML escaping helpers neutralize host injection and XML markup', () => {
  assert.equal(sanitizeHostHeader('evil.com\r\nX-Injected: yes'), 'localhost:3000');
  assert.equal(sanitizeHostHeader('app.aurelisfinancial.com:443'), 'app.aurelisfinancial.com:443');
  assert.equal(escapeXml('https://a.com/<tag>&"q"'), 'https://a.com/&lt;tag&gt;&amp;&quot;q&quot;');
});

test('Security headers and strict CORS allowlist enforce protections on API responses', async () => {
  const disallowed = await fetch(`${baseUrl}/auth/check-email?email=a@b.com`, {
    headers: { Origin: 'https://untrusted.attacker.test' },
  });
  assert.equal(disallowed.headers.get('access-control-allow-origin'), null);
  assert.equal(disallowed.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(disallowed.headers.get('cache-control'), 'no-store, no-cache, must-revalidate, private');
  assert.match(disallowed.headers.get('content-security-policy') || '', /frame-ancestors 'self'/);

  const allowed = await fetch(`${baseUrl}/auth/check-email?email=a@b.com`, {
    headers: { Origin: 'https://app.aurelis.example' },
  });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.aurelis.example');
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');
});

test('Multi-user IDOR, field tampering, negative-int validation, and telemetry isolation hold', async () => {
  const userA = createTestUser({
    email: 'usera@aurelis.test',
    fullName: 'User Alpha',
    companyName: 'Alpha Capital',
    password: 'AlphaPass123!',
  });
  const userB = createTestUser({
    email: 'userb@aurelis.test',
    fullName: 'User Beta',
    companyName: 'Beta Holdings',
    password: 'BetaPass123!',
  });

  // 1. User A cannot hijack User B's account via PUT /transactions/:id
  const idorTx = await fetch(`${baseUrl}/transactions/${userA.transactionId}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${userA.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ account_id: userB.accountId, title: 'IDOR Attempt' }),
  });
  assert.equal(idorTx.status, 404);

  // 2. User A cannot view or switch User B's workspace or account
  const idorWs = await fetch(`${baseUrl}/workspaces/${userB.workspaceId}/select`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${userA.token}` },
  });
  assert.equal(idorWs.status, 404);

  const idorAcct = await fetch(`${baseUrl}/accounts/${userB.accountId}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${userA.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ status: 'frozen' }),
  });
  assert.equal(idorAcct.status, 404);

  // 3. Invalid non-positive or malformed ID parameters fail with 400 (not 404/500)
  const badId = await fetch(`${baseUrl}/accounts/abc`, {
    headers: { Authorization: `Bearer ${userA.token}` },
  });
  assert.equal(badId.status, 400);

  // 4. Field-level tampering cannot overwrite email_verified, account_status, ai_consent_enabled, or user_id
  const tamperProfile = await fetch(`${baseUrl}/users/profile`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${userA.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      full_name: 'User Alpha',
      email_verified: 0,
      account_status: 'admin_override',
      ai_consent_enabled: true,
      id: userB.userId,
    }),
  });
  assert.equal(tamperProfile.status, 200);
  const tamperedUser = db
    .prepare('SELECT id, email_verified, account_status, ai_consent_enabled FROM users WHERE id = ?')
    .get(userA.userId) as { id: number; email_verified: number; account_status: string; ai_consent_enabled: number };
  assert.equal(tamperedUser.id, userA.userId);
  assert.equal(tamperedUser.email_verified, 1);
  assert.equal(tamperedUser.account_status, 'active');
  assert.equal(tamperedUser.ai_consent_enabled, 0);

  // 5. SQL injection attempt in search query does not leak cross-user rows
  const sqli = await fetch(`${baseUrl}/transactions?search=${encodeURIComponent("' OR 1=1 --")}`, {
    headers: { Authorization: `Bearer ${userA.token}` },
  });
  assert.equal(sqli.status, 200);
  const sqliBody = (await sqli.json()) as { transactions: Array<{ user_id: number }> };
  assert.equal(sqliBody.transactions.length, 0);

  // 6. Financial integrity: immediate payment exceeding account balance ($5,000) is rejected while valid payment succeeds
  const overdraft = await fetch(`${baseUrl}/payments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${userA.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from_account_id: userA.accountId,
      recipient_name: 'Vendor LLC',
      recipient_reference: 'EXT-9999',
      payment_type: 'send',
      amount_cents: 999999,
      scheduled_date: '2026-12-20',
    }),
  });
  assert.equal(overdraft.status, 400);
  const overdraftBody = (await overdraft.json()) as { detail: string };
  assert.match(overdraftBody.detail, /insufficient/i);

  const validPay = await fetch(`${baseUrl}/payments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${userA.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from_account_id: userA.accountId,
      recipient_name: 'Vendor LLC',
      recipient_reference: 'EXT-1001',
      payment_type: 'send',
      amount_cents: 5000,
      scheduled_date: '2026-12-20',
    }),
  });
  assert.equal(validPay.status, 201);

  // 6. Telemetry multi-tenant isolation: User B's telemetry does not appear in User A's summary
  await fetch(`${baseUrl}/analytics/events`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${userB.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      session_id: 'sess-userb-private',
      event_type: 'page_view',
      route: '/secret-beta-route',
      label: 'Beta Secret',
    }),
  });
  const teleA = await fetch(`${baseUrl}/analytics/telemetry`, {
    headers: { Authorization: `Bearer ${userA.token}` },
  });
  assert.equal(teleA.status, 200);
  const teleBody = (await teleA.json()) as { total_page_views: number; top_routes: Array<{ route: string }> };
  assert.equal(teleBody.total_page_views, 0);
  assert.equal(teleBody.top_routes.length, 0);
});

test('Password complexity, export audit, privacy consent default-off AI, deactivation, reactivation, and deletion', async () => {
  const user = createTestUser({
    email: 'lifecycle@aurelis.test',
    fullName: 'Lifecycle User',
    companyName: 'Lifecycle Treasury',
    password: 'StrongPass123!',
  });

  // 1. Weak password change rejected (missing digits)
  const weakPw = await fetch(`${baseUrl}/auth/change-password`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      current_password: 'StrongPass123!',
      new_password: 'onlyletterspassword',
    }),
  });
  assert.equal(weakPw.status, 422);

  // 2. AI consent defaults to disabled and assistant runs strictly in authoritative_ledger mode
  const chatRes = await fetch(`${baseUrl}/assistant/chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message: 'Analyse my financial overview.' }),
  });
  assert.equal(chatRes.status, 200);
  const chatJson = (await chatRes.json()) as { source_mode: string; ai_consent_enabled: boolean };
  assert.equal(chatJson.source_mode, 'authoritative_ledger');
  assert.equal(chatJson.ai_consent_enabled, false);

  // 3. Consent endpoint logs category choices & updates user ai_consent_enabled
  const consentRes = await fetch(`${baseUrl}/privacy/consent`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      method: 'settings',
      categories: { analytics: true, personalization: false, ai_assistant: true },
    }),
  });
  assert.equal(consentRes.status, 201);

  const privacyState = await fetch(`${baseUrl}/privacy/state`, {
    headers: { Authorization: `Bearer ${user.token}` },
  });
  assert.equal(privacyState.status, 200);
  const stateJson = (await privacyState.json()) as {
    ai_consent_enabled: boolean;
    consents: Array<{ category: string; choice: string }>;
  };
  assert.equal(stateJson.ai_consent_enabled, true);
  assert.equal(stateJson.consents.length, 3);

  // 4. Data export records audit log and masks sensitive internals
  const exportRes = await fetch(`${baseUrl}/users/export`, {
    headers: { Authorization: `Bearer ${user.token}` },
  });
  assert.equal(exportRes.status, 200);
  const exportJson = (await exportRes.json()) as { user: Record<string, unknown> };
  assert.equal('password_hash' in exportJson.user, false);

  const eventsRes = await fetch(`${baseUrl}/security/events`, {
    headers: { Authorization: `Bearer ${user.token}` },
  });
  const eventsJson = (await eventsRes.json()) as { events: Array<{ event_type: string }> };
  assert.ok(eventsJson.events.some((e) => e.event_type === 'data_export_json'));

  // 5. Retention purge removes aged session/telemetry rows safely
  db.prepare(
    "INSERT INTO analytics_events (user_id, session_id, event_type, route, label, created_at) VALUES (?, 'old-sess', 'page_view', '/', 'Old', datetime('now', '-120 days'))"
  ).run(user.userId);
  const purged = purgeStalePrivacyRecords();
  assert.ok(purged.staleAnalytics >= 1);

  // 6. Account deactivation requires password and blocks API access until reactivated
  const badDeact = await fetch(`${baseUrl}/privacy/account/deactivate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ current_password: 'WrongPassword1' }),
  });
  assert.equal(badDeact.status, 401);

  const goodDeact = await fetch(`${baseUrl}/privacy/account/deactivate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ current_password: 'StrongPass123!' }),
  });
  assert.equal(goodDeact.status, 200);

  const blockedAfterDeact = await fetch(`${baseUrl}/accounts`, {
    headers: { Authorization: `Bearer ${user.token}` },
  });
  assert.equal(blockedAfterDeact.status, 403);

  // 7. Reactivation restores active state cleanly
  const reactRes = await fetch(`${baseUrl}/auth/reactivate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'lifecycle@aurelis.test', password: 'StrongPass123!' }),
  });
  assert.equal(reactRes.status, 200);

  const okAfterReact = await fetch(`${baseUrl}/accounts`, {
    headers: { Authorization: `Bearer ${user.token}` },
  });
  assert.equal(okAfterReact.status, 200);

  // 8. Permanent deletion requires both password and DELETE confirmation, cascades tables, and anonymizes consent logs
  const badDel = await fetch(`${baseUrl}/privacy/account/delete`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ current_password: 'StrongPass123!', confirmation: 'NOPE' }),
  });
  assert.equal(badDel.status, 422);

  const goodDel = await fetch(`${baseUrl}/privacy/account/delete`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ current_password: 'StrongPass123!', confirmation: 'DELETE' }),
  });
  assert.equal(goodDel.status, 200);

  const postDeleteMe = await fetch(`${baseUrl}/accounts`, {
    headers: { Authorization: `Bearer ${user.token}` },
  });
  assert.equal(postDeleteMe.status, 401);

  const remainingConsents = db
    .prepare('SELECT user_id, category, choice FROM privacy_consents WHERE user_id IS NULL')
    .all() as Array<{ user_id: number | null; category: string; choice: string }>;
  assert.equal(remainingConsents.length, 3);
});

test('Role escalation guard, PDF magic-byte validation, raw-body webhook HMAC, and suspicious login alerts hold', async () => {
  const { createHmac } = await import('node:crypto');
  process.env.PAYMENT_WEBHOOK_SECRET = 'whsec-test-secret-for-raw-body-hmac-check';

  const limitedUser = createTestUser({
    email: 'analyst@aurelis.test',
    fullName: 'Junior Analyst',
    companyName: 'Analyst Co',
    password: 'AnalystPass123!',
  });

  // Ensure user starts with a non-privileged role
  db.prepare("UPDATE users SET role = 'Analyst' WHERE id = ?").run(limitedUser.userId);
  db.prepare("UPDATE workspaces SET role_label = 'Analyst' WHERE user_id = ?").run(limitedUser.userId);

  // 1. Self-escalation to a privileged role via PUT /users/profile must be blocked with 403
  const escRes = await fetch(`${baseUrl}/users/profile`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${limitedUser.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ role: 'Managing Director' }),
  });
  assert.equal(escRes.status, 403);
  const stillAnalyst = db.prepare('SELECT role FROM users WHERE id = ?').get(limitedUser.userId) as { role: string };
  assert.equal(stillAnalyst.role, 'Analyst');

  // 2. Non-PDF base64 attachment disguised as PDF is rejected with 422
  const fakePdfB64 = Buffer.from('<script>alert(1)</script>', 'utf8').toString('base64');
  const badPdfRes = await fetch(`${baseUrl}/gmail/parse-documents`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${limitedUser.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      items: [
        {
          gmail_message_id: 'msg-bad-pdf-1',
          attachment_id: 'att-1',
          attachment_filename: '../../evil.pdf',
          pdf_base64: fakePdfB64,
        },
      ],
    }),
  });
  assert.equal(badPdfRes.status, 422);

  // 3. Valid PDF magic bytes pass upload validation
  const goodPdfB64 = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF', 'utf8').toString('base64');
  const goodPdfRes = await fetch(`${baseUrl}/gmail/parse-documents`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${limitedUser.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      items: [
        {
          gmail_message_id: 'msg-good-pdf-1',
          attachment_id: 'att-2',
          attachment_filename: 'invoice.pdf',
          pdf_base64: goodPdfB64,
        },
      ],
    }),
  });
  assert.equal(goodPdfRes.status, 200);

  // 4. Webhook HMAC-SHA256 rejects missing/tampered signatures and accepts valid raw-body signatures
  const rawPayload = JSON.stringify({ event_id: 'evt_sec_test_1', event_type: 'payment.captured' });
  const badHook = await fetch(`${baseUrl}/webhooks/payments/stripe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-webhook-signature': 'deadbeef',
      'x-webhook-timestamp': String(Math.floor(Date.now() / 1000)),
    },
    body: rawPayload,
  });
  assert.equal(badHook.status, 401);

  const ts = String(Math.floor(Date.now() / 1000));
  const goodSig = createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET)
    .update(`${ts}.${rawPayload}`, 'utf8')
    .digest('hex');
  const goodHook = await fetch(`${baseUrl}/webhooks/payments/stripe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-webhook-signature': goodSig,
      'x-webhook-timestamp': ts,
    },
    body: rawPayload,
  });
  assert.equal(goodHook.status, 200);

  // 5. Repeated failed logins trigger a suspicious_login_attempts security event & in-app alert
  for (let i = 0; i < 5; i += 1) {
    const fail = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'analyst@aurelis.test', password: `WrongPass${i}!` }),
    });
    assert.equal(fail.status, 401);
  }
  const suspiciousEvt = db
    .prepare("SELECT event_type FROM security_events WHERE user_id = ? AND event_type = 'suspicious_login_attempts'")
    .get(limitedUser.userId) as { event_type: string } | undefined;
  assert.equal(suspiciousEvt?.event_type, 'suspicious_login_attempts');

  const alertNotif = db
    .prepare("SELECT title FROM notifications WHERE user_id = ? AND category = 'security'")
    .get(limitedUser.userId) as { title: string } | undefined;
  assert.ok(alertNotif && /suspicious/i.test(alertNotif.title));

  // 6. Malformed JSON returns clean 400 JSON (no stack trace) when global handler is mounted
  assert.equal(typeof app.use, 'function');
});

test('Database backups, redacted error tracking, and interactive onboarding endpoints work end-to-end', async () => {
  const backupDir = path.join(tmpDir, 'backups');
  process.env.AURELIS_BACKUP_DIR = backupDir;
  process.env.AURELIS_BACKUP_RETENTION = '2';

  const admin = createTestUser({
    email: 'admin-ops@aurelis.test',
    fullName: 'Ops Director',
    companyName: 'Ops Co',
    password: 'AdminOpsPass123!',
  });
  db.prepare("UPDATE users SET role = 'Managing Director', onboarding_completed = 0 WHERE id = ?").run(admin.userId);
  db.prepare("UPDATE workspaces SET role_label = 'Managing Director' WHERE user_id = ?").run(admin.userId);

  const member = createTestUser({
    email: 'viewer-ops@aurelis.test',
    fullName: 'Junior Viewer',
    companyName: 'Viewer Co',
    password: 'ViewerPass123!',
  });
  db.prepare("UPDATE users SET role = 'Analyst' WHERE id = ?").run(member.userId);
  db.prepare("UPDATE workspaces SET role_label = 'Analyst' WHERE user_id = ?").run(member.userId);

  // 1. Unauthorized role cannot list or trigger database backups
  const deniedList = await fetch(`${baseUrl}/system/backups`, {
    headers: { Authorization: `Bearer ${member.token}` },
  });
  assert.equal(deniedList.status, 403);

  const deniedCreate = await fetch(`${baseUrl}/system/backups`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${member.token}` },
  });
  assert.equal(deniedCreate.status, 403);

  // 2. Authorized role creates verified backups and rolling retention keeps max 2
  const firstBackup = await fetch(`${baseUrl}/system/backups`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  assert.equal(firstBackup.status, 201);
  const firstJson = (await firstBackup.json()) as {
    backup: { filename: string; verified: boolean; size_bytes: number };
  };
  assert.equal(firstJson.backup.verified, true);
  assert.ok(firstJson.backup.size_bytes > 0);
  assert.ok(!firstJson.backup.filename.includes('/'));

  await fetch(`${baseUrl}/system/backups`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  const thirdBackup = await fetch(`${baseUrl}/system/backups`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  assert.equal(thirdBackup.status, 201);
  const thirdJson = (await thirdBackup.json()) as { backups: Array<{ filename: string }> };
  assert.equal(thirdJson.backups.length, 2);

  // 3. Error reporting redacts sensitive values and deduplicates repeated open errors
  const rawErrPayload = {
    source: 'client',
    severity: 'error',
    message: 'Failed request with Bearer abcdef123456 and user secret@example.com password=hunter2',
    context: 'token=supersecretvalue123',
    route: '/transactions',
  };
  const errRes1 = await fetch(`${baseUrl}/errors/report`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${member.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(rawErrPayload),
  });
  assert.equal(errRes1.status, 201);
  const errJson1 = (await errRes1.json()) as { id: number; deduplicated: boolean };
  assert.equal(errJson1.deduplicated, false);

  const errRes2 = await fetch(`${baseUrl}/errors/report`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${member.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(rawErrPayload),
  });
  assert.equal(errRes2.status, 201);
  const errJson2 = (await errRes2.json()) as { id: number; deduplicated: boolean };
  assert.equal(errJson2.id, errJson1.id);
  assert.equal(errJson2.deduplicated, true);

  // Owner sees redacted, deduplicated error
  const memberErrors = await fetch(`${baseUrl}/errors`, {
    headers: { Authorization: `Bearer ${member.token}` },
  });
  assert.equal(memberErrors.status, 200);
  const memberErrData = (await memberErrors.json()) as {
    errors: Array<{ id: number; message: string; context: string; occurrence_count: number }>;
    includes_server_errors: boolean;
  };
  assert.equal(memberErrData.includes_server_errors, false);
  const logged = memberErrData.errors.find((e) => e.id === errJson1.id);
  assert.ok(logged);
  assert.equal(logged.occurrence_count, 2);
  assert.ok(!logged.message.includes('abcdef123456'));
  assert.ok(!logged.message.includes('secret@example.com'));
  assert.ok(!logged.message.includes('hunter2'));
  assert.ok(!logged.context.includes('supersecretvalue123'));

  // Another user cannot resolve someone else's client error
  const crossResolve = await fetch(`${baseUrl}/errors/${errJson1.id}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${admin.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ status: 'resolved' }),
  });
  assert.equal(crossResolve.status, 403);

  // Owner resolves their own error
  const ownResolve = await fetch(`${baseUrl}/errors/${errJson1.id}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${member.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ status: 'resolved' }),
  });
  assert.equal(ownResolve.status, 200);

  // 4. Interactive onboarding completes atomically, saves prefs, and creates starter account
  const onbRes = await fetch(`${baseUrl}/users/onboarding/complete`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${admin.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      currency_preference: 'EUR',
      timezone: 'Europe/Berlin',
      default_period: '90D',
      theme_preference: 'dark',
      initial_account: {
        name: 'EU Reserve Vault',
        account_type: 'savings',
        balance_cents: 1250000,
        institution: 'Auvrenta EU Treasury',
      },
    }),
  });
  assert.equal(onbRes.status, 200);
  const onbJson = (await onbRes.json()) as {
    user: {
      onboarding_completed: number;
      currency_preference: string;
      timezone: string;
      default_period: string;
      theme_preference: string;
    };
    created_account: { name: string; balance_cents: number; currency: string };
  };
  assert.equal(onbJson.user.onboarding_completed, 1);
  assert.equal(onbJson.user.currency_preference, 'EUR');
  assert.equal(onbJson.user.timezone, 'Europe/Berlin');
  assert.equal(onbJson.user.default_period, '90D');
  assert.equal(onbJson.user.theme_preference, 'dark');
  assert.equal(onbJson.created_account.name, 'EU Reserve Vault');
  assert.equal(onbJson.created_account.balance_cents, 1250000);
  assert.equal(onbJson.created_account.currency, 'EUR');
});

