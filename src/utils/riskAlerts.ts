export interface RiskAlertSettings {
  user_id?: number;
  in_app_enabled: number;
  email_enabled: number;
  recipient_email: string;
  cooldown_minutes: number;
  max_drawdown_pct: number;
  var_95_limit_pct: number;
  portfolio_floor_cents: number;
  cash_reserve_floor_cents: number;
  min_runway_months: number;
  monthly_net_burn_limit_cents: number;
  last_evaluated_at: string;
  last_triggered_at: string;
  last_triggered_fingerprint: string;
  updated_at?: string;
}

export interface LiveRiskMetrics {
  portfolio_value_cents: number;
  portfolio_drawdown_pct: number;
  var_95_1d_pct: number;
  cash_reserve_cents: number;
  avg_monthly_inflow_cents: number;
  avg_monthly_outflow_cents: number;
  avg_monthly_net_burn_cents: number; // positive number when burning cash
  runway_months: number | null; // null means cash-flow positive / infinite runway
  has_holdings: boolean;
  has_cash_history: boolean;
  currency: string;
}

export interface TriggeredRiskAlert {
  ruleKey:
    | 'max_drawdown_pct'
    | 'var_95_limit_pct'
    | 'portfolio_floor_cents'
    | 'cash_reserve_floor_cents'
    | 'min_runway_months'
    | 'monthly_net_burn_limit_cents';
  domain: 'portfolio' | 'liquidity';
  severity: 'warning' | 'critical';
  title: string;
  message: string;
  metricValueLabel: string;
  thresholdLabel: string;
  actionUrl: string;
}

export interface RiskAlertEventLog {
  id: number;
  user_id?: number;
  rule_key: string;
  domain: 'portfolio' | 'liquidity' | 'test';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  channels: string;
  email_status: string;
  created_at: string;
}

function fmtMoneyCents(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'USD',
    maximumFractionDigits: 0,
  }).format((cents || 0) / 100);
}

/**
 * Pure threshold evaluator shared by backend dispatch and live UI status cards.
 * Zero or negative thresholds are treated as disabled rules.
 */
