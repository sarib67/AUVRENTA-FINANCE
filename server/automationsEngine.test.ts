import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auvrenta-auto-test-'));
process.env.AURELIS_DB_PATH = path.join(tmpDir, 'auto-test.db');
process.env.JWT_SECRET_KEY = 'test-only-signing-key-32-chars-min-length';

const { initSchema, db } = await import('./db.ts');
const { hashPassword, signAccessToken } = await import('./auth.ts');
const { apiRouter } = await import('./routes/api.ts');

initSchema();

const app = express();
app.use(express.json());
app.use('/api/v1', apiRouter);

let server: http.Server;
let baseUrl = '';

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
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('All 6 automation rule categories evaluate live SQLite ledger accurately and persist history', async () => {
  const userRes = db
    .prepare(
      `INSERT INTO users (email, full_name, company_name, role, password_hash, avatar_initials, email_verified, account_status, currency_preference)
       VALUES ('auto@auvrenta.test', 'Auto Tester', 'Auto Co', 'Managing Director', ?, 'AT', 1, 'active', 'USD')`
    )
    .run(hashPassword('AutoPass123!'));
  const userId = Number(userRes.lastInsertRowid);
  const token = signAccessToken(userId, 'auto@auvrenta.test');

  const acctRes = db
    .prepare(
      `INSERT INTO accounts (user_id, name, account_number, account_type, currency, balance_cents, status)
       VALUES (?, 'Operating Treasury', '•••• 4401', 'current', 'USD', 10000000, 'active')`
    )
    .run(userId);
  const accountId = Number(acctRes.lastInsertRowid);

  // Add income + high-value expense transactions
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, occurred_at)
     VALUES (?, ?, 'TX-IN-1', 'Client Retainer', 'Revenue', 8000000, 'income', 'Wire', 'completed', ?)`
  ).run(userId, accountId, nowIso);
  db.prepare(
    `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, occurred_at)
     VALUES (?, ?, 'TX-OUT-1', 'Cloud Cluster', 'Infrastructure', 3000000, 'expense', 'Wire', 'completed', ?)`
  ).run(userId, accountId, nowIso);

  // Add a payment due tomorrow
  const tomorrow = new Date(Date.now() + 24 * 3_600_000).toISOString().slice(0, 10);
  db.prepare(
    `INSERT INTO payments (user_id, from_account_id, recipient_name, recipient_reference, payment_type, amount_cents, frequency, scheduled_date, status)
     VALUES (?, ?, 'Vendor LLC', 'V-101', 'scheduled', 450000, 'once', ?, 'awaiting_approval')`
  ).run(userId, accountId, tomorrow);

  // Add a budget over 85%
  db.prepare(
    `INSERT INTO budgets (user_id, category, allocated_cents, spent_cents) VALUES (?, 'Infrastructure', 2000000, 1900000)`
  ).run(userId);

  // Add portfolio holdings skewed to 90% equity (target 65%, max drift 4.5%)
  db.prepare(
    `INSERT INTO investments (user_id, symbol, name, category, quantity, avg_cost_cents, current_price_cents, day_change_pct)
     VALUES (?, 'VOO', 'Vanguard S&P 500', 'etfs', 90, 10000, 10000, 0.5)`
  ).run(userId);
  db.prepare(
    `INSERT INTO investments (user_id, symbol, name, category, quantity, avg_cost_cents, current_price_cents, day_change_pct)
     VALUES (?, 'BND', 'Total Bond', 'bonds', 10, 10000, 10000, 0.1)`
  ).run(userId);

  // Seed all 6 automation categories
  const insertAuto = db.prepare(
    `INSERT INTO automations (user_id, name, description, category, frequency, is_active, execution_mode, config_json)
     VALUES (?, ?, 'Test rule', ?, 'Daily', ?, 'live_rule_engine', ?)`
  );
  insertAuto.run(userId, 'P&L Digest', 'Financial Reports', 1, '{}');
  insertAuto.run(userId, 'Low Liquidity', 'Balance Alerts', 1, JSON.stringify({ threshold_cents: 15000000 }));
  insertAuto.run(userId, 'High-Value Outflow', 'Transaction Alerts', 1, JSON.stringify({ limit_cents: 2500000 }));
  insertAuto.run(userId, 'Payment Reminder', 'Payment Reminders', 1, JSON.stringify({ lead_hours: 48 }));
  insertAuto.run(userId, 'Budget Warning', 'Budget Notifications', 0, JSON.stringify({ pct_threshold: 85 }));
  insertAuto.run(userId, 'Portfolio Drift', 'Investment Alerts', 1, JSON.stringify({ max_drift_pct: 4.5, target_equity_pct: 65 }));

  // Run all rules including paused
  const runAllRes = await fetch(`${baseUrl}/automations/run-all`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ include_paused: true }),
  });
  assert.equal(runAllRes.status, 200);
  const runAllBody = (await runAllRes.json()) as {
    runs: Array<{ automation_name: string; status: string; summary: string; metrics: Array<{ label: string; value: string }> }>;
    summary: { total: number; triggered: number; healthy: number; completed: number; failed: number };
  };

  assert.equal(runAllBody.summary.total, 6);
  assert.equal(runAllBody.summary.failed, 0);
  assert.equal(runAllBody.summary.completed, 1); // P&L digest
  assert.equal(runAllBody.summary.triggered, 5); // All 5 alert conditions breached in fixture

  const byName = new Map(runAllBody.runs.map((r) => [r.automation_name, r]));
  assert.match(byName.get('P&L Digest')!.summary, /80,000/);
  assert.match(byName.get('Low Liquidity')!.summary, /Operating Treasury/);
  assert.match(byName.get('High-Value Outflow')!.summary, /1 high-value outflow/);
  assert.match(byName.get('Payment Reminder')!.summary, /awaiting approval/);
  assert.match(byName.get('Budget Warning')!.summary, /Infrastructure/);
  assert.match(byName.get('Portfolio Drift')!.summary, /90\.0%/);

  // GET /automations returns enriched latest_run + run_count + recent_runs
  const listRes = await fetch(`${baseUrl}/automations`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(listRes.status, 200);
  const listBody = (await listRes.json()) as {
    automations: Array<{ run_count: number; latest_run: { status: string } | null }>;
    recent_runs: Array<{ id: number }>;
  };
  assert.equal(listBody.automations.length, 6);
  assert.ok(listBody.automations.every((a) => a.run_count === 1 && a.latest_run !== null));
  assert.equal(listBody.recent_runs.length, 6);

  // Test healthy path: raise balance above floor & re-run Low Liquidity rule
  db.prepare('UPDATE accounts SET balance_cents = 50000000 WHERE id = ?').run(accountId);
  const liqRuleId = (
    db.prepare("SELECT id FROM automations WHERE user_id = ? AND name = 'Low Liquidity'").get(userId) as { id: number }
  ).id;
  const singleRes = await fetch(`${baseUrl}/automations/${liqRuleId}/run`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(singleRes.status, 200);
  const singleBody = (await singleRes.json()) as { run: { status: string; summary: string } };
  assert.equal(singleBody.run.status, 'healthy');
  assert.match(singleBody.run.summary, /Healthy/);
});
