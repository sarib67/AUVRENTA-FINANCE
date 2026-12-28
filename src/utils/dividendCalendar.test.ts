import test from 'node:test';
import assert from 'node:assert/strict';
import type { InvestmentHolding } from '../types';
import {
  buildDividendCalendar,
  computeMonthlyPayoutBreakdown,
  filterMonthlyYieldSeries,
  formatExactUtcDate,
  resolveDividendProfile,
} from './dividendCalendar.ts';

function makeHolding(overrides: Partial<InvestmentHolding> & { id: number; symbol: string }): InvestmentHolding {
  return {
    name: overrides.symbol,
    category: 'etfs',
    quantity: 100,
    avg_cost_cents: 10_000,
    current_price_cents: 10_000,
    market_value_cents: 1_000_000,
    cost_basis_cents: 1_000_000,
    unrealised_pnl_cents: 0,
    return_pct: 0,
    day_change_pct: 0,
    is_demo: 0,
    ...overrides,
  };
}

test('buildDividendCalendar handles empty holdings cleanly', () => {
  const res = buildDividendCalendar({
    holdings: [],
    nowDate: new Date('2026-12-26T12:00:00Z'),
  });

  assert.equal(res.summary.annualProjectedCents, 0);
  assert.equal(res.summary.payingHoldingsCount, 0);
  assert.equal(res.summary.nextPayout, null);
  assert.equal(res.events.length, 0);
  assert.equal(res.monthlyBars.length, 12);
});

test('buildDividendCalendar computes monthly, quarterly, and semi-annual payouts chronologically', () => {
  const res = buildDividendCalendar({
    holdings: [
      makeHolding({ id: 1, symbol: 'SGOV', category: 'fixed_income', market_value_cents: 10_000_000, quantity: 1000 }),
      makeHolding({ id: 2, symbol: 'VOO', category: 'etfs', market_value_cents: 20_000_000, quantity: 400 }),
      makeHolding({ id: 3, symbol: 'UST10Y', category: 'bonds', market_value_cents: 10_000_000, quantity: 1000 }),
    ],
    nowDate: new Date('2026-12-26T00:00:00Z'),
    horizonMonths: 12,
  });

  assert.equal(res.summary.payingHoldingsCount, 3);
  // SGOV: 4.85% of $100k = $4,850; VOO: 1.35% of $200k = $2,700; UST10Y: 4.15% of $100k = $4,150
  assert.equal(res.summary.annualProjectedCents, 485_000 + 270_000 + 415_000);
  assert.equal(res.summary.nextPayout?.symbol, 'VOO');
  assert.equal(res.summary.nextPayout?.payDate, '2026-12-28');
  assert.equal(res.summary.nextPayout?.isDueSoon, true);
  assert.equal(res.summary.next30dCount, 2); // VOO Dec 28 + SGOV Jan 7
  // Events are chronologically sorted
  for (let i = 1; i < res.events.length; i++) {
    assert.ok(res.events[i].payDate >= res.events[i - 1].payDate);
  }
});

test('resolveDividendProfile applies custom overrides and disables non-paying holdings', () => {
  const custom = resolveDividendProfile(
    { symbol: 'NVDA', category: 'equities' },
    { NVDA: { annualYieldPct: 1.5, frequency: 'monthly', payDay: 12 } }
  );
  assert.equal(custom.isCustomized, true);
  assert.equal(custom.profile.annualYieldPct, 1.5);
  assert.equal(custom.profile.frequency, 'monthly');
  assert.equal(custom.profile.months.length, 12);
  assert.equal(custom.profile.payDay, 12);

  const disabled = resolveDividendProfile(
    { symbol: 'VOO', category: 'etfs' },
    { VOO: { annualYieldPct: 2.0, frequency: 'none' } }
  );
  assert.equal(disabled.profile.annualYieldPct, 0);
  assert.equal(disabled.profile.months.length, 0);
});

