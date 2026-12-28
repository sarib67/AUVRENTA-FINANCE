import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRiskAlertEmailContent,
  buildRiskAlertFingerprint,
  evaluateRiskThresholds,
  type LiveRiskMetrics,
  type RiskAlertSettings,
} from './riskAlerts';

const BASE_SETTINGS: RiskAlertSettings = {
  in_app_enabled: 1,
  email_enabled: 1,
  recipient_email: 'owner@auvrenta.test',
  cooldown_minutes: 60,
  max_drawdown_pct: 10,
  var_95_limit_pct: 3.5,
  portfolio_floor_cents: 50_000_000, // $500,000
  cash_reserve_floor_cents: 10_000_000, // $100,000
  min_runway_months: 6,
  monthly_net_burn_limit_cents: 2_500_000, // $25,000
  last_evaluated_at: '',
  last_triggered_at: '',
  last_triggered_fingerprint: '',
};

test('evaluateRiskThresholds stays quiet when all portfolio and liquidity metrics are healthy', () => {
  const healthy: LiveRiskMetrics = {
    portfolio_value_cents: 75_000_000,
    portfolio_drawdown_pct: 4.2,
    var_95_1d_pct: 1.8,
    cash_reserve_cents: 35_000_000,
    avg_monthly_inflow_cents: 8_000_000,
    avg_monthly_outflow_cents: 5_000_000,
    avg_monthly_net_burn_cents: 0,
    runway_months: null,
    has_holdings: true,
    has_cash_history: true,
    currency: 'USD',
  };

  assert.equal(evaluateRiskThresholds(BASE_SETTINGS, healthy).length, 0);
});

test('evaluateRiskThresholds detects portfolio drawdown, VaR, valuation floor, and liquidity breaches', () => {
  const stressed: LiveRiskMetrics = {
    portfolio_value_cents: 44_000_000, // below $500k floor
    portfolio_drawdown_pct: 14.5, // critical (>1.35 * 10)
    var_95_1d_pct: 4.1, // warning (>3.5)
    cash_reserve_cents: 8_000_000, // below $100k floor
    avg_monthly_inflow_cents: 1_500_000,
    avg_monthly_outflow_cents: 4_500_000,
    avg_monthly_net_burn_cents: 3_000_000, // above $25k limit
    runway_months: 2.7, // critical (< 6 * 0.6)
    has_holdings: true,
    has_cash_history: true,
    currency: 'USD',
  };

  const alerts = evaluateRiskThresholds(BASE_SETTINGS, stressed);
  assert.equal(alerts.length, 6);

  const drawdown = alerts.find((a) => a.ruleKey === 'max_drawdown_pct')!;
  assert.equal(drawdown.severity, 'critical');
  assert.equal(drawdown.domain, 'portfolio');

  const varAlert = alerts.find((a) => a.ruleKey === 'var_95_limit_pct')!;
  assert.equal(varAlert.severity, 'warning');

  const runway = alerts.find((a) => a.ruleKey === 'min_runway_months')!;
  assert.equal(runway.severity, 'critical');
  assert.equal(runway.domain, 'liquidity');

  const fp = buildRiskAlertFingerprint(alerts);
  assert.ok(fp.includes('max_drawdown_pct'));
  assert.ok(fp.includes('cash_reserve_floor_cents'));

  const email = buildRiskAlertEmailContent({
    recipientName: 'Alex',
    alerts,
    metrics: stressed,
  });
  assert.match(email.subject, /Critical/i);
  assert.match(email.text, /14\.5%/);
  assert.match(email.text, /\$80,000/);
});

test('disabled thresholds (0) and empty holdings never fire false alerts', () => {
  const zeroSettings: RiskAlertSettings = {
    ...BASE_SETTINGS,
    max_drawdown_pct: 0,
    var_95_limit_pct: 0,
    portfolio_floor_cents: 0,
    cash_reserve_floor_cents: 0,
    min_runway_months: 0,
    monthly_net_burn_limit_cents: 0,
  };
  const emptyMetrics: LiveRiskMetrics = {
    portfolio_value_cents: 0,
    portfolio_drawdown_pct: 50,
    var_95_1d_pct: 20,
    cash_reserve_cents: 0,
    avg_monthly_inflow_cents: 0,
    avg_monthly_outflow_cents: 0,
    avg_monthly_net_burn_cents: 1_000_000,
    runway_months: 0,
    has_holdings: false,
    has_cash_history: false,
    currency: 'USD',
  };

  assert.equal(evaluateRiskThresholds(zeroSettings, emptyMetrics).length, 0);
  assert.equal(evaluateRiskThresholds(BASE_SETTINGS, emptyMetrics).filter((a) => a.domain === 'portfolio').length, 0);
});
