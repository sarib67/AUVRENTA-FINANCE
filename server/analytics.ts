import {
  calculateDeltaPct,
  calculateFinancialHealthScore,
  calculateProfitMarginPct,
} from '../src/utils/finance.ts';

export interface AnalyticsAccountRow {
  id: number;
  name: string;
  account_type: string;
  balance_cents: number;
  created_at?: string;
}

export interface AnalyticsTransactionRow {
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
  description?: string;
  occurred_at: string;
  created_at?: string;
}

export interface AnalyticsInvestmentRow {
  id?: number;
  symbol?: string;
  name?: string;
  category: string;
  quantity: number;
  avg_cost_cents: number;
  current_price_cents: number;
  day_change_pct?: number;
  is_demo?: number;
  created_at?: string;
}

const DAY_MS = 86_400_000;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseTimestampMs(raw: string | undefined): number {
  if (!raw) return NaN;
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T') + (raw.endsWith('Z') ? '' : 'Z');
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : Date.parse(raw);
}

function centsToUnits(cents: number): number {
  return Math.round((cents / 100) * 100) / 100;
}

function formatShortDate(ms: number): string {
  const d = new Date(ms);
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function sumByType(list: AnalyticsTransactionRow[], types: string[]): number {
  return list
    .filter((t) => types.includes(t.type) && t.status !== 'failed')
    .reduce((acc, t) => acc + t.amount_cents, 0);
}

function filterAccountsByScope(accounts: AnalyticsAccountRow[], scope: string): AnalyticsAccountRow[] {
  if (!scope || scope === 'all') return accounts;
  return accounts.filter((a) => a.account_type === scope || String(a.id) === scope);
}

function startOfUtcMonth(year: number, monthIndex: number): number {
  return Date.UTC(year, monthIndex, 1, 0, 0, 0, 0);
}

export function buildAnalyticsSnapshot(params: {
  accounts: AnalyticsAccountRow[];
  transactions: AnalyticsTransactionRow[];
  investments: AnalyticsInvestmentRow[];
  rangeDays?: number;
  scope?: string;
  nowMs?: number;
}) {
  const rangeDays = Math.max(1, Math.min(730, Math.round(params.rangeDays || 30)));
  const scope = params.scope || 'all';
  const nowMs = params.nowMs ?? Date.now();

  const filteredAccounts = filterAccountsByScope(params.accounts, scope);
  const accountIdSet = new Set(filteredAccounts.map((a) => a.id));
  const scopedTxs =
    scope === 'all' ? params.transactions : params.transactions.filter((t) => accountIdSet.has(t.account_id));

  const windowMs = rangeDays * DAY_MS;
  const cutoffMs = nowMs - windowMs;
  const prevCutoffMs = nowMs - windowMs * 2;

  const currentTxs = scopedTxs.filter((t) => {
    const ms = parseTimestampMs(t.occurred_at);
    return Number.isFinite(ms) && ms >= cutoffMs && ms <= nowMs + DAY_MS;
  });
  const previousTxs = scopedTxs.filter((t) => {
    const ms = parseTimestampMs(t.occurred_at);
    return Number.isFinite(ms) && ms >= prevCutoffMs && ms < cutoffMs;
  });

  const revenueCents = sumByType(currentTxs, ['income']);
  const prevRevenueCents = sumByType(previousTxs, ['income']);
  const expensesCents = sumByType(currentTxs, ['expense', 'withdrawal']);
  const prevExpensesCents = sumByType(previousTxs, ['expense', 'withdrawal']);
  const incomingCashCents = sumByType(currentTxs, ['income', 'deposit']);
  const prevIncomingCashCents = sumByType(previousTxs, ['income', 'deposit']);
  const outgoingCashCents = sumByType(currentTxs, ['expense', 'withdrawal']);
  const prevOutgoingCashCents = sumByType(previousTxs, ['expense', 'withdrawal']);

  const netProfitCents = revenueCents - expensesCents;
  const prevProfitCents = prevRevenueCents - prevExpensesCents;
  const netCashFlowCents = incomingCashCents - outgoingCashCents;
  const prevCashFlowCents = prevIncomingCashCents - prevOutgoingCashCents;

  const totalAssetsCents = filteredAccounts
    .filter((a) => a.balance_cents > 0)
    .reduce((acc, a) => acc + a.balance_cents, 0);
  const liabilitiesCents = filteredAccounts
    .filter((a) => a.balance_cents < 0)
    .reduce((acc, a) => acc + Math.abs(a.balance_cents), 0);

  const netBalanceChangeCents = incomingCashCents - outgoingCashCents;
  const priorAssetsCents =
    filteredAccounts.length === 0 ? 0 : Math.max(0, totalAssetsCents - netBalanceChangeCents);
  const assetsDeltaPct =
    filteredAccounts.length === 0 || netBalanceChangeCents === 0
      ? 0
      : calculateDeltaPct(totalAssetsCents, priorAssetsCents);

  const includeInvestments = scope === 'all' || scope === 'investment';
  const investmentHoldingsCents = includeInvestments
    ? params.investments.reduce((acc, i) => acc + Math.round(i.quantity * i.current_price_cents), 0)
    : 0;

  const targetRevenueCents = 24000000;
  const health = calculateFinancialHealthScore({
    revenueCents,
    expensesCents,
    totalAssetsCents,
    liabilitiesCents,
    targetRevenueCents,
  });

  const prevHealth = calculateFinancialHealthScore({
    revenueCents: prevRevenueCents,
    expensesCents: prevExpensesCents,
    totalAssetsCents: priorAssetsCents,
    liabilitiesCents,
    targetRevenueCents,
  });

  const hasAnyFinancialState =
    filteredAccounts.length > 0 || scopedTxs.length > 0 || investmentHoldingsCents > 0;
  const trendPoints = hasAnyFinancialState ? health.score - prevHealth.score : 0;

  // Real financial distribution across active balances, period flows & investments (only > 0 slices)
  const operatingCashCents = filteredAccounts
    .filter((a) => a.account_type === 'current' && a.balance_cents > 0)
    .reduce((acc, a) => acc + a.balance_cents, 0);
  const savingsCents = filteredAccounts
    .filter((a) => (a.account_type === 'savings' || a.account_type === 'fixed_deposit') && a.balance_cents > 0)
    .reduce((acc, a) => acc + a.balance_cents, 0);
  const investmentAcctCents = filteredAccounts
    .filter((a) => a.account_type === 'investment' && a.balance_cents > 0)
    .reduce((acc, a) => acc + a.balance_cents, 0);

  const rawDistribution = [
    { name: 'Operating Cash', value_cents: operatingCashCents },
    { name: 'Savings', value_cents: savingsCents },
    { name: 'Investments', value_cents: investmentAcctCents + investmentHoldingsCents },
    { name: 'Income', value_cents: revenueCents },
    { name: 'Expenses', value_cents: expensesCents },
    { name: 'Liabilities', value_cents: liabilitiesCents },
  ];
  const distribution = rawDistribution.filter((item) => item.value_cents > 0);

  // Expense by category (strictly from real expenses)
  const catMap: Record<string, number> = {};
  for (const tx of currentTxs) {
    if ((tx.type === 'expense' || tx.type === 'withdrawal') && tx.status !== 'failed') {
      catMap[tx.category] = (catMap[tx.category] || 0) + tx.amount_cents;
    }
  }
  const expenseByCategory = Object.entries(catMap)
    .map(([category, amount_cents]) => ({ category, amount_cents }))
    .sort((a, b) => b.amount_cents - a.amount_cents);

  // Real time-series buckets across the requested range
  interface BucketDef {
    label: string;
    startMs: number;
    endMs: number;
  }
  const buckets: BucketDef[] = [];
  const nowDate = new Date(nowMs);

  if (rangeDays <= 14) {
    const count = Math.max(2, rangeDays);
    const todayEnd = Date.UTC(
      nowDate.getUTCFullYear(),
      nowDate.getUTCMonth(),
      nowDate.getUTCDate() + 1,
      0,
      0,
      0,
      0
    );
    for (let i = count - 1; i >= 0; i--) {
      const endMs = todayEnd - i * DAY_MS;
      const startMs = endMs - DAY_MS;
      buckets.push({
        label: formatShortDate(startMs),
        startMs,
        endMs,
      });
    }
  } else if (rangeDays >= 180) {
    const monthCount = rangeDays >= 300 ? 12 : 8;
    const curY = nowDate.getUTCFullYear();
    const curM = nowDate.getUTCMonth();
    for (let i = monthCount - 1; i >= 0; i--) {
      const startMs = startOfUtcMonth(curY, curM - i);
      const endMs = startOfUtcMonth(curY, curM - i + 1);
      const d = new Date(startMs);
      const label =
        monthCount === 12
          ? `${MONTH_NAMES[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`
          : MONTH_NAMES[d.getUTCMonth()];
      buckets.push({ label, startMs, endMs });
    }
  } else {
    const count = rangeDays <= 35 ? 6 : 8;
    const stepMs = windowMs / count;
    for (let i = 0; i < count; i++) {
      const startMs = cutoffMs + i * stepMs;
      const endMs = i === count - 1 ? nowMs + 1 : cutoffMs + (i + 1) * stepMs;
      buckets.push({
        label: formatShortDate(endMs - 1),
        startMs,
        endMs,
      });
    }
  }

  const bucketed = buckets.map((b) => {
    const inRange = (txList: AnalyticsTransactionRow[], start: number, end: number) =>
      txList.filter((t) => {
        const ms = parseTimestampMs(t.occurred_at);
        return Number.isFinite(ms) && ms >= start && ms < end;
      });

    const curSlice = inRange(scopedTxs, b.startMs, b.endMs);
    const prevSlice = inRange(scopedTxs, b.startMs - windowMs, b.endMs - windowMs);

    const revCents = sumByType(curSlice, ['income']);
    const prevRevCents = sumByType(prevSlice, ['income']);
    const expCents = sumByType(curSlice, ['expense', 'withdrawal']);
    const prevExpCents = sumByType(prevSlice, ['expense', 'withdrawal']);
    const inCents = sumByType(curSlice, ['income', 'deposit']);
    const prevInCents = sumByType(prevSlice, ['income', 'deposit']);
    const outCents = sumByType(curSlice, ['expense', 'withdrawal']);
    const prevOutCents = sumByType(prevSlice, ['expense', 'withdrawal']);

    const profitCents = revCents - expCents;
    const prevPftCents = prevRevCents - prevExpCents;
    const cfCents = inCents - outCents;
    const prevCfCents = prevInCents - prevOutCents;

    return {
      label: b.label,
      revCents,
      prevRevCents,
      expCents,
      prevExpCents,
      profitCents,
      prevPftCents,
      inCents,
      outCents,
      cfCents,
      prevCfCents,
    };
  });

  // Walk backwards from current totalAssetsCents so Asset Base timeline reflects real cash deltas
  const assetsPerBucketCents = new Array<number>(bucketed.length).fill(0);
  if (filteredAccounts.length > 0 && bucketed.length > 0) {
    let runningBalanceCents = totalAssetsCents;
    for (let i = bucketed.length - 1; i >= 0; i--) {
      assetsPerBucketCents[i] = Math.max(0, runningBalanceCents);
      runningBalanceCents -= bucketed[i].cfCents;
    }
  }

  const monthlySeries = bucketed.map((b, i) => ({
    label: b.label,
    revenue: centsToUnits(b.revCents),
    previous_revenue: centsToUnits(b.prevRevCents),
    expenses: centsToUnits(b.expCents),
    previous_expenses: centsToUnits(b.prevExpCents),
    profit: centsToUnits(b.profitCents),
    previous_profit: centsToUnits(b.prevPftCents),
    cash_in: centsToUnits(b.inCents),
    cash_out: centsToUnits(b.outCents),
    cashflow: centsToUnits(b.cfCents),
    previous_cashflow: centsToUnits(b.prevCfCents),
    assets: centsToUnits(assetsPerBucketCents[i]),
  }));

  // 7-point KPI sparklines grounded strictly in real data across the current period
  const sparkCount = 7;
  const sparkStepMs = windowMs / sparkCount;
  const sparkBuckets = Array.from({ length: sparkCount }, (_, i) => {
    const startMs = cutoffMs + i * sparkStepMs;
    const endMs = i === sparkCount - 1 ? nowMs + 1 : cutoffMs + (i + 1) * sparkStepMs;
    const slice = scopedTxs.filter((t) => {
      const ms = parseTimestampMs(t.occurred_at);
      return Number.isFinite(ms) && ms >= startMs && ms < endMs;
    });
    const rev = sumByType(slice, ['income']);
    const exp = sumByType(slice, ['expense', 'withdrawal']);
    const cashIn = sumByType(slice, ['income', 'deposit']);
    const cashOut = sumByType(slice, ['expense', 'withdrawal']);
    return {
      rev,
      exp,
      profit: rev - exp,
      cashflow: cashIn - cashOut,
    };
  });

  const sparkAssets = new Array<number>(sparkCount).fill(0);
  if (filteredAccounts.length > 0) {
    let running = totalAssetsCents;
    for (let i = sparkCount - 1; i >= 0; i--) {
      sparkAssets[i] = Math.max(0, centsToUnits(running));
      running -= sparkBuckets[i].cashflow;
    }
  }

  return {
    kpis: {
      total_assets_cents: totalAssetsCents,
      assets_delta_pct: assetsDeltaPct,
      total_revenue_cents: revenueCents,
      yearly_revenue_cents: Math.round((revenueCents * 365) / rangeDays),
      revenue_delta_pct: calculateDeltaPct(revenueCents, prevRevenueCents),
      total_expenses_cents: expensesCents,
      expenses_delta_pct: calculateDeltaPct(expensesCents, prevExpensesCents),
      net_profit_cents: netProfitCents,
      profit_margin_pct: calculateProfitMarginPct(revenueCents, expensesCents),
      profit_delta_pct: calculateDeltaPct(netProfitCents, prevProfitCents),
      incoming_cash_cents: incomingCashCents,
      outgoing_cash_cents: outgoingCashCents,
      net_cashflow_cents: netCashFlowCents,
      cashflow_delta_pct: calculateDeltaPct(netCashFlowCents, prevCashFlowCents),
      sparklines: {
        assets: sparkAssets,
        revenue: sparkBuckets.map((s) => centsToUnits(s.rev)),
        expenses: sparkBuckets.map((s) => centsToUnits(s.exp)),
        profit: sparkBuckets.map((s) => centsToUnits(s.profit)),
        cashflow: sparkBuckets.map((s) => centsToUnits(s.cashflow)),
      },
    },
    health: {
      ...health,
      trend_points: trendPoints,
      monthly_performance_pct: calculateDeltaPct(revenueCents, prevRevenueCents),
    },
    distribution,
    expense_by_category: expenseByCategory,
    monthly_series: monthlySeries,
    recent_activity: scopedTxs.slice(0, 8),
    accounts_count: filteredAccounts.length,
    transactions_count: scopedTxs.length,
  };
}

export function buildRevenuePeriodSeries(params: {
  accounts: AnalyticsAccountRow[];
  transactions: AnalyticsTransactionRow[];
  period: string;
  scope?: string;
  nowMs?: number;
}): {
  period: string;
  series: Array<{ label: string; current: number; previous: number }>;
} {
  const period = params.period || 'monthly';
  const scope = params.scope || 'all';
  const nowMs = params.nowMs ?? Date.now();
  const filteredAccounts = filterAccountsByScope(params.accounts, scope);
  const accountIdSet = new Set(filteredAccounts.map((a) => a.id));
  const scopedIncome = params.transactions.filter(
    (t) =>
      (scope === 'all' || accountIdSet.has(t.account_id)) &&
      t.type === 'income' &&
      t.status !== 'failed'
  );

  const sumBetween = (startMs: number, endMs: number): number =>
    centsToUnits(
      scopedIncome
        .filter((t) => {
          const ms = parseTimestampMs(t.occurred_at);
          return Number.isFinite(ms) && ms >= startMs && ms < endMs;
        })
        .reduce((acc, t) => acc + t.amount_cents, 0)
    );

  const nowDate = new Date(nowMs);
  const todayStart = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
  const todayEnd = todayStart + DAY_MS;

  if (period === 'daily') {
    const series = Array.from({ length: 7 }, (_, i) => {
      const offset = 6 - i;
      const startMs = todayEnd - (offset + 1) * DAY_MS;
      const endMs = todayEnd - offset * DAY_MS;
      const dayDate = new Date(startMs);
      return {
        label: DAY_SHORT_NAMES[dayDate.getUTCDay()],
        current: sumBetween(startMs, endMs),
        previous: sumBetween(startMs - 7 * DAY_MS, endMs - 7 * DAY_MS),
      };
    });
    return { period, series };
  }

  if (period === 'weekly') {
    const series = Array.from({ length: 4 }, (_, i) => {
      const offset = 3 - i;
      const endMs = todayEnd - offset * 7 * DAY_MS;
      const startMs = endMs - 7 * DAY_MS;
      return {
        label: `Wk ${i + 1}`,
        current: sumBetween(startMs, endMs),
        previous: sumBetween(startMs - 28 * DAY_MS, endMs - 28 * DAY_MS),
      };
    });
    return { period, series };
  }

  if (period === 'quarterly') {
    const curYear = nowDate.getUTCFullYear();
    const curQuarter = Math.floor(nowDate.getUTCMonth() / 3); // 0..3
    const series = Array.from({ length: 4 }, (_, i) => {
      const qOffset = 3 - i;
      const totalQ = curYear * 4 + curQuarter - qOffset;
      const y = Math.floor(totalQ / 4);
      const q = ((totalQ % 4) + 4) % 4;
      const startMs = startOfUtcMonth(y, q * 3);
      const endMs = startOfUtcMonth(y, q * 3 + 3);
      const prevTotalQ = totalQ - 1;
      const prevY = Math.floor(prevTotalQ / 4);
      const prevQ = ((prevTotalQ % 4) + 4) % 4;
      const prevStartMs = startOfUtcMonth(prevY, prevQ * 3);
      const prevEndMs = startOfUtcMonth(prevY, prevQ * 3 + 3);
      return {
        label: `Q${q + 1} '${String(y).slice(2)}`,
        current: sumBetween(startMs, endMs),
        previous: sumBetween(prevStartMs, prevEndMs),
      };
    });
    return { period, series };
  }

  if (period === 'yearly') {
    const curYear = nowDate.getUTCFullYear();
    const series = Array.from({ length: 5 }, (_, i) => {
      const y = curYear - (4 - i);
      return {
        label: String(y),
        current: sumBetween(Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1)),
        previous: sumBetween(Date.UTC(y - 1, 0, 1), Date.UTC(y, 0, 1)),
      };
    });
    return { period, series };
  }

  // Default: monthly (trailing 8 calendar months ending in current month)
  const curY = nowDate.getUTCFullYear();
  const curM = nowDate.getUTCMonth();
  const series = Array.from({ length: 8 }, (_, i) => {
    const offset = 7 - i;
    const startMs = startOfUtcMonth(curY, curM - offset);
    const endMs = startOfUtcMonth(curY, curM - offset + 1);
    const prevStartMs = startOfUtcMonth(curY, curM - offset - 1);
    const prevEndMs = startMs;
    const d = new Date(startMs);
    return {
      label: MONTH_NAMES[d.getUTCMonth()],
      current: sumBetween(startMs, endMs),
      previous: sumBetween(prevStartMs, prevEndMs),
    };
  });

  return { period: 'monthly', series };
}

