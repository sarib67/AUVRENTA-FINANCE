import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeTreasuryLiquidity, rollupForecastByQuarter } from './treasuryMetrics.ts';
import { build12MonthCashflowForecast } from './cashflowForecast.ts';
import type { Account, Payment } from '../types';

const NOW_MS = Date.UTC(2026, 11, 25, 12, 0, 0); // 2026-12-25

function makeAccount(partial: Partial<Account> & Pick<Account, 'id' | 'account_type' | 'balance_cents'>): Account {
  return {
    user_id: 1,
    name: `Acct ${partial.id}`,
    account_number: `1000${partial.id}`,
    currency: 'USD',
    status: 'active',
    institution: 'Auvrenta Treasury',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-25T00:00:00Z',
    ...partial,
  };
}

function makePayment(partial: Partial<Payment> & Pick<Payment, 'id' | 'from_account_id' | 'amount_cents' | 'scheduled_date'>): Payment {
  return {
    user_id: 1,
    to_account_id: null,
    recipient_name: 'Vendor',
    recipient_reference: 'REF-1',
    payment_type: 'scheduled',
    frequency: 'once',
    status: 'scheduled',
    notes: '',
    is_simulated: 1,
    created_at: '2026-12-01T00:00:00Z',
    ...partial,
  };
}

describe('treasuryMetrics', () => {
  it('calculates liquidity tiers, credit exposure, commitments, and self-sustaining status', () => {
    const accounts: Account[] = [
      makeAccount({ id: 1, name: 'Main Operating', account_type: 'current', balance_cents: 40000000 }), // $400k
      makeAccount({ id: 2, name: 'Treasury Reserve', account_type: 'savings', balance_cents: 60000000 }), // $600k
      makeAccount({ id: 3, name: 'Marketable ETFs', account_type: 'investment', balance_cents: 25000000 }), // $250k
      makeAccount({ id: 4, name: 'Corporate Card', account_type: 'credit', balance_cents: -5000000 }), // $50k owed
      makeAccount({ id: 5, name: 'Frozen Escrow', account_type: 'savings', balance_cents: 99999999, status: 'frozen' }),
    ];

    const payments: Payment[] = [
      makePayment({ id: 10, from_account_id: 1, amount_cents: 10000000, scheduled_date: '2026-12-28', recipient_name: 'Payroll' }), // 3d -> due_soon
      makePayment({ id: 11, from_account_id: 1, amount_cents: 5000000, scheduled_date: '2027-01-15', recipient_name: 'Cloud' }), // 21d -> upcoming
      makePayment({ id: 12, from_account_id: 1, amount_cents: 8000000, scheduled_date: '2027-02-20', recipient_name: 'Audit' }), // 57d -> scheduled (90d only)
      makePayment({ id: 13, from_account_id: 1, amount_cents: 3000000, scheduled_date: '2026-12-10', status: 'completed' }), // ignored
      makePayment({ id: 14, from_account_id: 1, amount_cents: 4000000, scheduled_date: '2026-12-27', payment_type: 'receive' }), // ignored (incoming)
    ];

    const snap = computeTreasuryLiquidity({
      accounts,
      payments,
      monthlySeries: [
        { cash_in: 180000, cash_out: 120000 },
        { cash_in: 200000, cash_out: 130000 },
      ],
      nowMs: NOW_MS,
    });

    assert.equal(snap.activeAccountsCount, 4);
    assert.equal(snap.frozenAccountsCount, 1);
    assert.equal(snap.availableOperatingCashCents, 40000000);
    assert.equal(snap.reserveBufferCents, 60000000);
    assert.equal(snap.totalLiquidCashCents, 100000000); // $1M (excludes frozen & investments)
    assert.equal(snap.investmentBalanceCents, 25000000);
    assert.equal(snap.totalGrossAssetsCents, 125000000);
    assert.equal(snap.creditExposureCents, 5000000);
    assert.equal(snap.upcomingCommitments30dCents, 15000000);
    assert.equal(snap.upcomingCommitments90dCents, 23000000);
    assert.equal(snap.netLiquidityAfterCommitmentsCents, 85000000);
    assert.equal(snap.runwayStatus, 'self_sustaining');
    assert.equal(snap.netRunwayMonths, null);
    assert.equal(snap.upcomingCommitments.length, 3);
    assert.equal(snap.upcomingCommitments[0].urgency, 'due_soon');
    assert.equal(snap.upcomingCommitments[0].recipientName, 'Payroll');
  });

  it('computes burn-based net runway and critical/watch thresholds accurately', () => {
    const accounts: Account[] = [
      makeAccount({ id: 1, account_type: 'current', balance_cents: 25000000 }), // $250k
    ];

    const watchSnap = computeTreasuryLiquidity({
      accounts,
      payments: [],
      monthlySeries: [{ cash_in: 70000, cash_out: 100000 }], // $30k/mo burn -> 8.3 mo
      nowMs: NOW_MS,
    });
    assert.equal(watchSnap.monthlyNetBurnCents, 3000000);
    assert.equal(watchSnap.netRunwayMonths, 8.3);
    assert.equal(watchSnap.reserveCoverageMonths, 2.5);
    assert.equal(watchSnap.runwayStatus, 'watch');

    const criticalSnap = computeTreasuryLiquidity({
      accounts,
      payments: [],
      monthlySeries: [{ cash_in: 50000, cash_out: 100000 }], // $50k/mo burn -> 5.0 mo
      nowMs: NOW_MS,
    });
    assert.equal(criticalSnap.netRunwayMonths, 5);
    assert.equal(criticalSnap.runwayStatus, 'critical');
  });

  it('handles empty accounts and rolls up 12-month forecast cleanly by quarter', () => {
    const empty = computeTreasuryLiquidity({
      accounts: [],
      payments: [],
      monthlySeries: [],
      nowMs: NOW_MS,
    });
    assert.equal(empty.runwayStatus, 'no_data');
    assert.equal(empty.totalLiquidCashCents, 0);
    assert.equal(empty.quickLiquidityRatio, null);

    const forecast = build12MonthCashflowForecast({
      monthlySeries: [
        { cash_in: 120000, cash_out: 95000 },
        { cash_in: 125000, cash_out: 98000 },
      ],
      startingBalance: 500000,
      scenario: 'base',
      nowMs: NOW_MS,
    });
    const quarters = rollupForecastByQuarter(forecast);
    assert.equal(quarters.length, 4);
    assert.equal(quarters[0].monthsCount, 3);
    assert.equal(quarters[3].endingBalance, forecast.endingBalance);
  });
});
