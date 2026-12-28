import type { InvestmentHolding } from '../types';

export type PerformanceTimeframe = '3M' | '6M' | '1Y' | 'ALL';
export type HoldingSortKey = 'symbol' | 'value' | 'weight' | 'shares' | 'pnl' | 'return';
export type SortDirection = 'asc' | 'desc';

export interface PerformancePoint {
  month: string;
  portfolio: number;
  benchmark: number;
}

export interface HoldingSummaryRef {
  id: number;
  symbol: string;
  name: string;
  weightPct: number;
  returnPct: number;
  pnlCents: number;
  valueCents: number;
}

export interface PortfolioPerformanceMetrics {
  totalValueCents: number;
  totalCostCents: number;
  unrealisedPnlCents: number;
  returnPct: number;
  weightedDayChangePct: number;
  gainersCount: number;
  losersCount: number;
  flatCount: number;
  winRatePct: number;
  hhiScore: number;
  effectivePositions: number;
  diversificationLabel: 'Well diversified' | 'Moderately concentrated' | 'Highly concentrated' | 'No positions';
  topHolding: HoldingSummaryRef | null;
  bestPerformer: HoldingSummaryRef | null;
  worstPerformer: HoldingSummaryRef | null;
}

export interface TimeframePerformanceResult {
  points: PerformancePoint[];
  startValueCents: number;
  endValueCents: number;
  periodChangeCents: number;
  periodChangePct: number;
  peakValueCents: number;
  maxDrawdownPct: number;
}

