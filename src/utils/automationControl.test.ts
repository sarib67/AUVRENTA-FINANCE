import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTOMATION_TEMPLATES,
  buildAutomationIdempotencyKey,
  canonicalizePayload,
  computeBackoffDelayMs,
  computeNextRunIso,
  getAutonomyLevelLabel,
  getFrequencyIntervalMs,
  isJobOverdue,
} from './automationControl.ts';

test('scheduling intervals, next-run calculation, and overdue detection work accurately', () => {
  assert.equal(getFrequencyIntervalMs('Hourly'), 3_600_000);
  assert.equal(getFrequencyIntervalMs('Daily at 09:00'), 86_400_000);
  assert.equal(getFrequencyIntervalMs('Weekly (Mon)'), 7 * 86_400_000);
  assert.equal(getFrequencyIntervalMs('Monthly (1st)'), 30 * 86_400_000);
  assert.equal(getFrequencyIntervalMs('Quarterly'), 90 * 86_400_000);

  const base = Date.UTC(2026, 11, 27, 10, 0, 0);
  assert.equal(computeNextRunIso('Daily at 09:00', base), '2026-12-28T10:00:00.000Z');
  assert.equal(isJobOverdue('2026-12-27T09:59:59.000Z', base), true);
  assert.equal(isJobOverdue('2026-12-27T10:05:00.000Z', base), false);
});

test('backoff delay scales exponentially and caps safely', () => {
  assert.equal(computeBackoffDelayMs(1, 5_000, 60_000), 5_000);
  assert.equal(computeBackoffDelayMs(2, 5_000, 60_000), 10_000);
  assert.equal(computeBackoffDelayMs(3, 5_000, 60_000), 20_000);
  assert.equal(computeBackoffDelayMs(8, 5_000, 60_000), 60_000);
});

test('canonical payload serialization, idempotency keys, autonomy labels, and templates are valid', () => {
  const a = canonicalizePayload({ b: 2, a: 1, nested: { y: true, x: 'ok' } });
  const b = canonicalizePayload({ nested: { x: 'ok', y: true }, a: 1, b: 2 });
  assert.equal(a, b);

  const key = buildAutomationIdempotencyKey(42, 'event:transaction.created', '2026-12-27T10');
  assert.match(key, /^auto:42:event_transaction_created:/);

  assert.match(getAutonomyLevelLabel(1), /Fully Automatic/);
  assert.match(getAutonomyLevelLabel(2), /Rule-Authorized/);
  assert.match(getAutonomyLevelLabel(3), /Approval Required/);

  assert.ok(AUTOMATION_TEMPLATES.length >= 10);
  const keys = new Set(AUTOMATION_TEMPLATES.map((t) => t.key));
  assert.equal(keys.size, AUTOMATION_TEMPLATES.length);
});