export function evaluateRiskThresholds(
  settings: RiskAlertSettings,
  metrics: LiveRiskMetrics
): TriggeredRiskAlert[] {
  const triggered: TriggeredRiskAlert[] = [];
  const currency = (metrics.currency || 'USD').toUpperCase();

  // 1. Portfolio Drawdown % breach
  if (settings.max_drawdown_pct > 0 && metrics.has_holdings) {
    if (metrics.portfolio_drawdown_pct >= settings.max_drawdown_pct) {
      const severity: 'warning' | 'critical' =
        metrics.portfolio_drawdown_pct >= settings.max_drawdown_pct * 1.35 ? 'critical' : 'warning';
      triggered.push({
        ruleKey: 'max_drawdown_pct',
        domain: 'portfolio',
        severity,
        title: `Portfolio drawdown hit ${metrics.portfolio_drawdown_pct.toFixed(1)}%`,
        message: `Current peak-to-trough portfolio drawdown (${metrics.portfolio_drawdown_pct.toFixed(
          1
        )}%) has reached or exceeded your ${settings.max_drawdown_pct.toFixed(1)}% alert threshold.`,
        metricValueLabel: `${metrics.portfolio_drawdown_pct.toFixed(1)}%`,
        thresholdLabel: `Max ${settings.max_drawdown_pct.toFixed(1)}%`,
        actionUrl: '/investments',
      });
    }
  }

  // 2. Portfolio 1D 95% Value at Risk % breach
  if (settings.var_95_limit_pct > 0 && metrics.has_holdings) {
    if (metrics.var_95_1d_pct >= settings.var_95_limit_pct) {
      const severity: 'warning' | 'critical' =
        metrics.var_95_1d_pct >= settings.var_95_limit_pct * 1.3 ? 'critical' : 'warning';
      triggered.push({
        ruleKey: 'var_95_limit_pct',
        domain: 'portfolio',
        severity,
        title: `1D 95% VaR exceeded ${settings.var_95_limit_pct.toFixed(1)}%`,
        message: `Estimated daily Value at Risk (${metrics.var_95_1d_pct.toFixed(
          2
        )}%) is above your configured ${settings.var_95_limit_pct.toFixed(2)}% ceiling.`,
        metricValueLabel: `${metrics.var_95_1d_pct.toFixed(2)}%`,
        thresholdLabel: `Max ${settings.var_95_limit_pct.toFixed(2)}%`,
        actionUrl: '/investments',
      });
    }
  }

  // 3. Portfolio Minimum Valuation Floor
  if (settings.portfolio_floor_cents > 0 && metrics.has_holdings) {
    if (metrics.portfolio_value_cents < settings.portfolio_floor_cents) {
      const deficitCents = settings.portfolio_floor_cents - metrics.portfolio_value_cents;
      triggered.push({
        ruleKey: 'portfolio_floor_cents',
        domain: 'portfolio',
        severity: 'critical',
        title: `Portfolio value fell below ${fmtMoneyCents(settings.portfolio_floor_cents, currency)}`,
        message: `Total holdings value (${fmtMoneyCents(
          metrics.portfolio_value_cents,
          currency
        )}) is ${fmtMoneyCents(deficitCents, currency)} below your configured floor.`,
        metricValueLabel: fmtMoneyCents(metrics.portfolio_value_cents, currency),
        thresholdLabel: `Min ${fmtMoneyCents(settings.portfolio_floor_cents, currency)}`,
        actionUrl: '/investments',
      });
    }
  }

  // 4. Liquid Cash Reserve Floor
  if (settings.cash_reserve_floor_cents > 0) {
    if (metrics.cash_reserve_cents < settings.cash_reserve_floor_cents) {
      const shortfallCents = settings.cash_reserve_floor_cents - metrics.cash_reserve_cents;
      triggered.push({
        ruleKey: 'cash_reserve_floor_cents',
        domain: 'liquidity',
        severity: 'critical',
        title: `Cash reserve below ${fmtMoneyCents(settings.cash_reserve_floor_cents, currency)} floor`,
        message: `Current liquid reserve (${fmtMoneyCents(
          metrics.cash_reserve_cents,
          currency
        )}) is ${fmtMoneyCents(shortfallCents, currency)} below your configured safety threshold.`,
        metricValueLabel: fmtMoneyCents(metrics.cash_reserve_cents, currency),
        thresholdLabel: `Min ${fmtMoneyCents(settings.cash_reserve_floor_cents, currency)}`,
        actionUrl: '/analytics',
      });
    }
  }

  // 5. Minimum Cash Runway Months
  if (settings.min_runway_months > 0 && metrics.runway_months !== null) {
    if (metrics.runway_months < settings.min_runway_months) {
      const severity: 'warning' | 'critical' =
        metrics.runway_months < settings.min_runway_months * 0.6 ? 'critical' : 'warning';
      triggered.push({
        ruleKey: 'min_runway_months',
        domain: 'liquidity',
        severity,
        title: `Projected runway down to ${metrics.runway_months.toFixed(1)} months`,
        message: `At the current net burn rate, liquid reserves cover ${metrics.runway_months.toFixed(
          1
        )} months — below your ${settings.min_runway_months} month minimum guardrail.`,
        metricValueLabel: `${metrics.runway_months.toFixed(1)} mo`,
        thresholdLabel: `Min ${settings.min_runway_months} mo`,
        actionUrl: '/analytics',
      });
    }
  }

  // 6. Monthly Net Burn Limit
  if (settings.monthly_net_burn_limit_cents > 0 && metrics.has_cash_history) {
    if (metrics.avg_monthly_net_burn_cents > settings.monthly_net_burn_limit_cents) {
      const overage = metrics.avg_monthly_net_burn_cents - settings.monthly_net_burn_limit_cents;
      triggered.push({
        ruleKey: 'monthly_net_burn_limit_cents',
        domain: 'liquidity',
        severity: 'warning',
        title: `Monthly net burn exceeded ${fmtMoneyCents(settings.monthly_net_burn_limit_cents, currency)}`,
        message: `Average monthly net burn (${fmtMoneyCents(
          metrics.avg_monthly_net_burn_cents,
          currency
        )}) is ${fmtMoneyCents(overage, currency)} over your configured burn limit.`,
        metricValueLabel: `${fmtMoneyCents(metrics.avg_monthly_net_burn_cents, currency)}/mo`,
        thresholdLabel: `Max ${fmtMoneyCents(settings.monthly_net_burn_limit_cents, currency)}/mo`,
        actionUrl: '/analytics',
      });
    }
  }

  return triggered;
}

