import { createHash } from 'node:crypto';
import { db } from './db.ts';
import { formatCentsExact } from '../src/utils/finance.ts';
import { listDatabaseBackups } from './backups.ts';
import { analyzeMonthlyCashflowAnomalies } from './cashflowAnomalies.ts';
import {
  buildAutomationIdempotencyKey,
  canonicalizePayload,
  computeBackoffDelayMs,
  computeNextRunIso,
  type AutomationApprovalStatus,
  type AutomationAutonomyLevel,
  type AutomationJobStatus,
  type AutomationTriggerType,
} from '../src/utils/automationControl.ts';

export type AutomationRunStatus = 'healthy' | 'triggered' | 'completed' | 'failed';
export type AutomationExecutedBy = 'manual' | 'batch_test' | 'scheduled' | 'event' | 'recovery' | 'retry';

export interface AutomationRuleRow {
  id: number;
  user_id: number;
  name: string;
  description: string;
  category: string;
  frequency: string;
  is_active: number;
  execution_mode: string;
  config_json: string;
  last_executed_at: string | null;
  created_at: string;
  trigger_type?: AutomationTriggerType;
  event_name?: string;
  autonomy_level?: AutomationAutonomyLevel;
  next_run_at?: string | null;
  max_retries?: number;
  timeout_ms?: number;
  consecutive_failures?: number;
  last_error?: string;
  locked_until?: string | null;
  updated_at?: string;
}

export interface AutomationMetric {
  label: string;
  value: string;
}

export interface AutomationFinding {
  title: string;
  detail: string;
  severity: 'info' | 'warning' | 'critical' | 'ok';
}

export interface AutomationRunRecord {
  id: number;
  automation_id: number;
  automation_name: string;
  automation_category: string;
  status: AutomationRunStatus;
  summary: string;
  metrics: AutomationMetric[];
  findings: AutomationFinding[];
  duration_ms: number;
  executed_by: AutomationExecutedBy;
  executed_at: string;
  idempotency_key?: string;
  trigger_source?: string;
  event_name?: string;
  error_message?: string;
  attempt_number?: number;
  job_id?: number | null;
}

export interface AutomationJobRow {
  id: number;
  user_id: number;
  automation_id: number | null;
  automation_name?: string;
  job_type: string;
  idempotency_key: string;
  status: AutomationJobStatus;
  trigger_source: string;
  event_name: string;
  payload_json: string;
  attempts: number;
  max_attempts: number;
  timeout_ms: number;
  next_attempt_at: string;
  locked_until: string | null;
  last_error: string;
  result_summary: string;
  created_at: string;
  updated_at: string;
}

export interface AutomationApprovalRow {
  id: number;
  user_id: number;
  automation_id: number | null;
  approval_key: string;
  title: string;
  action_type: string;
  category: string;
  autonomy_level: 2 | 3;
  summary: string;
  payload_json: string;
  payload_hash: string;
  status: AutomationApprovalStatus;
  reviewer_name: string;
  decision_reason: string;
  expires_at: string;
  reviewed_at: string | null;
  executed_at: string | null;
  created_at: string;
}

export interface AutomationSettingsRow {
  user_id: number;
  emergency_paused: number;
  default_autonomy_level: 1 | 2 | 3;
  timezone: string;
  quiet_hours_start: string;
  quiet_hours_end: string;
  daily_digest_enabled: number;
  weekly_digest_enabled: number;
  auto_recover_on_start: number;
  updated_at: string;
}

export interface AutomationEventRow {
  id: number;
  user_id: number;
  event_name: string;
  idempotency_key: string;
  payload_json: string;
  matched_rules: number;
  enqueued_jobs: number;
  created_at: string;
}

export interface AutomationEngineHealth {
  emergency_paused: boolean;
  scheduler_active: boolean;
  pending_jobs: number;
  running_jobs: number;
  retrying_jobs: number;
  dead_letter_jobs: number;
  completed_jobs: number;
  overdue_rules: number;
  pending_approvals: number;
  next_scheduled_run_at: string | null;
  last_backup_at: string | null;
  backup_count: number;
  recent_events_24h: number;
  engine_uptime_seconds: number;
}

