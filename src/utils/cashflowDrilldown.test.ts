import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthlyCashflowDrilldown,
  compareCashflowMonths,
  extractDrilldownCategories,
  filterBucketsByCategoryTags,
  filterDrilldownTransactions,
  type CashflowTxInput,
} from './cashflowDrilldown';

const SAMPLE_TXS: CashflowTxInput[] = [
  {
    id: 1,
    account_id: 1,
    account_name: 'Operating',
    reference_code: 'TX-1',
    title: 'Client Retainer A',
    category: 'Advisory Revenue',
    amount_cents: 500_000,
    type: 'income',
    payment_method: 'Wire',
    status: 'completed',
    occurred_at: '2026-11-12T10:00:00Z',
  },
  {
    id: 2,
    account_id: 1,
    account_name: 'Operating',
    reference_code: 'TX-2',
    title: 'Cloud Billing',
    category: 'Infrastructure',
    amount_cents: 120_000,
    type: 'expense',
    payment_method: 'Card',
    status: 'completed',
    occurred_at: '2026-11-18T10:00:00Z',
  },
  {
    id: 3,
    account_id: 1,
    account_name: 'Operating',
    reference_code: 'TX-3',
    title: 'Client Retainer B',
    category: 'Advisory Revenue',
    amount_cents: 750_000,
    type: 'income',
    payment_method: 'Wire',
    status: 'completed',
    occurred_at: '2026-12-05T10:00:00Z',
  },
  {
    id: 4,
    account_id: 1,
    account_name: 'Operating',
    reference_code: 'TX-4',
    title: 'Failed Payout',
    category: 'Payroll',
    amount_cents: 90_000,
    type: 'expense',
    payment_method: 'ACH',
    status: 'failed',
    occurred_at: '2026-12-06T10:00:00Z',
  },
  {
    id: 5,
    account_id: 1,
    account_name: 'Operating',
    reference_code: 'TX-5',
    title: 'Cloud Scaling',
    category: 'Infrastructure',
    amount_cents: 180_000,
    type: 'expense',
    payment_method: 'Card',
    status: 'completed',
    occurred_at: '2026-12-10T10:00:00Z',
  },
];

const NOW = Date.parse('2026-12-22T12:00:00Z');

test('buildMonthlyCashflowDrilldown groups inflows, outflows, and categories while skipping failed transactions', () => {
  const buckets = buildMonthlyCashflowDrilldown(SAMPLE_TXS, 6, NOW);
  assert.equal(buckets.length, 6);
  const nov = buckets.find((b) => b.month === '2026-11')!;
  const dec = buckets.find((b) => b.month === '2026-12')!;

  assert.equal(nov.inflow_cents, 500_000);
  assert.equal(nov.outflow_cents, 120_000);
  assert.equal(nov.net_cents, 380_000);

  assert.equal(dec.inflow_cents, 750_000);
  assert.equal(dec.outflow_cents, 180_000); // failed tx excluded
  assert.equal(dec.net_cents, 570_000);
  assert.equal(dec.categories.length, 2);
});

test('compareCashflowMonths calculates accurate deltas and category variances', () => {
  const buckets = buildMonthlyCashflowDrilldown(SAMPLE_TXS, 6, NOW);
  const cmp = compareCashflowMonths(buckets, '2026-12', '2026-11', 'all');
  assert.ok(cmp);
  assert.equal(cmp.inflow_delta_cents, 250_000);
  assert.equal(cmp.inflow_delta_pct, 50);
  assert.equal(cmp.outflow_delta_cents, 60_000);
  assert.equal(cmp.outflow_delta_pct, 50);
  assert.equal(cmp.net_delta_cents, 190_000);
  assert.equal(cmp.category_variances[0].category, 'Advisory Revenue');
  assert.equal(cmp.category_variances[0].delta_cents, 250_000);

  const selfCmp = compareCashflowMonths(buckets, '2026-11', '2026-11', 'all');
  assert.ok(selfCmp);
  assert.equal(selfCmp.compare, null);
});

test('filterDrilldownTransactions filters by month, flow type, and category', () => {
  const allDec = filterDrilldownTransactions(SAMPLE_TXS, { month: '2026-12' });
  assert.equal(allDec.length, 2);

  const outDec = filterDrilldownTransactions(SAMPLE_TXS, { month: '2026-12', flow: 'outflow' });
  assert.deepEqual(outDec.map((t) => t.id), [5]);

  const catNov = filterDrilldownTransactions(SAMPLE_TXS, {
    month: '2026-11',
    category: 'Advisory Revenue',
  });
  assert.deepEqual(catNov.map((t) => t.id), [1]);
});

test('extractDrilldownCategories and filterBucketsByCategoryTags filter income and expenses by tag', () => {
  const buckets = buildMonthlyCashflowDrilldown(SAMPLE_TXS, 6, NOW);
  const cats = extractDrilldownCategories(buckets);
  assert.deepEqual(cats.income, ['Advisory Revenue']);
  assert.deepEqual(cats.expense, ['Infrastructure']);

  const filtered = filterBucketsByCategoryTags(buckets, {
    incomeCategory: 'Advisory Revenue',
    expenseCategory: 'Missing Expense',
  });
  const dec = filtered.find((b) => b.month === '2026-12')!;
  assert.equal(dec.inflow_cents, 750_000);
  assert.equal(dec.outflow_cents, 0);
  assert.equal(dec.net_cents, 750_000);

  const filteredTxs = filterDrilldownTransactions(SAMPLE_TXS, {
    month: '2026-12',
    incomeCategory: 'Advisory Revenue',
    expenseCategory: 'Missing Expense',
  });
  assert.deepEqual(filteredTxs.map((t) => t.id), [3]);
});
