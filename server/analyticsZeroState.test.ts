import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurelis-zero-test-'));
const tmpDbPath = path.join(tmpDir, 'test-zero-aurelis.db');
process.env.AURELIS_DB_PATH = tmpDbPath;
process.env.JWT_SECRET_KEY = 'test-only-signing-key-32-chars-min-length';
process.env.OTP_HMAC_SECRET = 'test-only-otp-hmac-secret-32-chars-min';
process.env.ALLOWED_ORIGINS = 'https://app.aurelis.example';

const { initSchema, db } = await import('./db.ts');
const { apiRouter } = await import('./routes/api.ts');
const {
  buildAnalyticsSnapshot,
  buildInvestmentsSummary,
  buildRevenuePeriodSeries,
} = await import('./analytics.ts');
const { apiNoStoreMiddleware, corsMiddleware, securityHeadersMiddleware } = await import('./middleware/security.ts');

initSchema();

const app = express();
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(express.json({ limit: '1mb' }));
app.use('/api/v1', apiNoStoreMiddleware, corsMiddleware, apiRouter);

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

test('buildAnalyticsSnapshot returns strict zeros and No activity yet when user has zero records', () => {
  const nowMs = Date.UTC(2026, 6, 15, 12, 0, 0);
  const snap = buildAnalyticsSnapshot({
    accounts: [],
    transactions: [],
    investments: [],
    rangeDays: 30,
    scope: 'all',
    nowMs,
  });

  assert.equal(snap.accounts_count, 0);
  assert.equal(snap.transactions_count, 0);
  assert.equal(snap.kpis.total_assets_cents, 0);
  assert.equal(snap.kpis.assets_delta_pct, 0);
  assert.equal(snap.kpis.total_revenue_cents, 0);
  assert.equal(snap.kpis.yearly_revenue_cents, 0);
  assert.equal(snap.kpis.revenue_delta_pct, 0);
  assert.equal(snap.kpis.total_expenses_cents, 0);
  assert.equal(snap.kpis.expenses_delta_pct, 0);
  assert.equal(snap.kpis.net_profit_cents, 0);
  assert.equal(snap.kpis.profit_margin_pct, 0);
  assert.equal(snap.kpis.net_cashflow_cents, 0);
  assert.deepEqual(snap.kpis.sparklines.assets, [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(snap.kpis.sparklines.revenue, [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(snap.kpis.sparklines.expenses, [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(snap.kpis.sparklines.profit, [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(snap.kpis.sparklines.cashflow, [0, 0, 0, 0, 0, 0, 0]);

  assert.equal(snap.health.score, 0);
  assert.equal(snap.health.targetAchievementPct, 0);
  assert.equal(snap.health.tierLabel, 'No activity yet');
  assert.equal(snap.health.trend_points, 0);
  assert.equal(snap.health.monthly_performance_pct, 0);

  assert.deepEqual(snap.distribution, []);
  assert.deepEqual(snap.expense_by_category, []);
  assert.ok(snap.monthly_series.length >= 6);
  for (const pt of snap.monthly_series) {
    assert.equal(pt.revenue, 0);
    assert.equal(pt.previous_revenue, 0);
    assert.equal(pt.expenses, 0);
    assert.equal(pt.previous_expenses, 0);
    assert.equal(pt.profit, 0);
    assert.equal(pt.cash_in, 0);
    assert.equal(pt.cash_out, 0);
    assert.equal(pt.cashflow, 0);
    assert.equal(pt.assets, 0);
  }
});

test('buildAnalyticsSnapshot computes exact period sums, deltas, buckets, and assets history from real rows', () => {
  const nowMs = Date.UTC(2026, 6, 15, 12, 0, 0); // 2026-07-15
  const dayMs = 86_400_000;
  const accounts = [
    {
      id: 1,
      name: 'Operating Checking',
      account_type: 'current',
      balance_cents: 15_000_00, // $15,000
      created_at: new Date(nowMs - 40 * dayMs).toISOString(),
    },
  ];
  const transactions = [
    {
      id: 101,
      account_id: 1,
      reference_code: 'TX-1',
      title: 'Client Retainer',
      category: 'Advisory',
      amount_cents: 6_000_00, // $6,000 in current 30d window
      type: 'income',
      payment_method: 'ACH',
      status: 'completed',
      occurred_at: new Date(nowMs - 5 * dayMs).toISOString(),
    },
    {
      id: 102,
      account_id: 1,
      reference_code: 'TX-2',
      title: 'Cloud Ops',
      category: 'Infrastructure',
      amount_cents: 1_000_00, // $1,000 in current 30d window
      type: 'expense',
      payment_method: 'Card',
      status: 'completed',
      occurred_at: new Date(nowMs - 3 * dayMs).toISOString(),
    },
    {
      id: 103,
      account_id: 1,
      reference_code: 'TX-3',
      title: 'Prior Retainer',
      category: 'Advisory',
      amount_cents: 4_000_00, // $4,000 in prior 30d window
      type: 'income',
      payment_method: 'ACH',
      status: 'completed',
      occurred_at: new Date(nowMs - 40 * dayMs).toISOString(),
    },
  ];

  const snap = buildAnalyticsSnapshot({
    accounts,
    transactions,
    investments: [],
    rangeDays: 30,
    scope: 'all',
    nowMs,
  });

  assert.equal(snap.kpis.total_assets_cents, 1_500_000);
  // Start of current window = $15,000 - ($6,000 - $1,000) = $10,000 -> +50%
  assert.equal(snap.kpis.assets_delta_pct, 50);
  assert.equal(snap.kpis.total_revenue_cents, 600_000);
  assert.equal(snap.kpis.revenue_delta_pct, 50); // $6k vs $4k
  assert.equal(snap.kpis.total_expenses_cents, 100_000);
  assert.equal(snap.kpis.expenses_delta_pct, 100); // $1k vs $0
  assert.equal(snap.kpis.net_profit_cents, 500_000);
  assert.equal(snap.kpis.net_cashflow_cents, 500_000);
  assert.ok(snap.health.score > 0);
  assert.equal(snap.expense_by_category.length, 1);
  assert.equal(snap.expense_by_category[0].category, 'Infrastructure');
  assert.equal(snap.expense_by_category[0].amount_cents, 100_000);

  // Only real non-zero slices appear in distribution
  const distNames = snap.distribution.map((d) => d.name);
  assert.ok(distNames.includes('Operating Cash'));
  assert.ok(distNames.includes('Income'));
  assert.ok(distNames.includes('Expenses'));
  assert.ok(!distNames.includes('Investments'));
  assert.ok(!distNames.includes('Liabilities'));
});

test('buildRevenuePeriodSeries produces strict 0s with no floor and aggregates real income per period', () => {
  const nowMs = Date.UTC(2026, 6, 15, 12, 0, 0);
  const emptyMonthly = buildRevenuePeriodSeries({
    accounts: [],
    transactions: [],
    period: 'monthly',
    nowMs,
  });
  assert.equal(emptyMonthly.series.length, 8);
  assert.ok(emptyMonthly.series.every((p) => p.current === 0 && p.previous === 0));

  for (const period of ['daily', 'weekly', 'quarterly', 'yearly']) {
    const res = buildRevenuePeriodSeries({ accounts: [], transactions: [], period, nowMs });
    assert.ok(res.series.length > 0);
    assert.ok(res.series.every((p) => p.current === 0 && p.previous === 0));
  }

  const accounts = [{ id: 5, name: 'Vault', account_type: 'current', balance_cents: 250000 }];
  const txs = [
    {
      id: 1,
      account_id: 5,
      reference_code: 'TX-9',
      title: 'Today Invoice',
      category: 'Sales',
      amount_cents: 250_000, // $2,500
      type: 'income',
      payment_method: 'Wire',
      status: 'completed',
      occurred_at: new Date(nowMs).toISOString(),
    },
  ];
  const daily = buildRevenuePeriodSeries({ accounts, transactions: txs, period: 'daily', nowMs });
  assert.equal(daily.series[daily.series.length - 1].current, 2500);
  assert.equal(
    daily.series.slice(0, -1).reduce((acc, p) => acc + p.current, 0),
    0
  );
});

test('buildInvestmentsSummary returns zero summary when empty and exact P&L / losses when populated', () => {
  const nowMs = Date.UTC(2026, 6, 15, 12, 0, 0);
  const empty = buildInvestmentsSummary({ holdings: [], nowMs });
  assert.equal(empty.summary.total_value_cents, 0);
  assert.equal(empty.summary.total_cost_cents, 0);
  assert.equal(empty.summary.unrealised_pnl_cents, 0);
  assert.equal(empty.summary.return_pct, 0);
  assert.equal(empty.summary.is_demo_data, false);
  assert.deepEqual(empty.allocation, []);
  assert.deepEqual(empty.historical_performance, []);

  const lossSummary = buildInvestmentsSummary({
    holdings: [
      {
        id: 1,
        symbol: 'TEST',
        name: 'Test Fund',
        category: 'etfs',
        quantity: 10,
        avg_cost_cents: 10000,
        current_price_cents: 8000,
        created_at: new Date(nowMs - 5 * 86_400_000).toISOString(),
      },
    ],
    nowMs,
  });
  assert.equal(lossSummary.summary.total_value_cents, 80_000);
  assert.equal(lossSummary.summary.total_cost_cents, 100_000);
  assert.equal(lossSummary.summary.unrealised_pnl_cents, -20_000);
  assert.equal(lossSummary.summary.return_pct, -20);
  assert.equal(lossSummary.allocation.length, 1);
  assert.equal(lossSummary.historical_performance[0].portfolio, 0); // did not exist 5 months ago
  assert.equal(lossSummary.historical_performance[5].portfolio, 80_000);
});

test('newly registered workspace via OTP starts completely at zero across all resources and analytics update live on real entries', async () => {
  const email = `fresh.${Date.now()}@example.com`;
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: 'Elena Rostova',
      company_name: 'Rostova Treasury',
      email,
      password: 'StrongPassword!2026',
    }),
  });
  assert.equal(regRes.status, 200);
  const regJson = (await regRes.json()) as { challenge_token: string };
  assert.ok(regJson.challenge_token);

  // Pull OTP from non-production dev outbox
  const outboxRes = await fetch(`${baseUrl}/auth/dev-outbox?email=${encodeURIComponent(email)}`);
  assert.equal(outboxRes.status, 200);
  const outboxJson = (await outboxRes.json()) as {
    messages: Array<{ to?: string; otpCode?: string; purpose?: string }>;
  };
  const msg = outboxJson.messages.find((m) => m.otpCode);
  assert.ok(msg?.otpCode, 'Expected dev outbox OTP code');

  const verifyRes = await fetch(`${baseUrl}/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      challenge_token: regJson.challenge_token,
      otp: msg.otpCode,
      remember_me: false,
    }),
  });
  assert.equal(verifyRes.status, 201);
  const verifyJson = (await verifyRes.json()) as {
    access_token: string;
    user: { id: number; phone?: string; company_address?: string; company_email?: string };
  };
  assert.ok(verifyJson.access_token);
  assert.equal(verifyJson.user.phone || '', '');
  assert.equal(verifyJson.user.company_address || '', '');
  assert.equal(verifyJson.user.company_email || '', '');

  const authHeaders = {
    Authorization: `Bearer ${verifyJson.access_token}`,
    'Content-Type': 'application/json',
  };

  // Every user resource must start empty
  const [acctsRes, txsRes, paysRes, invRes, clientsRes, tasksRes, autosRes, overviewRes, revRes] =
    await Promise.all([
      fetch(`${baseUrl}/accounts`, { headers: authHeaders }),
      fetch(`${baseUrl}/transactions`, { headers: authHeaders }),
      fetch(`${baseUrl}/payments`, { headers: authHeaders }),
      fetch(`${baseUrl}/investments`, { headers: authHeaders }),
      fetch(`${baseUrl}/clients`, { headers: authHeaders }),
      fetch(`${baseUrl}/workspace/tasks`, { headers: authHeaders }),
      fetch(`${baseUrl}/automations`, { headers: authHeaders }),
      fetch(`${baseUrl}/analytics/overview?days=30`, { headers: authHeaders }),
      fetch(`${baseUrl}/analytics/revenue?period=monthly&days=30`, { headers: authHeaders }),
    ]);

  const accts = (await acctsRes.json()) as { accounts: unknown[] };
  const txs = (await txsRes.json()) as { transactions: unknown[]; pagination: { total: number } };
  const pays = (await paysRes.json()) as { payments: unknown[] };
  const inv = (await invRes.json()) as {
    summary: { total_value_cents: number; return_pct: number };
    holdings: unknown[];
    watchlist: unknown[];
    allocation: unknown[];
    historical_performance: unknown[];
  };
  const clients = (await clientsRes.json()) as { clients: unknown[] };
  const tasks = (await tasksRes.json()) as { tasks: unknown[] };
  const autos = (await autosRes.json()) as { automations: unknown[] };
  const overview = (await overviewRes.json()) as {
    kpis: { total_assets_cents: number; total_revenue_cents: number; net_profit_cents: number };
    health: { score: number; tierLabel: string };
    distribution: unknown[];
  };
  const rev = (await revRes.json()) as { series: Array<{ current: number; previous: number }> };

  assert.equal(accts.accounts.length, 0);
  assert.equal(txs.pagination.total, 0);
  assert.equal(txs.transactions.length, 0);
  assert.equal(pays.payments.length, 0);
  assert.equal(inv.holdings.length, 0);
  assert.equal(inv.watchlist.length, 0);
  assert.equal(inv.allocation.length, 0);
  assert.equal(inv.historical_performance.length, 0);
  assert.equal(inv.summary.total_value_cents, 0);
  assert.equal(clients.clients.length, 0);
  assert.equal(tasks.tasks.length, 0);
  assert.equal(autos.automations.length, 0);
  assert.equal(overview.kpis.total_assets_cents, 0);
  assert.equal(overview.kpis.total_revenue_cents, 0);
  assert.equal(overview.kpis.net_profit_cents, 0);
  assert.equal(overview.health.score, 0);
  assert.equal(overview.health.tierLabel, 'No activity yet');
  assert.equal(overview.distribution.length, 0);
  assert.ok(rev.series.every((p) => p.current === 0 && p.previous === 0));

  // Verify DB tables directly have zero rows for budgets/notifications as well
  const budgetsCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM budgets WHERE user_id = ?').get(verifyJson.user.id) as { cnt: number }
  ).cnt;
  const notifCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?').get(verifyJson.user.id) as {
      cnt: number;
    }
  ).cnt;
  assert.equal(budgetsCount, 0);
  assert.equal(notifCount, 0);

  // Now create a real account + income transaction -> charts & KPIs immediately update
  const createAcctRes = await fetch(`${baseUrl}/accounts`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      name: 'Primary Treasury',
      account_type: 'current',
      currency: 'USD',
      balance_cents: 5_000_000, // $50,000
      institution: 'Aurelis Vault',
    }),
  });
  assert.equal(createAcctRes.status, 201);
  const createdAcct = ((await createAcctRes.json()) as { account: { id: number } }).account;

  const createTxRes = await fetch(`${baseUrl}/transactions`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      account_id: createdAcct.id,
      title: 'Advisory Settlement',
      category: 'Advisory',
      amount_cents: 1_200_000, // $12,000
      type: 'income',
      payment_method: 'Wire',
      status: 'completed',
    }),
  });
  assert.equal(createTxRes.status, 201);

  const liveOverviewRes = await fetch(`${baseUrl}/analytics/overview?days=30`, { headers: authHeaders });
  const liveOverview = (await liveOverviewRes.json()) as {
    kpis: { total_assets_cents: number; total_revenue_cents: number; net_profit_cents: number };
    health: { score: number };
    distribution: Array<{ name: string; value_cents: number }>;
  };
  assert.equal(liveOverview.kpis.total_assets_cents, 6_200_000); // $50k + $12k
  assert.equal(liveOverview.kpis.total_revenue_cents, 1_200_000);
  assert.equal(liveOverview.kpis.net_profit_cents, 1_200_000);
  assert.ok(liveOverview.health.score > 0);
  assert.ok(liveOverview.distribution.some((d) => d.name === 'Income' && d.value_cents === 1_200_000));

  const liveRevRes = await fetch(`${baseUrl}/analytics/revenue?period=monthly&days=30`, { headers: authHeaders });
  const liveRev = (await liveRevRes.json()) as { series: Array<{ current: number }> };
  assert.equal(liveRev.series[liveRev.series.length - 1].current, 12000);
});
