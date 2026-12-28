import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSparklineGeometry,
  buildTargetConversionMatrix,
  computeCrossRate,
  convertCurrencyAmount,
  EXECUTIVE_FX_PRESETS,
  formatFxPresetLabel,
  formatFxRate,
  isValidCurrencyCode,
  summarizeFxSeries,
} from './fxConverter';

const SAMPLE_RATES = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.78,
  INR: 85.0,
  JPY: 155.0,
  AED: 3.6725,
};

test('computeCrossRate calculates base and non-USD cross rates accurately', () => {
  assert.equal(computeCrossRate(SAMPLE_RATES, 'USD', 'USD'), 1);
  assert.equal(computeCrossRate(SAMPLE_RATES, 'USD', 'EUR'), 0.92);
  const eurToGbp = computeCrossRate(SAMPLE_RATES, 'EUR', 'GBP');
  assert.ok(Math.abs(eurToGbp - 0.78 / 0.92) < 1e-9);
  assert.equal(computeCrossRate(SAMPLE_RATES, 'USD', 'XXX'), 0);
});

test('convertCurrencyAmount applies optional bank spread bps cleanly', () => {
  const mid = convertCurrencyAmount({
    amount: 10000,
    rates: SAMPLE_RATES,
    from: 'USD',
    to: 'INR',
    spreadBps: 0,
  });
  assert.equal(mid.mid_converted, 850000);
  assert.equal(mid.converted, 850000);
  assert.equal(mid.spread_cost, 0);

  const spread = convertCurrencyAmount({
    amount: 10000,
    rates: SAMPLE_RATES,
    from: 'USD',
    to: 'INR',
    spreadBps: 50, // 0.50%
  });
  assert.equal(spread.converted, 845750);
  assert.equal(spread.spread_cost, 4250);
  assert.ok(Math.abs(spread.inverse_rate - 1 / 85) < 1e-9);
});

test('buildTargetConversionMatrix excludes source currency and respects spread', () => {
  const rows = buildTargetConversionMatrix({
    amount: 1000,
    rates: SAMPLE_RATES,
    from: 'USD',
    targetCodes: ['USD', 'EUR', 'GBP', 'INR'],
    spreadBps: 0,
  });
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => r.code),
    ['EUR', 'GBP', 'INR']
  );
  assert.equal(rows[0].converted, 920);
});

test('summarizeFxSeries computes high, low, average, and percentage delta', () => {
  const summary = summarizeFxSeries([
    { date: '2026-11-22', rate: 0.90 },
    { date: '2026-12-01', rate: 0.94 },
    { date: '2026-12-22', rate: 0.918 },
  ]);
  assert.ok(summary);
  assert.equal(summary.high_rate, 0.94);
  assert.equal(summary.low_rate, 0.90);
  assert.equal(summary.change_pct, 2);
  assert.equal(summarizeFxSeries([]), null);
});

test('isValidCurrencyCode enforces allowlisted treasury currency codes', () => {
  assert.equal(isValidCurrencyCode('USD'), true);
  assert.equal(isValidCurrencyCode('inr'), true);
  assert.equal(isValidCurrencyCode('ZZZ'), false);
  assert.equal(isValidCurrencyCode('USD;DROP'), false);
});

test('formatFxRate picks appropriate decimals across small, medium, and large pairs', () => {
  assert.equal(formatFxRate(0.01012, 'EUR'), '0.01012');
  assert.equal(formatFxRate(0.93397, 'EUR'), '0.9340');
  assert.equal(formatFxRate(25.098, 'INR'), '25.098');
  assert.equal(formatFxRate(161.624, 'JPY'), '161.62');
  assert.equal(formatFxRate(0, 'USD'), '—');
});

test('formatFxPresetLabel formats executive quick preset buttons across currencies', () => {
  assert.ok(EXECUTIVE_FX_PRESETS.includes(250_000));
  assert.equal(formatFxPresetLabel(10_000, 'USD'), '$10K');
  assert.equal(formatFxPresetLabel(50_000, 'INR'), '₹50K');
  assert.equal(formatFxPresetLabel(250_000, 'EUR'), '€250K');
  assert.equal(formatFxPresetLabel(1_000_000, 'USD'), '$1M');
  assert.equal(formatFxPresetLabel(50_000, 'CHF'), 'CHF 50K');
  assert.equal(formatFxPresetLabel(250_000, 'AED'), 'AED 250K');
});

test('buildSparklineGeometry computes valid SVG paths and handles flat or short series', () => {
  assert.equal(buildSparklineGeometry([1.0]), null);
  assert.equal(buildSparklineGeometry([]), null);

  const flat = buildSparklineGeometry([1.2, 1.2, 1.2], 72, 24, 2);
  assert.ok(flat);
  assert.equal(flat.lastY, 12);

  const rising = buildSparklineGeometry([1.0, 1.1, 1.2], 72, 24, 2);
  assert.ok(rising);
  assert.ok(rising.linePath.startsWith('M2 22'));
  assert.equal(rising.lastX, 70);
  assert.equal(rising.lastY, 2);
  assert.ok(rising.areaPath.endsWith('Z'));
});
