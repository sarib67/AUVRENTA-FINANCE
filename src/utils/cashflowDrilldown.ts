export interface CashflowTxInput {
  id: number;
  account_id: number;
  account_name?: string;
  reference_code: string;
  title: string;
  category: string;
  amount_cents: number;
  type: string;
  payment_method: string;
  status: string;
  occurred_at: string;
}

export interface CashflowCategoryBreakdown {
  category: string;
  inflow_cents: number;
  outflow_cents: number;
  net_cents: number;
  tx_count: number;
}

export interface MonthlyCashflowBucket {
  month: string; // YYYY-MM
  label: string; // e.g. Dec 2026
  shortLabel: string; // e.g. Dec
  inflow_cents: number;
  outflow_cents: number;
  net_cents: number;
  tx_count: number;
  categories: CashflowCategoryBreakdown[];
}

export interface CategoryVarianceRow {
  category: string;
  primary_cents: number;
  compare_cents: number;
  delta_cents: number;
  delta_pct: number;
  flow: 'inflow' | 'outflow';
}

export interface MonthlyComparisonSummary {
  primary: MonthlyCashflowBucket;
  compare: MonthlyCashflowBucket | null;
  inflow_delta_cents: number;
  inflow_delta_pct: number;
  outflow_delta_cents: number;
  outflow_delta_pct: number;
  net_delta_cents: number;
  net_delta_pct: number;
  category_variances: CategoryVarianceRow[];
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pctDelta(current: number, previous: number): number {
  if (previous === 0) return current === 0 ? 0 : 100;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

function toMonthKey(dateIso: string): string | null {
  if (!dateIso || dateIso.length < 7) return null;
  const match = /^(\d{4})-(\d{2})/.exec(dateIso.trim());
  if (!match) return null;
  return `${match[1]}-${match[2]}`;
}

function formatMonthLabels(monthKey: string): { label: string; shortLabel: string } {
  const [y, m] = monthKey.split('-').map(Number);
  const name = MONTH_SHORT[(m - 1 + 12) % 12] || monthKey;
  return { label: `${name} ${y}`, shortLabel: name };
}

export function isCashInflowType(type: string): boolean {
  return type === 'income' || type === 'deposit';
}

export function isCashOutflowType(type: string): boolean {
  return type === 'expense' || type === 'withdrawal';
}

export function buildMonthlyCashflowDrilldown(
  transactions: CashflowTxInput[],
  monthsCount = 12,
  nowMs = Date.now()
): MonthlyCashflowBucket[] {
  const count = Math.max(3, Math.min(24, Math.round(monthsCount)));
  const now = new Date(nowMs);
  const orderedKeys: string[] = [];

  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    orderedKeys.push(`${y}-${m}`);
  }

  const bucketMap = new Map<
    string,
    {
      inflow: number;
      outflow: number;
      txCount: number;
      cats: Map<string, CashflowCategoryBreakdown>;
    }
  >();

  for (const key of orderedKeys) {
    bucketMap.set(key, { inflow: 0, outflow: 0, txCount: 0, cats: new Map() });
  }

  for (const tx of transactions) {
    if (tx.status === 'failed') continue;
    const isIn = isCashInflowType(tx.type);
    const isOut = isCashOutflowType(tx.type);
    if (!isIn && !isOut) continue;

    const key = toMonthKey(tx.occurred_at);
    if (!key) continue;
    const bucket = bucketMap.get(key);
    if (!bucket) continue;

    const catName = (tx.category || 'Uncategorized').trim() || 'Uncategorized';
    let cat = bucket.cats.get(catName);
    if (!cat) {
      cat = { category: catName, inflow_cents: 0, outflow_cents: 0, net_cents: 0, tx_count: 0 };
      bucket.cats.set(catName, cat);
    }

    if (isIn) {
      bucket.inflow += tx.amount_cents;
      cat.inflow_cents += tx.amount_cents;
    } else {
      bucket.outflow += tx.amount_cents;
      cat.outflow_cents += tx.amount_cents;
    }
    cat.net_cents = cat.inflow_cents - cat.outflow_cents;
    cat.tx_count += 1;
    bucket.txCount += 1;
  }

  return orderedKeys.map((month) => {
    const raw = bucketMap.get(month)!;
    const labels = formatMonthLabels(month);
    const categories = Array.from(raw.cats.values()).sort(
      (a, b) => b.inflow_cents + b.outflow_cents - (a.inflow_cents + a.outflow_cents)
    );
    return {
      month,
      label: labels.label,
      shortLabel: labels.shortLabel,
      inflow_cents: raw.inflow,
      outflow_cents: raw.outflow,
      net_cents: raw.inflow - raw.outflow,
      tx_count: raw.txCount,
      categories,
    };
  });
}

export function compareCashflowMonths(
  buckets: MonthlyCashflowBucket[],
  primaryMonth: string,
  compareMonth: string | null,
  flowFilter: 'all' | 'inflow' | 'outflow' = 'all'
): MonthlyComparisonSummary | null {
  const primary = buckets.find((b) => b.month === primaryMonth) ?? buckets[buckets.length - 1];
  if (!primary) return null;
  const compare =
    compareMonth && compareMonth !== primary.month
      ? buckets.find((b) => b.month === compareMonth) ?? null
      : null;

  const pCats = new Map<string, CashflowCategoryBreakdown>();
  for (const c of primary.categories) pCats.set(c.category, c);
  const cCats = new Map<string, CashflowCategoryBreakdown>();
  if (compare) {
    for (const c of compare.categories) cCats.set(c.category, c);
  }

  const allCatNames = new Set<string>([...pCats.keys(), ...cCats.keys()]);
  const variances: CategoryVarianceRow[] = [];

  for (const name of allCatNames) {
    const pc = pCats.get(name);
    const cc = cCats.get(name);
    const pIn = pc?.inflow_cents ?? 0;
    const pOut = pc?.outflow_cents ?? 0;
    const cIn = cc?.inflow_cents ?? 0;
    const cOut = cc?.outflow_cents ?? 0;

    if (flowFilter === 'inflow' || (flowFilter === 'all' && pIn + cIn >= pOut + cOut)) {
      if (pIn > 0 || cIn > 0) {
        variances.push({
          category: name,
          primary_cents: pIn,
          compare_cents: cIn,
          delta_cents: pIn - cIn,
          delta_pct: pctDelta(pIn, cIn),
          flow: 'inflow',
        });
      }
    } else if (pOut > 0 || cOut > 0) {
      variances.push({
        category: name,
        primary_cents: pOut,
        compare_cents: cOut,
        delta_cents: pOut - cOut,
        delta_pct: pctDelta(pOut, cOut),
        flow: 'outflow',
      });
    }
  }

  variances.sort((a, b) => Math.max(b.primary_cents, b.compare_cents) - Math.max(a.primary_cents, a.compare_cents));

  return {
    primary,
    compare,
    inflow_delta_cents: compare ? primary.inflow_cents - compare.inflow_cents : 0,
    inflow_delta_pct: compare ? pctDelta(primary.inflow_cents, compare.inflow_cents) : 0,
    outflow_delta_cents: compare ? primary.outflow_cents - compare.outflow_cents : 0,
    outflow_delta_pct: compare ? pctDelta(primary.outflow_cents, compare.outflow_cents) : 0,
    net_delta_cents: compare ? primary.net_cents - compare.net_cents : 0,
    net_delta_pct: compare ? pctDelta(primary.net_cents, compare.net_cents) : 0,
    category_variances: variances.slice(0, 8),
  };
}

export interface DrilldownAvailableCategories {
  income: string[];
  expense: string[];
}

export function extractDrilldownCategories(buckets: MonthlyCashflowBucket[]): DrilldownAvailableCategories {
  const incomeMap = new Map<string, string>();
  const expenseMap = new Map<string, string>();

  for (const b of buckets) {
    for (const c of b.categories) {
      const label = (c.category || 'Uncategorized').trim() || 'Uncategorized';
      const key = label.toLowerCase();
      if (c.inflow_cents > 0 && !incomeMap.has(key)) incomeMap.set(key, label);
      if (c.outflow_cents > 0 && !expenseMap.has(key)) expenseMap.set(key, label);
    }
  }

  const sortAlpha = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
  return {
    income: Array.from(incomeMap.values()).sort(sortAlpha),
    expense: Array.from(expenseMap.values()).sort(sortAlpha),
  };
}

export function filterBucketsByCategoryTags(
  buckets: MonthlyCashflowBucket[],
  options: { incomeCategory?: string | null; expenseCategory?: string | null }
): MonthlyCashflowBucket[] {
  const inFilter = options.incomeCategory?.trim().toLowerCase() || '';
  const outFilter = options.expenseCategory?.trim().toLowerCase() || '';
  if (!inFilter && !outFilter) return buckets;

  return buckets.map((b) => {
    let inflow = 0;
    let outflow = 0;
    let txCount = 0;
    const nextCats: CashflowCategoryBreakdown[] = [];

    for (const c of b.categories) {
      const nameLower = ((c.category || 'Uncategorized').trim() || 'Uncategorized').toLowerCase();
      const matchedIn = !inFilter || nameLower === inFilter ? c.inflow_cents : 0;
      const matchedOut = !outFilter || nameLower === outFilter ? c.outflow_cents : 0;
      if (matchedIn === 0 && matchedOut === 0) continue;

      const totalCat = c.inflow_cents + c.outflow_cents;
      const matchedRatio = totalCat > 0 ? (matchedIn + matchedOut) / totalCat : 0;
      const approxCount = matchedRatio >= 0.999 ? c.tx_count : Math.max(1, Math.round(c.tx_count * matchedRatio));

      inflow += matchedIn;
      outflow += matchedOut;
      txCount += approxCount;
      nextCats.push({
        category: c.category,
        inflow_cents: matchedIn,
        outflow_cents: matchedOut,
        net_cents: matchedIn - matchedOut,
        tx_count: approxCount,
      });
    }

    nextCats.sort((a, bCat) => bCat.inflow_cents + bCat.outflow_cents - (a.inflow_cents + a.outflow_cents));

    return {
      ...b,
      inflow_cents: inflow,
      outflow_cents: outflow,
      net_cents: inflow - outflow,
      tx_count: txCount,
      categories: nextCats,
    };
  });
}

export function filterDrilldownTransactions(
  transactions: CashflowTxInput[],
  options: {
    month: string;
    flow?: 'all' | 'inflow' | 'outflow';
    category?: string | null;
    incomeCategory?: string | null;
    expenseCategory?: string | null;
  }
): CashflowTxInput[] {
  const flow = options.flow ?? 'all';
  const catLower = options.category?.trim().toLowerCase() || '';
  const inCatLower = options.incomeCategory?.trim().toLowerCase() || '';
  const outCatLower = options.expenseCategory?.trim().toLowerCase() || '';
  return transactions
    .filter((tx) => {
      if (tx.status === 'failed') return false;
      if (toMonthKey(tx.occurred_at) !== options.month) return false;
      const isIn = isCashInflowType(tx.type);
      const isOut = isCashOutflowType(tx.type);
      if (!isIn && !isOut) return false;
      if (flow === 'inflow' && !isIn) return false;
      if (flow === 'outflow' && !isOut) return false;
      const txCatLower = ((tx.category || 'Uncategorized').trim() || 'Uncategorized').toLowerCase();
      if (catLower && txCatLower !== catLower) return false;
      if (isIn && inCatLower && txCatLower !== inCatLower) return false;
      if (isOut && outCatLower && txCatLower !== outCatLower) return false;
      return true;
    })
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id - a.id);
}