export function buildRiskAlertFingerprint(alerts: TriggeredRiskAlert[]): string {
  if (alerts.length === 0) return '';
  return alerts
    .map((a) => `${a.ruleKey}:${a.severity}:${a.metricValueLabel}`)
    .sort()
    .join('|')
    .slice(0, 240);
}

export function buildRiskAlertEmailContent(params: {
  recipientName: string;
  alerts: TriggeredRiskAlert[];
  metrics: LiveRiskMetrics;
  isTest?: boolean;
}): { subject: string; text: string } {
  const { recipientName, alerts, metrics, isTest = false } = params;
  const currency = (metrics.currency || 'USD').toUpperCase();
  const hasCritical = alerts.some((a) => a.severity === 'critical');

  const subject = isTest
    ? '[AUVRENTA Test Alert] Portfolio Drawdown & Liquidity Monitoring Active'
    : `[AUVRENTA ${hasCritical ? 'Critical' : 'Warning'}] ${alerts.length} Risk ${
        alerts.length === 1 ? 'Threshold' : 'Thresholds'
      } Breached`;

  const lines = [
    `Hello ${recipientName || 'Workspace Owner'},`,
    '',
    isTest
      ? 'This is a test confirmation that email alerting is active for your AUVRENTA portfolio drawdown and liquidity risk thresholds.'
      : `AUVRENTA detected ${alerts.length} breached monitoring ${
          alerts.length === 1 ? 'threshold' : 'thresholds'
        } in your workspace:`,
    '',
  ];

  if (alerts.length > 0) {
    lines.push('Triggered Alerts:');
    for (const alert of alerts) {
      lines.push(
        `- [${alert.severity.toUpperCase()} · ${alert.domain.toUpperCase()}] ${alert.title}`
      );
      lines.push(`  Current: ${alert.metricValueLabel} | Threshold: ${alert.thresholdLabel}`);
      lines.push(`  ${alert.message}`);
    }
    lines.push('');
  }

  lines.push(
    'Live Portfolio & Liquidity Snapshot:',
    `- Portfolio Value: ${fmtMoneyCents(metrics.portfolio_value_cents, currency)}`,
    `- Portfolio Drawdown: ${metrics.portfolio_drawdown_pct.toFixed(1)}%`,
    `- Estimated 1D 95% VaR: ${metrics.var_95_1d_pct.toFixed(2)}%`,
    `- Liquid Cash Reserve: ${fmtMoneyCents(metrics.cash_reserve_cents, currency)}`,
    `- Projected Runway: ${
      metrics.runway_months === null ? 'Cash-flow positive' : `${metrics.runway_months.toFixed(1)} months`
    }`,
    `- Avg Monthly Net Burn: ${fmtMoneyCents(metrics.avg_monthly_net_burn_cents, currency)}`,
    '',
    `Generated at ${new Date().toISOString()}`,
    'AUVRENTA Treasury & Portfolio Risk Monitor'
  );

  return { subject, text: lines.join('\n') };
}
