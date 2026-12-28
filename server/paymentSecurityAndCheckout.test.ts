import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auvrenta-sec-test-'));
process.env.AURELIS_DB_PATH = path.join(tmpDir, 'sec-checkout-test.db');
process.env.JWT_SECRET_KEY = 'test-only-security-checkout-key-32chars';
delete process.env.PAYMENT_WEBHOOK_SECRET;
delete process.env.PAYMENT_PROVIDER_MODE;
delete process.env.RAZORPAY_KEY_ID;
delete process.env.STRIPE_SECRET_KEY;

const { initSchema, db } = await import('./db.ts');
const { hashPassword, signAccessToken } = await import('./auth.ts');
const { apiRouter } = await import('./routes/api.ts');
const {
  computePaymentApprovalPayloadHash,
  evaluatePaymentRisk,
  getPublicCheckoutLinkState,
  validateCheckoutRequestSubmission,
} = await import('./paymentLifecycle.ts');

initSchema();

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api/v1', apiRouter);

let server: http.Server;
let baseUrl = '';

function seedAccountUser(email: string, role = 'Director', balanceCents = 5_000_000) {
  const res = db
    .prepare(
      `INSERT INTO users (email, full_name, company_name, role, password_hash, avatar_initials, email_verified, account_status)
       VALUES (?, ?, 'Auvrenta Treasury QA', ?, ?, 'QA', 1, 'active')`
    )
    .run(email, `QA ${email}`, role, hashPassword('StrongPass#2026'));
  const userId = Number(res.lastInsertRowid);
  db.prepare('INSERT INTO workspaces (user_id, name, slug, role_label, is_current) VALUES (?, ?, ?, ?, 1)').run(
    userId,
    'Security QA',
    `sec-qa-${userId}`,
    role
  );
  const acctRes = db
    .prepare(
      `INSERT INTO accounts (user_id, name, account_number, account_type, currency, balance_cents, status)
       VALUES (?, 'Operating Treasury', ?, 'current', 'USD', ?, 'active')`
    )
    .run(userId, `ACC-SEC-${userId}`, balanceCents);
  const token = signAccessToken(userId, email);
  return { userId, accountId: Number(acctRes.lastInsertRowid), token };
}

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
  delete process.env.PAYMENT_WEBHOOK_SECRET;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('pure security and checkout helpers enforce authoritative hashes, bounds, and risk', () => {
  const baseParams = {
    fromAccountId: 1,
    toAccountId: null,
    paymentType: 'send',
    amountCents: 250000,
    currency: 'USD',
    recipientName: 'Vendor Alpha',
    recipientReference: 'INV-100',
    paymentMethod: 'Simulated Wire',
  };
  const h1 = computePaymentApprovalPayloadHash(baseParams);
  const h2 = computePaymentApprovalPayloadHash({ ...baseParams });
  const hTampered = computePaymentApprovalPayloadHash({ ...baseParams, amountCents: 250001 });
  assert.equal(h1, h2);
  assert.notEqual(h1, hTampered);

  const fixedReject = validateCheckoutRequestSubmission({
    linkType: 'fixed',
    requestAmountCents: 10000,
    receivedCents: 0,
    minAmountCents: null,
    maxAmountCents: null,
    unitPriceCents: null,
    allowPartial: false,
    requestedAmountCents: 100,
  });
  assert.equal(fixedReject.ok, false);

  const customBoundsReject = validateCheckoutRequestSubmission({
    linkType: 'custom_amount',
    requestAmountCents: 5000,
    receivedCents: 0,
    minAmountCents: 1000,
    maxAmountCents: 20000,
    unitPriceCents: null,
    allowPartial: false,
    requestedAmountCents: 500,
  });
  assert.equal(customBoundsReject.ok, false);

  const productOk = validateCheckoutRequestSubmission({
    linkType: 'product',
    requestAmountCents: 2500,
    receivedCents: 0,
    minAmountCents: null,
    maxAmountCents: null,
    unitPriceCents: 2500,
    allowPartial: false,
    requestedQuantity: 3,
  });
  assert.deepEqual(productOk, { ok: true, amountCents: 7500, quantity: 3 });

  const highRisk = evaluatePaymentRisk({
    paymentType: 'send',
    amountCents: 800000,
    singleTxLimitCents: 1000000,
    dailyLimitCents: 1000000,
    spentTodayCents: 100000,
    approvalThresholdCents: 500000,
    beneficiaryVerificationStatus: 'flagged',
  });
  assert.equal(highRisk.level, 'critical');
  assert.equal(highRisk.requiresHold, true);

  assert.equal(
    getPublicCheckoutLinkState({
      status: 'active',
      linkType: 'fixed',
      expiresAt: '2020-01-01',
      usesCount: 0,
      maxUses: 1,
      allowPartial: false,
      amountCents: 1000,
      receivedCents: 0,
    }),
    'expired'
  );
});

