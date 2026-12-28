import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchAndClassifyRows,
  parseBankCsv,
  sanitizeCsvTextCell,
  summarizeBatchRows,
  type ReconExistingTx,
  type ReconRule,
} from './bankReconciliation';

test('parseBankCsv handles quoted commas, accounting negatives, split debit/credit, and sanitizes formulas', () => {
  const csv = [
    'Date,Description,Reference,Amount',
    '2026-12-14,"Northstar Labs, Retainer",TXN-90412,"48,500.00"',
    '2026-12-13,"AWS Cloud Billing",INV-77,"(6,840.00)"',
    '2026-12-15,"=SUM(A1:A2) Vendor Payout",INV-88,-1200.50',
  ].join('\n');

  const res = parseBankCsv(csv);
  assert.equal(res.error, undefined);
  assert.equal(res.rows.length, 3);
  assert.equal(res.rows[0].amount_cents, 4_850_000);
  assert.equal(res.rows[0].flow_type, 'inflow');
  assert.equal(res.rows[1].amount_cents, 684_000);
  assert.equal(res.rows[1].flow_type, 'outflow');
  assert.equal(res.rows[2].description.startsWith("'="), true);

  assert.equal(sanitizeCsvTextCell('=CMD|calc'), "'=CMD|calc");
  assert.equal(sanitizeCsvTextCell('Normal Vendor'), 'Normal Vendor');

  const splitCsv = [
    'Transaction Date,Merchant,Debit,Credit',
    '12/18/2026,Figma Enterprise,180.00,',
    '12/19/2026,Quarterly Yield,,4250.00',
  ].join('\n');
  const splitRes = parseBankCsv(splitCsv);
  assert.equal(splitRes.rows.length, 2);
  assert.equal(splitRes.rows[0].flow_type, 'outflow');
  assert.equal(splitRes.rows[0].amount_cents, 18_000);
  assert.equal(splitRes.rows[0].occurred_at, '2026-12-18');
  assert.equal(splitRes.rows[1].flow_type, 'inflow');
  assert.equal(splitRes.rows[1].amount_cents, 425_000);
});

test('matchAndClassifyRows auto-skips duplicates, applies custom rules, and flags exceptions', () => {
  const existing: ReconExistingTx[] = [
    {
      id: 1,
      reference_code: 'TXN-90412',
      title: 'Enterprise Advisory Retainer — Northstar Labs',
      category: 'Advisory Revenue',
      amount_cents: 4_850_000,
      type: 'income',
      status: 'completed',
      occurred_at: '2026-12-14T00:00:00Z',
    },
    {
      id: 2,
      reference_code: 'TXN-90411',
      title: 'Cloud Infrastructure & Data Feeds',
      category: 'Operations',
      amount_cents: 684_000,
      type: 'expense',
      status: 'completed',
      occurred_at: '2026-12-13T00:00:00Z',
    },
  ];

  const rules: ReconRule[] = [
    { id: 10, pattern: 'linear', category: 'Engineering Tools', flow_type: 'outflow', is_active: 1 },
  ];

  const parsed = parseBankCsv(
    [
      'Date,Description,Reference,Amount',
      '2026-12-14,Northstar Labs Wire,TXN-90412,48500.00', // exact ref duplicate
      '2026-12-14,Cloud Infrastructure Data Feeds,,-6840.00', // fuzzy amount+date+desc duplicate
      '2026-12-16,Linear Annual Plan,,-420.00', // custom rule match
      '2026-12-17,Mystery Wire Transfer,,-950.00', // uncategorized exception
      '2026-12-18,Large Equipment Settlement,,-30000.00', // high value + uncategorized exception
    ].join('\n')
  );

  const candidates = matchAndClassifyRows({
    rows: parsed.rows,
    existingTransactions: existing,
    rules,
  });

  assert.equal(candidates[0].action, 'skip_duplicate');
  assert.equal(candidates[0].match_confidence, 100);
  assert.equal(candidates[1].action, 'skip_duplicate');
  assert.ok(candidates[1].match_confidence >= 90);
  assert.equal(candidates[2].action, 'post');
  assert.equal(candidates[2].suggested_category, 'Engineering Tools');
  assert.equal(candidates[2].applied_rule_id, 10);
  assert.equal(candidates[3].action, 'post');
  assert.equal(candidates[3].is_exception, true);
  assert.equal(candidates[4].is_exception, true);
  assert.match(candidates[4].exception_reason, /High-value/);

  const summary = summarizeBatchRows(candidates);
  assert.equal(summary.total_rows, 5);
  assert.equal(summary.duplicate_count, 2);
  assert.equal(summary.to_post_count, 3);
  assert.equal(summary.exception_count, 2);
  assert.equal(summary.outflow_post_cents, 42_000 + 95_000 + 3_000_000);
});