function safeParseConfig(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// SQLite base ledger amounts are stored in USD cents across all workspaces.
function getLedgerCurrency(): string {
  return 'USD';
}

function getThresholdCents(cfg: Record<string, unknown>, fallbackCents: number): number {
  const rawCents = Number(cfg.threshold_cents ?? cfg.limit_cents);
  if (Number.isFinite(rawCents) && rawCents > 0) return Math.round(rawCents);
  const rawUsd = Number(cfg.threshold_usd ?? cfg.limit_usd);
  if (Number.isFinite(rawUsd) && rawUsd > 0) return Math.round(rawUsd * 100);
  return fallbackCents;
}

function hashPayload(payload: unknown): string {
  return createHash('sha256').update(canonicalizePayload(payload)).digest('hex');
}

function ensureFollowUpTask(
  userId: number,
  title: string,
  description: string,
  categoryLabel: string,
  priority: 'low' | 'medium' | 'high' | 'urgent'
): void {
  try {
    const existing = db
      .prepare(
        `SELECT id FROM workspace_tasks
         WHERE user_id = ? AND title = ? AND status_column != 'completed'
         LIMIT 1`
      )
      .get(userId, title) as { id?: number } | undefined;
    if (existing?.id) return;

    const dueDate = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO workspace_tasks (user_id, title, description, status_column, priority, category_label, due_date, progress_pct)
       VALUES (?, ?, ?, 'todo', ?, ?, ?, 0)`
    ).run(userId, title.slice(0, 140), description.slice(0, 400), priority, categoryLabel.slice(0, 40), dueDate);
  } catch {
    // Non-fatal follow-up task creation
  }
}

// ---------- EVALUATORS (All real SQLite data, USD cents) ----------

function evaluateFinancialReport(userId: number, currency: string) {
  const accounts = db
    .prepare('SELECT name, balance_cents, status FROM accounts WHERE user_id = ?')
    .all(userId) as Array<{ name: string; balance_cents: number; status: string }>;

  const totalCashCents = accounts.reduce((sum, a) => sum + Number(a.balance_cents || 0), 0);

  const txRows = db
    .prepare(
      `SELECT type, category, amount_cents
       FROM transactions
       WHERE user_id = ? AND status != 'failed' AND datetime(occurred_at) >= datetime('now', '-30 days')`
    )
    .all(userId) as Array<{ type: string; category: string; amount_cents: number }>;

  let incomeCents = 0;
  let expenseCents = 0;
  const catSpend = new Map<string, number>();

  for (const tx of txRows) {
    const amt = Number(tx.amount_cents || 0);
    if (tx.type === 'income' || tx.type === 'deposit') {
      incomeCents += amt;
    } else if (tx.type === 'expense' || tx.type === 'withdrawal') {
      expenseCents += amt;
      catSpend.set(tx.category || 'Other', (catSpend.get(tx.category || 'Other') || 0) + amt);
    }
  }

  const netCents = incomeCents - expenseCents;
  const marginPct = incomeCents > 0 ? ((netCents / incomeCents) * 100).toFixed(1) : '0.0';
  const topCat = Array.from(catSpend.entries()).sort((a, b) => b[1] - a[1])[0];

  const metrics: AutomationMetric[] = [
    { label: 'Consolidated Cash', value: formatCentsExact(totalCashCents, currency) },
    { label: '30D Inflow', value: formatCentsExact(incomeCents, currency) },
    { label: '30D Outflow', value: formatCentsExact(expenseCents, currency) },
    { label: 'Net Margin', value: `${marginPct}%` },
  ];

  const findings: AutomationFinding[] = [
    {
      title: `Trailing 30-day ledger compiled (${txRows.length} entries)`,
      detail: `Net cash flow ${netCents >= 0 ? 'surplus' : 'deficit'} of ${formatCentsExact(Math.abs(netCents), currency)} across ${accounts.length} account(s).`,
      severity: netCents >= 0 ? 'ok' : 'warning',
    },
  ];
  if (topCat) {
    findings.push({
      title: `Top expense category: ${topCat[0]}`,
      detail: `${formatCentsExact(topCat[1], currency)} spent in the last 30 days.`,
      severity: 'info',
    });
  }

  return {
    status: 'completed' as AutomationRunStatus,
    summary: `Compiled 30-day P&L digest: ${formatCentsExact(incomeCents, currency)} inflow, ${formatCentsExact(expenseCents, currency)} outflow, ${marginPct}% margin across ${accounts.length} account(s).`,
    metrics,
    findings,
  };
}

function evaluateBalanceAlert(userId: number, cfg: Record<string, unknown>, currency: string) {
  const thresholdCents = getThresholdCents(cfg, 15_000_000);
  const targetAccountName = typeof cfg.account === 'string' ? cfg.account.trim().toLowerCase() : '';

  const allAccounts = db
    .prepare('SELECT id, name, balance_cents, status FROM accounts WHERE user_id = ?')
    .all(userId) as Array<{ id: number; name: string; balance_cents: number; status: string }>;

  const scoped = targetAccountName
    ? allAccounts.filter((a) => a.name.toLowerCase().includes(targetAccountName))
    : allAccounts;
  const inspected = scoped.length > 0 ? scoped : allAccounts;

  const below = inspected.filter((a) => Number(a.balance_cents) < thresholdCents);
  const lowest = inspected.reduce<(typeof inspected)[number] | null>(
    (min, cur) => (!min || cur.balance_cents < min.balance_cents ? cur : min),
    null
  );

  const metrics: AutomationMetric[] = [
    { label: 'Accounts Checked', value: String(inspected.length) },
    { label: 'Threshold Floor', value: formatCentsExact(thresholdCents, currency) },
    { label: 'Lowest Balance', value: lowest ? formatCentsExact(lowest.balance_cents, currency) : '—' },
    { label: 'Below Threshold', value: String(below.length) },
  ];

  const findings: AutomationFinding[] =
    below.length > 0
      ? below.map((a) => ({
          title: `${a.name} below threshold`,
          detail: `Current balance ${formatCentsExact(a.balance_cents, currency)} is ${formatCentsExact(thresholdCents - a.balance_cents, currency)} under floor.`,
          severity: 'warning',
        }))
      : [
          {
            title: 'All monitored balances healthy',
            detail: inspected.length
              ? `Every checked account exceeds ${formatCentsExact(thresholdCents, currency)}.`
              : 'No ledger accounts found yet.',
            severity: 'ok',
          },
        ];

  return {
    status: (below.length > 0 ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary:
      below.length > 0
        ? `Alert triggered: ${below.length} of ${inspected.length} account(s) below ${formatCentsExact(thresholdCents, currency)} (${below.map((b) => b.name).join(', ')}).`
        : `Healthy: checked ${inspected.length} account(s) against ${formatCentsExact(thresholdCents, currency)} floor.`,
    metrics,
    findings,
  };
}

function evaluateTransactionAlert(userId: number, cfg: Record<string, unknown>, currency: string) {
  const limitCents = getThresholdCents(cfg, 2_500_000);
  const rows = db
    .prepare(
      `SELECT reference_code, title, amount_cents, type, occurred_at
       FROM transactions
       WHERE user_id = ? AND type IN ('expense','withdrawal','transfer') AND amount_cents >= ?
         AND datetime(occurred_at) >= datetime('now', '-30 days')
       ORDER BY amount_cents DESC LIMIT 20`
    )
    .all(userId, limitCents) as Array<{
    reference_code: string;
    title: string;
    amount_cents: number;
    type: string;
    occurred_at: string;
  }>;

  const flaggedTotal = rows.reduce((sum, r) => sum + Number(r.amount_cents || 0), 0);
  const metrics: AutomationMetric[] = [
    { label: 'Review Limit', value: formatCentsExact(limitCents, currency) },
    { label: 'Flagged Outflows', value: String(rows.length) },
    { label: 'Total Flagged', value: formatCentsExact(flaggedTotal, currency) },
    { label: 'Lookback', value: '30 days' },
  ];

  const findings: AutomationFinding[] =
    rows.length > 0
      ? rows.slice(0, 5).map((r) => ({
          title: `${r.title} (${r.reference_code})`,
          detail: `${formatCentsExact(r.amount_cents, currency)} ${r.type} on ${String(r.occurred_at).slice(0, 10)}.`,
          severity: 'warning',
        }))
      : [
          {
            title: 'No high-value outflows flagged',
            detail: `Zero outgoing entries reached ${formatCentsExact(limitCents, currency)} in the past 30 days.`,
            severity: 'ok',
          },
        ];

  return {
    status: (rows.length > 0 ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary:
      rows.length > 0
        ? `Flagged ${rows.length} high-value outflow(s) totaling ${formatCentsExact(flaggedTotal, currency)} at or above ${formatCentsExact(limitCents, currency)}.`
        : `Clear: no outgoing transactions met or exceeded ${formatCentsExact(limitCents, currency)} in the last 30 days.`,
    metrics,
    findings,
  };
}

function evaluatePaymentReminder(userId: number, cfg: Record<string, unknown>, currency: string) {
  const leadHours = Math.max(1, Math.min(720, Number(cfg.lead_hours ?? 48) || 48));
  const leadDays = Math.ceil(leadHours / 24);
  const cutoffDate = new Date(Date.now() + leadHours * 3_600_000).toISOString().slice(0, 10);

  const duePayments = db
    .prepare(
      `SELECT recipient_name, amount_cents, status, scheduled_date, payment_type
       FROM payments
       WHERE user_id = ? AND status IN ('scheduled','pending','awaiting_approval','processing')
         AND scheduled_date <= ?
       ORDER BY scheduled_date ASC LIMIT 20`
    )
    .all(userId, cutoffDate) as Array<{
    recipient_name: string;
    amount_cents: number;
    status: string;
    scheduled_date: string;
    payment_type: string;
  }>;

  const totalDueCents = duePayments.reduce((sum, p) => sum + Number(p.amount_cents || 0), 0);
  const awaitingApproval = duePayments.filter((p) => p.status === 'awaiting_approval').length;

  const metrics: AutomationMetric[] = [
    { label: 'Window', value: `Next ${leadHours}h (${leadDays}d)` },
    { label: 'Due / Pending', value: String(duePayments.length) },
    { label: 'Awaiting Approval', value: String(awaitingApproval) },
    { label: 'Total Scheduled', value: formatCentsExact(totalDueCents, currency) },
  ];

  const findings: AutomationFinding[] =
    duePayments.length > 0
      ? duePayments.slice(0, 5).map((p) => ({
          title: `${p.recipient_name} · ${formatCentsExact(p.amount_cents, currency)}`,
          detail: `Status: ${p.status.replace('_', ' ')} · Due ${p.scheduled_date}.`,
          severity: p.status === 'awaiting_approval' ? 'critical' : 'warning',
        }))
      : [
          {
            title: 'No disbursements due in window',
            detail: `Zero scheduled or pending payments due within the next ${leadHours} hours.`,
            severity: 'ok',
          },
        ];

  return {
    status: (duePayments.length > 0 ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary:
      duePayments.length > 0
        ? `${duePayments.length} payment(s) totaling ${formatCentsExact(totalDueCents, currency)} require attention within ${leadHours}h (${awaitingApproval} awaiting approval).`
        : `Clear: no scheduled or pending payments due within ${leadHours} hours.`,
    metrics,
    findings,
  };
}

function evaluateInvoiceReceivables(userId: number, cfg: Record<string, unknown>, currency: string) {
  const today = new Date().toISOString().slice(0, 10);
  const createTask = Boolean(cfg.create_task);

  const openInvoices = db
    .prepare(
      `SELECT id, invoice_number, client_name, total_cents, due_date, status
       FROM client_invoices
       WHERE user_id = ? AND status IN ('sent','overdue')
       ORDER BY due_date ASC LIMIT 50`
    )
    .all(userId) as Array<{
    id: number;
    invoice_number: string;
    client_name: string;
    total_cents: number;
    due_date: string;
    status: string;
  }>;

  const overdue = openInvoices.filter((inv) => inv.status === 'overdue' || (inv.due_date && inv.due_date < today));
  const outstandingCents = openInvoices.reduce((s, inv) => s + Number(inv.total_cents || 0), 0);
  const overdueCents = overdue.reduce((s, inv) => s + Number(inv.total_cents || 0), 0);

  if (createTask && overdue.length > 0) {
    ensureFollowUpTask(
      userId,
      `Follow up on ${overdue.length} overdue invoice(s)`,
      `Total overdue receivables: ${formatCentsExact(overdueCents, currency)} (${overdue
        .slice(0, 3)
        .map((i) => i.invoice_number)
        .join(', ')}).`,
      'Receivables',
      'high'
    );
  }

  const metrics: AutomationMetric[] = [
    { label: 'Open Invoices', value: String(openInvoices.length) },
    { label: 'Outstanding', value: formatCentsExact(outstandingCents, currency) },
    { label: 'Overdue Count', value: String(overdue.length) },
    { label: 'Overdue Value', value: formatCentsExact(overdueCents, currency) },
  ];

  const findings: AutomationFinding[] =
    overdue.length > 0
      ? overdue.slice(0, 5).map((inv) => ({
          title: `${inv.invoice_number} · ${inv.client_name}`,
          detail: `${formatCentsExact(inv.total_cents, currency)} overdue since ${inv.due_date}.`,
          severity: 'warning',
        }))
      : [
          {
            title: openInvoices.length > 0 ? 'All sent invoices are current' : 'No unpaid invoices open',
            detail:
              openInvoices.length > 0
                ? `${openInvoices.length} open invoice(s) totaling ${formatCentsExact(outstandingCents, currency)} are within terms.`
                : 'Receivables aging is clear.',
            severity: 'ok',
          },
        ];

  return {
    status: (overdue.length > 0 ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary:
      overdue.length > 0
        ? `Receivables alert: ${overdue.length} overdue invoice(s) totaling ${formatCentsExact(overdueCents, currency)} require follow-up.`
        : `Healthy: ${openInvoices.length} open invoice(s), zero overdue.`,
    metrics,
    findings,
  };
}

function evaluateBudgetVariance(userId: number, cfg: Record<string, unknown>, currency: string) {
  const pctThreshold = Math.max(1, Math.min(200, Number(cfg.pct_threshold ?? 85) || 85));
  const budgets = db
    .prepare('SELECT category, allocated_cents, spent_cents FROM budgets WHERE user_id = ?')
    .all(userId) as Array<{ category: string; allocated_cents: number; spent_cents: number }>;

  const evaluated = budgets.map((b) => {
    const alloc = Number(b.allocated_cents || 0);
    const spent = Number(b.spent_cents || 0);
    const pct = alloc > 0 ? (spent / alloc) * 100 : 0;
    return { ...b, pct };
  });

  const breached = evaluated.filter((b) => b.pct >= pctThreshold).sort((a, b) => b.pct - a.pct);
  const highest = evaluated.sort((a, b) => b.pct - a.pct)[0];

  const metrics: AutomationMetric[] = [
    { label: 'Budgets Checked', value: String(budgets.length) },
    { label: 'Threshold', value: `${pctThreshold}%` },
    { label: 'Categories Flagged', value: String(breached.length) },
    { label: 'Highest Usage', value: highest ? `${highest.pct.toFixed(1)}%` : '0%' },
  ];

  const findings: AutomationFinding[] =
    breached.length > 0
      ? breached.slice(0, 5).map((b) => ({
          title: `${b.category} at ${b.pct.toFixed(1)}%`,
          detail: `${formatCentsExact(b.spent_cents, currency)} spent of ${formatCentsExact(b.allocated_cents, currency)} allocated.`,
          severity: b.pct >= 100 ? 'critical' : 'warning',
        }))
      : [
          {
            title: 'All budgets within threshold',
            detail: budgets.length
              ? `No budget category has reached ${pctThreshold}% utilization.`
              : 'No budget allocations configured yet.',
            severity: 'ok',
          },
        ];

  return {
    status: (breached.length > 0 ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary:
      breached.length > 0
        ? `Warning: ${breached.length} of ${budgets.length} budget(s) reached ${pctThreshold}%+ utilization (${breached.map((b) => `${b.category} ${b.pct.toFixed(0)}%`).join(', ')}).`
        : `Healthy: all ${budgets.length} budget allocation(s) are below ${pctThreshold}% utilization.`,
    metrics,
    findings,
  };
}

function evaluateCashflowAnomalyRule(userId: number, cfg: Record<string, unknown>, currency: string) {
  const months = Math.max(3, Math.min(12, Number(cfg.months ?? 6) || 6));
  const accounts = db
    .prepare('SELECT id, name, account_type, balance_cents, status FROM accounts WHERE user_id = ?')
    .all(userId) as Array<{ id: number; name: string; account_type: string; balance_cents: number; status: string }>;
  const transactions = db
    .prepare('SELECT id, account_id, type, category, amount_cents, status, occurred_at FROM transactions WHERE user_id = ?')
    .all(userId) as Array<{
    id: number;
    account_id: number;
    type: string;
    category: string;
    amount_cents: number;
    status: string;
    occurred_at: string;
  }>;

  const report = analyzeMonthlyCashflowAnomalies({
    accounts: accounts as never[],
    transactions: transactions as never[],
    months,
    scope: 'all',
  });

  if (report.anomalies.length > 0) {
    ensureFollowUpTask(
      userId,
      `Review ${report.anomalies[0].label} cash flow anomaly`,
      report.anomalies[0].detail,
      'Analytics',
      report.anomalies[0].severity === 'elevated' ? 'high' : 'medium'
    );
  }

  const metrics: AutomationMetric[] = [
    { label: 'Window', value: `${months} months` },
    { label: 'Signals Detected', value: String(report.anomalies.length) },
    { label: 'Avg Monthly Net', value: formatCentsExact(report.baseline.avgNetCents, currency) },
    { label: 'Outflow Std Dev', value: formatCentsExact(report.baseline.stdDevOutflowCents, currency) },
  ];

  const findings: AutomationFinding[] =
    report.anomalies.length > 0
      ? report.anomalies.slice(0, 4).map((a) => ({
          title: `${a.title} (${a.variancePct > 0 ? '+' : ''}${a.variancePct}%)`,
          detail: a.detail,
          severity: a.severity === 'elevated' ? 'critical' : 'warning',
        }))
      : [
          {
            title: 'Cash flow trajectory within baseline',
            detail: `No statistically significant monthly spikes across ${months} trailing months.`,
            severity: 'ok',
          },
        ];

  return {
    status: (report.anomalies.length > 0 ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary:
      report.anomalies.length > 0
        ? `Detected ${report.anomalies.length} monthly cash flow variance signal(s) (top: ${report.anomalies[0].title}).`
        : `Healthy: no cash flow anomalies detected across ${months} trailing months.`,
    metrics,
    findings,
  };
}

function evaluateTreasuryLiquidity(userId: number, cfg: Record<string, unknown>, currency: string) {
  const minRunway = Math.max(1, Math.min(36, Number(cfg.min_runway_months ?? 6) || 6));
  const accounts = db
    .prepare('SELECT balance_cents, status FROM accounts WHERE user_id = ?')
    .all(userId) as Array<{ balance_cents: number; status: string }>;
  const cashReserveCents = accounts.reduce((s, a) => s + Number(a.balance_cents || 0), 0);

  const txRows = db
    .prepare(
      `SELECT type, amount_cents FROM transactions
       WHERE user_id = ? AND status != 'failed' AND datetime(occurred_at) >= datetime('now', '-30 days')`
    )
    .all(userId) as Array<{ type: string; amount_cents: number }>;

  let inflow = 0;
  let outflow = 0;
  for (const t of txRows) {
    if (t.type === 'income' || t.type === 'deposit') inflow += Number(t.amount_cents || 0);
    if (t.type === 'expense' || t.type === 'withdrawal') outflow += Number(t.amount_cents || 0);
  }
  const monthlyBurn = outflow - inflow;
  const runwayMonths = monthlyBurn > 0 ? cashReserveCents / monthlyBurn : null;
  const isShortfall = runwayMonths !== null && runwayMonths < minRunway;

  const metrics: AutomationMetric[] = [
    { label: 'Cash Reserve', value: formatCentsExact(cashReserveCents, currency) },
    { label: '30D Net Flow', value: formatCentsExact(inflow - outflow, currency) },
    { label: 'Est. Runway', value: runwayMonths === null ? 'Positive' : `${runwayMonths.toFixed(1)} mo` },
    { label: 'Min Target', value: `${minRunway} mo` },
  ];

  const findings: AutomationFinding[] = [
    {
      title: isShortfall ? 'Liquidity buffer below target runway' : 'Treasury liquidity reserve healthy',
      detail:
        runwayMonths === null
          ? `30-day cash flow is net positive (${formatCentsExact(inflow - outflow, currency)}).`
          : `Reserve covers ${runwayMonths.toFixed(1)} months at current net burn rate.`,
      severity: isShortfall ? 'warning' : 'ok',
    },
  ];

  return {
    status: (isShortfall ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary: isShortfall
      ? `Liquidity alert: estimated runway ${runwayMonths!.toFixed(1)} months is below ${minRunway}-month target.`
      : `Healthy: ${formatCentsExact(cashReserveCents, currency)} cash reserve (${runwayMonths === null ? 'net positive cash flow' : `${runwayMonths.toFixed(1)} mo runway`}).`,
    metrics,
    findings,
  };
}

function evaluatePortfolioDrift(userId: number, cfg: Record<string, unknown>, currency: string) {
  const maxDriftPct = Math.max(0.5, Math.min(50, Number(cfg.max_drift_pct ?? 4.5) || 4.5));
  const targetEquityPct = Math.max(0, Math.min(100, Number(cfg.target_equity_pct ?? 65) || 65));

  const holdings = db
    .prepare('SELECT symbol, category, quantity, current_price_cents FROM investments WHERE user_id = ?')
    .all(userId) as Array<{
    symbol: string;
    category: string;
    quantity: number;
    current_price_cents: number;
  }>;

  let totalValueCents = 0;
  let equityValueCents = 0;

  for (const h of holdings) {
    const val = Math.round(Number(h.quantity || 0) * Number(h.current_price_cents || 0));
    totalValueCents += val;
    if (h.category === 'equities' || h.category === 'etfs' || h.category === 'mutual_funds') {
      equityValueCents += val;
    }
  }

  const actualEquityPct = totalValueCents > 0 ? (equityValueCents / totalValueCents) * 100 : 0;
  const driftPct = totalValueCents > 0 ? Math.abs(actualEquityPct - targetEquityPct) : 0;
  const isDrifted = totalValueCents > 0 && driftPct > maxDriftPct;

  const metrics: AutomationMetric[] = [
    { label: 'Portfolio Value', value: formatCentsExact(totalValueCents, currency) },
    { label: 'Equity Weight', value: totalValueCents > 0 ? `${actualEquityPct.toFixed(1)}%` : '—' },
    { label: 'Target / Max Drift', value: `${targetEquityPct}% (±${maxDriftPct}%)` },
    { label: 'Current Drift', value: totalValueCents > 0 ? `${driftPct.toFixed(1)} pp` : '—' },
  ];

  const findings: AutomationFinding[] =
    totalValueCents === 0
      ? [
          {
            title: 'No holdings tracked yet',
            detail: 'Add investment holdings to calculate live allocation drift.',
            severity: 'info',
          },
        ]
      : isDrifted
        ? [
            {
              title: `Allocation drift exceeds ±${maxDriftPct}% mandate`,
              detail: `Growth/equity exposure is ${actualEquityPct.toFixed(1)}% vs ${targetEquityPct}% target (no trades are placed automatically).`,
              severity: 'warning',
            },
          ]
        : [
            {
              title: 'Portfolio within target mandate',
              detail: `Growth/equity weight is ${actualEquityPct.toFixed(1)}% (within ±${maxDriftPct}% of ${targetEquityPct}% target).`,
              severity: 'ok',
            },
          ];

  return {
    status: (isDrifted ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary:
      totalValueCents === 0
        ? 'No portfolio positions found to evaluate drift.'
        : isDrifted
          ? `Drift alert: equity weight is ${actualEquityPct.toFixed(1)}% vs ${targetEquityPct}% target (${driftPct.toFixed(1)} pp drift > ±${maxDriftPct}%).`
          : `Healthy: portfolio equity weight ${actualEquityPct.toFixed(1)}% is within ±${maxDriftPct}% of ${targetEquityPct}% target.`,
    metrics,
    findings,
  };
}

function evaluateGmailSyncWatch(userId: number) {
  const totalDocs = (
    db.prepare('SELECT COUNT(*) AS cnt FROM gmail_synced_documents WHERE user_id = ?').get(userId) as { cnt: number }
  ).cnt;
  const unpostedDocs = (
    db
      .prepare('SELECT COUNT(*) AS cnt FROM gmail_synced_documents WHERE user_id = ? AND imported_tx_id IS NULL')
      .get(userId) as { cnt: number }
  ).cnt;
  const activeRules = (
    db
      .prepare('SELECT COUNT(*) AS cnt FROM gmail_auto_post_rules WHERE user_id = ? AND is_active = 1')
      .get(userId) as { cnt: number }
  ).cnt;

  const metrics: AutomationMetric[] = [
    { label: 'Synced Documents', value: String(totalDocs) },
    { label: 'Pending Review', value: String(unpostedDocs) },
    { label: 'Auto-Post Rules', value: String(activeRules) },
    { label: 'Sync Mode', value: 'OAuth Gated' },
  ];

  const findings: AutomationFinding[] = [
    {
      title: unpostedDocs > 0 ? `${unpostedDocs} synced document(s) awaiting review` : 'Document review queue clear',
      detail:
        totalDocs > 0
          ? `${activeRules} active auto-post rule(s) govern safe ledger posting.`
          : 'Connect Gmail OAuth in Mail Workspace to enable live inbox invoice sync.',
      severity: unpostedDocs > 0 ? 'warning' : 'info',
    },
  ];

  return {
    status: (unpostedDocs > 0 ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary:
      unpostedDocs > 0
        ? `Gmail review watch: ${unpostedDocs} synced financial document(s) pending posting/review.`
        : `Clear: ${totalDocs} synced document(s), ${activeRules} active auto-post rule(s).`,
    metrics,
    findings,
  };
}

function evaluateSecurityMonitoring(userId: number, cfg: Record<string, unknown>) {
  const lookbackHours = Math.max(1, Math.min(168, Number(cfg.lookback_hours ?? 24) || 24));
  const maxFailed = Math.max(1, Math.min(50, Number(cfg.max_failed_events ?? 3) || 3));

  const recentEvents = db
    .prepare(
      `SELECT event_type, detail, created_at FROM security_events
       WHERE user_id = ? AND datetime(created_at) >= datetime('now', ?)
       ORDER BY id DESC LIMIT 40`
    )
    .all(userId, `-${lookbackHours} hours`) as Array<{ event_type: string; detail: string; created_at: string }>;

  const riskEvents = recentEvents.filter((e) =>
    /fail|invalid|lock|blocked|denied|suspicious|abuse|reset/i.test(`${e.event_type} ${e.detail}`)
  );
  const triggered = riskEvents.length >= maxFailed;

  const metrics: AutomationMetric[] = [
    { label: 'Lookback', value: `${lookbackHours}h` },
    { label: 'Events Logged', value: String(recentEvents.length) },
    { label: 'Risk Signals', value: String(riskEvents.length) },
    { label: 'Alert Threshold', value: String(maxFailed) },
  ];

  const findings: AutomationFinding[] = triggered
    ? riskEvents.slice(0, 4).map((e) => ({
        title: e.event_type,
        detail: `${e.detail || 'Security event recorded'} (${String(e.created_at).slice(0, 19)}).`,
        severity: 'warning',
      }))
    : [
        {
          title: 'Account security posture normal',
          detail: `${riskEvents.length} risk signal(s) in the last ${lookbackHours}h (threshold: ${maxFailed}). No automatic lockouts performed.`,
          severity: 'ok',
        },
      ];

  return {
    status: (triggered ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary: triggered
      ? `Security alert: ${riskEvents.length} risk signal(s) recorded in the last ${lookbackHours}h.`
      : `Healthy: ${recentEvents.length} security event(s) checked (${riskEvents.length} risk signal(s)).`,
    metrics,
    findings,
  };
}

function evaluateSystemHealthBackups(userId: number, cfg: Record<string, unknown>) {
  const maxAgeHours = Math.max(1, Math.min(720, Number(cfg.max_backup_age_hours ?? 36) || 36));
  const backups = listDatabaseBackups();
  const latest = backups[0] || null;
  const ageHours = latest ? (Date.now() - Date.parse(latest.created_at)) / 3_600_000 : null;
  const deadLetters = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM automation_jobs WHERE user_id = ? AND status = 'dead_letter'`)
      .get(userId) as { cnt: number }
  ).cnt;
  const staleBackup = latest === null || (ageHours !== null && ageHours > maxAgeHours);
  const triggered = staleBackup || deadLetters > 0;

  const metrics: AutomationMetric[] = [
    { label: 'Backups Stored', value: String(backups.length) },
    { label: 'Latest Age', value: ageHours === null ? 'None' : `${ageHours.toFixed(1)}h` },
    { label: 'Dead-Letter Jobs', value: String(deadLetters) },
    { label: 'Max Backup Age', value: `${maxAgeHours}h` },
  ];

  const findings: AutomationFinding[] = [];
  if (staleBackup) {
    findings.push({
      title: latest ? 'Latest database backup exceeds age threshold' : 'No backups found yet',
      detail: latest
        ? `Most recent backup is ${ageHours!.toFixed(1)}h old (limit ${maxAgeHours}h).`
        : 'Trigger or wait for the scheduled backup worker.',
      severity: 'warning',
    });
  } else {
    findings.push({
      title: 'Database backup schedule healthy',
      detail: `Latest verified backup (${latest.filename}) is ${ageHours!.toFixed(1)}h old.`,
      severity: 'ok',
    });
  }
  if (deadLetters > 0) {
    findings.push({
      title: `${deadLetters} dead-letter job(s) require review`,
      detail: 'Inspect the Job Queue tab to retry or cancel failed automation jobs.',
      severity: 'warning',
    });
  }

  return {
    status: (triggered ? 'triggered' : 'healthy') as AutomationRunStatus,
    summary: triggered
      ? `Attention needed: ${staleBackup ? 'backup age warning' : ''}${staleBackup && deadLetters > 0 ? ' · ' : ''}${deadLetters > 0 ? `${deadLetters} dead-letter job(s)` : ''}.`
      : `Healthy: ${backups.length} backup(s) available, zero dead-letter jobs.`,
    metrics,
    findings,
  };
}

