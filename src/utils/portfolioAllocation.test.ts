import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computePortfolioAllocation,
  sortAllocationSlices,
} from './portfolioAllocation.ts';
import type { InvestmentHolding } from '../types';

function makeHolding(
  partial: Partial<InvestmentHolding> &
    Pick<InvestmentHolding, 'id' | 'symbol' | 'category' | 'quantity' | 'avg_cost_cents' | 'current_price_cents'>
): InvestmentHolding {
  const mv = Math.round(partial.quantity * partial.current_price_cents);
  const cb = Math.round(partial.quantity * partial.avg_cost_cents);
  return {
    name: `${partial.symbol} Asset`,
    market_value_cents: mv,
    cost_basis_cents: cb,
    unrealised_pnl_cents: mv - cb,
    return_pct: cb > 0 ? Math.round(((mv - cb) / cb) * 1000) / 10 : 0,
    day_change_pct: 1.0,
    is_demo: 1,
    ...partial,
  };
}

const SAMPLE_HOLDINGS: InvestmentHolding[] = [
  makeHolding({ id: 1, symbol: 'VOO', category: 'etfs', quantity: 100, avg_cost_cents: 40000, current_price_cents: 50000, day_change_pct: 1.2 }), // $50,000 MV, $40,000 CB
  makeHolding({ id: 2, symbol: 'MSFT', category: 'equities', quantity: 50, avg_cost_cents: 30000, current_price_cents: 40000, day_change_pct: 0.8 }), // $20,000 MV, $15,000 CB
  makeHolding({ id: 3, symbol: 'NVDA', category: 'equities', quantity: 100, avg_cost_cents: 8000, current_price_cents: 10000, day_change_pct: 2.4 }), // $10,000 MV, $8,000 CB
  makeHolding({ id: 4, symbol: 'UST10Y', category: 'bonds', quantity: 200, avg_cost_cents: 10000, current_price_cents: 10000, day_change_pct: 0.2 }), // $20,000 MV, $20,000 CB
];

describe('portfolioAllocation', () => {
  it('computes category weights, unrealised P&L, and excludes toggled-off categories in all mode', () => {
    const full = computePortfolioAllocation({ holdings: SAMPLE_HOLDINGS, selectedCategory: 'all' });
    assert.equal(full.totalPortfolioValueCents, 10000000); // $100,000
    assert.equal(full.filteredValueCents, 10000000);
    assert.equal(full.chartSlices.length, 3); // etfs, equities, bonds
    assert.equal(full.chartSlices[0].category, 'etfs');
    assert.equal(full.chartSlices[0].sharePct, 50);
    assert.equal(full.chartSlices[1].category, 'equities');
    assert.equal(full.chartSlices[1].sharePct, 30);
    assert.equal(full.chartSlices[1].holdingsCount, 2);
    assert.equal(full.chartSlices[1].pnlCents, 700000); // $7,000

    // Exclude bonds ($20,000) -> remaining filtered total is $80,000; ETFs become 62.5% of filtered view
    const partial = computePortfolioAllocation({
      holdings: SAMPLE_HOLDINGS,
      selectedCategory: 'all',
      excludedCategories: ['bonds'],
    });
    assert.equal(partial.totalPortfolioValueCents, 10000000);
    assert.equal(partial.filteredValueCents, 8000000);
    assert.equal(partial.filteredShareOfPortfolioPct, 80);
    assert.equal(partial.chartSlices.length, 2);
    assert.equal(partial.chartSlices[0].sharePct, 62.5);
    assert.equal(partial.chartSlices[0].portfolioSharePct, 50);
  });

  it('drills into individual holdings with intra-category weights when a category filter is active', () => {
    const eq = computePortfolioAllocation({
      holdings: SAMPLE_HOLDINGS,
      selectedCategory: 'equities',
      isDark: true,
    });
    assert.equal(eq.filteredHoldingsCount, 2);
    assert.equal(eq.filteredValueCents, 3000000);
    assert.equal(eq.filteredShareOfPortfolioPct, 30);
    assert.equal(eq.chartSlices.length, 2);
    assert.equal(eq.chartSlices[0].isHoldingLevel, true);
    assert.equal(eq.chartSlices[0].label, 'MSFT');
    assert.equal(eq.chartSlices[0].sharePct, 66.7);
    assert.equal(eq.chartSlices[1].label, 'NVDA');
    assert.equal(eq.chartSlices[1].sharePct, 33.3);
  });

  it('sorts slices cleanly by value, return percentage, and P&L', () => {
    const full = computePortfolioAllocation({ holdings: SAMPLE_HOLDINGS, selectedCategory: 'all' });
    const byReturn = sortAllocationSlices(full.chartSlices, 'return');
    assert.equal(byReturn[0].category, 'equities'); // 7k / 23k = 30.4% > ETFs 25%
    assert.equal(byReturn[2].category, 'bonds'); // 0%

    const byPnl = sortAllocationSlices(full.chartSlices, 'pnl');
    assert.equal(byPnl[0].category, 'etfs'); // $10,000 > Equities $7,000
  });

  it('handles empty holdings safely without NaN', () => {
    const empty = computePortfolioAllocation({ holdings: [] });
    assert.equal(empty.totalPortfolioValueCents, 0);
    assert.equal(empty.totalPortfolioReturnPct, 0);
    assert.equal(empty.chartSlices.length, 0);
    assert.equal(empty.filteredHoldings.length, 0);
  });
});
