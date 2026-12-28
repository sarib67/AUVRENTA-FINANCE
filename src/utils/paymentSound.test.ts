import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_CLICK_TICK_DURATION_MS,
  MAX_UI_SOUND_DURATION_MS,
  PAYMENT_SOUND_SPECS,
  getSoundEffectiveDurationMs,
  getSoundPeakGain,
  getSoundPitchEndpoints,
  playPaymentSound,
} from './paymentSound.ts';

test('every UI payment sound is strictly shorter than 300ms', () => {
  const specs = Object.values(PAYMENT_SOUND_SPECS);
  assert.ok(specs.length >= 3);
  for (const spec of specs) {
    assert.ok(
      spec.totalDurationMs < MAX_UI_SOUND_DURATION_MS,
      `${spec.id} totalDurationMs (${spec.totalDurationMs}) must be < ${MAX_UI_SOUND_DURATION_MS}`
    );
    const effective = getSoundEffectiveDurationMs(spec);
    assert.ok(
      effective < MAX_UI_SOUND_DURATION_MS,
      `${spec.id} effective duration (${effective}) must be < ${MAX_UI_SOUND_DURATION_MS}`
    );
    assert.equal(effective, spec.totalDurationMs, `${spec.id} totalDurationMs should match segment span`);
  }
});

test('click_tick is an ultra-short same-frame micro-tick (<= 35ms)', () => {
  const tick = PAYMENT_SOUND_SPECS.click_tick;
  assert.ok(tick.totalDurationMs <= MAX_CLICK_TICK_DURATION_MS);
  assert.equal(tick.segments[0].startOffsetMs, 0);
  assert.equal(tick.isHero, false);
});

test('success pitch rises and error pitch falls', () => {
  const success = getSoundPitchEndpoints(PAYMENT_SOUND_SPECS.payment_success);
  assert.ok(
    success.endHz > success.startHz,
    `payment_success pitch should rise (start=${success.startHz}, end=${success.endHz})`
  );
  assert.equal(PAYMENT_SOUND_SPECS.payment_success.pitchDirection, 'rising');

  const error = getSoundPitchEndpoints(PAYMENT_SOUND_SPECS.error);
  assert.ok(
    error.endHz < error.startHz,
    `error pitch should fall (start=${error.startHz}, end=${error.endHz})`
  );
  assert.equal(PAYMENT_SOUND_SPECS.error.pitchDirection, 'falling');
});

test('only payment_success is the hero sound and all other cues stay quieter', () => {
  const specs = Object.values(PAYMENT_SOUND_SPECS);
  const heroSpecs = specs.filter((s) => s.isHero);
  assert.equal(heroSpecs.length, 1);
  assert.equal(heroSpecs[0].id, 'payment_success');

  const heroGain = getSoundPeakGain(PAYMENT_SOUND_SPECS.payment_success);
  for (const spec of specs) {
    if (spec.id === 'payment_success') continue;
    assert.ok(
      getSoundPeakGain(spec) < heroGain,
      `${spec.id} gain (${getSoundPeakGain(spec)}) must be quieter than hero sound (${heroGain})`
    );
  }
});

test('playPaymentSound safely no-ops outside browser without throwing', () => {
  assert.equal(playPaymentSound('click_tick'), false);
  assert.equal(playPaymentSound('payment_success'), false);
  assert.equal(playPaymentSound('error'), false);
});
