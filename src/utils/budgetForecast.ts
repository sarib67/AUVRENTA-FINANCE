import type { CashflowForecastResult, ForecastMonthPoint } from './cashflowForecast';

export type BudgetPresetId = 'strict' | 'balanced' | 'expansion' | 'custom';

export interface BudgetPresetDefinition {
  id: Exclude<BudgetPresetId, 'custom'>;
  label: string;
  shortLabel: string;
  description: string;
  revenueTargetMultiplier: number;
  expenseCapMultiplier: number;
  revenueGrowthPct: number;
  expenseGrowthPct: number;
  volatilitySpreadPct: number;
}

export const BUDGET_PRESETS: Record<Exclude<BudgetPresetId, 'custom'>, BudgetPresetDefinition> = {
  strict: {
    id: 'strict',
    label: 'Strict Cost Cap',
    shortLabel: 'Strict Cap',
    description: 'Tightens operating budget 10% below trailing burn to maximize reserve accretion.',
    revenueTargetMultiplier: 0.98,
    expenseCapMultiplier: 0.9,
    revenueGrowthPct: 0.5,
    expenseGrowthPct: 0.2,
    volatilitySpreadPct: 8,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced Plan',
    shortLabel: 'Balanced',
    description: 'Aligns monthly revenue target (+5%) and opex ceiling (+2%) with trailing momentum.',
    revenueTargetMultiplier: 1.05,
    expenseCapMultiplier: 1.02,
    revenueGrowthPct: 1.2,
    expenseGrowthPct: 0.5,
    volatilitySpreadPct: 12,
  },
  expansion: {
    id: 'expansion',
    label: 'Growth Budget',
    shortLabel: 'Expansion',
    description: 'Funds +15% hiring and acquisition spend against an ambitious +15% revenue plan.',
    revenueTargetMultiplier: 1.15,
    expenseCapMultiplier: 1.15,
    revenueGrowthPct: 2.2,
    expenseGrowthPct: 1.0,
    volatilitySpreadPct: 16,
  },
};

export const BUDGET_PRESET_ORDER: Array<Exclude<BudgetPresetId, 'custom'>> = [
  'strict',
  'balanced',
  'expansion',
];

export interface BudgetPlanConfig {
  presetId: BudgetPresetId;
  monthlyRevenueTarget: number;
  monthlyExpenseBudget: number;
  revenueGrowthPct: number;
  expenseGrowthPct: number;
  volatilitySpreadPct: number;
}

export interface BudgetForecastMonth {
  monthIndex: number;
  monthKey: string;
  label: string;
  predictedInflow: number;
  predictedOutflow: number;
  predictedNet: number;
  predictedEndingCash: number;
  budgetRevenueTarget: number;
  budgetExpenseCap: number;
  budgetNetTarget: number;
  revenueVariance: number;
  revenueVariancePct: number;
  expenseVariance: number;
  expenseVariancePct: number;
  netVariance: number;
  confidenceLowCash: number;
  confidenceHighCash: number;
  confidenceRange: [number, number];
  isOverBudget: boolean;
  isBelowRevenueTarget: boolean;
  isBudgetHealthy: boolean;
  syncedInflowDelta: number;
  syncedOutflowDelta: number;
}

export interface BudgetForecastSummary {
  totalPredictedInflow: number;
  totalPredictedOutflow: number;
  totalPredictedNet: number;
  endingCash: number;
  totalBudgetRevenue: number;
  totalBudgetExpense: number;
  totalBudgetNet: number;
  totalRevenueVariance: number;
  totalExpenseVariance: number;
  totalNetVariance: number;
  monthsWithinBudget: number;
  overBudgetMonths: number;
  budgetAdherencePct: number;
  burnUtilizationPct: number;
  firstOverBudgetMonth: BudgetForecastMonth | null;
  peakCashMonth: BudgetForecastMonth | null;
  troughCashMonth: BudgetForecastMonth | null;
}

