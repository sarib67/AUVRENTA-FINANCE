import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessCounterpartyCreditRisk,
  buildReceivablesPortfolioRiskSummary,
  classifyRiskTier,
} from './receivablesRisk';

test('assessCounterpartyCreditRisk scores timely high-value client as low risk and overdue client as elevated/high risk', () => {
  const todayIso = '2026-12-22';

  const reliable = assessCounterpartyCreditRisk({
    counterparty_key: 'client:1',
    client_id: 1,
    client_name: 'Meridian Holdings',
    client_email: 'ap@meridian.example',
    managed_assets_cents: 4_500_000_00,
    total_open_ar_cents: 1_000_000,
    todayIso,
    invoices: [
      { id: 1, client_name: 'Meridian Holdings', client_email: 'ap@meridian.example', status: 'paid', issue_date: '2026-09-01', due_date: '2026-09-30', paid_at: '2026-09-28', total_cents: 500_000 },
      { id: 2, client_name: 'Meridian Holdings', client_email: 'ap@meridian.example', status: 'paid', issue_date: '2026-10-01', due_date: '2026-10-30', paid_at: '2026-10-29', total_cents: 500_000 },
      { id: 3, client_name: 'Meridian Holdings', client_email: 'ap@meridian.example', status: 'sent', issue_date: '2026-12-01', due_date: '2026-12-31', total_cents: 300_000 },
    ],
  });

  assert.ok(reliable.credit_score >= 740, `Expected low-risk score >= 740, got ${reliable.credit_score}`);
  assert.equal(reliable.risk_tier, 'low');
  assert.equal(reliable.on_time_rate_pct, 100);
  assert.equal(reliable.recommended_terms, 'Net 45');

  const risky = assessCounterpartyCreditRisk({
    counterparty_key: 'email:late@acme.example',
    client_name: 'Acme Logistics',
    client_email: 'late@acme.example',
    total_open_ar_cents: 1_000_000,
    todayIso,
    invoices: [
      { id: 4, client_name: 'Acme Logistics', client_email: 'late@acme.example', status: 'paid', issue_date: '2026-07-01', due_date: '2026-07-15', paid_at: '2026-09-10', total_cents: 200_000 },
      { id: 5, client_name: 'Acme Logistics', client_email: 'late@acme.example', status: 'sent', issue_date: '2026-09-01', due_date: '2026-09-30', total_cents: 700_000 },
    ],
  });

  assert.ok(risky.credit_score < 540, `Expected high-risk score < 540, got ${risky.credit_score}`);
  assert.equal(risky.risk_tier, 'high');
  assert.equal(risky.overdue_count, 1);
  assert.equal(risky.recommended_terms, '50% Deposit / Net 7');
  assert.equal(classifyRiskTier(700).tier, 'moderate');
});

test('buildReceivablesPortfolioRiskSummary aggregates concentration and weighted score', () => {
  const summary = buildReceivablesPortfolioRiskSummary({
    todayIso: '2026-12-22',
    clients: [
      { id: 1, name: 'Vanguard Advisory', email: 'v@example.com', managed_assets_cents: 5_000_000_00 },
    ],
    invoices: [
      { id: 1, client_id: 1, client_name: 'Vanguard Advisory', client_email: 'v@example.com', status: 'sent', issue_date: '2026-12-01', due_date: '2026-12-31', total_cents: 600_000 },
      { id: 2, client_name: 'Risky Co', client_email: 'r@example.com', status: 'sent', issue_date: '2026-09-01', due_date: '2026-09-15', total_cents: 400_000 },
    ],
  });

  assert.equal(summary.total_open_ar_cents, 1_000_000);
  assert.equal(summary.top_concentration_name, 'Vanguard Advisory');
  assert.equal(summary.top_concentration_pct, 60);
  assert.equal(summary.high_risk_exposure_cents, 400_000);
  assert.equal(summary.counterparties.length, 2);
});
