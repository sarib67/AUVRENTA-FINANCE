import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurelis-pay-test-'));
process.env.AURELIS_DB_PATH = path.join(tmpDir, 'payments-test.db');
process.env.JWT_SECRET_KEY = 'test-only-payments-signing-key-32-chars-min';
delete process.env.PAYMENT_WEBHOOK_SECRET;
delete process.env.RAZORPAY_KEY_ID;
delete process.env.STRIPE_SECRET_KEY;

const { initSchema, db } = await import('./db.ts');
const { hashPassword, signAccessToken } = await import('./auth.ts');
const { apiRouter } = await import('./routes/api.ts');

initSchema();

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api/v1', apiRouter);

let server: http.Server;
let baseUrl = '';

function seedUser(email: string, balanceCents = 25000000) {
  const res = db
    .prepare(
      `INSERT INTO users (email, full_name, company_name, role, password_hash, avatar_initials, email_verified, account_status)
       VALUES (?, ?, ?, 'Director', ?, 'PU', 1, 'active')`
    )
    .run(email, `Test ${email}`, 'Aurelis QA', hashPassword('StrongPass#2026'));
  const userId = Number(res.lastInsertRowid);
  const wsRes = db
    .prepare('INSERT INTO workspaces (user_id, name, slug, role_label, is_current) VALUES (?, ?, ?, ?, 1)')
    .run(userId, 'QA Treasury', `qa-${userId}`, 'Director');
  const acctRes = db
    .prepare(
      `INSERT INTO accounts (user_id, name, account_number, account_type, currency, balance_cents, status)
       VALUES (?, 'Operating Vault', ?, 'current', 'USD', ?, 'active')`
    )
    .run(userId, `ACC-${userId}-0001`, balanceCents);
  const token = signAccessToken(userId, email);
  return { userId, accountId: Number(acctRes.lastInsertRowid), token };
}