test('RBAC blocks viewer and analyst roles from payment mutations, approvals, refunds, and security changes', async () => {
  const viewer = seedAccountUser('viewer@auvrenta.test', 'viewer');
  const analyst = seedAccountUser('analyst@auvrenta.test', 'analyst');

  for (const actor of [viewer, analyst]) {
    const pRes = await apiFetch('/payments', {
      method: 'POST',
      token: actor.token,
      body: JSON.stringify({
        from_account_id: actor.accountId,
        recipient_name: 'Blocked Vendor',
        recipient_reference: 'REF-1',
        payment_type: 'send',
        amount_cents: 1000,
        scheduled_date: '2026-12-28',
      }),
    });
    assert.equal(pRes.status, 403);

    const secRes = await apiFetch('/payments/security/settings', {
      method: 'PUT',
      token: actor.token,
      body: JSON.stringify({ approval_threshold_cents: 100 }),
    });
    assert.equal(secRes.status, 403);

    const reqRes = await apiFetch('/payment-requests', {
      method: 'POST',
      token: actor.token,
      body: JSON.stringify({ amount_cents: 5000, expires_at: '2027-01-15' }),
    });
    assert.equal(reqRes.status, 403);

    const appRes = await apiFetch('/payment-approvals/1/approve', {
      method: 'POST',
      token: actor.token,
      body: JSON.stringify({ reason: 'Try bypass' }),
    });
    assert.equal(appRes.status, 403);

    const refRes = await apiFetch('/refunds', {
      method: 'POST',
      token: actor.token,
      body: JSON.stringify({ payment_id: 1, kind: 'refund', amount_cents: 500, reason: 'Try bypass' }),
    });
    assert.equal(refRes.status, 403);
  }
});

