import test from 'node:test';
import assert from 'node:assert/strict';
import type { InvestmentHolding } from '../types';
import {
  DEFAULT_CUSTOM_MACRO_PARAMS,
  getStressedPairCorrelation,
  MACRO_SHOCK_PRESETS,
  simulateMacroVarStress,
} from './macroVarStress.ts';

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

test('simulateMacroVarStress handles empty portfolio safely', () => {
  const res = simulateMacroVarStress({
    holdings: [],
    presetId: 'stagflation',
    confidence: 95,
    horizonDays: 10,
  });
  assert.equal(res.holdingsCount, 0);
  assert.equal(res.stressedVarCents, 0);
  assert.equal(res.baselineVarCents, 0);
  assert.equal(res.holdingImpacts.length, 0);
  assert.equal(res.horizonComparisons.length, 0);
  assert.equal(res.distributionComparison.length, 0);
});

test('stagflation shock flips equity-bond correlation positive and amplifies portfolio VaR', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'VOO', category: 'etfs', market_value_cents: 5_000_000 }),
    makeHolding({ id: 2, symbol: 'NVDA', category: 'equities', market_value_cents: 2_500_000 }),
    makeHolding({ id: 3, symbol: 'UST10Y', category: 'bonds', market_value_cents: 2_500_000 }),
  ];

  const res = simulateMacroVarStress({
    holdings,
    presetId: 'stagflation',
    confidence: 95,
    horizonDays: 10,
  });

  // Positive equity-bond correlation under stagflation
  assert.equal(getStressedPairCorrelation(holdings[0], holdings[2], 'inflation_flip'), 0.38);
  assert.equal(res.equityBondCorrelation, 0.38);

  // Stressed volatility & VaR percentage exceed baseline cleanly
  assert.ok(res.stressedAnnualVolPct > res.baselineAnnualVolPct);
  assert.ok(res.stressedVarPct > res.baselineVarPct);
  assert.ok(res.stressedVarCents > res.baselineVarCents);
  assert.ok(res.varAmplificationRatio > 1.2);
  assert.ok(res.macroValuationImpactCents < 0);
  assert.ok(res.combinedCapitalAtRiskCents > res.stressedVarCents);
  assert.equal(res.horizonComparisons.length, 3);
  assert.equal(res.distributionComparison.length, 49);
});

test('hard landing vs hawkish hike differentiates long-duration Treasury valuation and confidence scaling', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'VOO', category: 'etfs', market_value_cents: 6_000_000 }),
    makeHolding({ id: 2, symbol: 'UST10Y', category: 'bonds', market_value_cents: 4_000_000 }),
  ];

  const hardLanding95 = simulateMacroVarStress({
    holdings,
    presetId: 'hard_landing',
    confidence: 95,
    horizonDays: 10,
  });
  const hardLanding99 = simulateMacroVarStress({
    holdings,
    presetId: 'hard_landing',
    confidence: 99,
    horizonDays: 10,
  });
  const hawkish = simulateMacroVarStress({
    holdings,
    presetId: 'hawkish_shock',
    confidence: 95,
    horizonDays: 10,
  });

  const bondHardLanding = hardLanding95.holdingImpacts.find((h) => h.symbol === 'UST10Y');
  const bondHawkish = hawkish.holdingImpacts.find((h) => h.symbol === 'UST10Y');
  assert.ok(bondHardLanding && bondHawkish);

  // Rate cuts in hard landing lift sovereign bond valuations; +300 bps hikes hurt them
  assert.ok(bondHardLanding.valuationShockPct > 0);
  assert.ok(bondHawkish.valuationShockPct < 0);

  // 99% VaR > 95% VaR under identical macro shock
  assert.ok(hardLanding99.stressedVarCents > hardLanding95.stressedVarCents);
  assert.ok(hardLanding99.stressedCvarCents > hardLanding99.stressedVarCents);
});

test('custom macro sliders respond monotonically to volatility multiplier and rate shocks', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'SPY', category: 'etfs', market_value_cents: 5_000_000 }),
    makeHolding({ id: 2, symbol: 'BND', category: 'bonds', market_value_cents: 3_000_000 }),
    makeHolding({ id: 3, symbol: 'SGOV', category: 'fixed_income', market_value_cents: 2_000_000 }),
  ];

  const calm = simulateMacroVarStress({
    holdings,
    presetId: 'custom',
    customParams: {
      ...DEFAULT_CUSTOM_MACRO_PARAMS,
      vixMultiplier: 1.0,
      creditSpreadBps: 50,
    },
    confidence: 95,
    horizonDays: 1,
  });

  const severe = simulateMacroVarStress({
    holdings,
    presetId: 'custom',
    customParams: {
      ...DEFAULT_CUSTOM_MACRO_PARAMS,
      vixMultiplier: 2.5,
      creditSpreadBps: 400,
      correlationRegime: 'systemic_crisis',
    },
    confidence: 95,
    horizonDays: 1,
  });

  assert.ok(severe.stressedVarPct > calm.stressedVarPct * 2);
  assert.ok(severe.stressedAnnualVolPct > calm.stressedAnnualVolPct * 2);
  assert.equal(MACRO_SHOCK_PRESETS.length, 4);

  // SGOV remains structurally resilient compared to SPY
  const sgov = severe.holdingImpacts.find((h) => h.symbol === 'SGOV');
  const spy = severe.holdingImpacts.find((h) => h.symbol === 'SPY');
  assert.ok(sgov && spy);
  assert.ok(sgov.stressedVolPct < spy.stressedVolPct);
});

test('macro stress simulator supports 90% and 99.9% confidence tiers monotonically', () => {
  const holdings = [
    makeHolding({ id: 1, symbol: 'VOO', category: 'etfs', market_value_cents: 7_000_000 }),
    makeHolding({ id: 2, symbol: 'UST10Y', category: 'bonds', market_value_cents: 3_000_000 }),
  ];

  const c90 = simulateMacroVarStress({ holdings, presetId: 'stagflation', confidence: 90, horizonDays: 10 });
  const c95 = simulateMacroVarStress({ holdings, presetId: 'stagflation', confidence: 95, horizonDays: 10 });
  const c99 = simulateMacroVarStress({ holdings, presetId: 'stagflation', confidence: 99, horizonDays: 10 });
  const c999 = simulateMacroVarStress({ holdings, presetId: 'stagflation', confidence: 99.9, horizonDays: 10 });

  assert.ok(c90.stressedVarCents < c95.stressedVarCents);
  assert.ok(c95.stressedVarCents < c99.stressedVarCents);
  assert.ok(c99.stressedVarCents < c999.stressedVarCents);
  assert.ok(c999.stressedCvarCents > c999.stressedVarCents);
  assert.ok(c999.distributionComparison.some((pt) => pt.stressedTailDensity !== null));
});

