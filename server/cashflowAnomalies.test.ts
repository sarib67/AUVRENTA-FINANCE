import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { initSchema } from './db.ts';
import { ensureDemoSeed } from './seed.ts';
import { apiRouter } from './routes/api.ts';
import {
  analyzeMonthlyCashflowAnomalies,
  buildRedactedAnomalyPromptPayload,
} from './cashflowAnomalies.ts';

function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1', apiRouter);
  const server = http.createServer(app);
  return new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Failed to bind');
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}/api/v1`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

async function registerVerifiedUser(baseUrl: string, email: string, password: string) {
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: 'Elena Vance',
      company_name: 'Vance Treasury Ops',
      email,
      password,
    }),
  });
  assert.equal(regRes.status, 200);
  const { challenge_token } = (await regRes.json()) as { challenge_token: string };

  const outboxRes = await fetch(`${baseUrl}/auth/dev-outbox?email=${encodeURIComponent(email)}`);
  const outbox = (await outboxRes.json()) as { messages: Array<{ otpCode?: string }> };
  const otp = outbox.messages.find((m) => m.otpCode)?.otpCode;
  assert.ok(otp);

  const verRes = await fetch(`${baseUrl}/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challenge_token, otp, remember_me: false }),
  });
  assert.equal(verRes.status, 201);
  const { access_token } = (await verRes.json()) as { access_token: string };
  return access_token;
}

test('analyzeMonthlyCashflowAnomalies handles empty zero-state safely', () => {
  const report = analyzeMonthlyCashflowAnomalies({
    accounts: [],
    transactions: [],
    months: 6,
    nowMs: Date.UTC(2026, 11, 15),
  });
  assert.equal(report.hasRecords, false);
  assert.equal(report.monthsAnalyzed, 6);
  assert.equal(report.monthlySeries.length, 6);
  assert.equal(report.anomalies.length, 0);
  assert.equal(report.baseline.avgInflowCents, 0);
  assert.equal(report.baseline.avgOutflowCents, 0);
});

test('analyzeMonthlyCashflowAnomalies detects outflow spikes, category outliers, inflow drops, and deficits', () => {
  const nowMs = Date.UTC(2026, 11, 20);
  const accounts = [
    { id: 1, name: 'Operating Cash', account_type: 'current', balance_cents: 12_000_000 },
  ];
  const txs = [
    // Jul '26: normal
    { id: 1, account_id: 1, reference_code: 'T1', title: 'Retainer', category: 'Advisory', amount_cents: 2_000_000, type: 'income', payment_method: 'Wire', status: 'completed', occurred_at: '2026-07-10T10:00:00Z' },
    { id: 2, account_id: 1, reference_code: 'T2', title: 'Cloud', category: 'Infrastructure', amount_cents: 400_000, type: 'expense', payment_method: 'Card', status: 'completed', occurred_at: '2026-07-12T10:00:00Z' },
    // Aug '26: normal
    { id: 3, account_id: 1, reference_code: 'T3', title: 'Retainer', category: 'Advisory', amount_cents: 2_100_000, type: 'income', payment_method: 'Wire', status: 'completed', occurred_at: '2026-08-10T10:00:00Z' },
    { id: 4, account_id: 1, reference_code: 'T4', title: 'Cloud', category: 'Infrastructure', amount_cents: 420_000, type: 'expense', payment_method: 'Card', status: 'completed', occurred_at: '2026-08-12T10:00:00Z' },
    // Sep '26: normal
    { id: 5, account_id: 1, reference_code: 'T5', title: 'Retainer', category: 'Advisory', amount_cents: 2_050_000, type: 'income', payment_method: 'Wire', status: 'completed', occurred_at: '2026-09-10T10:00:00Z' },
    { id: 6, account_id: 1, reference_code: 'T6', title: 'Cloud', category: 'Infrastructure', amount_cents: 410_000, type: 'expense', payment_method: 'Card', status: 'completed', occurred_at: '2026-09-12T10:00:00Z' },
    // Oct '26: major Infrastructure spike + deficit
    { id: 7, account_id: 1, reference_code: 'T7', title: 'Retainer', category: 'Advisory', amount_cents: 1_900_000, type: 'income', payment_method: 'Wire', status: 'completed', occurred_at: '2026-10-10T10:00:00Z' },
    { id: 8, account_id: 1, reference_code: 'T8', title: 'Data Center Overrun', category: 'Infrastructure', amount_cents: 3_200_000, type: 'expense', payment_method: 'Wire', status: 'completed', occurred_at: '2026-10-18T10:00:00Z' },
    // Nov '26: inflow drop
    { id: 9, account_id: 1, reference_code: 'T9', title: 'Partial Retainer', category: 'Advisory', amount_cents: 600_000, type: 'income', payment_method: 'Wire', status: 'completed', occurred_at: '2026-11-10T10:00:00Z' },
    { id: 10, account_id: 1, reference_code: 'T10', title: 'Cloud', category: 'Infrastructure', amount_cents: 430_000, type: 'expense', payment_method: 'Card', status: 'completed', occurred_at: '2026-11-12T10:00:00Z' },
  ];

  const report = analyzeMonthlyCashflowAnomalies({
    accounts,
    transactions: txs,
    months: 6,
    nowMs,
  });

  assert.equal(report.hasRecords, true);
  assert.ok(report.anomalies.some((a) => a.kind === 'outflow_spike' && a.monthKey === '2026-10'));
  assert.ok(report.anomalies.some((a) => a.kind === 'negative_net' && a.monthKey === '2026-10'));
  assert.ok(report.anomalies.some((a) => a.kind === 'category_spike' && a.category === 'Infrastructure'));
  assert.ok(report.anomalies.some((a) => a.kind === 'inflow_drop' && a.monthKey === '2026-11'));

  const redacted = buildRedactedAnomalyPromptPayload(report, 'USD');
  assert.equal(redacted.months_analyzed, 6);
  assert.ok(redacted.detected_anomalies.length >= 3);
  assert.equal(JSON.stringify(redacted).includes('Operating Cash'), false);
});

