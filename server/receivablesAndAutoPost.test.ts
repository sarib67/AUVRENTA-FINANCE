import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import http from 'node:http';

const recTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auvrenta-rec-test-'));
process.env.AURELIS_DB_PATH = path.join(recTmpDir, 'receivables-test.db');

const { initSchema } = await import('./db.ts');
const { ensureDemoSeed } = await import('./seed.ts');
const { apiRouter } = await import('./routes/api.ts');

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
      full_name: 'Elena Vance',
      company_name: 'Vance Capital',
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

test('Receivables invoices CRUD, server-authoritative totals, atomic mark-paid, and IDOR isolation', async () => {
  initSchema();
  ensureDemoSeed();
  const srv = await startTestServer();

  try {
    const stamp = Date.now();
    const userA = await registerVerifiedUser(srv.baseUrl, `inv_a_${stamp}@aurelis.example`, 'TreasuryPass99!');
    const userB = await registerVerifiedUser(srv.baseUrl, `inv_b_${stamp}@aurelis.example`, 'TreasuryPass99!');

    // Create deposit account for userA ($10,000.00)
    const acctRes = await fetch(`${srv.baseUrl}/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({
        name: 'Operating Checking',
        account_type: 'current',
        currency: 'USD',
        balance_cents: 1000000,
        institution: 'Aurelis Bank',
      }),
    });
    assert.equal(acctRes.status, 201);
    const { account } = (await acctRes.json()) as { account: { id: number; balance_cents: number } };

    // Create invoice with 10% tax (1000 bps): 2 * $1,500 + 1 * $500 = $3,500 subtotal, $350 tax, $3,850 total
    const createRes = await fetch(`${srv.baseUrl}/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({
        target_account_id: account.id,
        client_name: 'Meridian Holdings',
        client_email: 'ap@meridian.example',
        currency: 'USD',
        issue_date: '2026-10-01',
        due_date: '2026-10-15',
        tax_rate_bps: 1000,
        line_items: [
          { description: 'Advisory Retainer', quantity: 2, unit_price_cents: 150000 },
          { description: 'Treasury Audit', quantity: 1, unit_price_cents: 50000 },
        ],
        notes: 'Wire upon receipt',
      }),
    });
    assert.equal(createRes.status, 201);
    const { invoice } = (await createRes.json()) as {
      invoice: {
        id: number;
        invoice_number: string;
        subtotal_cents: number;
        tax_cents: number;
        total_cents: number;
        effective_status: string;
      };
    };
    assert.equal(invoice.subtotal_cents, 350000);
    assert.equal(invoice.tax_cents, 35000);
    assert.equal(invoice.total_cents, 385000);
    assert.equal(invoice.effective_status, 'draft');

    // User B cannot modify or settle User A's invoice (IDOR guard)
    const idorPay = await fetch(`${srv.baseUrl}/invoices/${invoice.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userB}` },
      body: JSON.stringify({ account_id: account.id }),
    });
    assert.equal(idorPay.status, 404);

    // Mark sent records gmail_message_id and flips past-due invoice to effective_status = 'overdue'
    const sentRes = await fetch(`${srv.baseUrl}/invoices/${invoice.id}/mark-sent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({ gmail_message_id: 'msg-gmail-inv-1' }),
    });
    assert.equal(sentRes.status, 200);
    const sentBody = (await sentRes.json()) as {
      invoice: { status: string; effective_status: string; gmail_message_id: string };
    };
    assert.equal(sentBody.invoice.status, 'sent');
    assert.equal(sentBody.invoice.effective_status, 'overdue');
    assert.equal(sentBody.invoice.gmail_message_id, 'msg-gmail-inv-1');

    // Summary reflects overdue receivable
    const listRes = await fetch(`${srv.baseUrl}/invoices`, {
      headers: { Authorization: `Bearer ${userA}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as {
      summary: { total_outstanding_cents: number; overdue_cents: number; collected_cents: number };
    };
    assert.equal(listBody.summary.total_outstanding_cents, 385000);
    assert.equal(listBody.summary.overdue_cents, 385000);

    // Mark paid posts real income tx and updates account balance atomically
    const paidRes = await fetch(`${srv.baseUrl}/invoices/${invoice.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({ account_id: account.id, payment_method: 'Wire Transfer' }),
    });
    assert.equal(paidRes.status, 201);
    const paidBody = (await paidRes.json()) as {
      invoice: { status: string; paid_tx_id: number };
      account: { balance_cents: number };
    };
    assert.equal(paidBody.invoice.status, 'paid');
    assert.ok(paidBody.invoice.paid_tx_id > 0);
    assert.equal(paidBody.account.balance_cents, 1385000); // $10,000 + $3,850

    // Duplicate mark-paid returns 409; deleting paid invoice returns 409
    const dupPay = await fetch(`${srv.baseUrl}/invoices/${invoice.id}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({ account_id: account.id }),
    });
    assert.equal(dupPay.status, 409);

    const delPaid = await fetch(`${srv.baseUrl}/invoices/${invoice.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userA}` },
    });
    assert.equal(delPaid.status, 409);
  } finally {
    await srv.close();
  }
});

