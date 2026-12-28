export type AutomationTriggerType = 'schedule' | 'event' | 'condition';
export type AutomationAutonomyLevel = 1 | 2 | 3;

export type AutomationJobStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'retrying'
  | 'dead_letter'
  | 'cancelled';

export type AutomationApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export interface AutomationTemplateDef {
  key: string;
  name: string;
  description: string;
  category: string;
  frequency: string;
  trigger_type: AutomationTriggerType;
  event_name: string;
  autonomy_level: AutomationAutonomyLevel;
  default_config: Record<string, unknown>;
}

export const AUTOMATION_EVENTS = [
  'transaction.created',
  'account.balance_updated',
  'payment.created',
  'payment.status_changed',
  'invoice.overdue',
  'gmail.document_synced',
  'investment.updated',
  'anomaly.detected',
  'security.alert',
] as const;

export type AutomationEventName = (typeof AUTOMATION_EVENTS)[number];

export const AUTOMATION_CATEGORIES = [
  'Balance Alerts',
  'Transaction Alerts',
  'Payment Reminders',
  'Invoice & Receivables',
  'Budget Notifications',
  'Cash Flow & Anomalies',
  'Treasury & Liquidity',
  'Investment Alerts',
  'Gmail Sync Watch',
  'Financial Reports',
  'Security Monitoring',
  'System Health & Backups',
] as const;

export const AUTOMATION_TEMPLATES: AutomationTemplateDef[] = [
  {
    key: 'low_balance_alert',
    name: 'Low Balance Guardrail',
    description: 'Monitor account balances and raise an alert whenever any account dips below your configured USD floor.',
    category: 'Balance Alerts',
    frequency: 'Hourly',
    trigger_type: 'condition',
    event_name: 'account.balance_updated',
    autonomy_level: 1,
    default_config: { threshold_usd: 150000, threshold_cents: 15000000 },
  },
  {
    key: 'unusual_transaction_watch',
    name: 'Unusual Transaction Watch',
    description: 'Evaluate every new outgoing transaction against your review threshold and flag high-value entries immediately.',
    category: 'Transaction Alerts',
    frequency: 'Event-driven',
    trigger_type: 'event',
    event_name: 'transaction.created',
    autonomy_level: 1,
    default_config: { limit_usd: 25000, limit_cents: 2500000 },
  },
  {
    key: 'upcoming_payment_reminder',
    name: 'Upcoming Payment Reminder',
    description: 'Notify you about scheduled, pending, or approval-gated payments due within the next 48 hours.',
    category: 'Payment Reminders',
    frequency: 'Daily at 08:00',
    trigger_type: 'schedule',
    event_name: 'payment.status_changed',
    autonomy_level: 1,
    default_config: { lead_hours: 48 },
  },
  {
    key: 'overdue_invoice_followup',
    name: 'Overdue Invoice Follow-Up',
    description: 'Track unpaid receivables past due date, update aging visibility, and create deduplicated follow-up tasks.',
    category: 'Invoice & Receivables',
    frequency: 'Daily at 09:00',
    trigger_type: 'schedule',
    event_name: 'invoice.overdue',
    autonomy_level: 2,
    default_config: { grace_days: 0, create_task: true },
  },
  {
    key: 'budget_threshold_alert',
    name: 'Budget Utilization Alert',
    description: 'Compare actual spending against allocated category budgets and warn at 70%, 85%, and 100% thresholds.',
    category: 'Budget Notifications',
    frequency: 'Daily at 10:00',
    trigger_type: 'condition',
    event_name: 'transaction.created',
    autonomy_level: 1,
    default_config: { pct_threshold: 85 },
  },
  {
    key: 'cashflow_anomaly_monitor',
    name: 'Cash Flow Anomaly Monitor',
    description: 'Run statistical monthly z-score variance detection to surface outflow surges or inflow drops early.',
    category: 'Cash Flow & Anomalies',
    frequency: 'Daily at 07:30',
    trigger_type: 'condition',
    event_name: 'transaction.created',
    autonomy_level: 1,
    default_config: { months: 6 },
  },
  {
    key: 'liquidity_shortage_watch',
    name: 'Treasury Liquidity Watch',
    description: 'Calculate live cash runway and reserve coverage relative to trailing monthly burn and alert on shortfalls.',
    category: 'Treasury & Liquidity',
    frequency: 'Daily at 09:30',
    trigger_type: 'condition',
    event_name: 'account.balance_updated',
    autonomy_level: 1,
    default_config: { min_runway_months: 6 },
  },
  {
    key: 'portfolio_drift_alert',
    name: 'Portfolio Drift Alert',
    description: 'Monitor equity allocation drift versus your target mandate without executing trades automatically.',
    category: 'Investment Alerts',
    frequency: 'Weekly (Mon)',
    trigger_type: 'condition',
    event_name: 'investment.updated',
    autonomy_level: 1,
    default_config: { target_equity_pct: 65, max_drift_pct: 4.5 },
  },
  {
    key: 'gmail_sync_monitor',
    name: 'Gmail Document Sync Watch',
    description: 'Check Gmail OAuth sync readiness, pending review items, and auto-post rule safety status.',
    category: 'Gmail Sync Watch',
    frequency: 'Hourly',
    trigger_type: 'schedule',
    event_name: 'gmail.document_synced',
    autonomy_level: 2,
    default_config: { review_alert_count: 1 },
  },
  {
    key: 'daily_financial_summary',
    name: 'Daily Financial Summary',
    description: 'Compile a trailing 24-hour/30-day cash position, inflow, outflow, and margin snapshot.',
    category: 'Financial Reports',
    frequency: 'Daily at 08:30',
    trigger_type: 'schedule',
    event_name: '',
    autonomy_level: 1,
    default_config: { window_days: 30 },
  },
  {
    key: 'monthly_financial_report',
    name: 'Monthly Financial Report',
    description: 'Generate the consolidated monthly P&L digest across all active accounts and store run history.',
    category: 'Financial Reports',
    frequency: 'Monthly (1st)',
    trigger_type: 'schedule',
    event_name: '',
    autonomy_level: 1,
    default_config: { window_days: 30 },
  },
  {
    key: 'security_activity_alert',
    name: 'Security Activity Monitor',
    description: 'Review failed logins, OTP anomalies, and security audit events without altering user access automatically.',
    category: 'Security Monitoring',
    frequency: 'Hourly',
    trigger_type: 'event',
    event_name: 'security.alert',
    autonomy_level: 1,
    default_config: { lookback_hours: 24, max_failed_events: 3 },
  },
  {
    key: 'scheduled_backup_check',
    name: 'Database Backup Integrity Check',
    description: 'Inspect latest verified backup timestamp, retention health, and dead-letter job counts.',
    category: 'System Health & Backups',
    frequency: 'Daily at 03:00',
    trigger_type: 'schedule',
    event_name: '',
    autonomy_level: 1,
    default_config: { max_backup_age_hours: 36 },
  },
];

