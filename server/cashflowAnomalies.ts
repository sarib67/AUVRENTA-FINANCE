import { createHash } from 'node:crypto';
import type { AnalyticsAccountRow, AnalyticsTransactionRow } from './analytics.ts';
import { formatCentsExact } from '../src/utils/finance.ts';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface MonthlyCashflowBucket {
  monthKey: string;
  label: string;
  inflowCents: number;
  outflowCents: number;
  netCents: number;
  txCount: number;
  topExpenseCategory: string;
  topExpenseCents: number;
}

export interface CashflowAnomalyItem {
  id: string;
  monthKey: string;
  label: string;
  kind: 'outflow_spike' | 'inflow_drop' | 'negative_net' | 'category_spike';
  severity: 'elevated' | 'watch' | 'info';
  title: string;
  metricImpactCents: number;
  variancePct: number;
  zScore: number;
  category?: string;
  detail: string;
}

export interface CashflowAnomalyReport {
  monthsAnalyzed: number;
  scope: string;
  hasRecords: boolean;
  baseline: {
    avgInflowCents: number;
    avgOutflowCents: number;
    avgNetCents: number;
    stdDevOutflowCents: number;
    stdDevNetCents: number;
  };
  monthlySeries: MonthlyCashflowBucket[];
  anomalies: CashflowAnomalyItem[];
  fingerprint: string;
}

function parseTimestampMs(raw: string | undefined): number {
  if (!raw) return NaN;
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T') + (raw.endsWith('Z') ? '' : 'Z');
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : Date.parse(raw);
}

function filterAccountsByScope(accounts: AnalyticsAccountRow[], scope: string): AnalyticsAccountRow[] {
  if (!scope || scope === 'all') return accounts;
  return accounts.filter((a) => a.account_type === scope || String(a.id) === scope);
}

