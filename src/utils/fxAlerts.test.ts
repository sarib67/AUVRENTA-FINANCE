import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFxAlert,
  formatRelativeTime,
  matchesNotificationFilter,
  shouldTriggerCooldown,
  sortNotifications,
  suggestAlertTargetRate,
} from './fxAlerts';

const RATES = {
  USD: 1,
  EUR: 0.92,
  INR: 85,
  JPY: 155,
};

test('evaluateFxAlert detects above/below thresholds and distance percentage', () => {
  const hitAbove = evaluateFxAlert(
    { base_currency: 'USD', target_currency: 'EUR', condition: 'above', target_rate: 0.90 },
    RATES
  );
  assert.equal(hitAbove.is_met, true);
  assert.equal(hitAbove.current_rate, 0.92);
  assert.ok(hitAbove.distance_pct < 0);

  const pendingAbove = evaluateFxAlert(
    { base_currency: 'USD', target_currency: 'EUR', condition: 'above', target_rate: 0.95 },
    RATES
  );
  assert.equal(pendingAbove.is_met, false);
  assert.ok(pendingAbove.distance_pct > 0);

  const hitBelow = evaluateFxAlert(
    { base_currency: 'USD', target_currency: 'INR', condition: 'below', target_rate: 86 },
    RATES
  );
  assert.equal(hitBelow.is_met, true);
});

test('suggestAlertTargetRate rounds appropriately for pair magnitude', () => {
  assert.equal(suggestAlertTargetRate(0.0101, 'above'), 0.01015);
  assert.equal(suggestAlertTargetRate(0.92, 'below'), 0.9154);
  assert.equal(suggestAlertTargetRate(85, 'above'), 85.42);
});

test('shouldTriggerCooldown enforces alert notification dedupe window', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  assert.equal(shouldTriggerCooldown(null, now), true);
  assert.equal(shouldTriggerCooldown('2026-12-22T10:00:00Z', now, 6 * 3600 * 1000), false);
  assert.equal(shouldTriggerCooldown('2026-12-22T05:00:00Z', now, 6 * 3600 * 1000), true);
});

test('formatRelativeTime produces crisp human-readable timestamps', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  assert.equal(formatRelativeTime('2026-12-22T11:59:45Z', now), 'Just now');
  assert.equal(formatRelativeTime('2026-12-22T11:45:00Z', now), '15m ago');
  assert.equal(formatRelativeTime('2026-12-22T09:00:00Z', now), '3h ago');
  assert.equal(formatRelativeTime('2026-12-20T12:00:00Z', now), '2d ago');
});

test('matchesNotificationFilter filters by tab and search query accurately', () => {
  const fx = { id: 1, title: 'USD/EUR Hit', message: 'Reached 0.9200', category: 'fx_alert', is_read: 0 };
  const pay = { id: 2, title: 'Wire Sent', message: 'Transfer completed', category: 'payments', is_read: 1 };
  const sec = { id: 3, title: 'New Sign-In', message: 'MacOS Chrome', category: 'security', is_read: 0 };

  assert.equal(matchesNotificationFilter(fx, 'all', ''), true);
  assert.equal(matchesNotificationFilter(pay, 'unread', ''), false);
  assert.equal(matchesNotificationFilter(fx, 'fx_alert', ''), true);
  assert.equal(matchesNotificationFilter(pay, 'fx_alert', ''), false);
  assert.equal(matchesNotificationFilter(pay, 'finance', ''), true);
  assert.equal(matchesNotificationFilter(sec, 'security', ''), true);
  assert.equal(matchesNotificationFilter(fx, 'all', '0.9200'), true);
  assert.equal(matchesNotificationFilter(fx, 'all', 'wire'), false);
});

test('sortNotifications puts pinned notifications first then newest', () => {
  const sorted = sortNotifications([
    { id: 1, is_pinned: 0, created_at: '2026-12-22 11:00:00' },
    { id: 2, is_pinned: 1, created_at: '2026-12-21 09:00:00' },
    { id: 3, is_pinned: 0, created_at: '2026-12-22 12:00:00' },
  ]);
  assert.deepEqual(
    sorted.map((n) => n.id),
    [2, 3, 1]
  );
});
