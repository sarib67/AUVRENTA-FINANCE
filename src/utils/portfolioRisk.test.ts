import test from 'node:test';
import assert from 'node:assert/strict';
import type { InvestmentHolding } from '../types';
import {
  buildPortfolioRiskAnalytics,
  computeHistoricalVolatilityStats,
  getAssetPairCorrelation,
  resolveAssetRiskProfile,
} from './portfolioRisk.ts';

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

test('buildPortfolioRiskAnalytics handles empty holdings cleanly', () => {
  const res = buildPortfolioRiskAnalytics({ holdings: [] });
  assert.equal(res.summary.holdingsCount, 0);
  assert.equal(res.summary.varCents, 0);
  assert.equal(res.summary.cvarCents, 0);
  assert.equal(res.summary.annualVolPct, 0);
  assert.equal(res.summary.riskTier, 'None');
  assert.equal(res.contributions.length, 0);
  assert.equal(res.distributionCurve.length, 0);
});

test('buildPortfolioRiskAnalytics computes parametric VaR, CVaR, and horizon/confidence scaling', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'VOO', category: 'etfs', market_value_cents: 5_000_000 }),
    makeHolding({ id: 2, symbol: 'NVDA', category: 'equities', market_value_cents: 2_500_000 }),
    makeHolding({ id: 3, symbol: 'UST10Y', category: 'bonds', market_value_cents: 2_500_000 }),
  ];

  const var95_1d = buildPortfolioRiskAnalytics({ holdings, confidence: 95, horizonDays: 1 });
  const var99_1d = buildPortfolioRiskAnalytics({ holdings, confidence: 99, horizonDays: 1 });
  const var95_10d = buildPortfolioRiskAnalytics({ holdings, confidence: 95, horizonDays: 10 });

  // CVaR always exceeds VaR at same confidence/horizon
  assert.ok(var95_1d.summary.cvarPct > var95_1d.summary.varPct);
  assert.ok(var95_1d.summary.cvarCents > var95_1d.summary.varCents);

  // 99% VaR > 95% VaR
  assert.ok(var99_1d.summary.varPct > var95_1d.summary.varPct);
  assert.ok(var99_1d.summary.varCents > var95_1d.summary.varCents);

  // 10D horizon scales by ~sqrt(10) (~3.162x) relative to 1D
  const ratio = var95_10d.summary.varPct / var95_1d.summary.varPct;
  assert.ok(ratio > 3.1 && ratio < 3.22);

  // Diversified volatility < undiversified weighted average due to negative equity-bond correlation
  assert.equal(getAssetPairCorrelation(holdings[0], holdings[2]), -0.12);
  assert.ok(var95_1d.summary.annualVolPct < var95_1d.summary.undiversifiedVolPct);
  assert.ok(var95_1d.summary.diversificationReductionPct > 0);
});

test('Euler component VaR contributions sum cleanly to total portfolio VaR and identify highest risk driver', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'SGOV', category: 'fixed_income', market_value_cents: 4_000_000 }), // 40% weight, ~0.85% vol
    makeHolding({ id: 2, symbol: 'NVDA', category: 'equities', market_value_cents: 3_000_000 }),    // 30% weight, ~46.5% vol
    makeHolding({ id: 3, symbol: 'VOO', category: 'etfs', market_value_cents: 3_000_000 }),         // 30% weight, ~15.4% vol
  ];

  const res = buildPortfolioRiskAnalytics({ holdings, confidence: 95, horizonDays: 1 });
  assert.equal(res.summary.topContributor?.symbol, 'NVDA');
  assert.ok((res.summary.topContributor?.varSharePct ?? 0) > 65);

  const totalShare = res.contributions.reduce((sum, c) => sum + c.varSharePct, 0);
  assert.ok(Math.abs(totalShare - 100) <= 0.3);

  const sumCompCents = res.contributions.reduce((sum, c) => sum + c.componentVarCents, 0);
  assert.ok(Math.abs(sumCompCents - res.summary.varCents) <= 5);

  // Stress scenarios produce expected negative impact for equity-heavy beta
  assert.equal(res.stressScenarios.length, 3);
  assert.ok(res.stressScenarios[0].impactCents < 0);
});

test('computeHistoricalVolatilityStats and resolveAssetRiskProfile handle drawdown and volatility profiles', () => {
  const stats = computeHistoricalVolatilityStats([
    { month: 'Jan', portfolio: 100_000, benchmark: 100_000 },
    { month: 'Feb', portfolio: 110_000, benchmark: 102_000 },
    { month: 'Mar', portfolio: 99_000, benchmark: 104_000 }, // 10% drawdown from 110k peak
    { month: 'Apr', portfolio: 105_000, benchmark: 106_000 },
  ]);

  assert.equal(stats.maxDrawdownPct, 10);
  assert.ok(stats.realizedVolPct !== null && stats.realizedVolPct > 0);
  assert.ok(stats.downsideVolPct !== null && stats.downsideVolPct > 0);

  const customProfile = resolveAssetRiskProfile({
    symbol: 'CUSTOM_ETF',
    category: 'etfs',
    day_change_pct: 0.5,
  });
  assert.equal(customProfile.annualVolPct, 16.2);
});