export function getFrequencyIntervalMs(frequency: string): number {
  const lower = (frequency || '').toLowerCase();
  if (lower.includes('event')) return 60 * 60 * 1000;
  if (lower.includes('real-time') || lower.includes('continuous') || lower.includes('hour')) {
    return 60 * 60 * 1000;
  }
  if (lower.includes('daily')) return 24 * 60 * 60 * 1000;
  if (lower.includes('weekly')) return 7 * 24 * 60 * 60 * 1000;
  if (lower.includes('quarter')) return 90 * 24 * 60 * 60 * 1000;
  if (lower.includes('monthly')) return 30 * 24 * 60 * 60 * 1000;
  return 24 * 60 * 60 * 1000;
}

export function computeNextRunIso(frequency: string, fromMs: number = Date.now()): string {
  const interval = getFrequencyIntervalMs(frequency);
  return new Date(fromMs + interval).toISOString();
}

export function computeBackoffDelayMs(attempt: number, baseMs = 5_000, maxMs = 300_000): number {
  const safeAttempt = Math.max(1, Math.min(8, Math.floor(attempt)));
  return Math.min(maxMs, Math.max(500, Math.round(baseMs * 2 ** (safeAttempt - 1))));
}

export function canonicalizePayload(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalizePayload(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizePayload(obj[k])}`).join(',')}}`;
}

export function buildAutomationIdempotencyKey(
  ruleId: number,
  trigger: string,
  windowToken: string
): string {
  const safeTrigger = trigger.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
  const safeToken = windowToken.replace(/[^a-z0-9:_.-]+/gi, '_');
  return `auto:${ruleId}:${safeTrigger}:${safeToken}`.slice(0, 140);
}

export function getAutonomyLevelLabel(level: number): string {
  if (level === 3) return 'Level 3 · Approval Required';
  if (level === 2) return 'Level 2 · Rule-Authorized';
  return 'Level 1 · Fully Automatic';
}

export function isJobOverdue(nextAttemptAt: string | null | undefined, nowMs: number = Date.now()): boolean {
  if (!nextAttemptAt) return false;
  const normalized = nextAttemptAt.includes('T')
    ? nextAttemptAt
    : nextAttemptAt.replace(' ', 'T') + (nextAttemptAt.endsWith('Z') ? '' : 'Z');
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) && ms <= nowMs;
}
