import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgingReport,
  buildRecurringVendorBreakdown,
  classifyAgingBucket,
  inferPaymentTermsLabel,
} from './agingAndVendors';

test('buildAgingReport classifies AR invoices and AP obligations across all 5 standard buckets', () => {
  const report = buildAgingReport({
    todayIso: '2026-12-22',
    invoices: [
      { id: 1, invoice_number: 'INV-1', client_name: 'Alpha', issue_date: '2026-12-01', due_date: '2026-12-31', status: 'sent', total_cents: 100_000 }, // Current
      { id: 2, invoice_number: 'INV-2', client_name: 'Beta', issue_date: '2026-11-01', due_date: '2026-12-01', status: 'sent', total_cents: 200_000 }, // 21d overdue
      { id: 3, invoice_number: 'INV-3', client_name: 'Gamma', issue_date: '2026-08-01', due_date: '2026-09-01', status: 'sent', total_cents: 300_000 }, // 112d overdue
      { id: 4, invoice_number: 'INV-4', client_name: 'Paid Co', issue_date: '2026-10-01', due_date: '2026-10-31', status: 'paid', total_cents: 999_999 }, // Excluded
    ],
    gmailPayables: [
      { id: 10, vendor: 'AWS', title: 'AWS Invoice Oct', document_kind: 'invoice', flow_type: 'outflow', amount_cents: 50_000, occurred_at: '2026-10-10T00:00:00Z', imported_tx_id: null }, // Due Nov 9 -> 43d overdue
    ],
    scheduledPayments: [
      { id: 20, recipient_name: 'Deel Payroll', recipient_reference: 'PAY-20', payment_type: 'scheduled', amount_cents: 150_000, scheduled_date: '2026-12-30', status: 'scheduled' }, // Current
    ],
  });

  assert.equal(classifyAgingBucket(0), 'current');
  assert.equal(classifyAgingBucket(15), 'days_1_30');
  assert.equal(classifyAgingBucket(45), 'days_31_60');
  assert.equal(classifyAgingBucket(75), 'days_61_90');
  assert.equal(classifyAgingBucket(95), 'days_90_plus');
  assert.equal(inferPaymentTermsLabel('2026-12-01', '2026-12-31'), 'Net 30');

  assert.equal(report.total_ar_cents, 600_000);
  assert.equal(report.overdue_ar_cents, 500_000);
  assert.equal(report.total_ap_cents, 200_000);
  assert.equal(report.overdue_ap_cents, 50_000);
  assert.equal(report.net_working_capital_gap_cents, 400_000);

  const b31_60 = report.buckets.find((b) => b.key === 'days_31_60')!;
  assert.equal(b31_60.ap_cents, 50_000);
  const b90 = report.buckets.find((b) => b.key === 'days_90_plus')!;
  assert.equal(b90.ar_cents, 300_000);
});

test('buildRecurringVendorBreakdown identifies recurring vendors, cadence, annualized run-rate, and rule coverage', () => {
  const result = buildRecurringVendorBreakdown({
    autoPostRulePatterns: ['AWS'],
    transactions: [
      { title: 'AWS Cloud Infrastructure', category: 'Cloud & Infrastructure', amount_cents: 120_000, type: 'expense', status: 'completed', occurred_at: '2026-10-05T00:00:00Z' },
      { title: 'AWS Cloud Infrastructure', category: 'Cloud & Infrastructure', amount_cents: 130_000, type: 'expense', status: 'completed', occurred_at: '2026-11-05T00:00:00Z' },
      { title: 'AWS Cloud Infrastructure', category: 'Cloud & Infrastructure', amount_cents: 140_000, type: 'expense', status: 'completed', occurred_at: '2026-12-05T00:00:00Z' },
      { title: 'Executive Payroll Run', category: 'Payroll', amount_cents: 500_000, type: 'expense', status: 'completed', occurred_at: '2026-12-10T00:00:00Z' },
      { title: 'One-off Conference Booth', category: 'Marketing', amount_cents: 80_000, type: 'expense', status: 'completed', occurred_at: '2026-11-15T00:00:00Z' },
    ],
  });

  assert.equal(result.recurring_vendor_count, 2); // AWS (3x) + Payroll (hinted)
  assert.equal(result.autopost_covered_count, 1);
  assert.equal(result.rule_coverage_pct, 50);
  assert.equal(result.vendors[0].vendor, 'Executive Payroll');
  const aws = result.vendors.find((v) => v.vendor === 'AWS Cloud Infrastructure')!;
  assert.ok(aws);
  assert.equal(aws.cadence, 'Monthly');
  assert.equal(aws.has_autopost_rule, true);
  assert.equal(aws.annualized_spend_cents, 130_000 * 12);
});