// ---------- RUN RECORD HYDRATION ----------

function hydrateRunRow(row: {
  id: number;
  automation_id: number;
  automation_name: string;
  automation_category: string;
  status: AutomationRunStatus;
  summary: string;
  metrics_json: string;
  findings_json: string;
  duration_ms: number;
  executed_by: AutomationExecutedBy;
  executed_at: string;
  idempotency_key?: string;
  trigger_source?: string;
  event_name?: string;
  error_message?: string;
  attempt_number?: number;
  job_id?: number | null;
}): AutomationRunRecord {
  let metrics: AutomationMetric[] = [];
  let findings: AutomationFinding[] = [];
  try {
    metrics = JSON.parse(row.metrics_json || '[]') as AutomationMetric[];
  } catch {
    metrics = [];
  }
  try {
    findings = JSON.parse(row.findings_json || '[]') as AutomationFinding[];
  } catch {
    findings = [];
  }
  return {
    id: row.id,
    automation_id: row.automation_id,
    automation_name: row.automation_name,
    automation_category: row.automation_category,
    status: row.status,
    summary: row.summary,
    metrics,
    findings,
    duration_ms: row.duration_ms,
    executed_by: row.executed_by,
    executed_at: row.executed_at,
    idempotency_key: row.idempotency_key,
    trigger_source: row.trigger_source,
    event_name: row.event_name,
    error_message: row.error_message,
    attempt_number: row.attempt_number,
    job_id: row.job_id ?? null,
  };
}

