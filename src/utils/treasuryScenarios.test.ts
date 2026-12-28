import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMultiScenarioLiquidityForecast } from './treasuryScenarios';

const SAMPLE_SERIES = [
  { label: 'Jan', cash_in: 90000, cash_out: 72000 },
  { label: 'Feb', cash_in: 95000, cash_out: 74000 },
  { label: 'Mar', cash_in: 98000, cash_out: 76000 },
  { label: 'Apr', cash_in: 102000, cash_out: 78000 },
];

test('buildMultiScenarioLiquidityForecast generates ordered monthly trajectories across all four scenarios', () => {
  const result = buildMultiScenarioLiquidityForecast({
    monthlySeries: SAMPLE_SERIES,
    startingLiquidCashCents: 25_000_000,
    safetyBufferCents: 10_000_000,
    cadence: 'monthly',
  });

  assert.equal(result.hasHistoricalActivity, true);
  assert.equal(result.points.length, 12);
  assert.ok(result.endingBalances.growth >= result.endingBalances.base);
  assert.ok(result.endingBalances.base >= result.endingBalances.conservative);
  assert.ok(result.endingBalances.conservative >= result.endingBalances.stress);
  assert.equal(result.growthSpreadVsConservative, result.endingBalances.growth - result.endingBalances.conservative);
});

test('buildMultiScenarioLiquidityForecast rolls up cleanly to 4 quarterly periods and handles empty series', () => {
  const quarterly = buildMultiScenarioLiquidityForecast({
    monthlySeries: SAMPLE_SERIES,
    startingLiquidCashCents: 20_000_000,
    safetyBufferCents: 5_000_000,
    cadence: 'quarterly',
  });
  assert.equal(quarterly.points.length, 4);
  assert.ok(quarterly.points[0].period.length > 0);

  const flatCash = buildMultiScenarioLiquidityForecast({
    monthlySeries: [],
    startingLiquidCashCents: 5_000_000,
    safetyBufferCents: 1_000_000,
    cadence: 'monthly',
  });
  assert.equal(flatCash.hasHistoricalActivity, true);
  assert.ok(flatCash.lowestBaseBalance >= 50000);

  const empty = buildMultiScenarioLiquidityForecast({
    monthlySeries: [],
    startingLiquidCashCents: 0,
    safetyBufferCents: 0,
    cadence: 'monthly',
  });
  assert.equal(empty.hasHistoricalActivity, false);
  assert.equal(empty.lowestBaseBalance, 0);
});
