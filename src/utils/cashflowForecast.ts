export type ForecastScenario = 'conservative' | 'base' | 'growth' | 'stress';

export interface HistoricalMonthlyPoint {
  label?: string;
  cash_in: number;
  cash_out: number;
}

export interface ForecastScenarioConfig {
  id: ForecastScenario;
  label: string;
  shortLabel: string;
  description: string;
  inflowMultiplier: number;
  outflowMultiplier: number;
  monthlyInflowGrowthRate: number;
  monthlyOutflowGrowthRate: number;
  stroke: string;
}

export const FORECAST_SCENARIOS: Record<ForecastScenario, ForecastScenarioConfig> = {
  base: {
    id: 'base',
    label: 'Base Case',
    shortLabel: 'Base Case',
    description: 'Extrapolates trailing inflow and burn run-rates with gentle linear momentum.',
    inflowMultiplier: 1.0,
    outflowMultiplier: 1.0,
    monthlyInflowGrowthRate: 0.015,
    monthlyOutflowGrowthRate: 0.006,
    stroke: '#171717',
  },
  conservative: {
    id: 'conservative',
    label: 'Conservative',
    shortLabel: 'Conservative',
    description: 'Assumes flat revenue retention (-5% inflow buffer) and disciplined opex pacing.',
    inflowMultiplier: 0.95,
    outflowMultiplier: 0.98,
    monthlyInflowGrowthRate: 0.004,
    monthlyOutflowGrowthRate: 0.004,
    stroke: '#8E744B',
  },
  growth: {
    id: 'growth',
    label: 'Accelerated Growth',
    shortLabel: 'Growth (+18%)',
    description: 'Models +18% top-line expansion with +8% variable delivery and hiring spend.',
    inflowMultiplier: 1.18,
    outflowMultiplier: 1.08,
    monthlyInflowGrowthRate: 0.028,
    monthlyOutflowGrowthRate: 0.012,
    stroke: '#186F50',
  },
  stress: {
    id: 'stress',
    label: 'Liquidity Stress',
    shortLabel: 'Stress (-20%)',
    description: 'Models a -20% client inflow contraction alongside +10% sticky cost pressure.',
    inflowMultiplier: 0.8,
    outflowMultiplier: 1.1,
    monthlyInflowGrowthRate: -0.01,
    monthlyOutflowGrowthRate: 0.01,
    stroke: '#B83232',
  },
};

export interface ForecastSyncedAdjustment {
  id: number | string;
  title: string;
  vendor: string;
  category: string;
  flowType: 'inflow' | 'outflow';
  amount: number;
  occurredAt: string;
  sourceType: 'email' | 'pdf';
}

export interface ForecastMonthPoint {
  monthIndex: number;
  monthKey: string;
  label: string;
  projectedInflow: number;
  projectedOutflow: number;
  projectedNet: number;
  projectedBalance: number;
  baseBalance: number;
  growthBalance: number;
  stressBalance: number;
  conservativeBalance: number;
  optimisticInflow: number;
  optimisticOutflow: number;
  optimisticNet: number;
  conservativeInflow: number;
  conservativeOutflow: number;
  conservativeNet: number;
  scenarioSpread: number;
  monthlyNetDelta: number;
  syncedInflowDelta: number;
  syncedOutflowDelta: number;
}

export interface ForecastThresholdDip {
  monthIndex: number;
  monthKey: string;
  label: string;
  projectedBalance: number;
  shortfall: number;
}

export interface CashflowComparisonSummary {
  optimisticTotalInflow: number;
  optimisticTotalOutflow: number;
  optimisticTotalNet: number;
  optimisticEndingBalance: number;
  conservativeTotalInflow: number;
  conservativeTotalOutflow: number;
  conservativeTotalNet: number;
  conservativeEndingBalance: number;
  endingBalanceSpread: number;
  avgMonthlyNetSpread: number;
}

export interface ForecastWhatIfAssumptions {
  newHiresCount: number;
  avgMonthlySalaryPerHire: number;
  hiringStartMonth: number; // 1-12
  opexDeltaPct: number; // -50 to +100
  revenueDeltaPct: number; // -50 to +100
  oneTimeCapex: number; // currency units (>= 0)
  capexMonth: number; // 1-12
}

export const DEFAULT_WHAT_IF: ForecastWhatIfAssumptions = {
  newHiresCount: 0,
  avgMonthlySalaryPerHire: 8500,
  hiringStartMonth: 2,
  opexDeltaPct: 0,
  revenueDeltaPct: 0,
  oneTimeCapex: 0,
  capexMonth: 4,
};