export interface BudgetForecastResult {
  hasData: boolean;
  startingCash: number;
  config: BudgetPlanConfig;
  summary: BudgetForecastSummary;
  points: BudgetForecastMonth[];
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function safePct(numerator: number, denominator: number): number {
  if (!Number.isFinite(denominator) || denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function roundBudgetAnchor(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  if (raw >= 100_000) return Math.round(raw / 1000) * 1000;
  if (raw >= 10_000) return Math.round(raw / 500) * 500;
  if (raw >= 1_000) return Math.round(raw / 100) * 100;
  return Math.round(raw / 10) * 10;
}

/**
 * Derives practical default monthly budget targets anchored to the trailing
 * run-rate from the 12-month forecast result and selected discipline preset.
 */
export function deriveDefaultBudgetConfig(
  forecast: CashflowForecastResult,
  presetId: Exclude<BudgetPresetId, 'custom'> = 'balanced'
): BudgetPlanConfig {
  const preset = BUDGET_PRESETS[presetId];
  const baseInflow = Math.max(0, forecast.baselineAvgInflow);
  const baseOutflow = Math.max(0, forecast.baselineAvgOutflow);

  return {
    presetId,
    monthlyRevenueTarget: roundBudgetAnchor(baseInflow * preset.revenueTargetMultiplier),
    monthlyExpenseBudget: roundBudgetAnchor(baseOutflow * preset.expenseCapMultiplier),
    revenueGrowthPct: preset.revenueGrowthPct,
    expenseGrowthPct: preset.expenseGrowthPct,
    volatilitySpreadPct: preset.volatilitySpreadPct,
  };
}

/**
 * Computes a 12-month predictive cash flow & budget variance series, including
 * time-widening forecast uncertainty bands (sqrt-time scaling) and budget health flags.
 */
export function build12MonthBudgetForecast(
  forecast: CashflowForecastResult,
  rawConfig: BudgetPlanConfig
): BudgetForecastResult {
  const config: BudgetPlanConfig = {
    presetId: rawConfig.presetId,
    monthlyRevenueTarget: Math.max(0, Number.isFinite(rawConfig.monthlyRevenueTarget) ? rawConfig.monthlyRevenueTarget : 0),
    monthlyExpenseBudget: Math.max(0, Number.isFinite(rawConfig.monthlyExpenseBudget) ? rawConfig.monthlyExpenseBudget : 0),
    revenueGrowthPct: Math.min(25, Math.max(-15, Number.isFinite(rawConfig.revenueGrowthPct) ? rawConfig.revenueGrowthPct : 0)),
    expenseGrowthPct: Math.min(25, Math.max(-15, Number.isFinite(rawConfig.expenseGrowthPct) ? rawConfig.expenseGrowthPct : 0)),
    volatilitySpreadPct: Math.min(35, Math.max(2, Number.isFinite(rawConfig.volatilitySpreadPct) ? rawConfig.volatilitySpreadPct : 12)),
  };

  if (!forecast.hasHistoricalActivity || forecast.points.length === 0) {
    return {
      hasData: false,
      startingCash: 0,
      config,
      summary: {
        totalPredictedInflow: 0,
        totalPredictedOutflow: 0,
        totalPredictedNet: 0,
        endingCash: 0,
        totalBudgetRevenue: 0,
        totalBudgetExpense: 0,
        totalBudgetNet: 0,
        totalRevenueVariance: 0,
        totalExpenseVariance: 0,
        totalNetVariance: 0,
        monthsWithinBudget: 0,
        overBudgetMonths: 0,
        budgetAdherencePct: 100,
        burnUtilizationPct: 0,
        firstOverBudgetMonth: null,
        peakCashMonth: null,
        troughCashMonth: null,
      },
      points: [],
    };
  }

  const revGrowthRate = config.revenueGrowthPct / 100;
  const expGrowthRate = config.expenseGrowthPct / 100;
  const spreadRatio = config.volatilitySpreadPct / 100;

  let totalPredictedInflow = 0;
  let totalPredictedOutflow = 0;
  let totalBudgetRevenue = 0;
  let totalBudgetExpense = 0;
  let monthsWithinBudget = 0;
  let firstOverBudgetMonth: BudgetForecastMonth | null = null;
  let peakCashMonth: BudgetForecastMonth | null = null;
  let troughCashMonth: BudgetForecastMonth | null = null;
  let cumulativeVarianceBand = 0;

  const points: BudgetForecastMonth[] = forecast.points.map((pt: ForecastMonthPoint) => {
    const step = Math.max(0, pt.monthIndex - 1);
    const predictedInflow = roundMoney(pt.projectedInflow);
    const predictedOutflow = roundMoney(pt.projectedOutflow);
    const predictedNet = roundMoney(pt.projectedNet);
    const predictedEndingCash = roundMoney(pt.projectedBalance);

    const budgetRevenueTarget = roundMoney(config.monthlyRevenueTarget * Math.pow(1 + revGrowthRate, step));
    const budgetExpenseCap = roundMoney(config.monthlyExpenseBudget * Math.pow(1 + expGrowthRate, step));
    const budgetNetTarget = roundMoney(budgetRevenueTarget - budgetExpenseCap);

    // Positive revenueVariance = beating target; positive expenseVariance = spending UNDER budget cap
    const revenueVariance = roundMoney(predictedInflow - budgetRevenueTarget);
    const revenueVariancePct = safePct(revenueVariance, budgetRevenueTarget);
    const expenseVariance = roundMoney(budgetExpenseCap - predictedOutflow);
    const expenseVariancePct = safePct(expenseVariance, budgetExpenseCap);
    const netVariance = roundMoney(predictedNet - budgetNetTarget);

    // Time-widening uncertainty cone driven by monthly flow magnitude (sqrt-time accumulation)
    const monthlyGrossFlow = Math.max(predictedInflow, predictedOutflow, Math.abs(forecast.startingBalance) * 0.04);
    const stepUncertainty = monthlyGrossFlow * spreadRatio * 0.55;
    cumulativeVarianceBand += stepUncertainty * stepUncertainty;
    const bandHalfWidth = roundMoney(Math.sqrt(cumulativeVarianceBand));
    const confidenceLowCash = roundMoney(predictedEndingCash - bandHalfWidth);
    const confidenceHighCash = roundMoney(predictedEndingCash + bandHalfWidth);

    const isOverBudget = budgetExpenseCap > 0 && predictedOutflow > budgetExpenseCap;
    const isBelowRevenueTarget = budgetRevenueTarget > 0 && predictedInflow < budgetRevenueTarget;
    const isBudgetHealthy = !isOverBudget && predictedNet >= 0;

    if (!isOverBudget) {
      monthsWithinBudget += 1;
    }

    const row: BudgetForecastMonth = {
      monthIndex: pt.monthIndex,
      monthKey: pt.monthKey,
      label: pt.label,
      predictedInflow,
      predictedOutflow,
      predictedNet,
      predictedEndingCash,
      budgetRevenueTarget,
      budgetExpenseCap,
      budgetNetTarget,
      revenueVariance,
      revenueVariancePct,
      expenseVariance,
      expenseVariancePct,
      netVariance,
      confidenceLowCash,
      confidenceHighCash,
      confidenceRange: [confidenceLowCash, confidenceHighCash],
      isOverBudget,
      isBelowRevenueTarget,
      isBudgetHealthy,
      syncedInflowDelta: pt.syncedInflowDelta,
      syncedOutflowDelta: pt.syncedOutflowDelta,
    };

    if (isOverBudget && !firstOverBudgetMonth) {
      firstOverBudgetMonth = row;
    }
    if (!peakCashMonth || row.predictedEndingCash > peakCashMonth.predictedEndingCash) {
      peakCashMonth = row;
    }
    if (!troughCashMonth || row.predictedEndingCash < troughCashMonth.predictedEndingCash) {
      troughCashMonth = row;
    }

    totalPredictedInflow = roundMoney(totalPredictedInflow + predictedInflow);
    totalPredictedOutflow = roundMoney(totalPredictedOutflow + predictedOutflow);
    totalBudgetRevenue = roundMoney(totalBudgetRevenue + budgetRevenueTarget);
    totalBudgetExpense = roundMoney(totalBudgetExpense + budgetExpenseCap);

    return row;
  });

  const totalPredictedNet = roundMoney(totalPredictedInflow - totalPredictedOutflow);
  const totalBudgetNet = roundMoney(totalBudgetRevenue - totalBudgetExpense);
  const overBudgetMonths = points.length - monthsWithinBudget;

  return {
    hasData: true,
    startingCash: forecast.startingBalance,
    config,
    summary: {
      totalPredictedInflow,
      totalPredictedOutflow,
      totalPredictedNet,
      endingCash: points[points.length - 1]?.predictedEndingCash ?? forecast.startingBalance,
      totalBudgetRevenue,
      totalBudgetExpense,
      totalBudgetNet,
      totalRevenueVariance: roundMoney(totalPredictedInflow - totalBudgetRevenue),
      totalExpenseVariance: roundMoney(totalBudgetExpense - totalPredictedOutflow),
      totalNetVariance: roundMoney(totalPredictedNet - totalBudgetNet),
      monthsWithinBudget,
      overBudgetMonths,
      budgetAdherencePct: safePct(monthsWithinBudget, points.length),
      burnUtilizationPct: safePct(totalPredictedOutflow, totalBudgetExpense),
      firstOverBudgetMonth,
      peakCashMonth,
      troughCashMonth,
    },
    points,
  };
}