test('confidenceComparison accurately compares 95% vs 99% VaR and CVaR across 1D, 10D, and 1M horizons', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'VOO', category: 'etfs', market_value_cents: 6_000_000 }),
    makeHolding({ id: 2, symbol: 'BND', category: 'bonds', market_value_cents: 4_000_000 }),
  ];

  const empty = buildPortfolioRiskAnalytics({ holdings: [] });
  assert.equal(empty.confidenceComparison.length, 0);

  const res95 = buildPortfolioRiskAnalytics({ holdings, confidence: 95, horizonDays: 10 });
  const res99 = buildPortfolioRiskAnalytics({ holdings, confidence: 99, horizonDays: 10 });

  assert.equal(res95.confidenceComparison.length, 3);
  assert.deepEqual(
    res95.confidenceComparison.map((c) => c.horizonLabel),
    ['1D', '10D', '1M']
  );

  // Active horizon summary fields match the 10D comparison point
  const row10d = res95.confidenceComparison.find((c) => c.horizonDays === 10);
  assert.ok(row10d);
  assert.equal(row10d.var95Cents, res95.summary.varCents);
  assert.equal(row10d.var99Cents, res99.summary.varCents);
  assert.equal(res95.summary.var95Pct, row10d.var95Pct);
  assert.equal(res95.summary.var99Pct, row10d.var99Pct);

  for (const pt of res95.confidenceComparison) {
    assert.ok(pt.var99Cents > pt.var95Cents);
    assert.ok(pt.cvar99Cents > pt.var99Cents);
    assert.ok(pt.cvar95Cents > pt.var95Cents);
    assert.equal(pt.tailSpreadCents, pt.var99Cents - pt.var95Cents);
    assert.ok(pt.relativeStepUpPct > 41 && pt.relativeStepUpPct < 42);
  }
});

test('asset risk decomposition provides standalone VaR, diversification offset, incremental VaR, and risk-weight multipliers', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'NVDA', category: 'equities', market_value_cents: 3_000_000 }), // High vol
    makeHolding({ id: 2, symbol: 'VOO', category: 'etfs', market_value_cents: 4_000_000 }),      // Core equity
    makeHolding({ id: 3, symbol: 'UST10Y', category: 'bonds', market_value_cents: 3_000_000 }),  // Defensive bond (-0.12 corr)
  ];

  const res = buildPortfolioRiskAnalytics({ holdings, confidence: 99, horizonDays: 10 });
  assert.ok(res.summary.undiversifiedVarCents > res.summary.varCents);
  assert.equal(
    res.summary.totalDiversificationOffsetCents,
    res.summary.undiversifiedVarCents - res.summary.varCents
  );

  const nvda = res.contributions.find((c) => c.symbol === 'NVDA');
  const bond = res.contributions.find((c) => c.symbol === 'UST10Y');
  assert.ok(nvda && bond);

  // High-volatility equity contributes > 1.5x its capital weight
  assert.ok(nvda.riskWeightMultiplier > 1.5);
  assert.ok(nvda.standaloneVarCents >= nvda.componentVarCents);
  assert.equal(nvda.diversificationOffsetCents, nvda.standaloneVarCents - nvda.componentVarCents);
  assert.ok(nvda.incrementalVarCents > 0);
  assert.equal(nvda.incrementalVarCents, res.summary.varCents - nvda.varWithoutHoldingCents);

  // Defensive bond contributes far less risk than its 30% capital weight
  assert.ok(bond.riskWeightMultiplier < 0.35);
  assert.ok(bond.marginalVarPct < nvda.marginalVarPct);
});

test('supports 90% and 99.9% confidence intervals with monotonic VaR/CVaR ordering and shaded distribution tails', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'VOO', category: 'etfs', market_value_cents: 6_000_000 }),
    makeHolding({ id: 2, symbol: 'NVDA', category: 'equities', market_value_cents: 2_000_000 }),
    makeHolding({ id: 3, symbol: 'UST10Y', category: 'bonds', market_value_cents: 2_000_000 }),
  ];

  const var90 = buildPortfolioRiskAnalytics({ holdings, confidence: 90, horizonDays: 10 });
  const var95 = buildPortfolioRiskAnalytics({ holdings, confidence: 95, horizonDays: 10 });
  const var99 = buildPortfolioRiskAnalytics({ holdings, confidence: 99, horizonDays: 10 });
  const var999 = buildPortfolioRiskAnalytics({ holdings, confidence: 99.9, horizonDays: 10 });

  assert.ok(var90.summary.varPct < var95.summary.varPct);
  assert.ok(var95.summary.varPct < var99.summary.varPct);
  assert.ok(var99.summary.varPct < var999.summary.varPct);

  for (const res of [var90, var95, var99, var999]) {
    assert.ok(res.summary.cvarCents > res.summary.varCents);
    assert.ok(res.distributionCurve.some((pt) => pt.isBeyondVar && pt.tailDensity !== null));
  }

  const row10d = var90.confidenceComparison.find((c) => c.horizonDays === 10);
  assert.ok(row10d);
  assert.equal(row10d.var90Cents, var90.summary.varCents);
  assert.equal(row10d.var999Cents, var999.summary.varCents);
  assert.ok(row10d.cvar999Cents > row10d.var999Cents);
});

