import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InvestmentHolding } from '../types';
import {
  buildHoldingPnlBars,
  computePortfolioPerformanceMetrics,
  filterPerformanceTimeframe,
  sortHoldings,
} from './portfolioMetrics';

const SAMPLE_HOLDINGS: InvestmentHolding[] = [
  {
    id: 1,
    symbol: 'VOO',
    name: 'Vanguard S&P 500 ETF',
    category: 'etfs',
    quantity: 100,
    avg_cost_cents: 40000,
    current_price_cents: 50000,
    market_value_cents: 5_000_000,
    cost_basis_cents: 4_000_000,
    unrealised_pnl_cents: 1_000_000,
    return_pct: 25,
    day_change_pct: 1.2,
    is_demo: 0,
  },
  {
    id: 2,
    symbol: 'SGOV',
    name: 'iShares 0-3 Month Treasury Bond',
    category: 'fixed_income',
    quantity: 300,
    avg_cost_cents: 10000,
    current_price_cents: 10000,
    market_value_cents: 3_000_000,
    cost_basis_cents: 3_000_000,
    unrealised_pnl_cents: 0,
    return_pct: 0,
    day_change_pct: 0.05,
    is_demo: 0,
  },
  {
    id: 3,
    symbol: 'ACME',
    name: 'Acme Industrial Corp',
    category: 'equities',
    quantity: 200,
    avg_cost_cents: 12000,
    current_price_cents: 10000,
    market_value_cents: 2_000_000,
    cost_basis_cents: 2_400_000,
    unrealised_pnl_cents: -400_000,
    return_pct: -16.67,
    day_change_pct: -1.5,
    is_demo: 0,
  },
];

test('computePortfolioPerformanceMetrics computes returns, win rate, HHI concentration, and performers', () => {
  const empty = computePortfolioPerformanceMetrics([]);
  assert.equal(empty.diversificationLabel, 'No positions');
  assert.equal(empty.topHolding, null);

  const metrics = computePortfolioPerformanceMetrics(SAMPLE_HOLDINGS);
  assert.equal(metrics.totalValueCents, 10_000_000);
  assert.equal(metrics.totalCostCents, 9_400_000);
  assert.equal(metrics.unrealisedPnlCents, 600_000);
  assert.equal(metrics.returnPct, 6.38);
  assert.equal(metrics.gainersCount, 1);
  assert.equal(metrics.losersCount, 1);
  assert.equal(metrics.flatCount, 1);
  assert.equal(metrics.winRatePct, 33);
  // Weights 50%, 30%, 20% -> HHI = 2500 + 900 + 400 = 3800
  assert.equal(metrics.hhiScore, 3800);
  assert.equal(metrics.diversificationLabel, 'Moderately concentrated');
  assert.equal(metrics.topHolding?.symbol, 'VOO');
  assert.equal(metrics.topHolding?.weightPct, 50);
  assert.equal(metrics.bestPerformer?.symbol, 'VOO');
  assert.equal(metrics.worstPerformer?.symbol, 'ACME');
  assert.equal(metrics.weightedDayChangePct, 0.32);
});

test('filterPerformanceTimeframe slices series and computes period change and max drawdown', () => {
  const series = [
    { month: 'Jan', portfolio: 100000, benchmark: 95000 },
    { month: 'Feb', portfolio: 120000, benchmark: 95000 },
    { month: 'Mar', portfolio: 108000, benchmark: 96000 },
    { month: 'Apr', portfolio: 130000, benchmark: 98000 },
  ];
  const res3m = filterPerformanceTimeframe(series, '3M');
  assert.equal(res3m.points.length, 3);
  assert.equal(res3m.startValueCents, 120000);
  assert.equal(res3m.endValueCents, 130000);
  assert.equal(res3m.periodChangeCents, 10000);
  assert.equal(res3m.periodChangePct, 8.33);
  // Peak 120000 -> drop to 108000 = 10% drawdown
  assert.equal(res3m.maxDrawdownPct, 10);
});

test('buildHoldingPnlBars and sortHoldings order items predictably', () => {
  const bars = buildHoldingPnlBars(SAMPLE_HOLDINGS);
  assert.equal(bars[0].symbol, 'VOO');
  assert.equal(bars[1].symbol, 'ACME');
  assert.equal(bars[1].isGain, false);

  const byReturnAsc = sortHoldings(SAMPLE_HOLDINGS, 'return', 'asc');
  assert.equal(byReturnAsc[0].symbol, 'ACME');
  assert.equal(byReturnAsc[2].symbol, 'VOO');

  const bySymbolAsc = sortHoldings(SAMPLE_HOLDINGS, 'symbol', 'asc');
  assert.deepEqual(
    bySymbolAsc.map((h) => h.symbol),
    ['ACME', 'SGOV', 'VOO']
  );
});
