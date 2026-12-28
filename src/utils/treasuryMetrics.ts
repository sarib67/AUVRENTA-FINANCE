import type { Account, Payment } from '../types';
import type { CashflowForecastResult, ForecastMonthPoint } from './cashflowForecast';

export type RunwayHealthStatus = 'self_sustaining' | 'healthy' | 'watch' | 'critical' | 'no_data';

export interface LiquidityAllocationTier {
  id: 'operating' | 'reserves' | 'investments' | 'credit';
  label: string;
  description: string;
  amountCents: number;
  sharePct: number;
  accountCount: number;
  color: string;
}

export interface TreasuryCommitmentItem {
  id: number;
  recipientName: string;
  purpose: string;
  accountName: string;
  amountCents: number;
  scheduledDate: string;
  frequency: Payment['frequency'];
  status: Payment['status'];
  daysUntilDue: number | null;
  urgency: 'overdue' | 'due_soon' | 'upcoming' | 'scheduled';
}

export interface QuarterlyForecastRollup {
  key: string;
  label: string;
  totalInflow: number;
  totalOutflow: number;
  totalNet: number;
  endingBalance: number;
  monthsCount: number;
}

export interface TreasuryLiquiditySnapshot {
  activeAccountsCount: number;
  frozenAccountsCount: number;
  totalLiquidCashCents: number;
  availableOperatingCashCents: number;
  reserveBufferCents: number;
  investmentBalanceCents: number;
  totalGrossAssetsCents: number;
  creditExposureCents: number;
  netLiquidityAfterCommitmentsCents: number;
  upcomingCommitments30dCents: number;
  upcomingCommitments90dCents: number;
  quickLiquidityRatio: number | null;
  monthlyInflowCents: number;
  monthlyOutflowCents: number;
  monthlyNetBurnCents: number; // positive = net cash burn, negative = net cash surplus
  reserveCoverageMonths: number | null; // totalLiquidCash / monthlyOutflow
  netRunwayMonths: number | null; // null if cash-flow positive or no burn
  runwayStatus: RunwayHealthStatus;
  allocationTiers: LiquidityAllocationTier[];
  upcomingCommitments: TreasuryCommitmentItem[];
}

const COMMITMENT_STATUSES = new Set<Payment['status']>([
  'scheduled',
  'pending',
  'processing',
  'awaiting_approval',
  'initiated',
]);

const OUTGOING_PAYMENT_TYPES = new Set<Payment['payment_type']>([
  'send',
  'scheduled',
  'recurring',
]);

const DAY_MS = 86_400_000;