export function hasActiveWhatIf(w?: ForecastWhatIfAssumptions | null): boolean {
  if (!w) return false;
  return (
    (Number(w.newHiresCount) || 0) > 0 ||
    (Number(w.opexDeltaPct) || 0) !== 0 ||
    (Number(w.revenueDeltaPct) || 0) !== 0 ||
    (Number(w.oneTimeCapex) || 0) > 0
  );
}

export interface ForecastWhatIfDelta {
  endingBalanceDelta: number;
  monthlyBurnDelta: number;
  totalCapex: number;
  totalPayrollAdded: number;
}

export interface CashflowForecastResult {
  scenario: ForecastScenario;
  hasHistoricalActivity: boolean;
  startingBalance: number;
  baselineAvgInflow: number;
  baselineAvgOutflow: number;
  totalProjectedInflow: number;
  totalProjectedOutflow: number;
  totalProjectedNet: number;
  endingBalance: number;
  runwayMonths: number | null;
  safetyThreshold: number;
  minProjectedBalance: number;
  firstActiveDip: ForecastThresholdDip | null;
  firstConservativeDip: ForecastThresholdDip | null;
  activeDipMonths: ForecastThresholdDip[];
  syncedItemsApplied: number;
  syncedNetAdjustment: number;
  whatIfDelta?: ForecastWhatIfDelta;
  comparison: CashflowComparisonSummary;
  points: ForecastMonthPoint[];
}

