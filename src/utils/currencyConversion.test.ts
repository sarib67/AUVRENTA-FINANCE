import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InvestmentHolding } from '../types';
import {
  convertCashflowBucketsForDisplay,
  convertCentsToBase,
  convertCentsValue,
  convertHoldingsForDisplay,
  convertMonthlySeriesForDisplay,
  formatGlobalRateHint,
  getConversionRate,
  isGlobalDisplayCurrency,
  normalizeGlobalCurrency,
} from './currencyConversion';

const RATES = {
  USD: 1.0,
  EUR: 0.92,
  GBP: 0.78,
  INR: 92.38,
  AED: 3.6725,
  JPY: 155.5,
  SGD: 1.301,
  CAD: 1.441,
  AUD: 1.543,
  CHF: 0.866,
};

test('global currency validation and conversion rate resolution', () => {
  assert.equal(isGlobalDisplayCurrency('USD'), true);
  assert.equal(isGlobalDisplayCurrency('eur'), true);
  assert.equal(isGlobalDisplayCurrency('JPY'), true);
  assert.equal(isGlobalDisplayCurrency('INR'), true);
  assert.equal(isGlobalDisplayCurrency('aed'), true);
  assert.equal(isGlobalDisplayCurrency('SGD'), true);
  assert.equal(isGlobalDisplayCurrency('CHF'), true);
  assert.equal(isGlobalDisplayCurrency('XYZ'), false);
  assert.equal(normalizeGlobalCurrency('gbp'), 'GBP');
  assert.equal(normalizeGlobalCurrency('inr'), 'INR');
  assert.equal(normalizeGlobalCurrency('aed'), 'AED');
  assert.equal(normalizeGlobalCurrency('UNKNOWN'), 'USD');

  assert.equal(getConversionRate(RATES, 'USD'), 1);
  assert.equal(getConversionRate(RATES, 'EUR'), 0.92);
  assert.equal(getConversionRate(RATES, 'INR'), 92.38);
  assert.equal(getConversionRate(RATES, 'AED'), 3.6725);
  assert.equal(getConversionRate(RATES, 'JPY'), 155.5);
  // Missing rate falls back to reference rates cleanly
  assert.ok(getConversionRate({}, 'GBP') > 0);
  assert.ok(getConversionRate({}, 'AED') > 3.6);
  assert.equal(formatGlobalRateHint(92.38, 'INR'), '1 USD = 92.38 INR');
  assert.equal(formatGlobalRateHint(3.6725, 'AED'), '1 USD = 3.672 AED');
});

test('convertCentsValue and convertCentsToBase round-trip cleanly', () => {
  const eurCents = convertCentsValue(10000, 0.92);
  assert.equal(eurCents, 9200);
  assert.equal(convertCentsToBase(eurCents, 0.92), 10000);

  const jpyCents = convertCentsValue(10000, 155.5);
  assert.equal(jpyCents, 1_555_000);
  assert.equal(convertCentsToBase(jpyCents, 155.5), 10000);
});

test('convertHoldingsForDisplay converts valuation fields while preserving percentages and quantity', () => {
  const holdings: InvestmentHolding[] = [
    {
      id: 1,
      symbol: 'VOO',
      name: 'Vanguard S&P 500 ETF',
      category: 'etfs',
      quantity: 10,
      avg_cost_cents: 40000,
      current_price_cents: 50000,
      market_value_cents: 500000,
      cost_basis_cents: 400000,
      unrealised_pnl_cents: 100000,
      return_pct: 25,
      day_change_pct: 1.2,
      is_demo: 0,
    },
  ];

  const converted = convertHoldingsForDisplay(holdings, 0.92);
  assert.equal(converted[0].quantity, 10);
  assert.equal(converted[0].return_pct, 25);
  assert.equal(converted[0].day_change_pct, 1.2);
  assert.equal(converted[0].market_value_cents, 460000);
  assert.equal(converted[0].cost_basis_cents, 368000);
  assert.equal(converted[0].unrealised_pnl_cents, 92000);
});

test('convertMonthlySeriesForDisplay and convertCashflowBucketsForDisplay scale all flow keys', () => {
  const series = [
    { label: 'Jan', cash_in: 1000, cash_out: 400, revenue: 1000, expenses: 400, profit: 600, cashflow: 600, assets: 5000 },
  ];
  const convertedSeries = convertMonthlySeriesForDisplay(series, 0.78);
  assert.equal(convertedSeries[0].label, 'Jan');
  assert.equal(convertedSeries[0].cash_in, 780);
  assert.equal(convertedSeries[0].cash_out, 312);
  assert.equal(convertedSeries[0].profit, 468);
  assert.equal(convertedSeries[0].assets, 3900);

  const buckets = [
    {
      key: '2026-12',
      label: 'Dec',
      short_label: 'Dec',
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      inflow_cents: 200000,
      outflow_cents: 50000,
      net_cents: 150000,
      cumulative_net_cents: 150000,
      inflow: 2000,
      outflow: 500,
      net: 1500,
      cumulative_net: 1500,
      tx_count: 3,
    },
  ];
  const convertedBuckets = convertCashflowBucketsForDisplay(buckets, 155.5);
  assert.equal(convertedBuckets[0].inflow_cents, 31_100_000);
  assert.equal(convertedBuckets[0].inflow, 311000);
  assert.equal(convertedBuckets[0].net, 233250);
  assert.equal(convertedBuckets[0].tx_count, 3);
  assert.equal(formatGlobalRateHint(1, 'USD'), 'Base ledger');
  assert.equal(formatGlobalRateHint(155.5, 'JPY'), '1 USD = 155.50 JPY');
});