export function listAutomationRuns(
  userId: number,
  options?: { automationId?: number; limit?: number }
): AutomationRunRecord[] {
  const safeLimit = Math.max(1, Math.min(100, options?.limit ?? 25));
  const sql = options?.automationId
    ? `SELECT r.id, r.automation_id, a.name AS automation_name, a.category AS automation_category,
              r.status, r.summary, r.metrics_json, r.findings_json, r.duration_ms, r.executed_by, r.executed_at,
              r.idempotency_key, r.trigger_source, r.event_name, r.error_message, r.attempt_number, r.job_id
       FROM automation_runs r
       JOIN automations a ON a.id = r.automation_id
       WHERE r.user_id = ? AND r.automation_id = ?
       ORDER BY r.id DESC
       LIMIT ?`
    : `SELECT r.id, r.automation_id, a.name AS automation_name, a.category AS automation_category,
              r.status, r.summary, r.metrics_json, r.findings_json, r.duration_ms, r.executed_by, r.executed_at,
              r.idempotency_key, r.trigger_source, r.event_name, r.error_message, r.attempt_number, r.job_id
       FROM automation_runs r
       JOIN automations a ON a.id = r.automation_id
       WHERE r.user_id = ?
       ORDER BY r.id DESC
       LIMIT ?`;

  const rows = options?.automationId
    ? db.prepare(sql).all(userId, options.automationId, safeLimit)
    : db.prepare(sql).all(userId, safeLimit);

  return (rows as Array<Parameters<typeof hydrateRunRow>[0]>).map(hydrateRunRow);
}

