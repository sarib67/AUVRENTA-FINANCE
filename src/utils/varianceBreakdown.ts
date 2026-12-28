export type VarianceDrillKind =
  | 'outflow_spike'
  | 'inflow_drop'
  | 'negative_net'
  | 'category_spike'
  | 'revenue_delta'
  | 'expenses_delta'
  | 'net_cashflow';

export interface VarianceBreakdownTarget {
  kind: VarianceDrillKind;
  title: string;
  label: string;
  monthKey?: string;
  category?: string;
  severity?: 'elevated' | 'watch' | 'info';
  variancePct?: number;
  zScore?: number;
  impactCents?: number;
  scope?: string;
  days?: number;
}

export interface VarianceCategoryDriver {
  category: string;
  direction: 'inflow' | 'outflow';
  totalCents: number;
  txCount: number;
  sharePct: number;
  baselineAvgCents: number;
  deltaCents: number;
}

export interface VarianceLineItem {
  id: number;
  referenceCode: string;
  title: string;
  category: string;
  accountName: string;
  accountType: string;
  type: 'income' | 'expense' | 'transfer' | 'investment' | 'withdrawal' | 'deposit';
  direction: 'inflow' | 'outflow';
  amountCents: number;
  signedAmountCents: number;
  paymentMethod: string;
  status: string;
  description: string;
  occurredAt: string;
  sharePct: number;
}

export interface VarianceBreakdownResponse {
  currency: string;
  scope: string;
  mode: 'month' | 'period';
  periodLabel: string;
  monthKey: string | null;
  kind: VarianceDrillKind;
  directionFilter: 'inflow' | 'outflow' | 'all';
  windowStart: string;
  windowEnd: string;
  comparisonLabel: string;
  summary: {
    selectedTotalCents: number;
    baselineAvgCents: number;
    deltaCents: number;
    variancePct: number;
    totalInflowCents: number;
    totalOutflowCents: number;
    netCents: number;
    transactionCount: number;
    inflowCount: number;
    outflowCount: number;
  };
  categories: VarianceCategoryDriver[];
  items: VarianceLineItem[];
}

export type VarianceSortKey = 'amount_desc' | 'date_desc' | 'title_asc';

export function filterAndSortVarianceItems(
  items: VarianceLineItem[],
  opts: {
    search?: string;
    direction?: 'all' | 'inflow' | 'outflow';
    category?: string | null;
    sortBy?: VarianceSortKey;
  }
): VarianceLineItem[] {
  const q = (opts.search || '').trim().toLowerCase();
  const dir = opts.direction || 'all';
  const cat = opts.category ? opts.category.trim().toLowerCase() : null;
  const sortBy = opts.sortBy || 'amount_desc';

  const filtered = items.filter((item) => {
    if (dir !== 'all' && item.direction !== dir) return false;
    if (cat && item.category.trim().toLowerCase() !== cat) return false;
    if (q) {
      const hay = `${item.title} ${item.category} ${item.accountName} ${item.referenceCode} ${item.description}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return filtered.slice().sort((a, b) => {
    if (sortBy === 'date_desc') {
      return b.occurredAt.localeCompare(a.occurredAt) || b.amountCents - a.amountCents;
    }
    if (sortBy === 'title_asc') {
      return a.title.localeCompare(b.title) || b.amountCents - a.amountCents;
    }
    return b.amountCents - a.amountCents || b.occurredAt.localeCompare(a.occurredAt);
  });
}

export function buildVarianceBreakdownQuery(target: VarianceBreakdownTarget): string {
  const params = new URLSearchParams();
  params.set('kind', target.kind);
  if (target.monthKey) params.set('month', target.monthKey);
  if (target.category) params.set('category', target.category);
  if (target.scope) params.set('scope', target.scope);
  if (target.days) params.set('days', String(target.days));
  return params.toString();
}

export function csvEscape(value: string | number): string {
  const raw = String(value ?? '');
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildVarianceCsv(
  periodLabel: string,
  title: string,
  items: VarianceLineItem[],
  currency: string
): string {
  const header = [
    'Period',
    'Variance Signal',
    'Date',
    'Reference',
    'Title',
    'Category',
    'Account',
    'Direction',
    'Status',
    `Amount (${currency})`,
    'Share (%)',
  ].join(',');

  const rows = items.map((item) => {
    const major = (item.signedAmountCents / 100).toFixed(2);
    return [
      csvEscape(periodLabel),
      csvEscape(title),
      csvEscape(item.occurredAt.slice(0, 10)),
      csvEscape(item.referenceCode),
      csvEscape(item.title),
      csvEscape(item.category),
      csvEscape(item.accountName),
      csvEscape(item.direction),
      csvEscape(item.status),
      csvEscape(major),
      csvEscape(item.sharePct.toFixed(1)),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

export function deriveDefaultDirectionForKind(kind: VarianceDrillKind): 'all' | 'inflow' | 'outflow' {
  if (kind === 'outflow_spike' || kind === 'category_spike' || kind === 'expenses_delta') {
    return 'outflow';
  }
  if (kind === 'inflow_drop' || kind === 'revenue_delta') {
    return 'inflow';
  }
  return 'all';
}

export function parseMonthKeyFromAnomalyId(id: string): string | null {
  const m = /(\d{4}-\d{2})/.exec(id);
  return m ? m[1] : null;
}

export function formatShortTxDate(raw: string): string {
  if (!raw) return '—';
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T') + (raw.endsWith('Z') ? '' : 'Z');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