test('approval payload hash tampering blocks execution and logs a security incident', async () => {
  const mgr = seedAccountUser('approver@auvrenta.test', 'Director', 20_000_000);

  // Set approval threshold to $100
  const upd = await apiFetch('/payments/security/settings', {
    method: 'PUT',
    token: mgr.token,
    body: JSON.stringify({
      approval_threshold_cents: 10_000,
      require_approval_above_threshold: true,
      block_duplicate_window_seconds: 120,
    }),
  });
  assert.equal(upd.status, 200);

  const createRes = await apiFetch('/payments', {
    method: 'POST',
    token: mgr.token,
    body: JSON.stringify({
      from_account_id: mgr.accountId,
      recipient_name: 'Approval Target Corp',
      recipient_reference: 'APR-888',
      payment_type: 'send',
      amount_cents: 25_000,
      scheduled_date: '2026-12-28',
    }),
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.body.payment.status, 'awaiting_approval');
  const payId = createRes.body.payment.id as number;

  const approvalRow = db.prepare('SELECT id, payload_hash FROM payment_approvals WHERE payment_id = ?').get(payId) as {
    id: number;
    payload_hash: string;
  };
  assert.ok(approvalRow.payload_hash.length === 64);

  // Simulate post-request amount tampering directly in storage
  db.prepare('UPDATE payments SET amount_cents = 999900 WHERE id = ?').run(payId);

  const approveAttempt = await apiFetch(`/payment-approvals/${approvalRow.id}/approve`, {
    method: 'POST',
    token: mgr.token,
    body: JSON.stringify({ reason: 'Approve tampered' }),
  });
  assert.equal(approveAttempt.status, 409);
  assert.equal(approveAttempt.body.code, 'APPROVAL_PAYLOAD_MISMATCH');

  const acctAfter = db.prepare('SELECT balance_cents FROM accounts WHERE id = ?').get(mgr.accountId) as { balance_cents: number };
  assert.equal(acctAfter.balance_cents, 20_000_000);

  const secRes = await apiFetch('/payments/security?outcome=blocked', { token: mgr.token });
  assert.equal(secRes.status, 200);
  assert.ok(secRes.body.incidents.some((i: { category: string }) => i.category === 'approval_payload_tampered'));
  assert.ok(secRes.body.audit_logs.some((l: { action: string; outcome: string }) => l.action === 'approval.hash_mismatch_blocked' && l.outcome === 'blocked'));

  const incId = secRes.body.incidents[0].id as number;
  const incUpdate = await apiFetch(`/payments/security/incidents/${incId}/update`, {
    method: 'POST',
    token: mgr.token,
    body: JSON.stringify({ status: 'resolved', investigation_notes: 'Confirmed tampering drill' }),
  });
  assert.equal(incUpdate.status, 200);
  assert.equal(incUpdate.body.incident.status, 'resolved');
});

test('duplicate submission window and refund idempotency keys block double-processing', async () => {
  const user = seedAccountUser('dup@auvrenta.test', 'owner', 2_000_000);

  const payload = {
    from_account_id: user.accountId,
    recipient_name: 'Supplier Repeat Co',
    recipient_reference: 'SUP-77',
    payment_type: 'send',
    amount_cents: 4_000,
    scheduled_date: '2026-12-28',
  };

  const p1 = await apiFetch('/payments', { method: 'POST', token: user.token, body: JSON.stringify(payload) });
  assert.equal(p1.status, 201);
  const payId = p1.body.payment.id as number;

  const pDup = await apiFetch('/payments', { method: 'POST', token: user.token, body: JSON.stringify(payload) });
  assert.equal(pDup.status, 409);
  assert.equal(pDup.body.code, 'DUPLICATE_PAYMENT_BLOCKED');

  const r1 = await apiFetch('/refunds', {
    method: 'POST',
    token: user.token,
    headers: { 'Idempotency-Key': 'rfnd-idem-100' },
    body: JSON.stringify({ payment_id: payId, kind: 'refund', amount_cents: 1500, reason: 'Partial credit' }),
  });
  assert.equal(r1.status, 201);

  const rReplay = await apiFetch('/refunds', {
    method: 'POST',
    token: user.token,
    headers: { 'Idempotency-Key': 'rfnd-idem-100' },
    body: JSON.stringify({ payment_id: payId, kind: 'refund', amount_cents: 1500, reason: 'Partial credit' }),
  });
  assert.equal(rReplay.status, 200);
  assert.equal(rReplay.body.idempotent_replay, true);

  const payAfter = db.prepare('SELECT refunded_cents FROM payments WHERE id = ?').get(payId) as { refunded_cents: number };
  assert.equal(payAfter.refunded_cents, 1500);
});

test('public checkout lifecycle settles fixed link + invoice in demo mode and blocks reuse', async () => {
  const merchant = seedAccountUser('merchant@auvrenta.test', 'owner', 100_000);

  // Create linked invoice first
  const invInsert = db
    .prepare(
      `INSERT INTO client_invoices (
         user_id, target_account_id, invoice_number, client_name, client_email,
         currency, issue_date, due_date, status, line_items_json, subtotal_cents, tax_rate_bps, tax_cents, total_cents
       ) VALUES (?, ?, 'INV-CHK-01', 'Northstar Corp', 'ap@northstar.test', 'USD', '2026-12-28', '2027-01-15', 'sent', '[]', 25000, 0, 0, 25000)`
    )
    .run(merchant.userId, merchant.accountId);
  const invoiceId = Number(invInsert.lastInsertRowid);

  const linkRes = await apiFetch('/payment-requests', {
    method: 'POST',
    token: merchant.token,
    headers: { 'Idempotency-Key': 'link-create-1' },
    body: JSON.stringify({
      target_account_id: merchant.accountId,
      link_type: 'fixed',
      amount_cents: 25_000,
      currency: 'USD',
      max_uses: 1,
      invoice_id: invoiceId,
      description: 'Annual Treasury Retainer',
      expires_at: '2027-02-01',
    }),
  });
  assert.equal(linkRes.status, 201);
  const token = linkRes.body.payment_request.request_token as string;

  // Unauthenticated public GET
  const pubGet = await apiFetch(`/checkout/${token}`);
  assert.equal(pubGet.status, 200);
  assert.equal(pubGet.body.link.invoice_number, 'INV-CHK-01');
  assert.equal(pubGet.body.link.link_state, 'active');

  // Price manipulation on fixed link must be rejected (422)
  const tamperSession = await apiFetch(`/checkout/${token}/sessions`, {
    method: 'POST',
    body: JSON.stringify({
      payer_name: 'Northstar AP',
      payer_email: 'ap@northstar.test',
      amount_cents: 100,
      payment_method: 'demo_card',
    }),
  });
  assert.equal(tamperSession.status, 422);

  // Valid checkout session creation
  const sessRes = await apiFetch(`/checkout/${token}/sessions`, {
    method: 'POST',
    headers: { 'Idempotency-Key': 'sess-1' },
    body: JSON.stringify({
      payer_name: 'Northstar AP',
      payer_email: 'ap@northstar.test',
      payment_method: 'demo_card',
    }),
  });
  assert.equal(sessRes.status, 201);
  const sessionToken = sessRes.body.session.session_token as string;

  // Settle demo sandbox payment
  const settleRes = await apiFetch(`/checkout/${token}/complete-demo`, {
    method: 'POST',
    body: JSON.stringify({ session_token: sessionToken, outcome: 'completed' }),
  });
  assert.equal(settleRes.status, 200);
  assert.equal(settleRes.body.settled, true);
  assert.ok(String(settleRes.body.receipt_number).startsWith('RCPT-'));

  const acctAfter = db.prepare('SELECT balance_cents FROM accounts WHERE id = ?').get(merchant.accountId) as { balance_cents: number };
  assert.equal(acctAfter.balance_cents, 125_000);

  const invAfter = db.prepare('SELECT status FROM client_invoices WHERE id = ?').get(invoiceId) as { status: string };
  assert.equal(invAfter.status, 'paid');

  // Subsequent attempt on one-time completed link is blocked
  const reuseRes = await apiFetch(`/checkout/${token}/sessions`, {
    method: 'POST',
    body: JSON.stringify({
      payer_name: 'Replay Payer',
      payer_email: 'replay@northstar.test',
      payment_method: 'demo_card',
    }),
  });
  assert.equal(reuseRes.status, 409);
  assert.equal(reuseRes.body.code, 'LINK_ALREADY_COMPLETED');
});

test('authoritative webhook verifies HMAC signature, blocks amount mismatch, settles exact match, and deduplicates replay', async () => {
  const merchant = seedAccountUser('webhook-merchant@auvrenta.test', 'owner', 50_000);
  process.env.PAYMENT_WEBHOOK_SECRET = 'whsec_auvrenta_test_secret_2026';

  const linkRes = await apiFetch('/payment-requests', {
    method: 'POST',
    token: merchant.token,
    body: JSON.stringify({
      target_account_id: merchant.accountId,
      link_type: 'product',
      product_name: 'Enterprise Seat',
      unit_price_cents: 12_000,
      amount_cents: 12_000,
      currency: 'USD',
      max_uses: 5,
      expires_at: '2027-02-01',
    }),
  });
  assert.equal(linkRes.status, 201);
  const reqToken = linkRes.body.payment_request.request_token as string;

  const sessRes = await apiFetch(`/checkout/${reqToken}/sessions`, {
    method: 'POST',
    body: JSON.stringify({
      payer_name: 'Buyer One',
      payer_email: 'buyer@corp.test',
      quantity: 2,
      payment_method: 'card',
    }),
  });
  assert.equal(sessRes.status, 201);
  assert.equal(sessRes.body.session.amount_cents, 24_000);
  const sessToken = sessRes.body.session.session_token as string;

  const sign = (raw: string) =>
    `sha256=${createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!).update(raw, 'utf8').digest('hex')}`;

  // 1. Mismatched amount webhook must be rejected (422) and open a critical incident
  const badWebhookPayload = JSON.stringify({
    event_id: 'evt_mismatch_1',
    event_type: 'checkout.session.completed',
    session_token: sessToken,
    amount_cents: 100,
    currency: 'USD',
  });
  const badWhRes = await apiFetch('/webhooks/payments/stripe', {
    method: 'POST',
    headers: { 'x-webhook-signature': sign(badWebhookPayload) },
    body: badWebhookPayload,
  });
  assert.equal(badWhRes.status, 422);
  assert.equal(badWhRes.body.code, 'AMOUNT_OR_CURRENCY_MISMATCH');

  // Create fresh session for legitimate webhook settlement
  const sess2Res = await apiFetch(`/checkout/${reqToken}/sessions`, {
    method: 'POST',
    body: JSON.stringify({
      payer_name: 'Buyer Valid',
      payer_email: 'valid@corp.test',
      quantity: 2,
      payment_method: 'card',
    }),
  });
  assert.equal(sess2Res.status, 201);
  const sess2Token = sess2Res.body.session.session_token as string;

  const okPayload = JSON.stringify({
    event_id: 'evt_valid_2',
    event_type: 'checkout.session.completed',
    session_token: sess2Token,
    amount_cents: 24_000,
    currency: 'USD',
  });
  const okWhRes = await apiFetch('/webhooks/payments/stripe', {
    method: 'POST',
    headers: { 'x-webhook-signature': sign(okPayload) },
    body: okPayload,
  });
  assert.equal(okWhRes.status, 200);
  assert.equal(okWhRes.body.settled, true);
  assert.ok(String(okWhRes.body.receipt_number).startsWith('RCPT-'));

  // Replay of same webhook event_id is idempotent
  const replayWhRes = await apiFetch('/webhooks/payments/stripe', {
    method: 'POST',
    headers: { 'x-webhook-signature': sign(okPayload) },
    body: okPayload,
  });
  assert.equal(replayWhRes.status, 200);
  assert.equal(replayWhRes.body.idempotent_replay, true);

  const acctAfter = db.prepare('SELECT balance_cents FROM accounts WHERE id = ?').get(merchant.accountId) as { balance_cents: number };
  assert.equal(acctAfter.balance_cents, 74_000, 'Account must be credited exactly once');
});
