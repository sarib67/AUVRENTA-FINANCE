import test from 'node:test';
import assert from 'node:assert/strict';
import { build12MonthCashflowForecast } from './cashflowForecast';
import {
  build12MonthBudgetForecast,
  deriveDefaultBudgetConfig,
} from './budgetForecast';

const HISTORICAL_SERIES = [
  { label: 'Jul', cash_in: 82000, cash_out: 54000 },
  { label: 'Aug', cash_in: 88000, cash_out: 57000 },
  { label: 'Sep', cash_in: 91000, cash_out: 58500 },
  { label: 'Oct', cash_in: 95000, cash_out: 60000 },
];

test('build12MonthBudgetForecast handles empty cash flow history safely', () => {
  const emptyForecast = build12MonthCashflowForecast({
    monthlySeries: [],
    startingBalance: 0,
    scenario: 'base',
    nowMs: Date.UTC(2026, 11, 1),
  });
  const cfg = deriveDefaultBudgetConfig(emptyForecast, 'balanced');
  const budget = build12MonthBudgetForecast(emptyForecast, cfg);

  assert.equal(budget.hasData, false);
  assert.equal(budget.points.length, 0);
  assert.equal(budget.summary.totalBudgetExpense, 0);
  assert.equal(budget.summary.overBudgetMonths, 0);
});

test('deriveDefaultBudgetConfig produces ordered expense caps across strict, balanced, and expansion presets', () => {
  const forecast = build12MonthCashflowForecast({
    monthlySeries: HISTORICAL_SERIES,
    startingBalance: 450000,
    scenario: 'base',
    nowMs: Date.UTC(2026, 11, 1),
  });

  const strict = deriveDefaultBudgetConfig(forecast, 'strict');
  const balanced = deriveDefaultBudgetConfig(forecast, 'balanced');
  const expansion = deriveDefaultBudgetConfig(forecast, 'expansion');

  assert.ok(strict.monthlyExpenseBudget < balanced.monthlyExpenseBudget);
  assert.ok(balanced.monthlyExpenseBudget < expansion.monthlyExpenseBudget);
  assert.ok(strict.monthlyRevenueTarget < balanced.monthlyRevenueTarget);
  assert.ok(balanced.monthlyRevenueTarget < expansion.monthlyRevenueTarget);
});

test('build12MonthBudgetForecast tracks variances, adherence, and widening confidence intervals', () => {
  const forecast = build12MonthCashflowForecast({
    monthlySeries: HISTORICAL_SERIES,
    startingBalance: 450000,
    scenario: 'base',
    nowMs: Date.UTC(2026, 11, 1),
  });

  const strictCfg = deriveDefaultBudgetConfig(forecast, 'strict');
  const strictResult = build12MonthBudgetForecast(forecast, strictCfg);

  assert.equal(strictResult.hasData, true);
  assert.equal(strictResult.points.length, 12);
  // Strict cap sits below baseline spend, so predicted outflow exceeds budget cap
  assert.ok(strictResult.summary.overBudgetMonths > 0);
  assert.ok(strictResult.summary.firstOverBudgetMonth !== null);
  assert.ok(strictResult.summary.totalExpenseVariance < 0);

  // Confidence band must strictly widen from month 1 to month 12
  const m1Band = strictResult.points[0].confidenceHighCash - strictResult.points[0].confidenceLowCash;
  const m12Band = strictResult.points[11].confidenceHighCash - strictResult.points[11].confidenceLowCash;
  assert.ok(m12Band > m1Band * 2, `Expected M12 band (${m12Band}) to be much wider than M1 band (${m1Band})`);

  // Confidence tuple matches low/high bounds
  assert.deepEqual(strictResult.points[0].confidenceRange, [
    strictResult.points[0].confidenceLowCash,
    strictResult.points[0].confidenceHighCash,
  ]);
});

test('build12MonthBudgetForecast shows 100% adherence and positive variance under generous expansion cap', () => {
  const forecast = build12MonthCashflowForecast({
    monthlySeries: HISTORICAL_SERIES,
    startingBalance: 500000,
    scenario: 'base',
    nowMs: Date.UTC(2026, 11, 1),
  });

  const budget = build12MonthBudgetForecast(forecast, {
    presetId: 'custom',
    monthlyRevenueTarget: 85000,
    monthlyExpenseBudget: 95000,
    revenueGrowthPct: 0.5,
    expenseGrowthPct: 0.5,
    volatilitySpreadPct: 10,
  });

  assert.equal(budget.summary.monthsWithinBudget, 12);
  assert.equal(budget.summary.overBudgetMonths, 0);
  assert.equal(budget.summary.budgetAdherencePct, 100);
  assert.ok(budget.summary.totalExpenseVariance > 0);
  assert.ok(budget.summary.burnUtilizationPct < 100);
  assert.equal(budget.summary.firstOverBudgetMonth, null);
});
