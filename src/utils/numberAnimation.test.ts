import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCountUpDurationMs,
  easeOutCubic,
  easeOutExpo,
  formatDeltaPercent,
  inferDecimalPlaces,
  interpolateNumber,
} from './numberAnimation';

test('easeOutExpo hits exact endpoints and increases monotonically with fast launch', () => {
  assert.equal(easeOutExpo(0), 0);
  assert.equal(easeOutExpo(-0.5), 0);
  assert.equal(easeOutExpo(1), 1);
  assert.equal(easeOutExpo(1.5), 1);

  let prev = 0;
  for (let i = 1; i <= 20; i++) {
    const val = easeOutExpo(i / 20);
    assert.ok(val >= prev, `expected monotonic increase at step ${i}`);
    prev = val;
  }

  // Confident launch: over 75% done by halfway mark, smoother finish than linear
  assert.ok(easeOutExpo(0.5) > 0.9, 'easeOutExpo should be >90% complete by t=0.5');
  assert.ok(easeOutExpo(0.25) > easeOutCubic(0.25), 'easeOutExpo launches quicker than easeOutCubic');
});

test('easeOutCubic hits exact endpoints and eases out smoothly', () => {
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.ok(easeOutCubic(0.5) > 0.5);
});

test('interpolateNumber lands exactly on target and handles negative deltas', () => {
  assert.equal(interpolateNumber(0, 233445950, 0), 0);
  assert.equal(interpolateNumber(0, 233445950, 1), 233445950);
  assert.equal(interpolateNumber(0, 233445950, 1.25), 233445950);

  const midNeg = interpolateNumber(1000, -500, 0.5);
  assert.ok(midNeg < 0 && midNeg > -500, `unexpected negative mid value: ${midNeg}`);
  assert.equal(interpolateNumber(1000, -500, 1), -500);
});

test('computeCountUpDurationMs returns 0 for no delta and scales within bounds', () => {
  assert.equal(computeCountUpDurationMs(0), 0);
  const tiny = computeCountUpDurationMs(2);
  const medium = computeCountUpDurationMs(5000);
  const huge = computeCountUpDurationMs(233445950);

  assert.ok(tiny >= 360 && tiny <= 1080);
  assert.ok(huge >= medium && medium >= tiny, `expected monotonic scaling: ${tiny} <= ${medium} <= ${huge}`);
  assert.ok(huge <= 1080);
});

test('inferDecimalPlaces and formatDeltaPercent match sign and eliminate -0%', () => {
  assert.equal(inferDecimalPlaces(0), 0);
  assert.equal(inferDecimalPlaces(12), 0);
  assert.equal(inferDecimalPlaces(4.8), 1);
  assert.equal(inferDecimalPlaces(-12.345), 2);

  assert.equal(formatDeltaPercent(4.8, 1), '+4.8%');
  assert.equal(formatDeltaPercent(-2.34, 2), '-2.34%');
  assert.equal(formatDeltaPercent(0, 0), '0%');
  assert.equal(formatDeltaPercent(-0.001, 1), '0.0%');
  assert.equal(formatDeltaPercent(18, 0), '+18%');
});
