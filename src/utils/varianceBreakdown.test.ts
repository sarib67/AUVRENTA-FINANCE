import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVarianceBreakdownQuery,
  buildVarianceCsv,
  deriveDefaultDirectionForKind,
  filterAndSortVarianceItems,
  parseMonthKeyFromAnomalyId,
  type VarianceLineItem,
} from './varianceBreakdown.ts';

const SAMPLE_ITEMS: VarianceLineItem[] = [
  {
    id: 1,
    referenceCode: 'PAY-101',
    title: 'Executive Payroll Run',
    category: 'Payroll',
    accountName: 'Operating Treasury',
    accountType: 'checking',
    type: 'expense',
    direction: 'outflow',
    amountCents: 3120000,
    signedAmountCents: -3120000,
    paymentMethod: 'ACH',
    status: 'completed',
    description: 'Bi-weekly payroll settlement',
    occurredAt: '2026-12-15T12:00:00Z',
    sharePct: 60.0,
  },
  {
    id: 2,
    referenceCode: 'WIRE-202',
    title: 'AWS Cloud Hosting',
    category: 'Operations',
    accountName: 'Operating Treasury',
    accountType: 'checking',
    type: 'expense',
    direction: 'outflow',
    amountCents: 684000,
    signedAmountCents: -684000,
    paymentMethod: 'Wire Transfer',
    status: 'completed',
    description: 'Monthly infrastructure',
    occurredAt: '2026-12-22T10:00:00Z',
    sharePct: 13.2,
  },
  {
    id: 3,
    referenceCode: 'INV-303',
    title: 'Northstar Advisory Retainer',
    category: 'Retainer Revenue',
    accountName: 'Operating Treasury',
    accountType: 'checking',
    type: 'income',
    direction: 'inflow',
    amountCents: 4850000,
    signedAmountCents: 4850000,
    paymentMethod: 'Wire Transfer',
    status: 'completed',
    description: 'Q4 retainer settlement',
    occurredAt: '2026-12-14T09:00:00Z',
    sharePct: 100.0,
  },
];

test('filterAndSortVarianceItems filters by direction, category, search, and sorts accurately', () => {
  const outflows = filterAndSortVarianceItems(SAMPLE_ITEMS, { direction: 'outflow' });
  assert.equal(outflows.length, 2);
  assert.equal(outflows[0].referenceCode, 'PAY-101');

  const payrollOnly = filterAndSortVarianceItems(SAMPLE_ITEMS, { category: 'payroll' });
  assert.equal(payrollOnly.length, 1);
  assert.equal(payrollOnly[0].id, 1);

  const byDate = filterAndSortVarianceItems(SAMPLE_ITEMS, { sortBy: 'date_desc' });
  assert.equal(byDate[0].referenceCode, 'WIRE-202');

  const searched = filterAndSortVarianceItems(SAMPLE_ITEMS, { search: 'northstar' });
  assert.equal(searched.length, 1);
  assert.equal(searched[0].direction, 'inflow');

  const byTitle = filterAndSortVarianceItems(SAMPLE_ITEMS, { sortBy: 'title_asc' });
  assert.equal(byTitle[0].title, 'AWS Cloud Hosting');
});

test('query builder, default direction, anomaly id parser, and CSV export behave reliably', () => {
  assert.equal(deriveDefaultDirectionForKind('outflow_spike'), 'outflow');
  assert.equal(deriveDefaultDirectionForKind('inflow_drop'), 'inflow');
  assert.equal(deriveDefaultDirectionForKind('net_cashflow'), 'all');

  assert.equal(parseMonthKeyFromAnomalyId('outflow-2026-12'), '2026-12');
  assert.equal(parseMonthKeyFromAnomalyId('cat-2026-10-payroll'), '2026-10');
  assert.equal(parseMonthKeyFromAnomalyId('no-month'), null);

  const qs = buildVarianceBreakdownQuery({
    kind: 'outflow_spike',
    title: "Dec '26 Outflow Surge",
    label: "Dec '26",
    monthKey: '2026-12',
    scope: 'all',
    days: 30,
  });
  assert.match(qs, /kind=outflow_spike/);
  assert.match(qs, /month=2026-12/);

  const csv = buildVarianceCsv("Dec '26", "Dec '26 Outflow Surge", [SAMPLE_ITEMS[0]], 'USD');
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /Amount \(USD\)/);
  assert.match(lines[1], /-31200\.00/);
  assert.match(lines[1], /PAY-101/);
});