export interface HoldingPnlBar {
  id: number;
  symbol: string;
  name: string;
  category: InvestmentHolding['category'];
  pnlCents: number;
  pnlUnits: number;
  returnPct: number;
  valueCents: number;
  weightPct: number;
  isGain: boolean;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function getValueCents(h: InvestmentHolding): number {
  if (Number.isFinite(h.market_value_cents) && h.market_value_cents >= 0) {
    return Math.round(h.market_value_cents);
  }
  return Math.max(0, Math.round((Number(h.quantity) || 0) * (Number(h.current_price_cents) || 0)));
}

function getCostCents(h: InvestmentHolding): number {
  if (Number.isFinite(h.cost_basis_cents) && h.cost_basis_cents >= 0) {
    return Math.round(h.cost_basis_cents);
  }
  return Math.max(0, Math.round((Number(h.quantity) || 0) * (Number(h.avg_cost_cents) || 0)));
}

function getPnlCents(h: InvestmentHolding): number {
  if (Number.isFinite(h.unrealised_pnl_cents)) {
    return Math.round(h.unrealised_pnl_cents);
  }
  return getValueCents(h) - getCostCents(h);
}

function getReturnPct(h: InvestmentHolding): number {
  if (Number.isFinite(h.return_pct)) {
    return round2(h.return_pct);
  }
  const cost = getCostCents(h);
  if (cost <= 0) return 0;
  return round2(((getValueCents(h) - cost) / cost) * 100);
}

export function computePortfolioPerformanceMetrics(
  holdings: InvestmentHolding[]
): PortfolioPerformanceMetrics {
  const valid = holdings.filter((h) => getValueCents(h) > 0 || (Number(h.quantity) || 0) > 0);
  if (valid.length === 0) {
    return {
      totalValueCents: 0,
      totalCostCents: 0,
      unrealisedPnlCents: 0,
      returnPct: 0,
      weightedDayChangePct: 0,
      gainersCount: 0,
      losersCount: 0,
      flatCount: 0,
      winRatePct: 0,
      hhiScore: 0,
      effectivePositions: 0,
      diversificationLabel: 'No positions',
      topHolding: null,
      bestPerformer: null,
      worstPerformer: null,
    };
  }

  let totalValueCents = 0;
  let totalCostCents = 0;
  let weightedDayNum = 0;
  let gainersCount = 0;
  let losersCount = 0;
  let flatCount = 0;

  for (const h of valid) {
    const val = getValueCents(h);
    const cost = getCostCents(h);
    const pnl = val - cost;
    totalValueCents += val;
    totalCostCents += cost;
    weightedDayNum += val * (Number(h.day_change_pct) || 0);
    if (pnl > 0) gainersCount += 1;
    else if (pnl < 0) losersCount += 1;
    else flatCount += 1;
  }

  const refs: HoldingSummaryRef[] = valid.map((h) => {
    const valueCents = getValueCents(h);
    return {
      id: h.id,
      symbol: h.symbol,
      name: h.name,
      valueCents,
      pnlCents: getPnlCents(h),
      returnPct: getReturnPct(h),
      weightPct: totalValueCents > 0 ? round1((valueCents / totalValueCents) * 100) : 0,
    };
  });

  // Herfindahl-Hirschman Index (sum of squared market share percentages, 0..10000)
  let hhiRaw = 0;
  if (totalValueCents > 0) {
    for (const ref of refs) {
      const pct = (ref.valueCents / totalValueCents) * 100;
      hhiRaw += pct * pct;
    }
  }
  const hhiScore = Math.round(hhiRaw);
  const effectivePositions = hhiScore > 0 ? round1(10000 / hhiScore) : 0;
  const diversificationLabel =
    hhiScore >= 4000
      ? 'Highly concentrated'
      : hhiScore >= 2000
        ? 'Moderately concentrated'
        : 'Well diversified';

  const byValue = [...refs].sort((a, b) => b.valueCents - a.valueCents);
  const byReturn = [...refs].sort((a, b) => b.returnPct - a.returnPct);

  const unrealisedPnlCents = totalValueCents - totalCostCents;
  const returnPct = totalCostCents > 0 ? round2((unrealisedPnlCents / totalCostCents) * 100) : 0;
  const weightedDayChangePct = totalValueCents > 0 ? round2(weightedDayNum / totalValueCents) : 0;
  const winRatePct = valid.length > 0 ? Math.round((gainersCount / valid.length) * 100) : 0;

  return {
    totalValueCents,
    totalCostCents,
    unrealisedPnlCents,
    returnPct,
    weightedDayChangePct,
    gainersCount,
    losersCount,
    flatCount,
    winRatePct,
    hhiScore,
    effectivePositions,
    diversificationLabel,
    topHolding: byValue[0] ?? null,
    bestPerformer: byReturn[0] ?? null,
    worstPerformer: byReturn.length > 1 ? byReturn[byReturn.length - 1] : null,
  };
}

export function filterPerformanceTimeframe(
  series: PerformancePoint[],
  timeframe: PerformanceTimeframe
): TimeframePerformanceResult {
  if (!series || series.length === 0) {
    return {
      points: [],
      startValueCents: 0,
      endValueCents: 0,
      periodChangeCents: 0,
      periodChangePct: 0,
      peakValueCents: 0,
      maxDrawdownPct: 0,
    };
  }

  const sliceLen =
    timeframe === '3M' ? 3 : timeframe === '6M' ? 6 : timeframe === '1Y' ? 12 : series.length;
  const points = series.slice(Math.max(0, series.length - sliceLen));
  const startValueCents = Math.round(points[0]?.portfolio || 0);
  const endValueCents = Math.round(points[points.length - 1]?.portfolio || 0);
  const periodChangeCents = endValueCents - startValueCents;
  const periodChangePct =
    startValueCents > 0 ? round2((periodChangeCents / startValueCents) * 100) : 0;

  let peak = 0;
  let maxDrawdown = 0;
  for (const pt of points) {
    const val = Math.round(pt.portfolio || 0);
    if (val > peak) peak = val;
    if (peak > 0) {
      const dd = ((peak - val) / peak) * 100;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }
  }

  return {
    points,
    startValueCents,
    endValueCents,
    periodChangeCents,
    periodChangePct,
    peakValueCents: peak,
    maxDrawdownPct: round2(maxDrawdown),
  };
}

export function buildHoldingPnlBars(holdings: InvestmentHolding[], maxItems = 8): HoldingPnlBar[] {
  const totalValue = holdings.reduce((sum, h) => sum + getValueCents(h), 0);
  return holdings
    .map((h) => {
      const valueCents = getValueCents(h);
      const pnlCents = getPnlCents(h);
      return {
        id: h.id,
        symbol: h.symbol,
        name: h.name,
        category: h.category,
        pnlCents,
        pnlUnits: Math.round(pnlCents / 100),
        returnPct: getReturnPct(h),
        valueCents,
        weightPct: totalValue > 0 ? round1((valueCents / totalValue) * 100) : 0,
        isGain: pnlCents >= 0,
      };
    })
    .sort((a, b) => Math.abs(b.pnlCents) - Math.abs(a.pnlCents))
    .slice(0, maxItems);
}

export function sortHoldings(
  holdings: InvestmentHolding[],
  sortKey: HoldingSortKey,
  direction: SortDirection
): InvestmentHolding[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...holdings].sort((a, b) => {
    switch (sortKey) {
      case 'symbol':
        return a.symbol.localeCompare(b.symbol) * factor;
      case 'shares':
        return ((Number(a.quantity) || 0) - (Number(b.quantity) || 0)) * factor;
      case 'pnl':
        return (getPnlCents(a) - getPnlCents(b)) * factor;
      case 'return':
        return (getReturnPct(a) - getReturnPct(b)) * factor;
      case 'weight':
      case 'value':
      default:
        return (getValueCents(a) - getValueCents(b)) * factor;
    }
  });
}