export function buildInvestmentsSummary(params: {
  holdings: AnalyticsInvestmentRow[];
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);

  let totalValueCents = 0;
  let totalCostCents = 0;
  const byCategory: Record<string, number> = {};

  const enriched = params.holdings.map((h) => {
    const marketValue = Math.round(h.quantity * h.current_price_cents);
    const costBasis = Math.round(h.quantity * h.avg_cost_cents);
    const unrealisedPnl = marketValue - costBasis;
    const returnPct = costBasis > 0 ? Math.round(((marketValue - costBasis) / costBasis) * 1000) / 10 : 0;
    totalValueCents += marketValue;
    totalCostCents += costBasis;
    byCategory[h.category] = (byCategory[h.category] || 0) + marketValue;
    return {
      ...h,
      market_value_cents: marketValue,
      cost_basis_cents: costBasis,
      unrealised_pnl_cents: unrealisedPnl,
      return_pct: returnPct,
    };
  });

  const allocation = Object.entries(byCategory).map(([category, value_cents]) => ({
    category,
    value_cents,
    percentage: totalValueCents > 0 ? Math.round((value_cents / totalValueCents) * 1000) / 10 : 0,
  }));

  let historicalPerformance: Array<{ month: string; portfolio: number; benchmark: number }> = [];
  if (enriched.length > 0) {
    const curY = nowDate.getUTCFullYear();
    const curM = nowDate.getUTCMonth();
    historicalPerformance = Array.from({ length: 6 }, (_, idx) => {
      const offset = 5 - idx;
      const monthStart = startOfUtcMonth(curY, curM - offset);
      const monthEnd = startOfUtcMonth(curY, curM - offset + 1);
      const label = MONTH_NAMES[new Date(monthStart).getUTCMonth()];

      let monthPortfolio = 0;
      let monthCostBasis = 0;
      for (const h of enriched) {
        const createdMs = parseTimestampMs(h.created_at);
        const existedInMonth = !Number.isFinite(createdMs) || createdMs < monthEnd;
        if (!existedInMonth) continue;

        monthCostBasis += h.cost_basis_cents;
        if (idx === 5) {
          monthPortfolio += h.market_value_cents;
        } else {
          // Interpolate linearly from cost basis at creation to current mark today
          const originMs = Number.isFinite(createdMs) ? Math.min(createdMs, monthStart) : startOfUtcMonth(curY, curM - 5);
          const totalSpan = Math.max(DAY_MS, nowMs - originMs);
          const elapsed = Math.max(0, Math.min(totalSpan, monthEnd - originMs));
          const t = elapsed / totalSpan;
          monthPortfolio += Math.round(h.cost_basis_cents + (h.market_value_cents - h.cost_basis_cents) * t);
        }
      }

      return {
        month: label,
        portfolio: monthPortfolio,
        benchmark: monthCostBasis,
      };
    });
  }

  return {
    summary: {
      total_value_cents: totalValueCents,
      total_cost_cents: totalCostCents,
      unrealised_pnl_cents: totalValueCents - totalCostCents,
      return_pct:
        totalCostCents > 0 ? Math.round(((totalValueCents - totalCostCents) / totalCostCents) * 1000) / 10 : 0,
      is_demo_data: false,
    },
    holdings: enriched,
    allocation,
    historical_performance: historicalPerformance,
  };
}