test('buildDividendCalendar and filterMonthlyYieldSeries calculate monthly and cumulative yield percentages', () => {
  const res = buildDividendCalendar({
    holdings: [
      makeHolding({ id: 1, symbol: 'SGOV', category: 'fixed_income', market_value_cents: 10_000_000, quantity: 1000 }),
      makeHolding({ id: 2, symbol: 'VOO', category: 'etfs', market_value_cents: 20_000_000, quantity: 400 }),
      makeHolding({ id: 3, symbol: 'UST10Y', category: 'bonds', market_value_cents: 10_000_000, quantity: 1000 }),
    ],
    nowDate: new Date('2026-12-26T00:00:00Z'),
    horizonMonths: 12,
  });

  // Total portfolio = $400k (40_000_000 cents). Weighted yield = (485k + 270k + 415k) / 40M = 2.93%
  assert.equal(res.summary.totalPortfolioValueCents, 40_000_000);
  assert.equal(res.summary.weightedYieldPct, 2.93);

  // Every month's cumulativeYieldPct must be monotonic non-decreasing
  for (let i = 1; i < res.monthlyBars.length; i++) {
    assert.ok(res.monthlyBars[i].cumulativeYieldPct >= res.monthlyBars[i - 1].cumulativeYieldPct);
  }
  const finalCum = res.monthlyBars[res.monthlyBars.length - 1].cumulativeYieldPct;
  assert.ok(finalCum > 2.5 && finalCum <= 3.0);

  // Filtering to monthly payouts only retains SGOV monthly payouts
  const monthlyOnly = filterMonthlyYieldSeries(res.monthlyBars, res.summary.totalPortfolioValueCents, 'monthly');
  const janBar = monthlyOnly.find((b) => b.monthKey === '2027-01');
  assert.ok(janBar);
  assert.equal(janBar.payoutsCount, 1);
  assert.equal(janBar.events[0].symbol, 'SGOV');
  assert.ok(janBar.monthlyYieldPct > 0);
  assert.equal(janBar.annualizedYieldPct, Math.round(((janBar.totalCents * 12) / 40_000_000) * 10000) / 100);
});

test('computeMonthlyPayoutBreakdown computes payout share percentages and preserves exact ex-dividend dates', () => {
  const res = buildDividendCalendar({
    holdings: [
      makeHolding({ id: 1, symbol: 'SGOV', category: 'fixed_income', market_value_cents: 10_000_000, quantity: 1000 }),
      makeHolding({ id: 2, symbol: 'UST10Y', category: 'bonds', market_value_cents: 10_000_000, quantity: 1000 }),
    ],
    nowDate: new Date('2026-12-26T00:00:00Z'),
    horizonMonths: 12,
  });

  // Feb 2027 has both SGOV (monthly) and UST10Y (semi_annual)
  const febBar = res.monthlyBars.find((b) => b.monthKey === '2027-02');
  assert.ok(febBar);
  assert.equal(febBar.events.length, 2);

  const breakdown = computeMonthlyPayoutBreakdown(febBar, res.summary.totalPortfolioValueCents);
  assert.equal(breakdown.length, 2);
  // Sorted descending by amount: UST10Y (~$2,075) > SGOV (~$404.17)
  assert.equal(breakdown[0].event.symbol, 'UST10Y');
  assert.equal(breakdown[1].event.symbol, 'SGOV');

  const totalShare = breakdown.reduce((sum, item) => sum + item.shareOfMonthPct, 0);
  assert.ok(Math.abs(totalShare - 100) <= 0.2);

  // Verify exact ex-dividend dates (UST10Y offset 10d from Feb 15 -> 2027-02-05; SGOV offset 6d from Feb 7 -> 2027-02-01)
  assert.equal(breakdown[0].event.exDate, '2027-02-05');
  assert.equal(formatExactUtcDate(breakdown[0].event.exDate), 'Feb 5, 2027');
  assert.equal(breakdown[1].event.exDate, '2027-02-01');
  assert.equal(formatExactUtcDate(breakdown[1].event.exDate), 'Feb 1, 2027');
});