export function getLatestRunByAutomation(userId: number): Map<number, AutomationRunRecord> {
  const runs = listAutomationRuns(userId, { limit: 150 });
  const map = new Map<number, AutomationRunRecord>();
  for (const run of runs) {
    if (!map.has(run.automation_id)) {
      map.set(run.automation_id, run);
    }
  }
  return map;
}

// ---------- SETTINGS ----------

export function getOrCreateAutomationSettings(userId: number): AutomationSettingsRow {
  let row = db
    .prepare('SELECT * FROM automation_settings WHERE user_id = ?')
    .get(userId) as unknown as AutomationSettingsRow | undefined;
  if (!row) {
    db.prepare('INSERT OR IGNORE INTO automation_settings (user_id) VALUES (?)').run(userId);
    row = db
      .prepare('SELECT * FROM automation_settings WHERE user_id = ?')
      .get(userId) as unknown as AutomationSettingsRow;
  }
  return row;
}

export function updateAutomationSettings(
  userId: number,
  patch: Partial<{
    emergency_paused: boolean;
    default_autonomy_level: 1 | 2 | 3;
    timezone: string;
    quiet_hours_start: string;
    quiet_hours_end: string;
    daily_digest_enabled: boolean;
    weekly_digest_enabled: boolean;
    auto_recover_on_start: boolean;
  }>
): AutomationSettingsRow {
  const cur = getOrCreateAutomationSettings(userId);
  db.prepare(
    `UPDATE automation_settings
     SET emergency_paused = ?,
         default_autonomy_level = ?,
         timezone = ?,
         quiet_hours_start = ?,
         quiet_hours_end = ?,
         daily_digest_enabled = ?,
         weekly_digest_enabled = ?,
         auto_recover_on_start = ?,
         updated_at = datetime('now')
     WHERE user_id = ?`
  ).run(
    patch.emergency_paused === undefined ? cur.emergency_paused : patch.emergency_paused ? 1 : 0,
    patch.default_autonomy_level ?? cur.default_autonomy_level,
    (patch.timezone ?? cur.timezone).slice(0, 64),
    (patch.quiet_hours_start ?? cur.quiet_hours_start).slice(0, 5),
    (patch.quiet_hours_end ?? cur.quiet_hours_end).slice(0, 5),
    patch.daily_digest_enabled === undefined ? cur.daily_digest_enabled : patch.daily_digest_enabled ? 1 : 0,
    patch.weekly_digest_enabled === undefined ? cur.weekly_digest_enabled : patch.weekly_digest_enabled ? 1 : 0,
    patch.auto_recover_on_start === undefined ? cur.auto_recover_on_start : patch.auto_recover_on_start ? 1 : 0,
    userId
  );
  return getOrCreateAutomationSettings(userId);
}

// ---------- EXECUTION WITH IDEMPOTENCY & PERSISTENT NEXT_RUN_AT ----------

