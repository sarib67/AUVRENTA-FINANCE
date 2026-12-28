import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAlertQuickAction,
  createDefaultNotificationPrefs,
  isWithinQuietHours,
  mapNotificationCategoryToKey,
  parseRichNotificationPrefs,
  shouldHoldForQuietHours,
} from './notificationPrefs';

test('parseRichNotificationPrefs upgrades legacy flat boolean JSON cleanly', () => {
  const legacy = JSON.stringify({
    transactions: true,
    payments: false,
    accounts: true,
    investments: false,
    security: true,
    weekly_summary: false,
    monthly_reports: true,
  });

  const parsed = parseRichNotificationPrefs(legacy);
  assert.equal(parsed.transactions, true);
  assert.equal(parsed.payments, false);
  assert.equal(parsed.investments, false);
  assert.equal(parsed.fx_alerts, true); // new default preserved
  assert.equal(parsed.channels.payments, 'sms');
  assert.equal(parsed.channels.transactions, 'push');
  assert.equal(parsed.channels.monthly_reports, 'email');
  assert.equal(parsed.quiet_hours.enabled, false);
});

test('isWithinQuietHours and shouldHoldForQuietHours let critical payments & security through', () => {
  const prefs = createDefaultNotificationPrefs();
  prefs.quiet_hours = { enabled: true, start: '22:00', end: '07:00' };

  // 23:30 = 1410 minutes (inside overnight quiet hours)
  assert.equal(isWithinQuietHours(prefs.quiet_hours, 23 * 60 + 30), true);
  assert.equal(isWithinQuietHours(prefs.quiet_hours, 6 * 60 + 15), true);
  // 14:00 = daytime (outside quiet hours)
  assert.equal(isWithinQuietHours(prefs.quiet_hours, 14 * 60), false);

  // Critical alerts bypass quiet hours
  assert.equal(shouldHoldForQuietHours(prefs, 'security', 23 * 60 + 30), false);
  assert.equal(shouldHoldForQuietHours(prefs, 'payments', 23 * 60 + 30), false);
  // Non-critical alerts are held until morning
  assert.equal(shouldHoldForQuietHours(prefs, 'weekly_summary', 23 * 60 + 30), true);
  assert.equal(shouldHoldForQuietHours(prefs, 'investments', 2 * 60), true);
});

test('applyAlertQuickAction updates cadence or mutes type while preserving undo snapshot', () => {
  const prefs = createDefaultNotificationPrefs();

  const fewer = applyAlertQuickAction(prefs, 'fx_alerts', 'fewer');
  assert.equal(fewer.nextPrefs.cadence.fx_alerts, 'fewer');
  assert.equal(fewer.previousPrefs.cadence.fx_alerts, 'instant');

  const muted = applyAlertQuickAction(prefs, 'investments', 'mute');
  assert.equal(muted.nextPrefs.investments, false);
  assert.equal(muted.previousPrefs.investments, true);
  assert.equal(muted.nextPrefs.payments, true); // other alert types survive

  assert.equal(mapNotificationCategoryToKey('fx_alert'), 'fx_alerts');
  assert.equal(mapNotificationCategoryToKey('security'), 'security');
  assert.equal(mapNotificationCategoryToKey('payment'), 'payments');
  assert.equal(mapNotificationCategoryToKey('analytics'), 'monthly_reports');
});