function roundCurrency(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeWhatIf(raw?: ForecastWhatIfAssumptions): ForecastWhatIfAssumptions {
  if (!raw) return DEFAULT_WHAT_IF;
  const clamp = (val: number, min: number, max: number, fallback: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    newHiresCount: Math.round(clamp(raw.newHiresCount, 0, 50, 0)),
    avgMonthlySalaryPerHire: clamp(raw.avgMonthlySalaryPerHire, 0, 500_000, DEFAULT_WHAT_IF.avgMonthlySalaryPerHire),
    hiringStartMonth: Math.round(clamp(raw.hiringStartMonth, 1, 12, DEFAULT_WHAT_IF.hiringStartMonth)),
    opexDeltaPct: clamp(raw.opexDeltaPct, -50, 100, 0),
    revenueDeltaPct: clamp(raw.revenueDeltaPct, -50, 100, 0),
    oneTimeCapex: clamp(raw.oneTimeCapex, 0, 100_000_000, 0),
    capexMonth: Math.round(clamp(raw.capexMonth, 1, 12, DEFAULT_WHAT_IF.capexMonth)),
  };
}

function computeWeightedMonthlyRunRate(values: number[]): number {
  const nonZeroOrAll = values.length > 0 ? values : [0];
  if (nonZeroOrAll.length === 1) return Math.max(0, nonZeroOrAll[0]);
  let weightSum = 0;
  let weightedTotal = 0;
  for (let i = 0; i < nonZeroOrAll.length; i++) {
    const weight = i + 1;
    weightedTotal += Math.max(0, nonZeroOrAll[i]) * weight;
    weightSum += weight;
  }
  return weightSum > 0 ? weightedTotal / weightSum : 0;
}

function projectSeriesForScenario(
  avgInflow: number,
  avgOutflow: number,
  startingBalance: number,
  scenario: ForecastScenario,
  monthlyAdjustments: Array<{ inflowDelta: number; outflowDelta: number }>,
  whatIf: ForecastWhatIfAssumptions = DEFAULT_WHAT_IF
): Array<{ inflow: number; outflow: number; net: number; balance: number }> {
  const cfg = FORECAST_SCENARIOS[scenario];
  const revMult = Math.max(0, 1 + whatIf.revenueDeltaPct / 100);
  const opexMult = Math.max(0, 1 + whatIf.opexDeltaPct / 100);
  const monthlyHiringPayroll = whatIf.newHiresCount * whatIf.avgMonthlySalaryPerHire;

  let balance = startingBalance;
  const rows: Array<{ inflow: number; outflow: number; net: number; balance: number }> = [];

  for (let m = 1; m <= 12; m++) {
    // Subtle quarterly seasonality (+/- 2.5%) to mirror realistic B2B billing cycles
    const seasonality = 1 + Math.sin((m / 12) * Math.PI * 2) * 0.025;
    const inflowFactor = Math.pow(1 + cfg.monthlyInflowGrowthRate, m - 1);
    const outflowFactor = Math.pow(1 + cfg.monthlyOutflowGrowthRate, m - 1);
    const adj = monthlyAdjustments[m - 1] ?? { inflowDelta: 0, outflowDelta: 0 };

    const hiringAdd = whatIf.newHiresCount > 0 && m >= whatIf.hiringStartMonth ? monthlyHiringPayroll : 0;
    const capexAdd = whatIf.oneTimeCapex > 0 && m === whatIf.capexMonth ? whatIf.oneTimeCapex : 0;

    const inflow = roundCurrency(
      Math.max(0, avgInflow * cfg.inflowMultiplier * revMult * inflowFactor * seasonality + adj.inflowDelta)
    );
    const outflow = roundCurrency(
      Math.max(0, avgOutflow * cfg.outflowMultiplier * opexMult * outflowFactor + hiringAdd + capexAdd + adj.outflowDelta)
    );
    const net = roundCurrency(inflow - outflow);
    balance = roundCurrency(balance + net);

    rows.push({ inflow, outflow, net, balance });
  }
  return rows;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function build12MonthCashflowForecast(params: {
  monthlySeries: HistoricalMonthlyPoint[];
  startingBalance: number;
  scenario: ForecastScenario;
  nowMs?: number;
  safetyThreshold?: number;
  syncedAdjustments?: ForecastSyncedAdjustment[];
  whatIf?: ForecastWhatIfAssumptions;
}): CashflowForecastResult {
  const {
    monthlySeries,
    startingBalance,
    scenario,
    nowMs = Date.now(),
    safetyThreshold: rawThreshold = 0,
    syncedAdjustments = [],
    whatIf: rawWhatIf,
  } = params;
  const safeStarting = roundCurrency(Number.isFinite(startingBalance) ? startingBalance : 0);
  const safetyThreshold = roundCurrency(Math.max(0, Number.isFinite(rawThreshold) ? rawThreshold : 0));
  const whatIf = normalizeWhatIf(rawWhatIf);
  const whatIfActive = hasActiveWhatIf(whatIf);

  const now = new Date(nowMs);
  const monthBuckets = Array.from({ length: 12 }, (_, idx) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + idx + 1, 1));
    const yr = String(d.getUTCFullYear()).slice(-2);
    const mon = MONTH_SHORT[d.getUTCMonth()];
    const monthKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    return {
      monthIndex: idx + 1,
      monthKey,
      label: `${mon} '${yr}`,
      inflowDelta: 0,
      outflowDelta: 0,
    };
  });

  const monthKeyToIndex = new Map<string, number>();
  monthBuckets.forEach((b, idx) => monthKeyToIndex.set(b.monthKey, idx));

  let syncedItemsApplied = 0;
  let syncedNetAdjustment = 0;
  for (const adj of syncedAdjustments) {
    const amt = Math.max(0, Number(adj.amount || 0));
    if (amt <= 0) continue;
    const ms = Date.parse(adj.occurredAt || '');
    let targetIdx = 0;
    if (Number.isFinite(ms)) {
      const dt = new Date(ms);
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      if (monthKeyToIndex.has(key)) {
        targetIdx = monthKeyToIndex.get(key)!;
      }
    }
    if (adj.flowType === 'inflow') {
      monthBuckets[targetIdx].inflowDelta = roundCurrency(monthBuckets[targetIdx].inflowDelta + amt);
      syncedNetAdjustment = roundCurrency(syncedNetAdjustment + amt);
    } else {
      monthBuckets[targetIdx].outflowDelta = roundCurrency(monthBuckets[targetIdx].outflowDelta + amt);
      syncedNetAdjustment = roundCurrency(syncedNetAdjustment - amt);
    }
    syncedItemsApplied += 1;
  }

  const activeMonths = monthlySeries.filter((m) => (m.cash_in || 0) > 0 || (m.cash_out || 0) > 0);
  const hasHistoricalActivity =
    activeMonths.length > 0 || safeStarting > 0 || syncedItemsApplied > 0 || whatIfActive;

  if (!hasHistoricalActivity) {
    const emptyPoints: ForecastMonthPoint[] = monthBuckets.map((b) => ({
      monthIndex: b.monthIndex,
      monthKey: b.monthKey,
      label: b.label,
      projectedInflow: 0,
      projectedOutflow: 0,
      projectedNet: 0,
      projectedBalance: 0,
      baseBalance: 0,
      growthBalance: 0,
      stressBalance: 0,
      conservativeBalance: 0,
      optimisticInflow: 0,
      optimisticOutflow: 0,
      optimisticNet: 0,
      conservativeInflow: 0,
      conservativeOutflow: 0,
      conservativeNet: 0,
      scenarioSpread: 0,
      monthlyNetDelta: 0,
      syncedInflowDelta: 0,
      syncedOutflowDelta: 0,
    }));
    return {
      scenario,
      hasHistoricalActivity: false,
      startingBalance: 0,
      baselineAvgInflow: 0,
      baselineAvgOutflow: 0,
      totalProjectedInflow: 0,
      totalProjectedOutflow: 0,
      totalProjectedNet: 0,
      endingBalance: 0,
      runwayMonths: null,
      safetyThreshold,
      minProjectedBalance: 0,
      firstActiveDip: null,
      firstConservativeDip: null,
      activeDipMonths: [],
      syncedItemsApplied: 0,
      syncedNetAdjustment: 0,
      whatIfDelta: {
        endingBalanceDelta: 0,
        monthlyBurnDelta: 0,
        totalCapex: 0,
        totalPayrollAdded: 0,
      },
      comparison: {
        optimisticTotalInflow: 0,
        optimisticTotalOutflow: 0,
        optimisticTotalNet: 0,
        optimisticEndingBalance: 0,
        conservativeTotalInflow: 0,
        conservativeTotalOutflow: 0,
        conservativeTotalNet: 0,
        conservativeEndingBalance: 0,
        endingBalanceSpread: 0,
        avgMonthlyNetSpread: 0,
      },
      points: emptyPoints,
    };
  }

  // If accounts exist with starting liquidity but no transactions yet, derive a mild treasury yield baseline (0.25%/mo)
  const rawInflows =
    activeMonths.length > 0
      ? activeMonths.map((m) => Math.max(0, m.cash_in || 0))
      : [safeStarting > 0 ? safeStarting * 0.0025 : 0];
  const rawOutflows = activeMonths.length > 0 ? activeMonths.map((m) => Math.max(0, m.cash_out || 0)) : [0];

  const baselineAvgInflow = roundCurrency(computeWeightedMonthlyRunRate(rawInflows));
  const baselineAvgOutflow = roundCurrency(computeWeightedMonthlyRunRate(rawOutflows));

  const baseSeries = projectSeriesForScenario(baselineAvgInflow, baselineAvgOutflow, safeStarting, 'base', monthBuckets, whatIf);
  const conservativeSeries = projectSeriesForScenario(
    baselineAvgInflow,
    baselineAvgOutflow,
    safeStarting,
    'conservative',
    monthBuckets,
    whatIf
  );
  const growthSeries = projectSeriesForScenario(baselineAvgInflow, baselineAvgOutflow, safeStarting, 'growth', monthBuckets, whatIf);
  const stressSeries = projectSeriesForScenario(baselineAvgInflow, baselineAvgOutflow, safeStarting, 'stress', monthBuckets, whatIf);

  const selectedSeries =
    scenario === 'growth'
      ? growthSeries
      : scenario === 'stress'
        ? stressSeries
        : scenario === 'conservative'
          ? conservativeSeries
          : baseSeries;

  const selectedNoWhatIf = whatIfActive
    ? projectSeriesForScenario(baselineAvgInflow, baselineAvgOutflow, safeStarting, scenario, monthBuckets, DEFAULT_WHAT_IF)
    : selectedSeries;

  const points: ForecastMonthPoint[] = [];
  let runwayMonths: number | null = null;
  let totalProjectedInflow = 0;
  let totalProjectedOutflow = 0;
  let optimisticTotalInflow = 0;
  let optimisticTotalOutflow = 0;
  let conservativeTotalInflow = 0;
  let conservativeTotalOutflow = 0;
  let minProjectedBalance = Number.POSITIVE_INFINITY;
  const activeDipMonths: ForecastThresholdDip[] = [];
  let firstConservativeDip: ForecastThresholdDip | null = null;

  for (let i = 0; i < 12; i++) {
    const b = monthBuckets[i];
    const sel = selectedSeries[i];
    const opt = growthSeries[i];
    const cons = conservativeSeries[i];

    totalProjectedInflow = roundCurrency(totalProjectedInflow + sel.inflow);
    totalProjectedOutflow = roundCurrency(totalProjectedOutflow + sel.outflow);
    optimisticTotalInflow = roundCurrency(optimisticTotalInflow + opt.inflow);
    optimisticTotalOutflow = roundCurrency(optimisticTotalOutflow + opt.outflow);
    conservativeTotalInflow = roundCurrency(conservativeTotalInflow + cons.inflow);
    conservativeTotalOutflow = roundCurrency(conservativeTotalOutflow + cons.outflow);

    if (sel.balance < minProjectedBalance) {
      minProjectedBalance = sel.balance;
    }

    if (runwayMonths === null && sel.balance <= 0) {
      runwayMonths = i + 1;
    }

    if (safetyThreshold > 0 && sel.balance < safetyThreshold) {
      activeDipMonths.push({
        monthIndex: b.monthIndex,
        monthKey: b.monthKey,
        label: b.label,
        projectedBalance: sel.balance,
        shortfall: roundCurrency(safetyThreshold - sel.balance),
      });
    }

    if (safetyThreshold > 0 && !firstConservativeDip && cons.balance < safetyThreshold) {
      firstConservativeDip = {
        monthIndex: b.monthIndex,
        monthKey: b.monthKey,
        label: b.label,
        projectedBalance: cons.balance,
        shortfall: roundCurrency(safetyThreshold - cons.balance),
      };
    }

    points.push({
      monthIndex: b.monthIndex,
      monthKey: b.monthKey,
      label: b.label,
      projectedInflow: sel.inflow,
      projectedOutflow: sel.outflow,
      projectedNet: sel.net,
      projectedBalance: sel.balance,
      baseBalance: baseSeries[i].balance,
      growthBalance: opt.balance,
      stressBalance: stressSeries[i].balance,
      conservativeBalance: cons.balance,
      optimisticInflow: opt.inflow,
      optimisticOutflow: opt.outflow,
      optimisticNet: opt.net,
      conservativeInflow: cons.inflow,
      conservativeOutflow: cons.outflow,
      conservativeNet: cons.net,
      scenarioSpread: roundCurrency(opt.balance - cons.balance),
      monthlyNetDelta: roundCurrency(opt.net - cons.net),
      syncedInflowDelta: b.inflowDelta,
      syncedOutflowDelta: b.outflowDelta,
    });
  }

  const totalProjectedNet = roundCurrency(totalProjectedInflow - totalProjectedOutflow);
  const endingBalance = points[11]?.projectedBalance ?? safeStarting;
  const optimisticTotalNet = roundCurrency(optimisticTotalInflow - optimisticTotalOutflow);
  const optimisticEndingBalance = points[11]?.growthBalance ?? safeStarting;
  const conservativeTotalNet = roundCurrency(conservativeTotalInflow - conservativeTotalOutflow);
  const conservativeEndingBalance = points[11]?.conservativeBalance ?? safeStarting;
  const endingBalanceSpread = roundCurrency(optimisticEndingBalance - conservativeEndingBalance);
  const avgMonthlyNetSpread = roundCurrency((optimisticTotalNet - conservativeTotalNet) / 12);

  const baselineEnding = selectedNoWhatIf[11]?.balance ?? safeStarting;
  const baselineOutflowTotal = selectedNoWhatIf.reduce((sum, r) => sum + r.outflow, 0);
  const activeHireMonths = whatIf.newHiresCount > 0 ? Math.max(0, 12 - whatIf.hiringStartMonth + 1) : 0;
  const totalPayrollAdded = roundCurrency(activeHireMonths * whatIf.newHiresCount * whatIf.avgMonthlySalaryPerHire);
  const totalCapex = roundCurrency(whatIf.oneTimeCapex > 0 ? whatIf.oneTimeCapex : 0);
  const whatIfDelta: ForecastWhatIfDelta = {
    endingBalanceDelta: roundCurrency(endingBalance - baselineEnding),
    monthlyBurnDelta: roundCurrency((totalProjectedOutflow - baselineOutflowTotal) / 12),
    totalCapex,
    totalPayrollAdded,
  };

  return {
    scenario,
    hasHistoricalActivity: true,
    startingBalance: safeStarting,
    baselineAvgInflow,
    baselineAvgOutflow,
    totalProjectedInflow,
    totalProjectedOutflow,
    totalProjectedNet,
    endingBalance,
    runwayMonths,
    safetyThreshold,
    minProjectedBalance: Number.isFinite(minProjectedBalance) ? minProjectedBalance : safeStarting,
    firstActiveDip: activeDipMonths[0] ?? null,
    firstConservativeDip,
    activeDipMonths,
    syncedItemsApplied,
    syncedNetAdjustment,
    whatIfDelta,
    comparison: {
      optimisticTotalInflow,
      optimisticTotalOutflow,
      optimisticTotalNet,
      optimisticEndingBalance,
      conservativeTotalInflow,
      conservativeTotalOutflow,
      conservativeTotalNet,
      conservativeEndingBalance,
      endingBalanceSpread,
      avgMonthlyNetSpread,
    },
    points,
  };
}