function populationStdDev(values: number[], mean: number): number {
  if (values.length <= 1) return 0;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.round(Math.sqrt(variance));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function analyzeMonthlyCashflowAnomalies(params: {
  accounts: AnalyticsAccountRow[];
  transactions: AnalyticsTransactionRow[];
  months?: number;
  scope?: string;
  nowMs?: number;
}): CashflowAnomalyReport {
  const monthsAnalyzed = Math.max(3, Math.min(12, Math.round(params.months || 6)));
  const scope = params.scope || 'all';
  const nowMs = params.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);
  const curY = nowDate.getUTCFullYear();
  const curM = nowDate.getUTCMonth();

  const filteredAccounts = filterAccountsByScope(params.accounts, scope);
  const accountIdSet = new Set(filteredAccounts.map((a) => a.id));
  const scopedTxs = params.transactions.filter(
    (t) => (scope === 'all' || accountIdSet.has(t.account_id)) && t.status !== 'failed'
  );

  const buckets: Array<MonthlyCashflowBucket & { catTotals: Record<string, number> }> = [];
  for (let i = monthsAnalyzed - 1; i >= 0; i--) {
    const startMs = Date.UTC(curY, curM - i, 1, 0, 0, 0, 0);
    const endMs = Date.UTC(curY, curM - i + 1, 1, 0, 0, 0, 0);
    const d = new Date(startMs);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
    const label = `${MONTH_NAMES[m]} '${String(y).slice(2)}`;

    let inflowCents = 0;
    let outflowCents = 0;
    let txCount = 0;
    const catTotals: Record<string, number> = {};

    for (const tx of scopedTxs) {
      const ms = parseTimestampMs(tx.occurred_at);
      if (!Number.isFinite(ms) || ms < startMs || ms >= endMs) continue;
      txCount += 1;
      if (tx.type === 'income' || tx.type === 'deposit') {
        inflowCents += tx.amount_cents;
      } else if (tx.type === 'expense' || tx.type === 'withdrawal') {
        outflowCents += tx.amount_cents;
        const cat = (tx.category || 'Operations').trim() || 'Operations';
        catTotals[cat] = (catTotals[cat] || 0) + tx.amount_cents;
      }
    }

    const sortedCats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
    const [topExpenseCategory, topExpenseCents] = sortedCats[0] || ['None', 0];

    buckets.push({
      monthKey,
      label,
      inflowCents,
      outflowCents,
      netCents: inflowCents - outflowCents,
      txCount,
      topExpenseCategory,
      topExpenseCents,
      catTotals,
    });
  }

  const activeBuckets = buckets.filter((b) => b.txCount > 0 || b.inflowCents > 0 || b.outflowCents > 0);
  const hasRecords = activeBuckets.length > 0;

  if (!hasRecords) {
    return {
      monthsAnalyzed,
      scope,
      hasRecords: false,
      baseline: {
        avgInflowCents: 0,
        avgOutflowCents: 0,
        avgNetCents: 0,
        stdDevOutflowCents: 0,
        stdDevNetCents: 0,
      },
      monthlySeries: buckets.map(({ catTotals: _c, ...rest }) => rest),
      anomalies: [],
      fingerprint: createHash('sha256').update(`empty:${monthsAnalyzed}:${scope}`).digest('hex').slice(0, 16),
    };
  }

  const avgInflowCents = Math.round(
    activeBuckets.reduce((s, b) => s + b.inflowCents, 0) / activeBuckets.length
  );
  const avgOutflowCents = Math.round(
    activeBuckets.reduce((s, b) => s + b.outflowCents, 0) / activeBuckets.length
  );
  const avgNetCents = Math.round(
    activeBuckets.reduce((s, b) => s + b.netCents, 0) / activeBuckets.length
  );
  const stdDevOutflowCents = populationStdDev(
    activeBuckets.map((b) => b.outflowCents),
    avgOutflowCents
  );
  const stdDevNetCents = populationStdDev(
    activeBuckets.map((b) => b.netCents),
    avgNetCents
  );

  const anomalies: CashflowAnomalyItem[] = [];

  for (const b of activeBuckets) {
    const peerBuckets = activeBuckets.filter((p) => p.monthKey !== b.monthKey);
    const peerAvgOut =
      peerBuckets.length > 0
        ? Math.round(peerBuckets.reduce((s, p) => s + p.outflowCents, 0) / peerBuckets.length)
        : avgOutflowCents;
    const peerStdOut =
      peerBuckets.length > 1
        ? populationStdDev(
            peerBuckets.map((p) => p.outflowCents),
            peerAvgOut
          )
        : stdDevOutflowCents;

    const peerAvgIn =
      peerBuckets.length > 0
        ? Math.round(peerBuckets.reduce((s, p) => s + p.inflowCents, 0) / peerBuckets.length)
        : avgInflowCents;

    // 1. Outflow surge above peer baseline
    if (peerAvgOut > 0 && b.outflowCents >= Math.round(peerAvgOut * 1.28)) {
      const impact = b.outflowCents - peerAvgOut;
      const variancePct = round1(((b.outflowCents - peerAvgOut) / peerAvgOut) * 100);
      const zScore = peerStdOut > 0 ? round1((b.outflowCents - peerAvgOut) / peerStdOut) : round1(variancePct / 25);
      anomalies.push({
        id: `outflow-${b.monthKey}`,
        monthKey: b.monthKey,
        label: b.label,
        kind: 'outflow_spike',
        severity: variancePct >= 50 || zScore >= 1.75 ? 'elevated' : 'watch',
        title: `${b.label} Outflow Surge`,
        metricImpactCents: impact,
        variancePct,
        zScore,
        category: b.topExpenseCategory !== 'None' ? b.topExpenseCategory : undefined,
        detail: `Monthly cash outflows rose ${variancePct}% above the ${monthsAnalyzed}-month baseline, led by ${b.topExpenseCategory}.`,
      });
    }

    // 2. Inflow contraction below peer baseline
    if (peerBuckets.length >= 1 && peerAvgIn > 0 && b.inflowCents <= Math.round(peerAvgIn * 0.72)) {
      const impact = b.inflowCents - peerAvgIn; // negative
      const variancePct = round1(((b.inflowCents - peerAvgIn) / peerAvgIn) * 100);
      anomalies.push({
        id: `inflow-${b.monthKey}`,
        monthKey: b.monthKey,
        label: b.label,
        kind: 'inflow_drop',
        severity: Math.abs(variancePct) >= 45 ? 'elevated' : 'watch',
        title: `${b.label} Inflow Contraction`,
        metricImpactCents: impact,
        variancePct,
        zScore: round1(variancePct / 25),
        detail: `Monthly inflows fell ${Math.abs(variancePct)}% below the peer monthly average.`,
      });
    }

    // 3. Net cash flow deficit month
    if (b.netCents < 0 && b.outflowCents > 0) {
      const deficitRatio = avgOutflowCents > 0 ? Math.abs(b.netCents) / avgOutflowCents : 1;
      const variancePct =
        avgNetCents !== 0 ? round1(((b.netCents - avgNetCents) / Math.abs(avgNetCents)) * 100) : -100;
      const zScore = stdDevNetCents > 0 ? round1((b.netCents - avgNetCents) / stdDevNetCents) : -1.5;
      anomalies.push({
        id: `deficit-${b.monthKey}`,
        monthKey: b.monthKey,
        label: b.label,
        kind: 'negative_net',
        severity: deficitRatio >= 0.3 || Math.abs(b.netCents) >= 500_000 ? 'elevated' : 'watch',
        title: `${b.label} Net Cash Deficit`,
        metricImpactCents: b.netCents,
        variancePct,
        zScore,
        detail: `Outflows exceeded inflows during ${b.label}, drawing down workspace liquidity.`,
      });
    }
  }

  // 4. Category-level outlier across active months (>= $100 over peer category avg & >= 1.4x peer avg)
  if (activeBuckets.length >= 2) {
    const categoryMonthlyTotals: Record<string, Array<{ monthKey: string; label: string; amount: number }>> = {};
    for (const b of activeBuckets) {
      for (const [cat, amount] of Object.entries(b.catTotals)) {
        if (!categoryMonthlyTotals[cat]) categoryMonthlyTotals[cat] = [];
        categoryMonthlyTotals[cat].push({ monthKey: b.monthKey, label: b.label, amount });
      }
    }

    for (const [cat, entries] of Object.entries(categoryMonthlyTotals)) {
      if (entries.length < 2) continue;
      for (const entry of entries) {
        const peers = entries.filter((e) => e.monthKey !== entry.monthKey);
        const peerAvg = Math.round(peers.reduce((s, p) => s + p.amount, 0) / peers.length);
        const diff = entry.amount - peerAvg;
        if (peerAvg > 0 && diff >= 10_000 && entry.amount >= Math.round(peerAvg * 1.45)) {
          const variancePct = round1((diff / peerAvg) * 100);
          anomalies.push({
            id: `cat-${cat.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${entry.monthKey}`,
            monthKey: entry.monthKey,
            label: entry.label,
            kind: 'category_spike',
            severity: variancePct >= 80 ? 'elevated' : 'info',
            title: `${cat} Spend Spike (${entry.label})`,
            metricImpactCents: diff,
            variancePct,
            zScore: round1(variancePct / 30),
            category: cat,
            detail: `${cat} disbursements in ${entry.label} exceeded typical monthly category cadence by ${variancePct}%.`,
          });
        }
      }
    }
  }

  const severityRank: Record<CashflowAnomalyItem['severity'], number> = {
    elevated: 0,
    watch: 1,
    info: 2,
  };

  anomalies.sort((a, b) => {
    const sevDiff = severityRank[a.severity] - severityRank[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return Math.abs(b.metricImpactCents) - Math.abs(a.metricImpactCents);
  });

  const cleanSeries: MonthlyCashflowBucket[] = buckets.map(({ catTotals: _c, ...rest }) => rest);
  const fingerprintInput = JSON.stringify({
    monthsAnalyzed,
    scope,
    series: cleanSeries.map((m) => [m.monthKey, m.inflowCents, m.outflowCents, m.txCount]),
    anomalies: anomalies.slice(0, 8).map((a) => [a.id, a.metricImpactCents]),
  });
  const fingerprint = createHash('sha256').update(fingerprintInput).digest('hex').slice(0, 16);

  return {
    monthsAnalyzed,
    scope,
    hasRecords: true,
    baseline: {
      avgInflowCents,
      avgOutflowCents,
      avgNetCents,
      stdDevOutflowCents,
      stdDevNetCents,
    },
    monthlySeries: cleanSeries,
    anomalies: anomalies.slice(0, 8),
    fingerprint,
  };
}

export function buildRedactedAnomalyPromptPayload(report: CashflowAnomalyReport, currency = 'USD') {
  return {
    currency,
    months_analyzed: report.monthsAnalyzed,
    baseline: {
      avg_monthly_inflow: formatCentsExact(report.baseline.avgInflowCents, currency),
      avg_monthly_outflow: formatCentsExact(report.baseline.avgOutflowCents, currency),
      avg_monthly_net_cashflow: formatCentsExact(report.baseline.avgNetCents, currency),
      outflow_volatility_stddev: formatCentsExact(report.baseline.stdDevOutflowCents, currency),
    },
    monthly_cashflow: report.monthlySeries.map((m) => ({
      month: m.label,
      inflow: formatCentsExact(m.inflowCents, currency),
      outflow: formatCentsExact(m.outflowCents, currency),
      net: formatCentsExact(m.netCents, currency),
      transactions: m.txCount,
      top_expense_category: m.topExpenseCategory,
      top_expense_amount: formatCentsExact(m.topExpenseCents, currency),
    })),
    detected_anomalies: report.anomalies.map((a) => ({
      month: a.label,
      type: a.kind,
      severity: a.severity,
      title: a.title,
      impact: formatCentsExact(a.metricImpactCents, currency),
      variance_pct: `${a.variancePct > 0 ? '+' : ''}${a.variancePct}%`,
      z_score: a.zScore,
      category: a.category || null,
      observation: a.detail,
    })),
  };
}
