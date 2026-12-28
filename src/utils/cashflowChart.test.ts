import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCashflowSeries,
  extractCashflowCategories,
  formatCashflowRangeLabel,
  getDefaultGranularity,
  resolveCashflowDateRange,
  timeframeFromDays,
  type CashflowChartTxInput,
} from './cashflowChart.ts';

const NOW_MS = Date.UTC(2026, 11, 24, 15, 0, 0); // 2026-12-24

describe('cashflowChart helpers', () => {
  const sampleTxs: CashflowChartTxInput[] = [
    // Inside 7d (Dec 18 – Dec 24)
    { amount_cents: 500000, type: 'income', status: 'completed', occurred_at: '2026-12-23T10:00:00Z' },
    { amount_cents: 120000, type: 'deposit', status: 'completed', occurred_at: '2026-12-21T12:00:00Z' },
    { amount_cents: 200000, type: 'expense', status: 'completed', occurred_at: '2026-12-22T09:00:00Z' },
    { amount_cents: 50000, type: 'withdrawal', status: 'pending', occurred_at: '2026-12-19T14:00:00Z' },
    // Excluded types/statuses
    { amount_cents: 999999, type: 'income', status: 'failed', occurred_at: '2026-12-23T10:00:00Z' },
    { amount_cents: 300000, type: 'transfer', status: 'completed', occurred_at: '2026-12-22T10:00:00Z' },
    { amount_cents: 400000, type: 'investment', status: 'completed', occurred_at: '2026-12-20T10:00:00Z' },
    // Previous 7d window (Dec 11 – Dec 17)
    { amount_cents: 400000, type: 'income', status: 'completed', occurred_at: '2026-12-15T10:00:00Z' },
    { amount_cents: 100000, type: 'expense', status: 'completed', occurred_at: '2026-12-14T10:00:00Z' },
    // Older month (Nov 2026)
    { amount_cents: 800000, type: 'income', status: 'completed', occurred_at: '2026-11-10T10:00:00Z' },
    { amount_cents: 300000, type: 'expense', status: 'completed', occurred_at: '2026-11-12T10:00:00Z' },
  ];

  it('aggregates 7d daily cash flow accurately and ignores failed/transfer/investment entries', () => {
    const res = buildCashflowSeries({
      transactions: sampleTxs,
      timeframe: '7d',
      nowMs: NOW_MS,
    });

    assert.equal(res.granularity, 'daily');
    assert.equal(res.start_date, '2026-12-18');
    assert.equal(res.end_date, '2026-12-24');
    assert.equal(res.buckets.length, 7);

    assert.equal(res.summary.total_inflow_cents, 620000);
    assert.equal(res.summary.total_outflow_cents, 250000);
    assert.equal(res.summary.net_cents, 370000);
    assert.equal(res.summary.previous_inflow_cents, 400000);
    assert.equal(res.summary.previous_outflow_cents, 100000);
    assert.equal(res.summary.previous_net_cents, 300000);
    assert.equal(res.summary.inflow_delta_pct, 55);
    assert.equal(res.summary.outflow_delta_pct, 150);
    assert.equal(res.summary.net_delta_pct, 23.3);
    assert.equal(res.summary.savings_rate_pct, 59.7);
    assert.equal(res.summary.has_activity, true);
    assert.equal(res.summary.tx_count, 4);

    // Cumulative net ends exactly at total net
    assert.equal(res.buckets[res.buckets.length - 1].cumulative_net_cents, 370000);
    assert.equal(res.summary.best_bucket?.net_cents, 500000);
    assert.equal(res.summary.worst_bucket?.net_cents, -200000);
  });

  it('builds 6m and 1y monthly buckets and respects granularity overrides', () => {
    const res6m = buildCashflowSeries({
      transactions: sampleTxs,
      timeframe: '6m',
      nowMs: NOW_MS,
    });
    assert.equal(res6m.granularity, 'monthly');
    assert.equal(res6m.buckets.length, 6);
    assert.equal(res6m.buckets[5].key, '2026-12');
    assert.equal(res6m.buckets[4].key, '2026-11');
    assert.equal(res6m.buckets[4].inflow_cents, 800000);
    assert.equal(res6m.buckets[4].outflow_cents, 300000);

    const res1y = buildCashflowSeries({
      transactions: sampleTxs,
      timeframe: '1y',
      nowMs: NOW_MS,
    });
    assert.equal(res1y.granularity, 'monthly');
    assert.equal(res1y.buckets.length, 12);

    // 90d defaults to weekly
    const res90d = buildCashflowSeries({
      transactions: sampleTxs,
      timeframe: '90d',
      nowMs: NOW_MS,
    });
    assert.equal(res90d.granularity, 'weekly');
    assert.ok(res90d.buckets.length >= 12 && res90d.buckets.length <= 14);

    // Daily override on 1y safely degrades to weekly to avoid 365 noisy bars
    const res1yDaily = buildCashflowSeries({
      transactions: sampleTxs,
      timeframe: '1y',
      granularity: 'daily',
      nowMs: NOW_MS,
    });
    assert.equal(res1yDaily.granularity, 'weekly');
  });

  it('handles custom date ranges including inverted dates cleanly', () => {
    const inverted = resolveCashflowDateRange({
      timeframe: 'custom',
      startDate: '2026-12-23',
      endDate: '2026-11-10',
      nowMs: NOW_MS,
    });
    assert.equal(inverted.spanDays, 44);

    const res = buildCashflowSeries({
      transactions: sampleTxs,
      timeframe: 'custom',
      startDate: '2026-12-23',
      endDate: '2026-11-10',
      granularity: 'monthly',
      nowMs: NOW_MS,
    });
    assert.equal(res.start_date, '2026-11-10');
    assert.equal(res.end_date, '2026-12-23');
    assert.equal(res.buckets.length, 2);
    assert.equal(res.summary.total_inflow_cents, 1820000);
    assert.equal(res.summary.total_outflow_cents, 650000);
  });

  it('handles empty datasets without NaN or crashing', () => {
    const res = buildCashflowSeries({
      transactions: [],
      timeframe: '30d',
      nowMs: NOW_MS,
    });
    assert.equal(res.buckets.length, 30);
    assert.equal(res.summary.has_activity, false);
    assert.equal(res.summary.savings_rate_pct, 0);
    assert.equal(res.summary.inflow_delta_pct, 0);
    assert.equal(res.summary.best_bucket, null);
    assert.equal(res.summary.worst_bucket, null);
  });

  it('provides clean default helpers and range labels', () => {
    assert.equal(getDefaultGranularity('7d'), 'daily');
    assert.equal(getDefaultGranularity('90d'), 'weekly');
    assert.equal(getDefaultGranularity('6m'), 'monthly');
    assert.equal(timeframeFromDays(7), '7d');
    assert.equal(timeframeFromDays(30), '30d');
    assert.equal(timeframeFromDays(90), '90d');
    assert.equal(timeframeFromDays(365), '1y');
    assert.equal(formatCashflowRangeLabel('2026-12-01', '2026-12-24'), 'Dec 1 – Dec 24, 2026');
    assert.equal(formatCashflowRangeLabel('2025-12-01', '2026-12-24'), 'Dec 1, 2025 – Dec 24, 2026');
  });

  it('extracts income and expense category tags and filters series while keeping full tag lists', () => {
    const taggedTxs: CashflowChartTxInput[] = [
      { amount_cents: 500000, type: 'income', category: 'Retainer Revenue', status: 'completed', occurred_at: '2026-12-23T10:00:00Z' },
      { amount_cents: 150000, type: 'deposit', category: 'Client Refunds', status: 'completed', occurred_at: '2026-12-21T10:00:00Z' },
      { amount_cents: 200000, type: 'expense', category: 'Payroll', status: 'completed', occurred_at: '2026-12-22T10:00:00Z' },
      { amount_cents: 80000, type: 'expense', category: 'Cloud Infrastructure', status: 'completed', occurred_at: '2026-12-20T10:00:00Z' },
      { amount_cents: 90000, type: 'expense', category: 'Payroll', status: 'completed', occurred_at: '2026-12-14T10:00:00Z' },
      { amount_cents: 300000, type: 'income', category: 'Ignored Failed', status: 'failed', occurred_at: '2026-12-23T10:00:00Z' },
      { amount_cents: 300000, type: 'transfer', category: 'Vault Transfer', status: 'completed', occurred_at: '2026-12-23T10:00:00Z' },
    ];

    const cats = extractCashflowCategories(taggedTxs);
    assert.deepEqual(cats.income, ['Client Refunds', 'Retainer Revenue']);
    assert.deepEqual(cats.expense, ['Cloud Infrastructure', 'Payroll']);

    const incomeOnly = buildCashflowSeries({
      transactions: taggedTxs,
      timeframe: '7d',
      incomeCategory: 'retainer revenue',
      nowMs: NOW_MS,
    });
    assert.equal(incomeOnly.summary.total_inflow_cents, 500000);
    assert.equal(incomeOnly.summary.total_outflow_cents, 280000);
    assert.deepEqual(incomeOnly.available_categories.income, ['Client Refunds', 'Retainer Revenue']);
    assert.equal(incomeOnly.filters.income_category, 'retainer revenue');
    assert.equal(incomeOnly.filters.expense_category, null);

    const bothFiltered = buildCashflowSeries({
      transactions: taggedTxs,
      timeframe: '7d',
      incomeCategory: 'Retainer Revenue',
      expenseCategory: 'Payroll',
      nowMs: NOW_MS,
    });
    assert.equal(bothFiltered.summary.total_inflow_cents, 500000);
    assert.equal(bothFiltered.summary.total_outflow_cents, 200000);
    assert.equal(bothFiltered.summary.previous_outflow_cents, 90000);
    assert.equal(bothFiltered.summary.net_cents, 300000);
    assert.equal(bothFiltered.summary.tx_count, 2);

    const noMatch = buildCashflowSeries({
      transactions: taggedTxs,
      timeframe: '7d',
      incomeCategory: 'Nonexistent Tag',
      expenseCategory: 'Also Missing',
      nowMs: NOW_MS,
    });
    assert.equal(noMatch.summary.has_activity, false);
    assert.equal(noMatch.summary.total_inflow_cents, 0);
    assert.equal(noMatch.summary.total_outflow_cents, 0);
    assert.deepEqual(noMatch.available_categories.expense, ['Cloud Infrastructure', 'Payroll']);
  });

  it('aggregates quarterly calendar buckets across year boundaries and supports 2y horizon', () => {
    const qTxs: CashflowChartTxInput[] = [
      { amount_cents: 1000000, type: 'income', status: 'completed', occurred_at: '2025-11-15T10:00:00Z' }, // Q4 2025
      { amount_cents: 400000, type: 'expense', status: 'completed', occurred_at: '2025-12-02T10:00:00Z' }, // Q4 2025
      { amount_cents: 900000, type: 'income', status: 'completed', occurred_at: '2026-02-10T10:00:00Z' }, // Q1 2026
      { amount_cents: 350000, type: 'expense', status: 'completed', occurred_at: '2026-03-20T10:00:00Z' }, // Q1 2026
      { amount_cents: 1200000, type: 'income', status: 'completed', occurred_at: '2026-05-08T10:00:00Z' }, // Q2 2026
      { amount_cents: 600000, type: 'expense', status: 'completed', occurred_at: '2026-08-19T10:00:00Z' }, // Q3 2026
      { amount_cents: 1500000, type: 'income', status: 'completed', occurred_at: '2026-10-05T10:00:00Z' }, // Q4 2026
      { amount_cents: 700000, type: 'expense', status: 'completed', occurred_at: '2026-12-10T10:00:00Z' }, // Q4 2026
      { amount_cents: 999999, type: 'income', status: 'failed', occurred_at: '2026-11-10T10:00:00Z' },
    ];

    const resCustomQ = buildCashflowSeries({
      transactions: qTxs,
      timeframe: 'custom',
      startDate: '2025-10-01',
      endDate: '2026-12-24',
      granularity: 'quarterly',
      nowMs: NOW_MS,
    });
    assert.equal(resCustomQ.granularity, 'quarterly');
    assert.equal(resCustomQ.buckets.length, 5);
    assert.deepEqual(
      resCustomQ.buckets.map((b) => b.key),
      ['2025-Q4', '2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4']
    );
    assert.equal(resCustomQ.buckets[0].short_label, "Q4 '25");
    assert.equal(resCustomQ.buckets[0].label, 'Q4 2025 (Oct–Dec)');
    assert.equal(resCustomQ.buckets[0].inflow_cents, 1000000);
    assert.equal(resCustomQ.buckets[0].outflow_cents, 400000);
    assert.equal(resCustomQ.buckets[0].net_cents, 600000);
    assert.equal(resCustomQ.buckets[4].inflow_cents, 1500000);
    assert.equal(resCustomQ.buckets[4].outflow_cents, 700000);
    assert.equal(resCustomQ.buckets[4].cumulative_net_cents, 2550000);

    // 2Y timeframe defaults to quarterly and spans at least 8 calendar quarters
    const res2y = buildCashflowSeries({
      transactions: qTxs,
      timeframe: '2y',
      nowMs: NOW_MS,
    });
    assert.equal(res2y.granularity, 'quarterly');
    assert.ok(res2y.buckets.length >= 8 && res2y.buckets.length <= 9);
    assert.equal(getDefaultGranularity('2y'), 'quarterly');
    assert.equal(timeframeFromDays(730), '2y');
  });
});