test('Gmail auto-post rules auto-post matching vendors under cap and skip amounts exceeding safety cap', async () => {
  initSchema();
  ensureDemoSeed();
  const srv = await startTestServer();

  try {
    const stamp = Date.now();
    const userA = await registerVerifiedUser(srv.baseUrl, `rule_a_${stamp}@aurelis.example`, 'TreasuryPass99!');
    const userB = await registerVerifiedUser(srv.baseUrl, `rule_b_${stamp}@aurelis.example`, 'TreasuryPass99!');

    const acctRes = await fetch(`${srv.baseUrl}/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({
        name: 'Cloud Treasury',
        account_type: 'current',
        currency: 'USD',
        balance_cents: 500000, // $5,000
        institution: 'Aurelis Bank',
      }),
    });
    assert.equal(acctRes.status, 201);
    const { account } = (await acctRes.json()) as { account: { id: number } };

    // Create trusted rule: AWS outflow capped at $1,000 (100000 cents)
    const ruleRes = await fetch(`${srv.baseUrl}/gmail/auto-post-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({
        vendor_pattern: 'AWS',
        target_account_id: account.id,
        default_category: 'Cloud & Infrastructure',
        flow_type: 'outflow',
        max_amount_cents: 100000,
      }),
    });
    assert.equal(ruleRes.status, 201);
    const { rule } = (await ruleRes.json()) as { rule: { id: number; vendor_pattern: string } };

    // User B cannot delete User A's rule
    const idorDel = await fetch(`${srv.baseUrl}/gmail/auto-post-rules/${rule.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userB}` },
    });
    const idorBody = (await idorDel.json()) as { deleted: boolean };
    assert.equal(idorBody.deleted, false);

    // Sync two AWS invoices: $450 (under $1k cap -> auto-post!) and $1,800 (over cap -> hold for review!)
    const syncRes = await fetch(`${srv.baseUrl}/gmail/parse-documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA}` },
      body: JSON.stringify({
        items: [
          {
            gmail_message_id: `aws-under-${stamp}`,
            from: 'Amazon Web Services <billing@aws.amazon.com>',
            subject: 'AWS Monthly Invoice Statement - Small',
            date: '2026-12-05T10:00:00.000Z',
            snippet: 'Total Amount Due: $450.00',
            body_text: 'AWS charge summary. Total Amount Due: $450.00',
          },
          {
            gmail_message_id: `aws-over-${stamp}`,
            from: 'Amazon Web Services <billing@aws.amazon.com>',
            subject: 'AWS Annual Reserve Invoice - Large',
            date: '2026-12-06T10:00:00.000Z',
            snippet: 'Total Amount Due: $1,800.00',
            body_text: 'AWS annual reserve invoice. Total Amount Due: $1,800.00',
          },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = (await syncRes.json()) as {
      auto_posted_count: number;
      items: Array<{ gmail_message_id: string; imported_tx_id: number | null; amount_cents: number }>;
    };
    assert.equal(syncBody.auto_posted_count, 1);

    const smallDoc = syncBody.items.find((i) => i.gmail_message_id === `aws-under-${stamp}`);
    const largeDoc = syncBody.items.find((i) => i.gmail_message_id === `aws-over-${stamp}`);
    assert.ok(smallDoc?.imported_tx_id, 'Expected under-cap AWS invoice to be auto-posted');
    assert.equal(largeDoc?.imported_tx_id, null, 'Expected over-cap AWS invoice to require manual review');

    // Account balance reduced by exactly $450.00 ($5,000 - $450 = $4,550)
    const acctsAfter = await fetch(`${srv.baseUrl}/accounts`, {
      headers: { Authorization: `Bearer ${userA}` },
    });
    const acctsBody = (await acctsAfter.json()) as { accounts: Array<{ id: number; balance_cents: number }> };
    const updated = acctsBody.accounts.find((a) => a.id === account.id);
    assert.equal(updated?.balance_cents, 455000);
  } finally {
    await srv.close();
  }
});

