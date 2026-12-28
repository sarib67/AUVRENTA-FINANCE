import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPortfolioAnalysisPrompt,
  buildPortfolioRiskSnapshot,
  normalizePortfolioInsightsOutput,
} from './portfolioInsights.ts';

test('buildPortfolioRiskSnapshot handles empty portfolio gracefully', () => {
  const snapshot = buildPortfolioRiskSnapshot({
    holdings: [],
    accounts: [{ account_type: 'current', balance_cents: 500_000, status: 'active' }],
  });

  assert.equal(snapshot.holdings_count, 0);
  assert.equal(snapshot.total_value_cents, 0);
  assert.equal(snapshot.liquid_cash_cents, 500_000);
  assert.equal(snapshot.diversification_label, 'No positions');
  assert.equal(snapshot.top_holding, null);
  assert.equal(snapshot.top_category, null);
});

test('buildPortfolioRiskSnapshot computes HHI, category shares, cash ratio, and returns', () => {
  const snapshot = buildPortfolioRiskSnapshot({
    holdings: [
      {
        id: 1,
        symbol: 'VOO',
        name: 'Vanguard S&P 500 ETF',
        category: 'etfs',
        quantity: 100,
        avg_cost_cents: 40_000,
        current_price_cents: 50_000,
        day_change_pct: 1.0,
      },
      {
        id: 2,
        symbol: 'SGOV',
        name: 'Treasury ETF',
        category: 'fixed_income',
        quantity: 500,
        avg_cost_cents: 10_000,
        current_price_cents: 10_000,
        day_change_pct: 0.0,
      },
    ],
    accounts: [
      { account_type: 'current', balance_cents: 1_000_000, status: 'active' },
      { account_type: 'savings', balance_cents: 1_500_000, status: 'active' },
      { account_type: 'credit', balance_cents: -200_000, status: 'active' },
      { account_type: 'savings', balance_cents: 9_999_999, status: 'closed' },
    ],
  });

  assert.equal(snapshot.holdings_count, 2);
  assert.equal(snapshot.total_value_cents, 10_000_000);
  assert.equal(snapshot.total_cost_cents, 9_000_000);
  assert.equal(snapshot.unrealised_pnl_cents, 1_000_000);
  assert.equal(snapshot.total_return_pct, 11.11);
  assert.equal(snapshot.weighted_day_change_pct, 0.5);
  assert.equal(snapshot.hhi_score, 5000);
  assert.equal(snapshot.effective_positions, 2);
  assert.equal(snapshot.diversification_label, 'Highly concentrated');
  assert.equal(snapshot.liquid_cash_cents, 2_500_000);
  assert.equal(snapshot.cash_to_portfolio_pct, 25);
  assert.equal(snapshot.gainers_count, 1);
  assert.equal(snapshot.losers_count, 0);
  assert.equal(snapshot.categories.length, 2);
  assert.equal(snapshot.top_holding?.symbol, 'VOO');
});

test('buildPortfolioAnalysisPrompt formats active currency and target weights', () => {
  const snapshot = buildPortfolioRiskSnapshot({
    holdings: [
      {
        id: 1,
        symbol: 'NVDA',
        name: 'NVIDIA Corp',
        category: 'equities',
        quantity: 10,
        avg_cost_cents: 10_000,
        current_price_cents: 15_000,
        day_change_pct: 2.5,
      },
    ],
    accounts: [],
  });

  const prompt = buildPortfolioAnalysisPrompt({
    snapshot,
    riskProfile: 'conservative',
    horizon: '5y',
    displayCurrency: 'JPY',
    fxRate: 155,
    focusPrompt: 'Reduce tech volatility',
  });

  assert.match(prompt, /conservative profile/);
  assert.match(prompt, /5y horizon/);
  assert.match(prompt, /JPY/);
  assert.match(prompt, /¥232,500/);
  assert.match(prompt, /Reduce tech volatility/);
});

test('normalizePortfolioInsightsOutput clamps risk scores and computes rebalancing deltas', () => {
  const out = normalizePortfolioInsightsOutput(
    {
      executive_summary: 'Portfolio tilts heavily toward equities.',
      risk_score: 142,
      risk_band: 'invalid',
      diversification_verdict: 'Effective positions are low.',
      key_risks: [
        {
          title: 'Single-stock concentration',
          severity: 'high',
          exposure: 'NVDA (45%)',
          detail: 'High idiosyncratic volatility.',
          mitigation: 'Trim below 15%.',
        },
      ],
      recommendations: [
        {
          title: 'Add broad bonds',
          priority: 'high',
          category: 'Fixed Income',
          rationale: 'Balances equity drawdowns.',
          action_step: 'Shift 15% into investment-grade bonds.',
        },
      ],
      rebalancing_targets: [
        { asset_class: 'Equities', current_pct: 60, target_pct: 40, delta_pct: 99, note: 'Trim gains' },
      ],
    },
    {
      model: 'gemini-helium',
      riskProfile: 'balanced',
      horizon: '5y',
      displayCurrency: 'EUR',
    }
  );

  assert.equal(out.risk_score, 100);
  assert.equal(out.risk_band, 'high');
  assert.equal(out.rebalancing_targets[0].delta_pct, -20);
  assert.equal(out.display_currency, 'EUR');
  assert.equal(out.model, 'gemini-helium');
});