export function executeAutomationRule(
  rule: AutomationRuleRow,
  executedBy: AutomationExecutedBy = 'manual',
  options?: {
    idempotencyKey?: string;
    eventName?: string;
    attemptNumber?: number;
    jobId?: number | null;
  }
): { automation: AutomationRuleRow; run: AutomationRunRecord; deduplicated?: boolean } {
  const idempotencyKey = options?.idempotencyKey || '';
  if (idempotencyKey) {
    const dup = db
      .prepare(
        `SELECT r.id, r.automation_id, a.name AS automation_name, a.category AS automation_category,
                r.status, r.summary, r.metrics_json, r.findings_json, r.duration_ms, r.executed_by, r.executed_at,
                r.idempotency_key, r.trigger_source, r.event_name, r.error_message, r.attempt_number, r.job_id
         FROM automation_runs r
         JOIN automations a ON a.id = r.automation_id
         WHERE r.user_id = ? AND r.idempotency_key = ?
         LIMIT 1`
      )
      .get(rule.user_id, idempotencyKey) as Parameters<typeof hydrateRunRow>[0] | undefined;
    if (dup) {
      return { automation: rule, run: hydrateRunRow(dup), deduplicated: true };
    }
  }

  const startedAt = Date.now();
  const cfg = safeParseConfig(rule.config_json);
  const currency = getLedgerCurrency();

  let outcome: {
    status: AutomationRunStatus;
    summary: string;
    metrics: AutomationMetric[];
    findings: AutomationFinding[];
  };
  let errorMessage = '';

  try {
    switch (rule.category) {
      case 'Financial Reports':
        outcome = evaluateFinancialReport(rule.user_id, currency);
        break;
      case 'Balance Alerts':
        outcome = evaluateBalanceAlert(rule.user_id, cfg, currency);
        break;
      case 'Transaction Alerts':
        outcome = evaluateTransactionAlert(rule.user_id, cfg, currency);
        break;
      case 'Payment Reminders':
        outcome = evaluatePaymentReminder(rule.user_id, cfg, currency);
        break;
      case 'Invoice & Receivables':
        outcome = evaluateInvoiceReceivables(rule.user_id, cfg, currency);
        break;
      case 'Budget Notifications':
        outcome = evaluateBudgetVariance(rule.user_id, cfg, currency);
        break;
      case 'Cash Flow & Anomalies':
        outcome = evaluateCashflowAnomalyRule(rule.user_id, cfg, currency);
        break;
      case 'Treasury & Liquidity':
        outcome = evaluateTreasuryLiquidity(rule.user_id, cfg, currency);
        break;
      case 'Investment Alerts':
        outcome = evaluatePortfolioDrift(rule.user_id, cfg, currency);
        break;
      case 'Gmail Sync Watch':
        outcome = evaluateGmailSyncWatch(rule.user_id);
        break;
      case 'Security Monitoring':
        outcome = evaluateSecurityMonitoring(rule.user_id, cfg);
        break;
      case 'System Health & Backups':
        outcome = evaluateSystemHealthBackups(rule.user_id, cfg);
        break;
      default:
        outcome = evaluateBalanceAlert(rule.user_id, cfg, currency);
        break;
    }
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Rule evaluation failed.';
    outcome = {
      status: 'failed',
      summary: `Rule evaluation failed: ${errorMessage}`,
      metrics: [],
      findings: [],
    };
  }

  const nowIso = new Date().toISOString();
  const nextRunIso = computeNextRunIso(rule.frequency, Date.now());
  const durationMs = Math.max(1, Date.now() - startedAt);
  const nextFailures = outcome.status === 'failed' ? Number(rule.consecutive_failures || 0) + 1 : 0;

  db.prepare(
    `UPDATE automations
     SET last_executed_at = ?,
         next_run_at = ?,
         execution_mode = 'live_rule_engine',
         consecutive_failures = ?,
         last_error = ?,
         locked_until = NULL,
         updated_at = ?
     WHERE id = ?`
  ).run(nowIso, nextRunIso, nextFailures, errorMessage, nowIso, rule.id);

  // Map extended executedBy into automation_runs constraint ('manual','batch_test','scheduled') safely
  const safeExecutedBy =
    executedBy === 'manual' || executedBy === 'batch_test' || executedBy === 'scheduled'
      ? executedBy
      : 'scheduled';

  const ins = db
    .prepare(
      `INSERT INTO automation_runs
       (automation_id, user_id, status, summary, metrics_json, findings_json, duration_ms, executed_by, executed_at,
        idempotency_key, trigger_source, event_name, error_message, attempt_number, job_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      rule.id,
      rule.user_id,
      outcome.status,
      outcome.summary,
      JSON.stringify(outcome.metrics),
      JSON.stringify(outcome.findings),
      durationMs,
      safeExecutedBy,
      nowIso,
      idempotencyKey,
      executedBy,
      options?.eventName || '',
      errorMessage,
      options?.attemptNumber ?? 1,
      options?.jobId ?? null
    );

  const updatedRule = db
    .prepare('SELECT * FROM automations WHERE id = ?')
    .get(rule.id) as unknown as AutomationRuleRow;

  const run: AutomationRunRecord = {
    id: Number(ins.lastInsertRowid),
    automation_id: rule.id,
    automation_name: updatedRule.name,
    automation_category: updatedRule.category,
    status: outcome.status,
    summary: outcome.summary,
    metrics: outcome.metrics,
    findings: outcome.findings,
    duration_ms: durationMs,
    executed_by: executedBy,
    executed_at: nowIso,
    idempotency_key: idempotencyKey,
    trigger_source: executedBy,
    event_name: options?.eventName || '',
    error_message: errorMessage,
    attempt_number: options?.attemptNumber ?? 1,
    job_id: options?.jobId ?? null,
  };

  return { automation: updatedRule, run };
}

// ---------- PERSISTENT SQLITE JOB QUEUE & RECOVERY ----------

export function enqueueAutomationJob(params: {
  userId: number;
  automationId: number;
  idempotencyKey: string;
  triggerSource: 'scheduled' | 'event' | 'manual' | 'recovery' | 'retry';
  eventName?: string;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
  timeoutMs?: number;
}): { accepted: boolean; job: AutomationJobRow | null } {
  const nowIso = new Date().toISOString();
  const payloadJson = JSON.stringify(params.payload ?? {});
  const maxAttempts = Math.max(1, Math.min(6, params.maxAttempts ?? 3));
  const timeoutMs = Math.max(1000, Math.min(60000, params.timeoutMs ?? 15000));

  try {
    const info = db
      .prepare(
        `INSERT INTO automation_jobs
         (user_id, automation_id, job_type, idempotency_key, status, trigger_source, event_name,
          payload_json, attempts, max_attempts, timeout_ms, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, 'rule_execution', ?, 'pending', ?, ?, ?, 0, ?, ?, ?, ?, ?)`
      )
      .run(
        params.userId,
        params.automationId,
        params.idempotencyKey,
        params.triggerSource,
        params.eventName || '',
        payloadJson,
        maxAttempts,
        timeoutMs,
        nowIso,
        nowIso,
        nowIso
      );
    const job = db
      .prepare(
        `SELECT j.*, a.name AS automation_name
         FROM automation_jobs j
         LEFT JOIN automations a ON a.id = j.automation_id
         WHERE j.id = ?`
      )
      .get(Number(info.lastInsertRowid)) as unknown as AutomationJobRow;
    return { accepted: true, job };
  } catch (err) {
    // UNIQUE idempotency_key violation -> safely deduplicated
    if (err instanceof Error && /UNIQUE constraint/i.test(err.message)) {
      const existing = db
        .prepare('SELECT * FROM automation_jobs WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as unknown as AutomationJobRow | undefined;
      return { accepted: false, job: existing ?? null };
    }
    throw err;
  }
}

export function processDueAutomationJobs(limit = 15): AutomationRunRecord[] {
  const nowIso = new Date().toISOString();
  const lockUntilIso = new Date(Date.now() + 60_000).toISOString();
  const dueJobs = db
    .prepare(
      `SELECT * FROM automation_jobs
       WHERE status IN ('pending','retrying')
         AND next_attempt_at <= ?
         AND (locked_until IS NULL OR locked_until < ?)
       ORDER BY next_attempt_at ASC, id ASC
       LIMIT ?`
    )
    .all(nowIso, nowIso, Math.max(1, Math.min(50, limit))) as unknown as AutomationJobRow[];

  const executedRuns: AutomationRunRecord[] = [];

  for (const job of dueJobs) {
    // Atomic claim check
    const claim = db
      .prepare(
        `UPDATE automation_jobs
         SET status = 'running', locked_until = ?, attempts = attempts + 1, updated_at = ?
         WHERE id = ? AND status IN ('pending','retrying')`
      )
      .run(lockUntilIso, nowIso, job.id);
    if (claim.changes === 0) continue;

    const currentAttempt = Number(job.attempts) + 1;
    try {
      if (!job.automation_id) {
        db.prepare(
          `UPDATE automation_jobs SET status = 'cancelled', locked_until = NULL, last_error = 'Missing rule reference', updated_at = ? WHERE id = ?`
        ).run(new Date().toISOString(), job.id);
        continue;
      }

      const rule = db
        .prepare('SELECT * FROM automations WHERE id = ? AND user_id = ?')
        .get(job.automation_id, job.user_id) as unknown as AutomationRuleRow | undefined;

      if (!rule) {
        db.prepare(
          `UPDATE automation_jobs SET status = 'cancelled', locked_until = NULL, last_error = 'Rule deleted', updated_at = ? WHERE id = ?`
        ).run(new Date().toISOString(), job.id);
        continue;
      }

      const settings = getOrCreateAutomationSettings(job.user_id);
      const isEssential =
        rule.category === 'Security Monitoring' || rule.category === 'System Health & Backups';
      if (settings.emergency_paused === 1 && !isEssential && job.trigger_source !== 'manual') {
        db.prepare(
          `UPDATE automation_jobs
           SET status = 'cancelled', locked_until = NULL, last_error = 'Paused by emergency stop', updated_at = ?
           WHERE id = ?`
        ).run(new Date().toISOString(), job.id);
        continue;
      }

      const { run } = executeAutomationRule(
        rule,
        job.trigger_source === 'event'
          ? 'event'
          : job.trigger_source === 'recovery'
            ? 'recovery'
            : job.trigger_source === 'retry'
              ? 'retry'
              : 'scheduled',
        {
          idempotencyKey: job.idempotency_key,
          eventName: job.event_name,
          attemptNumber: currentAttempt,
          jobId: job.id,
        }
      );

      if (run.status === 'failed') {
        throw new Error(run.error_message || run.summary);
      }

      db.prepare(
        `UPDATE automation_jobs
         SET status = 'completed', locked_until = NULL, result_summary = ?, last_error = '', updated_at = ?
         WHERE id = ?`
      ).run(run.summary.slice(0, 400), new Date().toISOString(), job.id);
      executedRuns.push(run);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Job execution error';
      if (currentAttempt < job.max_attempts) {
        const delayMs = computeBackoffDelayMs(currentAttempt);
        const nextIso = new Date(Date.now() + delayMs).toISOString();
        db.prepare(
          `UPDATE automation_jobs
           SET status = 'retrying', locked_until = NULL, next_attempt_at = ?, last_error = ?, updated_at = ?
           WHERE id = ?`
        ).run(nextIso, msg.slice(0, 400), new Date().toISOString(), job.id);
      } else {
        db.prepare(
          `UPDATE automation_jobs
           SET status = 'dead_letter', locked_until = NULL, last_error = ?, updated_at = ?
           WHERE id = ?`
        ).run(msg.slice(0, 400), new Date().toISOString(), job.id);
      }
    }
  }

  return executedRuns;
}

export function recoverInterruptedAndOverdueJobs(userId?: number): {
  recovered_running: number;
  enqueued_overdue: number;
  executed_runs: number;
  runs: AutomationRunRecord[];
} {
  const nowIso = new Date().toISOString();
  // Release any jobs stuck in 'running' past lock window (e.g. abrupt server restart)
  const stuckRes = userId
    ? db
        .prepare(
          `UPDATE automation_jobs
           SET status = 'retrying', locked_until = NULL, next_attempt_at = ?, updated_at = ?
           WHERE user_id = ? AND status = 'running' AND (locked_until IS NULL OR locked_until < ?)`
        )
        .run(nowIso, nowIso, userId, nowIso)
    : db
        .prepare(
          `UPDATE automation_jobs
           SET status = 'retrying', locked_until = NULL, next_attempt_at = ?, updated_at = ?
           WHERE status = 'running' AND (locked_until IS NULL OR locked_until < ?)`
        )
        .run(nowIso, nowIso, nowIso);

  const activeRules = (
    userId
      ? db.prepare('SELECT * FROM automations WHERE user_id = ? AND is_active = 1 ORDER BY id ASC').all(userId)
      : db.prepare('SELECT * FROM automations WHERE is_active = 1 ORDER BY id ASC').all()
  ) as unknown as AutomationRuleRow[];

  const nowMs = Date.now();
  let enqueued = 0;

  for (const rule of activeRules) {
    const settings = getOrCreateAutomationSettings(rule.user_id);
    const isEssential =
      rule.category === 'Security Monitoring' || rule.category === 'System Health & Backups';
    if (settings.emergency_paused === 1 && !isEssential) continue;
    if (rule.trigger_type === 'event') continue;

    const nextMs = rule.next_run_at ? Date.parse(rule.next_run_at) : NaN;
    const isOverdue = !Number.isFinite(nextMs) ? !rule.last_executed_at : nextMs <= nowMs;
    if (!isOverdue) {
      if (!rule.next_run_at) {
        db.prepare('UPDATE automations SET next_run_at = ? WHERE id = ?').run(
          computeNextRunIso(rule.frequency, nowMs),
          rule.id
        );
      }
      continue;
    }

    const hourBucket = new Date(nowMs).toISOString().slice(0, 13);
    const key = buildAutomationIdempotencyKey(rule.id, 'recovery', hourBucket);
    const res = enqueueAutomationJob({
      userId: rule.user_id,
      automationId: rule.id,
      idempotencyKey: key,
      triggerSource: 'recovery',
      maxAttempts: rule.max_retries ?? 3,
      timeoutMs: rule.timeout_ms ?? 15000,
    });
    if (res.accepted) enqueued += 1;
  }

  const runs = processDueAutomationJobs(20);
  return {
    recovered_running: Number(stuckRes.changes),
    enqueued_overdue: enqueued,
    executed_runs: runs.length,
    runs,
  };
}

export function listAutomationJobs(userId: number, limit = 30): AutomationJobRow[] {
  return db
    .prepare(
      `SELECT j.*, a.name AS automation_name
       FROM automation_jobs j
       LEFT JOIN automations a ON a.id = j.automation_id
       WHERE j.user_id = ?
       ORDER BY j.id DESC
       LIMIT ?`
    )
    .all(userId, Math.max(1, Math.min(100, limit))) as unknown as AutomationJobRow[];
}

export function retryAutomationJob(userId: number, jobId: number): AutomationJobRow | null {
  const job = db
    .prepare('SELECT * FROM automation_jobs WHERE id = ? AND user_id = ?')
    .get(jobId, userId) as unknown as AutomationJobRow | undefined;
  if (!job) return null;
  if (job.status !== 'dead_letter' && job.status !== 'cancelled' && job.status !== 'retrying') {
    return job;
  }
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE automation_jobs
     SET status = 'pending', attempts = 0, locked_until = NULL, next_attempt_at = ?, last_error = '', updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(nowIso, nowIso, jobId, userId);
  processDueAutomationJobs(5);
  return db
    .prepare(
      `SELECT j.*, a.name AS automation_name
       FROM automation_jobs j
       LEFT JOIN automations a ON a.id = j.automation_id
       WHERE j.id = ? AND j.user_id = ?`
    )
    .get(jobId, userId) as unknown as AutomationJobRow;
}

export function cancelAutomationJob(userId: number, jobId: number): AutomationJobRow | null {
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      `UPDATE automation_jobs
       SET status = 'cancelled', locked_until = NULL, updated_at = ?
       WHERE id = ? AND user_id = ? AND status IN ('pending','retrying')`
    )
    .run(nowIso, jobId, userId);
  if (res.changes === 0) return null;
  return db
    .prepare(
      `SELECT j.*, a.name AS automation_name
       FROM automation_jobs j
       LEFT JOIN automations a ON a.id = j.automation_id
       WHERE j.id = ? AND j.user_id = ?`
    )
    .get(jobId, userId) as unknown as AutomationJobRow;
}

// ---------- EVENT DISPATCHER ----------

export function emitAutomationEvent(params: {
  userId: number;
  eventName: string;
  payload?: Record<string, unknown>;
  idempotencyKey?: string;
}): { event: AutomationEventRow | null; matched_rules: number; enqueued_jobs: number; runs: AutomationRunRecord[] } {
  const eventKey =
    params.idempotencyKey ||
    `evt:${params.userId}:${params.eventName}:${new Date().toISOString().slice(0, 16)}:${hashPayload(params.payload ?? {}).slice(0, 10)}`;

  const existing = db
    .prepare('SELECT * FROM automation_events WHERE idempotency_key = ?')
    .get(eventKey) as unknown as AutomationEventRow | undefined;
  if (existing) {
    return { event: existing, matched_rules: existing.matched_rules, enqueued_jobs: 0, runs: [] };
  }

  const settings = getOrCreateAutomationSettings(params.userId);
  const rules = db
    .prepare(
      `SELECT * FROM automations
       WHERE user_id = ? AND is_active = 1 AND event_name = ?
       ORDER BY id ASC`
    )
    .all(params.userId, params.eventName) as unknown as AutomationRuleRow[];

  let enqueued = 0;
  for (const rule of rules) {
    const isEssential = rule.category === 'Security Monitoring' || rule.category === 'System Health & Backups';
    if (settings.emergency_paused === 1 && !isEssential) continue;
    const jobKey = buildAutomationIdempotencyKey(rule.id, `event_${params.eventName}`, eventKey.slice(-16));
    const res = enqueueAutomationJob({
      userId: params.userId,
      automationId: rule.id,
      idempotencyKey: jobKey,
      triggerSource: 'event',
      eventName: params.eventName,
      payload: params.payload,
      maxAttempts: rule.max_retries ?? 3,
      timeoutMs: rule.timeout_ms ?? 15000,
    });
    if (res.accepted) enqueued += 1;
  }

  const info = db
    .prepare(
      `INSERT INTO automation_events (user_id, event_name, idempotency_key, payload_json, matched_rules, enqueued_jobs)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.userId,
      params.eventName,
      eventKey,
      JSON.stringify(params.payload ?? {}),
      rules.length,
      enqueued
    );

  const runs = enqueued > 0 ? processDueAutomationJobs(10) : [];
  const eventRow = db
    .prepare('SELECT * FROM automation_events WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as AutomationEventRow;

  return { event: eventRow, matched_rules: rules.length, enqueued_jobs: enqueued, runs };
}

export function listAutomationEvents(userId: number, limit = 25): AutomationEventRow[] {
  return db
    .prepare('SELECT * FROM automation_events WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, Math.max(1, Math.min(100, limit))) as unknown as AutomationEventRow[];
}

// ---------- APPROVAL FRAMEWORK (BOUND TO EXACT PAYLOAD HASH) ----------

export function createAutomationApproval(params: {
  userId: number;
  automationId?: number | null;
  title: string;
  actionType: string;
  category: string;
  autonomyLevel: 2 | 3;
  summary: string;
  payload: Record<string, unknown>;
  expiresInHours?: number;
}): AutomationApprovalRow {
  const payloadHash = hashPayload(params.payload);
  const approvalKey = `apr:${params.userId}:${params.actionType}:${payloadHash.slice(0, 14)}`;
  const existing = db
    .prepare('SELECT * FROM automation_approvals WHERE approval_key = ?')
    .get(approvalKey) as unknown as AutomationApprovalRow | undefined;
  if (existing) return existing;

  const expiresAt = new Date(Date.now() + (params.expiresInHours ?? 48) * 3_600_000).toISOString();
  const info = db
    .prepare(
      `INSERT INTO automation_approvals
       (user_id, automation_id, approval_key, title, action_type, category, autonomy_level, summary,
        payload_json, payload_hash, status, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    )
    .run(
      params.userId,
      params.automationId ?? null,
      approvalKey,
      params.title.slice(0, 140),
      params.actionType.slice(0, 60),
      params.category.slice(0, 60),
      params.autonomyLevel,
      params.summary.slice(0, 400),
      JSON.stringify(params.payload),
      payloadHash,
      expiresAt
    );
  return db
    .prepare('SELECT * FROM automation_approvals WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as AutomationApprovalRow;
}

export function listAutomationApprovals(userId: number, limit = 30): AutomationApprovalRow[] {
  // Automatically expire overdue pending approvals
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE automation_approvals SET status = 'expired' WHERE user_id = ? AND status = 'pending' AND expires_at < ?`
  ).run(userId, nowIso);

  return db
    .prepare('SELECT * FROM automation_approvals WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, Math.max(1, Math.min(100, limit))) as unknown as AutomationApprovalRow[];
}

export function decideAutomationApproval(params: {
  userId: number;
  approvalId: number;
  decision: 'approved' | 'rejected';
  reviewerName: string;
  reason?: string;
  expectedPayloadHash?: string;
}): { approval: AutomationApprovalRow | null; error?: string } {
  const row = db
    .prepare('SELECT * FROM automation_approvals WHERE id = ? AND user_id = ?')
    .get(params.approvalId, params.userId) as unknown as AutomationApprovalRow | undefined;
  if (!row) return { approval: null, error: 'Approval request not found.' };
  if (row.status !== 'pending') {
    return { approval: row, error: `Approval already finalized as ${row.status}.` };
  }
  if (row.expires_at < new Date().toISOString()) {
    db.prepare(`UPDATE automation_approvals SET status = 'expired' WHERE id = ?`).run(row.id);
    return { approval: null, error: 'Approval request has expired.' };
  }
  if (params.expectedPayloadHash && params.expectedPayloadHash !== row.payload_hash) {
    return { approval: null, error: 'Action parameters changed; previous approval hash mismatch.' };
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE automation_approvals
     SET status = ?, reviewer_name = ?, decision_reason = ?, reviewed_at = ?, executed_at = ?
     WHERE id = ? AND user_id = ? AND status = 'pending'`
  ).run(
    params.decision,
    params.reviewerName.slice(0, 80),
    (params.reason || '').slice(0, 300),
    nowIso,
    params.decision === 'approved' ? nowIso : null,
    row.id,
    params.userId
  );

  const updated = db
    .prepare('SELECT * FROM automation_approvals WHERE id = ?')
    .get(row.id) as unknown as AutomationApprovalRow;
  return { approval: updated };
}

// ---------- ENGINE HEALTH ----------

export function getAutomationEngineHealth(userId: number): AutomationEngineHealth {
  const settings = getOrCreateAutomationSettings(userId);
  const jobCounts = db
    .prepare(
      `SELECT status, COUNT(*) AS cnt FROM automation_jobs WHERE user_id = ? GROUP BY status`
    )
    .all(userId) as Array<{ status: string; cnt: number }>;
  const countMap = new Map(jobCounts.map((r) => [r.status, Number(r.cnt)]));

  const nowIso = new Date().toISOString();
  const overdueRules = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM automations
         WHERE user_id = ? AND is_active = 1 AND trigger_type != 'event'
           AND next_run_at IS NOT NULL AND next_run_at <= ?`
      )
      .get(userId, nowIso) as { cnt: number }
  ).cnt;

  const nextRow = db
    .prepare(
      `SELECT next_run_at FROM automations
       WHERE user_id = ? AND is_active = 1 AND next_run_at IS NOT NULL
       ORDER BY next_run_at ASC LIMIT 1`
    )
    .get(userId) as { next_run_at?: string } | undefined;

  const pendingApprovals = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM automation_approvals WHERE user_id = ? AND status = 'pending'`)
      .get(userId) as { cnt: number }
  ).cnt;

  const recentEvents = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM automation_events
         WHERE user_id = ? AND datetime(created_at) >= datetime('now', '-24 hours')`
      )
      .get(userId) as { cnt: number }
  ).cnt;

  const backups = listDatabaseBackups();

  return {
    emergency_paused: settings.emergency_paused === 1,
    scheduler_active: true,
    pending_jobs: countMap.get('pending') ?? 0,
    running_jobs: countMap.get('running') ?? 0,
    retrying_jobs: countMap.get('retrying') ?? 0,
    dead_letter_jobs: countMap.get('dead_letter') ?? 0,
    completed_jobs: countMap.get('completed') ?? 0,
    overdue_rules: overdueRules,
    pending_approvals: pendingApprovals,
    next_scheduled_run_at: nextRow?.next_run_at ?? null,
    last_backup_at: backups[0]?.created_at ?? null,
    backup_count: backups.length,
    recent_events_24h: recentEvents,
    engine_uptime_seconds: Math.floor(process.uptime()),
  };
}

// ---------- SCHEDULED SWEEP (called at startup + worker tick) ----------

export function runDueScheduledAutomations(): AutomationRunRecord[] {
  const recovery = recoverInterruptedAndOverdueJobs();
  return recovery.runs;
}
