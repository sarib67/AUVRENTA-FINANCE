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
      full_name: 'Clara Thornton',
      company_name: 'Thornton Treasury',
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

test('Gmail document ingestion, forecast threshold preferences, ledger posting, and IDOR isolation', async () => {
  initSchema();
  ensureDemoSeed();
  const srv = await startTestServer();

  try {
    const userA = await registerVerifiedUser(srv.baseUrl, `gsync_a_${Date.now()}@aurelis.example`, 'TreasuryPass99!');
    const userB = await registerVerifiedUser(srv.baseUrl, `gsync_b_${Date.now()}@aurelis.example`, 'TreasuryPass99!');

    // 1. Forecast threshold preferences default to 0, then persist cleanly
    const pref0 = await fetch(`${srv.baseUrl}/analytics/cashflow-forecast/preferences`, {
      headers: { Authorization: `Bearer ${userA}` },
    });
    assert.equal(pref0.status, 200);
    const pref0Body = (await pref0.json()) as { settings: { safety_threshold_cents: number; auto_alert_armed: number } };
    assert.equal(pref0Body.settings.safety_threshold_cents, 0);

    const prefSave = await fetch(`${srv.baseUrl}/analytics/cashflow-forecast/preferences`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA}`,
      },
      body: JSON.stringify({
        safety_threshold_cents: 2_500_000,
        alert_recipient_email: 'cfo@thornton.example',
        auto_alert_armed: true,
      }),
    });
    assert.equal(prefSave.status, 200);
    const prefSaveBody = (await prefSave.json()) as {
      settings: { safety_threshold_cents: number; alert_recipient_email: string; auto_alert_armed: number };
    };
    assert.equal(prefSaveBody.settings.safety_threshold_cents, 2_500_000);
    assert.equal(prefSaveBody.settings.alert_recipient_email, 'cfo@thornton.example');
    assert.equal(prefSaveBody.settings.auto_alert_armed, 1);

    // 2. Forecast insights enforces AI consent gate (403)
    const aiDenied = await fetch(`${srv.baseUrl}/analytics/cashflow-forecast/insights`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA}`,
      },
      body: JSON.stringify({
        scenario: 'base',
        currency: 'USD',
        safety_threshold: 25000,
        starting_balance: 40000,
        baseline_avg_inflow: 12000,
        baseline_avg_outflow: 14000,
        comparison: {
          optimisticTotalInflow: 160000,
          optimisticTotalOutflow: 150000,
          optimisticTotalNet: 10000,
          optimisticEndingBalance: 50000,
          conservativeTotalInflow: 120000,
          conservativeTotalOutflow: 145000,
          conservativeTotalNet: -25000,
          conservativeEndingBalance: 15000,
          endingBalanceSpread: 35000,
        },
        points: [
          {
            label: "Jan '27",
            projectedInflow: 12000,
            projectedOutflow: 14000,
            projectedNet: -2000,
            projectedBalance: 38000,
            growthBalance: 41000,
            conservativeBalance: 36000,
          },
        ],
      }),
    });
    assert.equal(aiDenied.status, 403);

    // 3. Parse Gmail invoices + PDF metadata
    const parseRes = await fetch(`${srv.baseUrl}/gmail/parse-documents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA}`,
      },
      body: JSON.stringify({
        items: [
          {
            gmail_message_id: 'msg-pdf-001',
            thread_id: 'thr-001',
            from: 'AWS Billing <no-reply@aws.amazon.com>',
            subject: 'Invoice #AWS-2027-01 Available',
            date: '2026-12-18T10:00:00Z',
            snippet: 'Total amount due: $4,250.00',
            body_text: 'Invoice summary for compute cluster. Total Amount Due: $4,250.00',
            attachment_id: 'att-pdf-1',
            attachment_filename: 'aws-december-invoice.pdf',
          },
          {
            gmail_message_id: 'msg-nonfin-002',
            thread_id: 'thr-002',
            from: 'Newsletter <news@example.com>',
            subject: 'Weekly coffee chat',
            date: '2026-12-18T09:00:00Z',
            snippet: 'Let us catch up soon!',
            body_text: 'No billing details here.',
          },
        ],
      }),
    });
    assert.equal(parseRes.status, 200);
    const parsedBody = (await parseRes.json()) as {
      parse_mode: string;
      items: Array<{ id: number; amount_cents: number; source_type: string; category: string; include_in_forecast: number }>;
    };
    assert.equal(parsedBody.parse_mode, 'deterministic');
    assert.equal(parsedBody.items.length, 1);
    const doc = parsedBody.items[0];
    assert.equal(doc.amount_cents, 425000);
    assert.equal(doc.source_type, 'pdf');
    assert.equal(doc.category, 'Cloud & Infrastructure');
    assert.equal(doc.include_in_forecast, 1);

    // 4. IDOR: User B cannot patch or delete User A's synced doc
    const idorPatch = await fetch(`${srv.baseUrl}/gmail/synced/${doc.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userB}`,
      },
      body: JSON.stringify({ include_in_forecast: false }),
    });
    assert.equal(idorPatch.status, 404);

    // 5. Post synced document to a real ledger account
    const accRes = await fetch(`${srv.baseUrl}/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA}`,
      },
      body: JSON.stringify({
        name: 'Operating Reserve',
        account_type: 'current',
        currency: 'USD',
        balance_cents: 5_000_000,
      }),
    });
    assert.equal(accRes.status, 201);
    const { account } = (await accRes.json()) as { account: { id: number; balance_cents: number } };

    const postRes = await fetch(`${srv.baseUrl}/gmail/synced/${doc.id}/post-ledger`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA}`,
      },
      body: JSON.stringify({ account_id: account.id }),
    });
    assert.equal(postRes.status, 201);
    const postBody = (await postRes.json()) as {
      synced_item: { imported_tx_id: number | null };
      account: { balance_cents: number };
    };
    assert.ok(postBody.synced_item.imported_tx_id);
    assert.equal(postBody.account.balance_cents, 5_000_000 - 425_000);

    // 6. Re-posting same synced doc returns 409 conflict
    const dupRes = await fetch(`${srv.baseUrl}/gmail/synced/${doc.id}/post-ledger`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA}`,
      },
      body: JSON.stringify({ account_id: account.id }),
    });
    assert.equal(dupRes.status, 409);
  } finally {
    await srv.close();
  }
});
