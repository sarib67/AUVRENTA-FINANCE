import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { initSchema } from './db.ts';
import { ensureDemoSeed } from './seed.ts';
import { apiRouter } from './routes/api.ts';

function startTestServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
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
      full_name: 'Marcus Chen',
      company_name: 'Chen Treasury',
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

test('Credit risk, AR/AP aging report, and recurring vendor analytics compute accurate totals and isolate users', async () => {
  initSchema();
  ensureDemoSeed();
  const srv = await startTestServer();

  try {
    const stamp = Date.now();
    const userA = await registerVerifiedUser(srv.baseUrl, `ana_a_${stamp}@aurelis.example`, 'TreasuryPass99!');
    const userB = await registerVerifiedUser(srv.baseUrl, `ana_b_${stamp}@aurelis.example`, 'TreasuryPass99!');

    const acctRes = await fetch(`${srv.baseUrl}/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({
        name: 'Core Reserve',
        account_type: 'current',
        currency: 'USD',
        balance_cents: 2500000,
        institution: 'Aurelis Bank',
      }),
    });
    const { account } = (await acctRes.json()) as { account: { id: number } };

    // Create an overdue invoice ($4,000) for Risky Client
    const invRes = await fetch(`${srv.baseUrl}/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({
        target_account_id: account.id,
        client_name: 'Late Payer LLC',
        client_email: `ap_${stamp}@latepayer.example`,
        currency: 'USD',
        issue_date: '2026-09-01',
        due_date: '2026-09-30',
        tax_rate_bps: 0,
        notes: 'Net 30 wire',
        line_items: [{ description: 'Q3 Advisory', quantity: 1, unit_price_cents: 400000 }],
      }),
    });
    const invJson = (await invRes.json()) as { invoice?: { id: number }; detail?: string };
    assert.equal(invRes.status, 201, `Invoice create failed: ${JSON.stringify(invJson)}`);
    const invoice = invJson.invoice!;
    await fetch(`${srv.baseUrl}/invoices/${invoice.id}/mark-sent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({}),
    });

    // Record 2 monthly AWS expense transactions + active auto-post rule
    for (const dt of ['2026-10-15T12:00:00Z', '2026-11-15T12:00:00Z']) {
      await fetch(`${srv.baseUrl}/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
        body: JSON.stringify({
          account_id: account.id,
          title: 'AWS Cloud Hosting',
          category: 'Infrastructure',
          amount_cents: 80000,
          type: 'expense',
          status: 'completed',
          occurred_at: dt,
        }),
      });
    }
    await fetch(`${srv.baseUrl}/gmail/auto-post-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({
        vendor_pattern: 'AWS',
        target_account_id: account.id,
        default_category: 'Infrastructure',
        flow_type: 'outflow',
        max_amount_cents: 100000,
      }),
    });

    const riskA = (await (
      await fetch(`${srv.baseUrl}/analytics/credit-risk`, {
        headers: { Authorization: `Bearer ${userA}` },
      })
    ).json()) as { total_open_ar_cents: number; counterparties: Array<{ client_name: string; risk_tier: string; credit_score: number }> };
    assert.equal(riskA.total_open_ar_cents, 400000);
    assert.equal(riskA.counterparties.length, 1);
    assert.ok(riskA.counterparties[0].credit_score < 650);

    const agingA = (await (
      await fetch(`${srv.baseUrl}/analytics/aging-report`, {
        headers: { Authorization: `Bearer ${userA}` },
      })
    ).json()) as { total_ar_cents: number; overdue_ar_cents: number; ar_items: Array<{ counterparty: string }> };
    assert.equal(agingA.total_ar_cents, 400000);
    assert.equal(agingA.overdue_ar_cents, 400000);
    assert.equal(agingA.ar_items[0].counterparty, 'Late Payer LLC');

    const vendorsA = (await (
      await fetch(`${srv.baseUrl}/analytics/recurring-vendors`, {
        headers: { Authorization: `Bearer ${userA}` },
      })
    ).json()) as { recurring_vendor_count: number; rule_coverage_pct: number; vendors: Array<{ vendor: string; has_autopost_rule: boolean; total_spend_cents: number }> };
    assert.equal(vendorsA.recurring_vendor_count, 1);
    assert.equal(vendorsA.rule_coverage_pct, 100);
    assert.equal(vendorsA.vendors[0].total_spend_cents, 160000);
    assert.equal(vendorsA.vendors[0].has_autopost_rule, true);

    // User B sees strictly zero data from User A
    const agingB = (await (
      await fetch(`${srv.baseUrl}/analytics/aging-report`, {
        headers: { Authorization: `Bearer ${userB}` },
      })
    ).json()) as { total_ar_cents: number; ar_items: unknown[] };
    assert.equal(agingB.total_ar_cents, 0);
    assert.equal(agingB.ar_items.length, 0);

    const vendorsB = (await (
      await fetch(`${srv.baseUrl}/analytics/recurring-vendors`, {
        headers: { Authorization: `Bearer ${userB}` },
      })
    ).json()) as { recurring_vendor_count: number };
    assert.equal(vendorsB.recurring_vendor_count, 0);
  } finally {
    await srv.close();
  }
});
