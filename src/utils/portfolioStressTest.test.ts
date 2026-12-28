import test from 'node:test';
import assert from 'node:assert/strict';
import type { InvestmentHolding } from '../types';
import {
  compareHistoricalCrises,
  HISTORICAL_CRISIS_SCENARIOS,
  simulatePortfolioStressTest,
} from './portfolioStressTest.ts';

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

test('simulatePortfolioStressTest handles empty portfolio gracefully', () => {
  const sim = simulatePortfolioStressTest({ holdings: [], scenarioId: '2008_gfc' });
  assert.equal(sim.preTotalCents, 0);
  assert.equal(sim.postTotalCents, 0);
  assert.equal(sim.netImpactCents, 0);
  assert.equal(sim.holdingImpacts.length, 0);
  assert.equal(sim.trajectory.length, 0);
});

test('2008 GFC vs 2022 Rate Shock demonstrates bond flight-to-safety vs dual asset selloff', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'VOO', category: 'etfs', market_value_cents: 6_000_000 }),
    makeHolding({ id: 2, symbol: 'UST10Y', category: 'bonds', market_value_cents: 3_000_000 }),
    makeHolding({ id: 3, symbol: 'SGOV', category: 'fixed_income', market_value_cents: 1_000_000 }),
  ];

  const gfc = simulatePortfolioStressTest({ holdings, scenarioId: '2008_gfc' });
  const covid = simulatePortfolioStressTest({ holdings, scenarioId: '2020_covid' });
  const rate2022 = simulatePortfolioStressTest({ holdings, scenarioId: '2022_rate_hike' });

  // In 2008 GFC, bonds + SGOV cushion equity losses (defensiveOffsetCents > 0) and portfolio outperforms equity benchmark
  assert.ok(gfc.defensiveOffsetCents > 0);
  assert.ok(gfc.netImpactPct > gfc.benchmarkShockPct);
  assert.equal(gfc.bestCushion?.symbol, 'UST10Y');
  assert.equal(gfc.worstHit?.symbol, 'VOO');

  // In 2020 pandemic shock, trough recovery is much faster than 2008 GFC
  assert.ok(covid.estimatedRecoveryMonths < gfc.estimatedRecoveryMonths);

  // In 2022 Rate Shock, long-duration Treasuries (UST10Y) decline alongside equities so defensiveOffsetCents < 0
  assert.ok(rate2022.defensiveOffsetCents < 0);
  assert.equal(rate2022.trajectory.length, 13);
  assert.equal(rate2022.trajectory[0].portfolioCents, 10_000_000);
});

test('custom shock parameters scale equity positions by beta and update totals consistently', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'NVDA', category: 'equities', market_value_cents: 2_000_000 }),
    makeHolding({ id: 2, symbol: 'UST10Y', category: 'bonds', market_value_cents: 2_000_000 }),
  ];

  const sim = simulatePortfolioStressTest({
    holdings,
    scenarioId: 'custom',
    customShocks: {
      equityPct: -30,
      bondPct: 10,
      fixedIncomePct: 1,
      otherPct: -15,
    },
  });

  const nvda = sim.holdingImpacts.find((h) => h.symbol === 'NVDA');
  const ust = sim.holdingImpacts.find((h) => h.symbol === 'UST10Y');
  assert.ok(nvda && ust);
  // High-beta NVDA (beta 1.75 clamped to 1.45) takes a deeper shock than base -30%
  assert.ok(nvda.shockPct < -35);
  assert.equal(ust.shockPct, 10);
  assert.equal(sim.preTotalCents + sim.netImpactCents, sim.postTotalCents);
});

test('compareHistoricalCrises returns metrics for every defined historical crisis scenario', () => {
  const holdings = [makeHolding({ id: 1, symbol: 'SPY', category: 'etfs', market_value_cents: 5_000_000 })];
  const bars = compareHistoricalCrises(holdings);
  assert.equal(bars.length, HISTORICAL_CRISIS_SCENARIOS.length);
  for (const bar of bars) {
    assert.ok(bar.portfolioShockPct < 0);
    assert.ok(bar.impactCents < 0);
  }
});