test.before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function apiFetch(pathname: string, options: RequestInit & { token?: string } = {}) {
  const { token, headers, ...rest } = options;
  const h: Record<string, string> = {
    'content-type': 'application/json',
    ...(headers as Record<string, string> | undefined),
  };
  if (token) h.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${pathname}`, { ...rest, headers: h });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

test('unauthenticated requests to payment endpoints return 401', async () => {
  for (const route of ['/payments', '/payments/overview', '/payments/analytics', '/payments/security', '/beneficiaries', '/payment-methods', '/payment-requests', '/refunds', '/payment-approvals']) {
    const r = await apiFetch(route);
    assert.equal(r.status, 401, `expected 401 on ${route}`);
  }
});

test('idempotency key prevents duplicate debits on replay', async () => {
  const u = seedUser('idemp@aurelis.test', 1000000);
  const payload = {
    from_account_id: u.accountId,
    recipient_name: 'Cloud Vendor Inc',
    recipient_reference: 'WIRE-9001',
    payment_type: 'send',
    amount_cents: 100000,
    currency: 'USD',
    payment_method: 'ACH Transfer (Demo)',
    scheduled_date: '2026-12-23',
  };

  const first = await apiFetch('/payments', {
    method: 'POST',
    token: u.token,
    headers: { 'Idempotency-Key': 'idem-key-abc-123' },
    body: JSON.stringify(payload),
  });
  assert.equal(first.status, 201);
  assert.ok(first.body.payment?.payment_reference);

  const replay = await apiFetch('/payments', {
    method: 'POST',
    token: u.token,
    headers: { 'Idempotency-Key': 'idem-key-abc-123' },
    body: JSON.stringify(payload),
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.idempotent_replay, true);
  assert.equal(replay.body.payment.id, first.body.payment.id);

  const acct = db.prepare('SELECT balance_cents FROM accounts WHERE id = ?').get(u.accountId) as { balance_cents: number };
  assert.equal(acct.balance_cents, 900000, 'balance must be debited only once');
});

test('cross-user IDOR is strictly blocked on payment details, beneficiaries, and refunds', async () => {
  const owner = seedUser('owner@aurelis.test', 1000000);
  const attacker = seedUser('attacker@aurelis.test', 1000000);

  const payRes = await apiFetch('/payments', {
    method: 'POST',
    token: owner.token,
    body: JSON.stringify({
      from_account_id: owner.accountId,
      recipient_name: 'Private Vendor',
      recipient_reference: 'ACC-9999',
      payment_type: 'send',
      amount_cents: 50000,
      scheduled_date: '2026-12-23',
    }),
  });
  assert.equal(payRes.status, 201);
  const payId = payRes.body.payment.id;

  const benRes = await apiFetch('/beneficiaries', {
    method: 'POST',
    token: owner.token,
    body: JSON.stringify({
      display_name: 'Private Ben',
      account_identifier: 'ACCT-11223344',
    }),
  });
  assert.equal(benRes.status, 201);
  const benId = benRes.body.beneficiary.id;

  assert.equal((await apiFetch(`/payments/${payId}`, { token: attacker.token })).status, 404);
  assert.equal((await apiFetch(`/beneficiaries/${benId}`, { method: 'DELETE', token: attacker.token })).status, 404);
  assert.equal(
    (
      await apiFetch('/refunds', {
        method: 'POST',
        token: attacker.token,
        body: JSON.stringify({ payment_id: payId, kind: 'refund', amount_cents: 1000, reason: 'IDOR attempt' }),
      })
    ).status,
    404
  );
});

test('payment security limits and approval threshold gate execution cleanly', async () => {
  const u = seedUser('approvals@aurelis.test', 5000000);
  const secRes = await apiFetch('/payments/security/settings', {
    method: 'PUT',
    token: u.token,
    body: JSON.stringify({
      single_tx_limit_cents: 500000,
      daily_limit_cents: 1000000,
      approval_threshold_cents: 200000,
      require_approval_above_threshold: true,
    }),
  });
  assert.equal(secRes.status, 200);

  // Exceeds single tx limit
  const overLimit = await apiFetch('/payments', {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({
      from_account_id: u.accountId,
      recipient_name: 'Huge Wire',
      recipient_reference: 'WIRE-MAX',
      payment_type: 'send',
      amount_cents: 600000,
      scheduled_date: '2026-12-23',
    }),
  });
  assert.equal(overLimit.status, 400);

  // Meets approval threshold -> awaiting_approval, NO debit yet
  const queued = await apiFetch('/payments', {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({
      from_account_id: u.accountId,
      recipient_name: 'Threshold Wire',
      recipient_reference: 'WIRE-250K',
      payment_type: 'send',
      amount_cents: 250000,
      payment_method: 'ACH Transfer (Demo)',
      scheduled_date: '2026-12-23',
    }),
  });
  assert.equal(queued.status, 201);
  assert.equal(queued.body.payment.status, 'awaiting_approval');
  assert.ok(queued.body.approval_id);

  const acctBefore = db.prepare('SELECT balance_cents FROM accounts WHERE id = ?').get(u.accountId) as { balance_cents: number };
  assert.equal(acctBefore.balance_cents, 5000000, 'balance must not change while awaiting approval');

  const approved = await apiFetch(`/payment-approvals/${queued.body.approval_id}/approve`, {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({ reason: 'Approved by QA director' }),
  });
  assert.equal(approved.status, 200);

  const acctAfter = db.prepare('SELECT balance_cents FROM accounts WHERE id = ?').get(u.accountId) as { balance_cents: number };
  assert.equal(acctAfter.balance_cents, 4750000, 'balance must debit exactly once upon approval');
});

test('payment methods strictly reject raw PAN/CVV fields and card-shaped numbers', async () => {
  const u = seedUser('methods@aurelis.test');

  const withExtraCvv = await apiFetch('/payment-methods', {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({
      method_type: 'credit_card',
      label: 'Corp Card',
      provider_name: 'Visa',
      last4_or_handle: '4242',
      cvv: '123',
    }),
  });
  assert.equal(withExtraCvv.status, 422, 'strict schema must reject cvv field');

  const withPan = await apiFetch('/payment-methods', {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({
      method_type: 'debit_card',
      label: 'Bad Card',
      provider_name: 'Mastercard',
      last4_or_handle: '4111 1111 1111 1111',
    }),
  });
  assert.equal(withPan.status, 422, 'raw PAN must be rejected');

  const valid = await apiFetch('/payment-methods', {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({
      method_type: 'debit_card',
      label: 'Safe Card',
      provider_name: 'Visa',
      last4_or_handle: '4242',
      set_as_default: true,
    }),
  });
  assert.equal(valid.status, 201);
  assert.match(valid.body.payment_method.masked_account, /4242$/);
});

test('refunds enforce remaining refundable cap and preserve immutable original payment amount', async () => {
  const u = seedUser('refunds@aurelis.test', 1000000);
  const payRes = await apiFetch('/payments', {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({
      from_account_id: u.accountId,
      recipient_name: 'Refund Vendor',
      recipient_reference: 'REF-100',
      payment_type: 'send',
      amount_cents: 100000,
      payment_method: 'ACH Transfer (Demo)',
      scheduled_date: '2026-12-23',
    }),
  });
  const payId = payRes.body.payment.id;

  const partial = await apiFetch('/refunds', {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({ payment_id: payId, kind: 'refund', amount_cents: 40000, reason: 'Partial credit' }),
  });
  assert.equal(partial.status, 201);

  const over = await apiFetch('/refunds', {
    method: 'POST',
    token: u.token,
    body: JSON.stringify({ payment_id: payId, kind: 'refund', amount_cents: 70000, reason: 'Too large refund' }),
  });
  assert.equal(over.status, 400);

  const row = db.prepare('SELECT amount_cents, refunded_cents, status FROM payments WHERE id = ?').get(payId) as {
    amount_cents: number;
    refunded_cents: number;
    status: string;
  };
  assert.equal(row.amount_cents, 100000, 'original amount must stay immutable');
  assert.equal(row.refunded_cents, 40000);
  assert.equal(row.status, 'partially_refunded');
});

test('webhook endpoint returns 503 when unconfigured, rejects bad HMAC, and deduplicates valid events', async () => {
  const bodyObj = { id: 'evt_test_1', type: 'payment.captured' };
  const raw = JSON.stringify(bodyObj);

  const unconfigured = await fetch(`${baseUrl}/webhooks/payments/stripe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw,
  });
  assert.equal(unconfigured.status, 503);

  process.env.PAYMENT_WEBHOOK_SECRET = 'whsec_test_secret_123456';
  try {
    const badSig = await fetch(`${baseUrl}/webhooks/payments/stripe`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-signature': '0'.repeat(64),
      },
      body: raw,
    });
    assert.equal(badSig.status, 401);

    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET).update(`${ts}.${raw}`).digest('hex');

    const ok1 = await fetch(`${baseUrl}/webhooks/payments/stripe`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-signature': `sha256=${sig}`,
        'x-webhook-timestamp': ts,
      },
      body: raw,
    });
    assert.equal(ok1.status, 200);

    const ok2 = await fetch(`${baseUrl}/webhooks/payments/stripe`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-webhook-signature': `sha256=${sig}`,
        'x-webhook-timestamp': ts,
      },
      body: raw,
    });
    assert.equal(ok2.status, 200);
    const replayBody = await ok2.json();
    assert.equal(replayBody.idempotent_replay, true);
  } finally {
    delete process.env.PAYMENT_WEBHOOK_SECRET;
  }
});

test('overview, analytics, security, payment-requests, and approvals endpoints return 200 cleanly', async () => {
  const u = seedUser('smoke@aurelis.test', 1000000);
  for (const route of ['/payments/overview?range=monthly', '/payments/analytics', '/payments/security', '/payment-requests', '/payment-approvals', '/beneficiaries', '/payment-methods', '/refunds']) {
    const r = await apiFetch(route, { token: u.token });
    assert.equal(r.status, 200, `expected 200 on ${route}, got ${r.status}: ${JSON.stringify(r.body)}`);
  }
});