function parseDateStartUtcMs(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (match) {
    const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isFinite(ms) ? ms : null;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  const d = new Date(parsed);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function computeTreasuryLiquidity(params: {
  accounts: Account[];
  payments: Payment[];
  monthlySeries: Array<{ cash_in: number; cash_out: number }>;
  scope?: string;
  nowMs?: number;
}): TreasuryLiquiditySnapshot {
  const { accounts, payments, monthlySeries, scope = 'all', nowMs = Date.now() } = params;
  const today = new Date(nowMs);
  const todayStartMs = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());

  const scopedAccounts =
    scope === 'all'
      ? accounts
      : accounts.filter((a) => a.account_type === scope || String(a.id) === scope);

  const scopedAccountIds = new Set(scopedAccounts.map((a) => a.id));

  let activeAccountsCount = 0;
  let frozenAccountsCount = 0;
  let operatingCents = 0;
  let operatingCount = 0;
  let reserveCents = 0;
  let reserveCount = 0;
  let investmentCents = 0;
  let investmentCount = 0;
  let creditExposureCents = 0;
  let creditCount = 0;

  for (const acct of scopedAccounts) {
    if (acct.status === 'closed') continue;
    if (acct.status === 'frozen') {
      frozenAccountsCount += 1;
      continue;
    }
    activeAccountsCount += 1;
    const bal = Math.round(Number(acct.balance_cents) || 0);

    if (acct.account_type === 'current') {
      operatingCents += bal;
      operatingCount += 1;
    } else if (acct.account_type === 'savings' || acct.account_type === 'fixed_deposit') {
      reserveCents += bal;
      reserveCount += 1;
    } else if (acct.account_type === 'investment') {
      investmentCents += bal;
      investmentCount += 1;
    } else if (acct.account_type === 'credit') {
      creditExposureCents += bal < 0 ? Math.abs(bal) : 0;
      creditCount += 1;
    }
  }

  const totalLiquidCashCents = operatingCents + reserveCents;
  const totalGrossAssetsCents = totalLiquidCashCents + investmentCents;

  // Upcoming outgoing payment commitments scoped to visible accounts
  let upcomingCommitments30dCents = 0;
  let upcomingCommitments90dCents = 0;
  const upcomingCommitments: TreasuryCommitmentItem[] = [];

  for (const p of payments) {
    if (!COMMITMENT_STATUSES.has(p.status)) continue;
    if (!OUTGOING_PAYMENT_TYPES.has(p.payment_type)) continue;
    if (scope !== 'all' && !scopedAccountIds.has(p.from_account_id)) continue;

    const amt = Math.abs(Math.round(Number(p.amount_cents) || 0));
    if (amt <= 0) continue;

    const dueMs = parseDateStartUtcMs(p.scheduled_date);
    const daysUntilDue = dueMs !== null ? Math.round((dueMs - todayStartMs) / DAY_MS) : null;

    if (daysUntilDue === null || daysUntilDue <= 30) {
      upcomingCommitments30dCents += amt;
    }
    if (daysUntilDue === null || daysUntilDue <= 90) {
      upcomingCommitments90dCents += amt;
    }

    const urgency: TreasuryCommitmentItem['urgency'] =
      daysUntilDue !== null && daysUntilDue < 0
        ? 'overdue'
        : daysUntilDue !== null && daysUntilDue <= 7
          ? 'due_soon'
          : daysUntilDue !== null && daysUntilDue <= 30
            ? 'upcoming'
            : 'scheduled';

    upcomingCommitments.push({
      id: p.id,
      recipientName: p.recipient_name || 'Scheduled Recipient',
      purpose: p.purpose || p.notes || 'Treasury disbursement',
      accountName: p.from_account_name || 'Operating Account',
      amountCents: amt,
      scheduledDate: p.scheduled_date || '',
      frequency: p.frequency,
      status: p.status,
      daysUntilDue,
      urgency,
    });
  }

  upcomingCommitments.sort((a, b) => {
    const ad = a.daysUntilDue ?? 9999;
    const bd = b.daysUntilDue ?? 9999;
    if (ad !== bd) return ad - bd;
    return b.amountCents - a.amountCents;
  });

  const netLiquidityAfterCommitmentsCents = totalLiquidCashCents - upcomingCommitments30dCents;
  const quickLiquidityRatio =
    upcomingCommitments30dCents > 0
      ? Math.round((totalLiquidCashCents / upcomingCommitments30dCents) * 100) / 100
      : null;

  // Compute weighted monthly run-rate from recent active months (up to last 6)
  const activeMonths = monthlySeries
    .slice(-6)
    .filter((m) => (Number(m.cash_in) || 0) > 0 || (Number(m.cash_out) || 0) > 0);

  let monthlyInflow = 0;
  let monthlyOutflow = 0;
  if (activeMonths.length > 0) {
    let wSum = 0;
    let inSum = 0;
    let outSum = 0;
    activeMonths.forEach((m, i) => {
      const w = i + 1;
      inSum += Math.max(0, Number(m.cash_in) || 0) * w;
      outSum += Math.max(0, Number(m.cash_out) || 0) * w;
      wSum += w;
    });
    monthlyInflow = inSum / wSum;
    monthlyOutflow = outSum / wSum;
  }

  const monthlyInflowCents = Math.round(monthlyInflow * 100);
  const monthlyOutflowCents = Math.round(monthlyOutflow * 100);
  const monthlyNetBurnCents = monthlyOutflowCents - monthlyInflowCents;

  const reserveCoverageMonths =
    monthlyOutflowCents > 0
      ? Math.round((Math.max(0, totalLiquidCashCents) / monthlyOutflowCents) * 10) / 10
      : null;

  const netRunwayMonths =
    monthlyNetBurnCents > 0
      ? Math.round((Math.max(0, totalLiquidCashCents) / monthlyNetBurnCents) * 10) / 10
      : null;

  let runwayStatus: RunwayHealthStatus = 'no_data';
  if (activeAccountsCount === 0 && activeMonths.length === 0) {
    runwayStatus = 'no_data';
  } else if (monthlyNetBurnCents <= 0 && totalLiquidCashCents > 0) {
    runwayStatus = 'self_sustaining';
  } else if (netRunwayMonths !== null) {
    if (netRunwayMonths >= 12) runwayStatus = 'healthy';
    else if (netRunwayMonths >= 6) runwayStatus = 'watch';
    else runwayStatus = 'critical';
  } else if (totalLiquidCashCents > 0) {
    runwayStatus = 'healthy';
  }

  const denom = Math.max(1, Math.max(0, operatingCents) + Math.max(0, reserveCents) + Math.max(0, investmentCents));
  const allocationTiers: LiquidityAllocationTier[] = [
    {
      id: 'operating',
      label: 'Operating Cash',
      description: 'Immediate working capital in checking & current accounts',
      amountCents: operatingCents,
      sharePct: Math.round((Math.max(0, operatingCents) / denom) * 1000) / 10,
      accountCount: operatingCount,
      color: '#186F50',
    },
    {
      id: 'reserves',
      label: 'Liquidity Reserves',
      description: 'Savings accounts & fixed deposits backing cash buffer',
      amountCents: reserveCents,
      sharePct: Math.round((Math.max(0, reserveCents) / denom) * 1000) / 10,
      accountCount: reserveCount,
      color: '#B69B70',
    },
    {
      id: 'investments',
      label: 'Investment Holdings',
      description: 'Marketable securities & treasury portfolios',
      amountCents: investmentCents,
      sharePct: Math.round((Math.max(0, investmentCents) / denom) * 1000) / 10,
      accountCount: investmentCount,
      color: '#525252',
    },
  ];

  if (creditCount > 0 || creditExposureCents > 0) {
    allocationTiers.push({
      id: 'credit',
      label: 'Credit Exposure',
      description: 'Drawn revolving credit lines & pending card balances',
      amountCents: creditExposureCents,
      sharePct: 0,
      accountCount: creditCount,
      color: '#B83232',
    });
  }

  return {
    activeAccountsCount,
    frozenAccountsCount,
    totalLiquidCashCents,
    availableOperatingCashCents: operatingCents,
    reserveBufferCents: reserveCents,
    investmentBalanceCents: investmentCents,
    totalGrossAssetsCents,
    creditExposureCents,
    netLiquidityAfterCommitmentsCents,
    upcomingCommitments30dCents,
    upcomingCommitments90dCents,
    quickLiquidityRatio,
    monthlyInflowCents,
    monthlyOutflowCents,
    monthlyNetBurnCents,
    reserveCoverageMonths,
    netRunwayMonths,
    runwayStatus,
    allocationTiers,
    upcomingCommitments,
  };
}

export function rollupForecastByQuarter(
  pointsOrForecast: ForecastMonthPoint[] | CashflowForecastResult
): QuarterlyForecastRollup[] {
  const points = Array.isArray(pointsOrForecast) ? pointsOrForecast : pointsOrForecast.points;
  const groups = new Map<string, QuarterlyForecastRollup>();

  for (const pt of points) {
    const match = /^(\d{4})-(\d{2})/.exec(pt.monthKey);
    const year = match ? match[1] : '2026';
    const month = match ? Number(match[2]) : pt.monthIndex;
    const quarter = Math.floor((Math.max(1, month) - 1) / 3) + 1;
    const key = `${year}-Q${quarter}`;

    const existing = groups.get(key);
    if (existing) {
      existing.totalInflow = Math.round((existing.totalInflow + pt.projectedInflow) * 100) / 100;
      existing.totalOutflow = Math.round((existing.totalOutflow + pt.projectedOutflow) * 100) / 100;
      existing.totalNet = Math.round((existing.totalNet + pt.projectedNet) * 100) / 100;
      existing.endingBalance = pt.projectedBalance;
      existing.monthsCount += 1;
    } else {
      groups.set(key, {
        key,
        label: `Q${quarter} '${year.slice(-2)}`,
        totalInflow: Math.round(pt.projectedInflow * 100) / 100,
        totalOutflow: Math.round(pt.projectedOutflow * 100) / 100,
        totalNet: Math.round(pt.projectedNet * 100) / 100,
        endingBalance: pt.projectedBalance,
        monthsCount: 1,
      });
    }
  }

  return Array.from(groups.values());
}
