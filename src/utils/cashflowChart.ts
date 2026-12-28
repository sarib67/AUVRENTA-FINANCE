export type CashflowTimeframe = '7d' | '30d' | '90d' | '6m' | '1y' | '2y' | 'custom';
export type CashflowGranularity = 'daily' | 'weekly' | 'monthly' | 'quarterly';

export interface CashflowChartTxInput {
  id?: number;
  account_id?: number;
  amount_cents: number;
  type: string;
  status: string;
  occurred_at: string;
  category?: string;
}

export interface CashflowBucketPoint {
  key: string;
  label: string;
  short_label: string;
  start_date: string;
  end_date: string;
  inflow_cents: number;
  outflow_cents: number;
  net_cents: number;
  cumulative_net_cents: number;
  inflow: number;
  outflow: number;
  net: number;
  cumulative_net: number;
  tx_count: number;
}

export interface CashflowChartSummary {
  total_inflow_cents: number;
  total_outflow_cents: number;
  net_cents: number;
  previous_inflow_cents: number;
  previous_outflow_cents: number;
  previous_net_cents: number;
  inflow_delta_pct: number;
  outflow_delta_pct: number;
  net_delta_pct: number;
  savings_rate_pct: number;
  avg_bucket_net_cents: number;
  tx_count: number;
  has_activity: boolean;
  best_bucket: { label: string; net_cents: number } | null;
  worst_bucket: { label: string; net_cents: number } | null;
}

export interface CashflowAvailableCategories {
  income: string[];
  expense: string[];
}

export interface CashflowSeriesResult {
  timeframe: CashflowTimeframe;
  granularity: CashflowGranularity;
  start_date: string;
  end_date: string;
  buckets: CashflowChartBucketOutput[];
  summary: CashflowChartSummary;
  available_categories: CashflowAvailableCategories;
  filters: {
    income_category: string | null;
    expense_category: string | null;
  };
}

export type CashflowChartBucketOutput = CashflowBucketPoint;

const DAY_MS = 86_400_000;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CASHFLOW_TIMEFRAME_OPTIONS: ReadonlyArray<{
  id: CashflowTimeframe;
  label: string;
  description: string;
}> = [
  { id: '7d', label: '7D', description: 'Last 7 days' },
  { id: '30d', label: '30D', description: 'Last 30 days' },
  { id: '90d', label: '90D', description: 'Last 90 days' },
  { id: '6m', label: '6M', description: 'Last 6 months' },
  { id: '1y', label: '1Y', description: 'Last 12 months' },
  { id: '2y', label: '2Y', description: 'Last 24 months' },
  { id: 'custom', label: 'Custom', description: 'Custom date range' },
];

export const CASHFLOW_GRANULARITY_OPTIONS: ReadonlyArray<{
  id: CashflowGranularity;
  label: string;
}> = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
];

export function isValidCashflowTimeframe(raw: string | undefined): raw is CashflowTimeframe {
  return (
    raw === '7d' ||
    raw === '30d' ||
    raw === '90d' ||
    raw === '6m' ||
    raw === '1y' ||
    raw === '2y' ||
    raw === 'custom'
  );
}

export function isValidCashflowGranularity(raw: string | undefined): raw is CashflowGranularity {
  return raw === 'daily' || raw === 'weekly' || raw === 'monthly' || raw === 'quarterly';
}

export function getDefaultGranularity(timeframe: CashflowTimeframe, spanDays?: number): CashflowGranularity {
  if (timeframe === '7d') return 'daily';
  if (timeframe === '30d') return 'daily';
  if (timeframe === '90d') return 'weekly';
  if (timeframe === '6m' || timeframe === '1y') return 'monthly';
  if (timeframe === '2y') return 'quarterly';
  const days = spanDays ?? 30;
  if (days <= 35) return 'daily';
  if (days <= 140) return 'weekly';
  if (days <= 420) return 'monthly';
  return 'quarterly';
}

export function timeframeFromDays(days: number): CashflowTimeframe {
  if (days <= 7) return '7d';
  if (days <= 31) return '30d';
  if (days <= 100) return '90d';
  if (days <= 200) return '6m';
  if (days <= 400) return '1y';
  return '2y';
}

function toUtcDateStartMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function parseIsoDateUtcMs(dateStr: string | undefined): number | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(day)) return null;
  if (m < 1 || m > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(y, m - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

function parseTxTimestampMs(iso: string): number | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  const parsed = Date.parse(trimmed.includes('T') ? trimmed : `${trimmed}T00:00:00Z`);
  if (Number.isFinite(parsed)) return parsed;
  return parseIsoDateUtcMs(trimmed);
}

function formatIsoDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortMonthDay(ms: number): string {
  const d = new Date(ms);
  return `${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function formatFullMonthDayYear(ms: number): string {
  const d = new Date(ms);
  return `${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function startOfUtcMonthMs(year: number, monthIndex: number): number {
  return Date.UTC(year, monthIndex, 1);
}

function calcDeltaPct(current: number, previous: number): number {
  if (previous === 0) {
    if (current === 0) return 0;
    return current > 0 ? 100 : -100;
  }
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

function isInflowType(type: string): boolean {
  return type === 'income' || type === 'deposit';
}

function isOutflowType(type: string): boolean {
  return type === 'expense' || type === 'withdrawal';
}

function normalizeCategoryTag(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  return trimmed || 'Uncategorized';
}

function normalizeCategoryFilter(raw: string | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') return null;
  return trimmed;
}

export function extractCashflowCategories(
  transactions: CashflowChartTxInput[]
): CashflowAvailableCategories {
  const incomeMap = new Map<string, string>();
  const expenseMap = new Map<string, string>();

  for (const tx of transactions) {
    if (tx.status === 'failed') continue;
    const isIn = isInflowType(tx.type);
    const isOut = isOutflowType(tx.type);
    if (!isIn && !isOut) continue;
    const amount = Math.abs(Math.round(Number(tx.amount_cents) || 0));
    if (amount === 0) continue;

    const label = normalizeCategoryTag(tx.category);
    const key = label.toLowerCase();
    if (isIn && !incomeMap.has(key)) incomeMap.set(key, label);
    if (isOut && !expenseMap.has(key)) expenseMap.set(key, label);
  }

  const sortAlpha = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
  return {
    income: Array.from(incomeMap.values()).sort(sortAlpha),
    expense: Array.from(expenseMap.values()).sort(sortAlpha),
  };
}

export function resolveCashflowDateRange(params: {
  timeframe: CashflowTimeframe;
  startDate?: string;
  endDate?: string;
  nowMs?: number;
}): { startMs: number; endInclusiveMs: number; spanDays: number; timeframe: CashflowTimeframe } {
  const nowMs = params.nowMs ?? Date.now();
  const todayStartMs = toUtcDateStartMs(nowMs);
  const timeframe = params.timeframe;

  if (timeframe === 'custom') {
    const parsedStart = parseIsoDateUtcMs(params.startDate);
    const parsedEnd = parseIsoDateUtcMs(params.endDate);
    if (parsedStart !== null && parsedEnd !== null) {
      let startMs = parsedStart;
      let endInclusiveMs = parsedEnd;
      if (startMs > endInclusiveMs) {
        const tmp = startMs;
        startMs = endInclusiveMs;
        endInclusiveMs = tmp;
      }
      // Clamp custom span to 1..730 days to avoid unbounded buckets
      const rawDays = Math.floor((endInclusiveMs - startMs) / DAY_MS) + 1;
      if (rawDays > 730) {
        startMs = endInclusiveMs - 729 * DAY_MS;
      }
      const spanDays = Math.floor((endInclusiveMs - startMs) / DAY_MS) + 1;
      return { startMs, endInclusiveMs, spanDays, timeframe: 'custom' };
    }
    // Fallback cleanly to last 30 days if custom dates are incomplete
    const startMs = todayStartMs - 29 * DAY_MS;
    return { startMs, endInclusiveMs: todayStartMs, spanDays: 30, timeframe: 'custom' };
  }

  if (timeframe === '7d') {
    return { startMs: todayStartMs - 6 * DAY_MS, endInclusiveMs: todayStartMs, spanDays: 7, timeframe };
  }
  if (timeframe === '30d') {
    return { startMs: todayStartMs - 29 * DAY_MS, endInclusiveMs: todayStartMs, spanDays: 30, timeframe };
  }
  if (timeframe === '90d') {
    return { startMs: todayStartMs - 89 * DAY_MS, endInclusiveMs: todayStartMs, spanDays: 90, timeframe };
  }
  if (timeframe === '6m') {
    const d = new Date(todayStartMs);
    const startMs = startOfUtcMonthMs(d.getUTCFullYear(), d.getUTCMonth() - 5);
    const spanDays = Math.floor((todayStartMs - startMs) / DAY_MS) + 1;
    return { startMs, endInclusiveMs: todayStartMs, spanDays, timeframe };
  }
  if (timeframe === '2y') {
    const d = new Date(todayStartMs);
    const startMs = startOfUtcMonthMs(d.getUTCFullYear(), d.getUTCMonth() - 23);
    const spanDays = Math.floor((todayStartMs - startMs) / DAY_MS) + 1;
    return { startMs, endInclusiveMs: todayStartMs, spanDays, timeframe: '2y' };
  }
  // 1y (last 12 calendar months including current)
  const d = new Date(todayStartMs);
  const startMs = startOfUtcMonthMs(d.getUTCFullYear(), d.getUTCMonth() - 11);
  const spanDays = Math.floor((todayStartMs - startMs) / DAY_MS) + 1;
  return { startMs, endInclusiveMs: todayStartMs, spanDays, timeframe: '1y' };
}

interface RawBucket {
  key: string;
  label: string;
  shortLabel: string;
  startMs: number;
  endExclusiveMs: number;
  inflowCents: number;
  outflowCents: number;
  txCount: number;
}

function createBuckets(
  startMs: number,
  endInclusiveMs: number,
  granularity: CashflowGranularity
): RawBucket[] {
  const endExclusiveMs = endInclusiveMs + DAY_MS;
  const buckets: RawBucket[] = [];

  if (granularity === 'daily') {
    // Limit ultra-wide daily requests gracefully by stepping day-by-day up to 120 days
    const spanDays = Math.floor((endInclusiveMs - startMs) / DAY_MS) + 1;
    if (spanDays <= 120) {
      for (let cursor = startMs; cursor < endExclusiveMs; cursor += DAY_MS) {
        const d = new Date(cursor);
        const dayIso = formatIsoDate(cursor);
        const shortLabel =
          spanDays <= 7
            ? `${DAY_SHORT[d.getUTCDay()]} ${d.getUTCDate()}`
            : formatShortMonthDay(cursor);
        buckets.push({
          key: dayIso,
          label: formatFullMonthDayYear(cursor),
          shortLabel,
          startMs: cursor,
          endExclusiveMs: cursor + DAY_MS,
          inflowCents: 0,
          outflowCents: 0,
          txCount: 0,
        });
      }
      return buckets;
    }
  }

  if (granularity === 'monthly') {
    const startDate = new Date(startMs);
    const endDate = new Date(endInclusiveMs);
    let y = startDate.getUTCFullYear();
    let m = startDate.getUTCMonth();
    const endY = endDate.getUTCFullYear();
    const endM = endDate.getUTCMonth();

    while (y < endY || (y === endY && m <= endM)) {
      const mStart = startOfUtcMonthMs(y, m);
      const mEnd = startOfUtcMonthMs(y, m + 1);
      const bucketStart = Math.max(mStart, startMs);
      const bucketEnd = Math.min(mEnd, endExclusiveMs);
      const monthName = MONTH_SHORT[m];
      const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
      buckets.push({
        key: monthKey,
        label: `${monthName} ${y}`,
        shortLabel: `${monthName} '${String(y).slice(2)}`,
        startMs: bucketStart,
        endExclusiveMs: bucketEnd,
        inflowCents: 0,
        outflowCents: 0,
        txCount: 0,
      });
      m += 1;
      if (m > 11) {
        m = 0;
        y += 1;
      }
    }
    return buckets;
  }

  if (granularity === 'quarterly') {
    const startDate = new Date(startMs);
    const endDate = new Date(endInclusiveMs);
    let y = startDate.getUTCFullYear();
    let q = Math.floor(startDate.getUTCMonth() / 3); // 0..3
    const endY = endDate.getUTCFullYear();
    const endQ = Math.floor(endDate.getUTCMonth() / 3);

    const quarterMonths = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];
    while (y < endY || (y === endY && q <= endQ)) {
      const qStart = startOfUtcMonthMs(y, q * 3);
      const qEnd = startOfUtcMonthMs(y, (q + 1) * 3);
      const bucketStart = Math.max(qStart, startMs);
      const bucketEnd = Math.min(qEnd, endExclusiveMs);
      const qNum = q + 1;
      buckets.push({
        key: `${y}-Q${qNum}`,
        label: `Q${qNum} ${y} (${quarterMonths[q]})`,
        shortLabel: `Q${qNum} '${String(y).slice(2)}`,
        startMs: bucketStart,
        endExclusiveMs: bucketEnd,
        inflowCents: 0,
        outflowCents: 0,
        txCount: 0,
      });
      q += 1;
      if (q > 3) {
        q = 0;
        y += 1;
      }
    }
    return buckets;
  }

  // Weekly buckets (7-day windows anchored to startMs so period ends cleanly on endInclusiveMs)
  let cursor = startMs;
  while (cursor < endExclusiveMs) {
    const next = Math.min(cursor + 7 * DAY_MS, endExclusiveMs);
    const inclusiveEnd = next - DAY_MS;
    const label =
      inclusiveEnd > cursor
        ? `${formatShortMonthDay(cursor)} – ${formatShortMonthDay(inclusiveEnd)}`
        : formatFullMonthDayYear(cursor);
    buckets.push({
      key: `${formatIsoDate(cursor)}_${formatIsoDate(inclusiveEnd)}`,
      label,
      shortLabel: formatShortMonthDay(cursor),
      startMs: cursor,
      endExclusiveMs: next,
      inflowCents: 0,
      outflowCents: 0,
      txCount: 0,
    });
    cursor = next;
  }
  return buckets;
}

export function buildCashflowSeries(params: {
  transactions: CashflowChartTxInput[];
  timeframe?: CashflowTimeframe;
  startDate?: string;
  endDate?: string;
  granularity?: CashflowGranularity;
  incomeCategory?: string;
  expenseCategory?: string;
  nowMs?: number;
}): CashflowSeriesResult {
  const timeframe: CashflowTimeframe = params.timeframe ?? '30d';
  const incomeCategoryFilter = normalizeCategoryFilter(params.incomeCategory);
  const expenseCategoryFilter = normalizeCategoryFilter(params.expenseCategory);
  const incomeFilterLower = incomeCategoryFilter?.toLowerCase() ?? null;
  const expenseFilterLower = expenseCategoryFilter?.toLowerCase() ?? null;
  const availableCategories = extractCashflowCategories(params.transactions);

  const { startMs, endInclusiveMs, spanDays } = resolveCashflowDateRange({
    timeframe,
    startDate: params.startDate,
    endDate: params.endDate,
    nowMs: params.nowMs,
  });

  const effectiveGranularity: CashflowGranularity = (() => {
    const requested = params.granularity ?? getDefaultGranularity(timeframe, spanDays);
    if (requested === 'daily' && spanDays > 120) return 'weekly';
    return requested;
  })();

  const endExclusiveMs = endInclusiveMs + DAY_MS;
  const prevEndExclusiveMs = startMs;
  const prevStartMs = startMs - spanDays * DAY_MS;

  const rawBuckets = createBuckets(startMs, endInclusiveMs, effectiveGranularity);
  let totalInflow = 0;
  let totalOutflow = 0;
  let totalTxCount = 0;
  let prevInflow = 0;
  let prevOutflow = 0;

  for (const tx of params.transactions) {
    if (tx.status === 'failed') continue;
    const isIn = isInflowType(tx.type);
    const isOut = isOutflowType(tx.type);
    if (!isIn && !isOut) continue;

    const txCatLower = normalizeCategoryTag(tx.category).toLowerCase();
    if (isIn && incomeFilterLower && txCatLower !== incomeFilterLower) continue;
    if (isOut && expenseFilterLower && txCatLower !== expenseFilterLower) continue;

    const amount = Math.abs(Math.round(Number(tx.amount_cents) || 0));
    if (amount === 0) continue;

    const ts = parseTxTimestampMs(tx.occurred_at);
    if (ts === null) continue;

    if (ts >= startMs && ts < endExclusiveMs) {
      if (isIn) totalInflow += amount;
      else totalOutflow += amount;
      totalTxCount += 1;

      for (const b of rawBuckets) {
        if (ts >= b.startMs && ts < b.endExclusiveMs) {
          if (isIn) b.inflowCents += amount;
          else b.outflowCents += amount;
          b.txCount += 1;
          break;
        }
      }
    } else if (ts >= prevStartMs && ts < prevEndExclusiveMs) {
      if (isIn) prevInflow += amount;
      else prevOutflow += amount;
    }
  }

  let runningNet = 0;
  let bestBucket: { label: string; net_cents: number } | null = null;
  let worstBucket: { label: string; net_cents: number } | null = null;

  const buckets: CashflowBucketPoint[] = rawBuckets.map((b) => {
    const net = b.inflowCents - b.outflowCents;
    runningNet += net;

    if (b.txCount > 0) {
      if (!bestBucket || net > bestBucket.net_cents) {
        bestBucket = { label: b.label, net_cents: net };
      }
      if (!worstBucket || net < worstBucket.net_cents) {
        worstBucket = { label: b.label, net_cents: net };
      }
    }

    return {
      key: b.key,
      label: b.label,
      short_label: b.shortLabel,
      start_date: formatIsoDate(b.startMs),
      end_date: formatIsoDate(Math.max(b.startMs, b.endExclusiveMs - DAY_MS)),
      inflow_cents: b.inflowCents,
      outflow_cents: b.outflowCents,
      net_cents: net,
      cumulative_net_cents: runningNet,
      inflow: Math.round((b.inflowCents / 100) * 100) / 100,
      outflow: Math.round((b.outflowCents / 100) * 100) / 100,
      net: Math.round((net / 100) * 100) / 100,
      cumulative_net: Math.round((runningNet / 100) * 100) / 100,
      tx_count: b.txCount,
    };
  });

  const netCents = totalInflow - totalOutflow;
  const prevNetCents = prevInflow - prevOutflow;
  const savingsRatePct =
    totalInflow > 0 ? Math.round(((totalInflow - totalOutflow) / totalInflow) * 1000) / 10 : 0;
  const avgBucketNetCents =
    buckets.length > 0 ? Math.round(netCents / buckets.length) : 0;

  return {
    timeframe,
    granularity: effectiveGranularity,
    start_date: formatIsoDate(startMs),
    end_date: formatIsoDate(endInclusiveMs),
    buckets,
    summary: {
      total_inflow_cents: totalInflow,
      total_outflow_cents: totalOutflow,
      net_cents: netCents,
      previous_inflow_cents: prevInflow,
      previous_outflow_cents: prevOutflow,
      previous_net_cents: prevNetCents,
      inflow_delta_pct: calcDeltaPct(totalInflow, prevInflow),
      outflow_delta_pct: calcDeltaPct(totalOutflow, prevOutflow),
      net_delta_pct: calcDeltaPct(netCents, prevNetCents),
      savings_rate_pct: savingsRatePct,
      avg_bucket_net_cents: avgBucketNetCents,
      tx_count: totalTxCount,
      has_activity: totalTxCount > 0,
      best_bucket: bestBucket,
      worst_bucket: worstBucket,
    },
    available_categories: availableCategories,
    filters: {
      income_category: incomeCategoryFilter,
      expense_category: expenseCategoryFilter,
    },
  };
}

export function formatCashflowRangeLabel(startDate: string, endDate: string): string {
  const s = parseIsoDateUtcMs(startDate);
  const e = parseIsoDateUtcMs(endDate);
  if (s === null || e === null) return `${startDate} – ${endDate}`;
  const sd = new Date(s);
  const ed = new Date(e);
  if (sd.getUTCFullYear() === ed.getUTCFullYear()) {
    if (sd.getUTCMonth() === ed.getUTCMonth() && sd.getUTCDate() === ed.getUTCDate()) {
      return formatFullMonthDayYear(s);
    }
    return `${formatShortMonthDay(s)} – ${formatFullMonthDayYear(e)}`;
  }
  return `${formatFullMonthDayYear(s)} – ${formatFullMonthDayYear(e)}`;
}
