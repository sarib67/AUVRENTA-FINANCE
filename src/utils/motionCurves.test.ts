import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BACK_TO_TOP_MAX_MS,
  BACK_TO_TOP_MIN_MS,
  MOTION_CURVES,
  MOTION_DURATIONS_MS,
  computeBackToTopDurationMs,
  easeInOutCubic,
} from './motionCurves.ts';

test('menus and drawers open with ease-out and close quicker with ease-in', () => {
  assert.equal(MOTION_CURVES.menuOpen.kind, 'ease-out');
  assert.equal(MOTION_CURVES.drawerOpen.kind, 'ease-out');
  assert.equal(MOTION_CURVES.menuExit.kind, 'ease-in');

  // ease-out starts fast: y1 > x1
  const [ox1, oy1] = MOTION_CURVES.menuOpen.bezier;
  assert.ok(oy1 > ox1, 'menuOpen should accelerate immediately (ease-out)');

  // ease-in finishes fast / starts slow: y1 < x1
  const [ex1, ey1] = MOTION_CURVES.menuExit.bezier;
  assert.ok(ey1 < ex1, 'menuExit should start slow (ease-in)');

  assert.ok(MOTION_DURATIONS_MS.menuExit < MOTION_DURATIONS_MS.menuOpen);
  assert.ok(MOTION_DURATIONS_MS.drawerExit < MOTION_DURATIONS_MS.drawerOpen);
});

test('modals close with ease-in and strictly faster than they enter', () => {
  assert.equal(MOTION_CURVES.modalEnter.kind, 'ease-out');
  assert.equal(MOTION_CURVES.modalExit.kind, 'ease-in');

  assert.ok(
    MOTION_DURATIONS_MS.modalExit < MOTION_DURATIONS_MS.modalEnter,
    `modalExit (${MOTION_DURATIONS_MS.modalExit}) must be shorter than modalEnter (${MOTION_DURATIONS_MS.modalEnter})`
  );
  assert.ok(
    MOTION_DURATIONS_MS.backdropExit < MOTION_DURATIONS_MS.backdropEnter,
    'backdrop exit should also finish faster than entrance'
  );
});

test('navbar shrink uses symmetric ease-in-out while progress uses linear', () => {
  assert.equal(MOTION_CURVES.navShrink.kind, 'ease-in-out');
  const [nx1, ny1, nx2, ny2] = MOTION_CURVES.navShrink.bezier;
  assert.ok(Math.abs(nx1 - (1 - nx2)) < 0.01, 'navShrink should be horizontally symmetric');
  assert.equal(ny1, 0);
  assert.equal(ny2, 1);

  assert.equal(MOTION_CURVES.progressLinear.kind, 'linear');
  assert.deepEqual(MOTION_CURVES.progressLinear.bezier, [0, 0, 1, 1]);
  assert.equal(MOTION_CURVES.progressLinear.css, 'linear');
});

test('back-to-top duration scales up with distance instead of jumping in 300ms', () => {
  assert.equal(computeBackToTopDurationMs(0), 0);
  assert.equal(computeBackToTopDurationMs(-50), 0);

  const shortHop = computeBackToTopDurationMs(120);
  const midTrip = computeBackToTopDurationMs(800);
  const fullPage = computeBackToTopDurationMs(2200);
  const hugePage = computeBackToTopDurationMs(8000);

  assert.ok(shortHop >= BACK_TO_TOP_MIN_MS);
  assert.ok(midTrip > shortHop, 'longer scroll must take longer than short hop');
  assert.ok(fullPage > midTrip, 'full page scroll must take longer than mid scroll');
  assert.ok(fullPage > 700, `full page scroll (${fullPage}ms) must not jump in ~300ms`);
  assert.equal(hugePage, BACK_TO_TOP_MAX_MS, 'duration should clamp at safe upper bound');
});

test('easeInOutCubic hits endpoints and increases monotonically', () => {
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);

  let prev = -1;
  for (let i = 0; i <= 20; i += 1) {
    const val = easeInOutCubic(i / 20);
    assert.ok(val >= prev, `easeInOutCubic should be monotonic at step ${i}`);
    prev = val;
  }
});
