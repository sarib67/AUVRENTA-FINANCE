import { build12MonthCashflowForecast, type ForecastScenario } from './cashflowForecast';
import { rollupForecastByQuarter } from './treasuryMetrics';

export interface MultiScenarioForecastPoint {
  period: string;
  conservative: number;
  base: number;
  growth: number;
  stress: number;
  safetyThreshold: number;
  baseNetDelta: number;
}

export interface MultiScenarioSummary {
  hasHistoricalActivity: boolean;
  cadence: 'monthly' | 'quarterly';
  points: MultiScenarioForecastPoint[];
  endingBalances: Record<ForecastScenario, number>;
  lowestBaseBalance: number;
  stressRunwayMonths: number | null;
  baseRunwayMonths: number | null;
  growthSpreadVsConservative: number;
  safetyBreachMonthsBase: number;
}

export function buildMultiScenarioLiquidityForecast(params: {
  monthlySeries: Array<{ label?: string; cash_in: number; cash_out: number }>;
  startingLiquidCashCents: number;
  safetyBufferCents: number;
  cadence: 'monthly' | 'quarterly';
}): MultiScenarioSummary {
  const startingBalance = Math.max(0, Math.round((params.startingLiquidCashCents / 100) * 100) / 100);
  const safetyThreshold = Math.max(0, Math.round((params.safetyBufferCents / 100) * 100) / 100);

  const conservative = build12MonthCashflowForecast({
    monthlySeries: params.monthlySeries,
    startingBalance,
    scenario: 'conservative',
    safetyThreshold,
  });
  const base = build12MonthCashflowForecast({
    monthlySeries: params.monthlySeries,
    startingBalance,
    scenario: 'base',
    safetyThreshold,
  });
  const growth = build12MonthCashflowForecast({
    monthlySeries: params.monthlySeries,
    startingBalance,
    scenario: 'growth',
    safetyThreshold,
  });
  const stress = build12MonthCashflowForecast({
    monthlySeries: params.monthlySeries,
    startingBalance,
    scenario: 'stress',
    safetyThreshold,
  });

  let points: MultiScenarioForecastPoint[];
  if (params.cadence === 'quarterly') {
    const qCons = rollupForecastByQuarter(conservative);
    const qBase = rollupForecastByQuarter(base);
    const qGrowth = rollupForecastByQuarter(growth);
    const qStress = rollupForecastByQuarter(stress);
    points = qBase.map((row, idx) => ({
      period: row.label,
      conservative: Math.round(qCons[idx]?.endingBalance ?? row.endingBalance),
      base: Math.round(row.endingBalance),
      growth: Math.round(qGrowth[idx]?.endingBalance ?? row.endingBalance),
      stress: Math.round(qStress[idx]?.endingBalance ?? row.endingBalance),
      safetyThreshold: Math.round(safetyThreshold),
      baseNetDelta: Math.round(row.totalNet),
    }));
  } else {
    points = base.points.map((row, idx) => ({
      period: row.label,
      conservative: Math.round(conservative.points[idx]?.projectedBalance ?? row.projectedBalance),
      base: Math.round(row.projectedBalance),
      growth: Math.round(growth.points[idx]?.projectedBalance ?? row.projectedBalance),
      stress: Math.round(stress.points[idx]?.projectedBalance ?? row.projectedBalance),
      safetyThreshold: Math.round(safetyThreshold),
      baseNetDelta: Math.round(row.projectedNet),
    }));
  }

  const consEnd = Math.round(
    conservative.points[conservative.points.length - 1]?.projectedBalance ?? startingBalance
  );
  const baseEnd = Math.round(base.points[base.points.length - 1]?.projectedBalance ?? startingBalance);
  const growthEnd = Math.round(
    growth.points[growth.points.length - 1]?.projectedBalance ?? startingBalance
  );
  const stressEnd = Math.round(
    stress.points[stress.points.length - 1]?.projectedBalance ?? startingBalance
  );

  const lowestBaseBalance =
    base.points.length > 0
      ? Math.round(Math.min(...base.points.map((p) => p.projectedBalance)))
      : Math.round(startingBalance);

  return {
    hasHistoricalActivity: base.hasHistoricalActivity,
    cadence: params.cadence,
    points,
    endingBalances: {
      conservative: consEnd,
      base: baseEnd,
      growth: growthEnd,
      stress: stressEnd,
    },
    lowestBaseBalance,
    stressRunwayMonths: stress.runwayMonths,
    baseRunwayMonths: base.runwayMonths,
    growthSpreadVsConservative: growthEnd - consEnd,
    safetyBreachMonthsBase: base.activeDipMonths.length,
  };
}