test('Cashflow anomaly API enforces auth, privacy consent, zero-data validation, and error transparency', async () => {
  initSchema();
  ensureDemoSeed();
  const srv = await startTestServer();
  const prevKey = process.env.GEMINI_API_KEY;

  try {
    // 1. Auth required
    const unauth = await fetch(`${srv.baseUrl}/analytics/cashflow-anomalies`);
    assert.equal(unauth.status, 401);

    const token = await registerVerifiedUser(
      srv.baseUrl,
      `anom_${Date.now()}@aurelis.example`,
      'StrongPass!2026'
    );

    // 2. Zero state initial GET returns hasRecords: false and ai_consent_enabled: false
    const emptyRes = await fetch(`${srv.baseUrl}/analytics/cashflow-anomalies`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(emptyRes.status, 200);
    const emptyBody = (await emptyRes.json()) as {
      report: { hasRecords: boolean; anomalies: unknown[] };
      ai_consent_enabled: boolean;
    };
    assert.equal(emptyBody.report.hasRecords, false);
    assert.equal(emptyBody.report.anomalies.length, 0);
    assert.equal(emptyBody.ai_consent_enabled, false);

    // 3. Summary POST blocked until user opts into AI consent
    const blockedRes = await fetch(`${srv.baseUrl}/analytics/cashflow-anomalies/summary`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ months: 6, scope: 'all' }),
    });
    assert.equal(blockedRes.status, 403);

    // 4. Enable AI consent
    const consentRes = await fetch(`${srv.baseUrl}/privacy/consent`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'assistant_opt_in', categories: { ai_assistant: true } }),
    });
    assert.equal(consentRes.status, 201);

    // 5. Empty ledger returns 400 cleanly instead of inventing AI outputs
    const noDataRes = await fetch(`${srv.baseUrl}/analytics/cashflow-anomalies/summary`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ months: 6, scope: 'all' }),
    });
    assert.equal(noDataRes.status, 400);

    // 6. Add two accounts, monthly transactions, and execute fast transfer
    const a1Res = await fetch(`${srv.baseUrl}/accounts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Main Operating', account_type: 'current', balance_cents: 5_000_000 }),
    });
    assert.equal(a1Res.status, 201);
    const { account: a1 } = (await a1Res.json()) as { account: { id: number } };

    const a2Res = await fetch(`${srv.baseUrl}/accounts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Reserve Vault', account_type: 'savings', balance_cents: 1_000_000 }),
    });
    assert.equal(a2Res.status, 201);
    const { account: a2 } = (await a2Res.json()) as { account: { id: number } };

    const now = new Date();
    const m0 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 10)).toISOString();
    const m1 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10)).toISOString();
    const m2 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 5)).toISOString();

    for (const tx of [
      { account_id: a1.id, title: 'Retainer M-2', category: 'Advisory', amount_cents: 1_500_000, type: 'income', occurred_at: m0 },
      { account_id: a1.id, title: 'Ops M-2', category: 'Operations', amount_cents: 300_000, type: 'expense', occurred_at: m0 },
      { account_id: a1.id, title: 'Retainer M-1', category: 'Advisory', amount_cents: 1_400_000, type: 'income', occurred_at: m1 },
      { account_id: a1.id, title: 'Ops M-1', category: 'Operations', amount_cents: 350_000, type: 'expense', occurred_at: m1 },
      { account_id: a1.id, title: 'Unplanned Infrastructure Surge', category: 'Operations', amount_cents: 2_600_000, type: 'expense', occurred_at: m2 },
    ]) {
      const tRes = await fetch(`${srv.baseUrl}/transactions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(tx),
      });
      assert.equal(tRes.status, 201);
    }

    // Internal transfer quick action
    const transferRes = await fetch(`${srv.baseUrl}/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from_account_id: a1.id,
        to_account_id: a2.id,
        recipient_name: 'Reserve Vault',
        recipient_reference: 'ACCT-2',
        payment_type: 'internal_transfer',
        amount_cents: 500_000,
        frequency: 'once',
        scheduled_date: now.toISOString().slice(0, 10),
        notes: 'Quick reserve sweep',
      }),
    });
    assert.equal(transferRes.status, 201);

    const populated = await fetch(`${srv.baseUrl}/analytics/cashflow-anomalies?months=6`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(populated.status, 200);
    const populatedBody = (await populated.json()) as {
      report: { hasRecords: boolean; anomalies: Array<{ kind: string }> };
    };
    assert.equal(populatedBody.report.hasRecords, true);
    assert.ok(populatedBody.report.anomalies.some((a) => a.kind === 'outflow_spike'));

    // 7. Missing GEMINI_API_KEY returns 503 explicitly rather than returning fake copy
    delete process.env.GEMINI_API_KEY;
    const noKeyRes = await fetch(`${srv.baseUrl}/analytics/cashflow-anomalies/summary`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ months: 6, scope: 'all' }),
    });
    assert.equal(noKeyRes.status, 503);
    const noKeyBody = (await noKeyRes.json()) as { code?: string; detail?: string };
    assert.equal(noKeyBody.code, 'GEMINI_NOT_CONFIGURED');
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    else delete process.env.GEMINI_API_KEY;
    await srv.close();
  }
});
