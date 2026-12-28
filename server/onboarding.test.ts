import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getWorkspaceKey,
  mergeWorkspaceOnboardingState,
  onboardingPatchSchema,
  parseOnboardingStore,
  sanitizeWorkspaceState,
} from './onboarding.ts';

test('onboarding state isolates workspaces and sanitizes invalid values', () => {
  assert.equal(getWorkspaceKey(42), 'ws_42');
  assert.equal(getWorkspaceKey(null), 'default');

  const store = parseOnboardingStore('{"workspaces":{"ws_1":{"welcome_seen":true,"wizard_step":99,"learning_level":"expert"}}}');
  const s = sanitizeWorkspaceState(store.workspaces['ws_1'], false);
  assert.equal(s.welcome_seen, true);
  assert.equal(s.wizard_step, 5);
  assert.equal(s.learning_level, 'beginner');

  const empty = parseOnboardingStore('not-json');
  assert.deepEqual(empty.workspaces, {});
});

test('mergeWorkspaceOnboardingState deduplicates tutorials, clears skipped on completion, and caps events', () => {
  const initial = sanitizeWorkspaceState(undefined, false);
  const skipped = mergeWorkspaceOnboardingState(initial, {
    skipped_tutorials: ['payments', 'payments', 'analytics'],
    event: { type: 'tutorial_skipped', ref: 'payments' },
  });
  assert.deepEqual(skipped.skipped_tutorials, ['payments', 'analytics']);
  assert.equal(skipped.events.length, 1);

  const completed = mergeWorkspaceOnboardingState(skipped, {
    completed_tutorials: ['payments', 'dashboard'],
    learning_level: 'intermediate',
    event: { type: 'tutorial_completed', ref: 'payments' },
  });
  assert.deepEqual(completed.completed_tutorials, ['payments', 'dashboard']);
  assert.deepEqual(completed.skipped_tutorials, ['analytics']);
  assert.equal(completed.learning_level, 'intermediate');
  assert.equal(completed.events.length, 2);

  // Schema rejects out-of-range wizard step
  const bad = onboardingPatchSchema.safeParse({ wizard_step: 9 });
  assert.equal(bad.success, false);
});
