import type { InvestmentHolding } from '../types';

export type PortfolioAssetCategory = InvestmentHolding['category'];

export const PORTFOLIO_CATEGORIES: PortfolioAssetCategory[] = [
  'etfs',
  'equities',
  'bonds',
  'fixed_income',
  'mutual_funds',
  'other',
];

export interface PortfolioCategoryMeta {
  id: PortfolioAssetCategory;
  label: string;
  shortLabel: string;
  description: string;
  lightColor: string;
  darkColor: string;
}

export const PORTFOLIO_CATEGORY_META: Record<PortfolioAssetCategory, PortfolioCategoryMeta> = {
  etfs: {
    id: 'etfs',
    label: 'ETFs',
    shortLabel: 'ETFs',
    description: 'Index & liquid exchange-traded funds',
    lightColor: '#186F50',
    darkColor: '#54C99A',
  },
  equities: {
    id: 'equities',
    label: 'Equities',
    shortLabel: 'Equities',
    description: 'Direct public stock holdings',
    lightColor: '#A58A60',
    darkColor: '#B69B70',
  },
  bonds: {
    id: 'bonds',
    label: 'Bonds',
    shortLabel: 'Bonds',
    description: 'Sovereign & investment-grade fixed coupons',
    lightColor: '#171717',
    darkColor: '#E5E5E5',
  },
  fixed_income: {
    id: 'fixed_income',
    label: 'Fixed Income',
    shortLabel: 'Fixed Inc.',
    description: 'Treasury bills & money-market instruments',
    lightColor: '#636363',
    darkColor: '#A3A3A3',
  },
  mutual_funds: {
    id: 'mutual_funds',
    label: 'Mutual Funds',
    shortLabel: 'Funds',
    description: 'Diversified institutional index mandates',
    lightColor: '#8F610C',
    darkColor: '#E6BD72',
  },
  other: {
    id: 'other',
    label: 'Other Assets',
    shortLabel: 'Other',
    description: 'Commodities & alternative allocations',
    lightColor: '#9CA3AF',
    darkColor: '#737373',
  },
};

const HOLDING_SLICE_LIGHT = ['#186F50', '#8E744B', '#171717', '#8F610C', '#636363', '#2E8B6B'];
const HOLDING_SLICE_DARK = ['#54C99A', '#B69B70', '#E5E5E5', '#E6BD72', '#A3A3A3', '#7BD9B3'];

export function getPortfolioCategoryColor(category: PortfolioAssetCategory, isDark = false): string {
  const meta = PORTFOLIO_CATEGORY_META[category] ?? PORTFOLIO_CATEGORY_META.other;
  return isDark ? meta.darkColor : meta.lightColor;
}

export interface PortfolioCategorySummary {
  category: PortfolioAssetCategory;
  label: string;
  shortLabel: string;
  description: string;
  valueCents: number;
  costCents: number;
  pnlCents: number;
  returnPct: number;
  sharePct: number;
  holdingsCount: number;
  dayChangeWeightedPct: number;
  color: string;
  excluded: boolean;
}

export interface PortfolioAllocationSlice {
  id: string;
  label: string;
  subtitle: string;
  category: PortfolioAssetCategory;
  valueCents: number;
  costCents: number;
  pnlCents: number;
  returnPct: number;
  sharePct: number;
  portfolioSharePct: number;
  holdingsCount: number;
  dayChangePct: number;
  color: string;
  isHoldingLevel: boolean;
}

export type AllocationSortKey = 'value' | 'return' | 'pnl';

export interface PortfolioAllocationResult {
  totalPortfolioValueCents: number;
  totalPortfolioCostCents: number;
  totalPortfolioPnlCents: number;
  totalPortfolioReturnPct: number;
  filteredValueCents: number;
  filteredCostCents: number;
  filteredPnlCents: number;
  filteredReturnPct: number;
  filteredShareOfPortfolioPct: number;
  activeHoldingsCount: number;
  filteredHoldingsCount: number;
  categorySummaries: PortfolioCategorySummary[];
  chartSlices: PortfolioAllocationSlice[];
  filteredHoldings: InvestmentHolding[];
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function computeHoldingValueCents(h: InvestmentHolding): number {
  if (Number.isFinite(h.market_value_cents) && h.market_value_cents >= 0) {
    return Math.round(h.market_value_cents);
  }
  return Math.max(0, Math.round((Number(h.quantity) || 0) * (Number(h.current_price_cents) || 0)));
}

function computeHoldingCostCents(h: InvestmentHolding): number {
  if (Number.isFinite(h.cost_basis_cents) && h.cost_basis_cents >= 0) {
    return Math.round(h.cost_basis_cents);
  }
  return Math.max(0, Math.round((Number(h.quantity) || 0) * (Number(h.avg_cost_cents) || 0)));
}

export function computePortfolioAllocation(params: {
  holdings: InvestmentHolding[];
  selectedCategory?: string;
  excludedCategories?: string[];
  isDark?: boolean;
}): PortfolioAllocationResult {
  const {
    holdings,
    selectedCategory = 'all',
    excludedCategories = [],
    isDark = false,
  } = params;

  const excludedSet = new Set(excludedCategories);
  const validHoldings = holdings.filter((h) => computeHoldingValueCents(h) > 0 || (Number(h.quantity) || 0) > 0);

  let totalPortfolioValueCents = 0;
  let totalPortfolioCostCents = 0;

  const bucketMap = new Map<
    PortfolioAssetCategory,
    {
      valueCents: number;
      costCents: number;
      holdingsCount: number;
      weightedDayNum: number;
    }
  >();

  for (const cat of PORTFOLIO_CATEGORIES) {
    bucketMap.set(cat, { valueCents: 0, costCents: 0, holdingsCount: 0, weightedDayNum: 0 });
  }

  for (const h of validHoldings) {
    const val = computeHoldingValueCents(h);
    const cost = computeHoldingCostCents(h);
    const cat: PortfolioAssetCategory = PORTFOLIO_CATEGORY_META[h.category] ? h.category : 'other';

    totalPortfolioValueCents += val;
    totalPortfolioCostCents += cost;

    const bucket = bucketMap.get(cat)!;
    bucket.valueCents += val;
    bucket.costCents += cost;
    bucket.holdingsCount += 1;
    bucket.weightedDayNum += val * (Number(h.day_change_pct) || 0);
  }

  const totalPortfolioPnlCents = totalPortfolioValueCents - totalPortfolioCostCents;
  const totalPortfolioReturnPct =
    totalPortfolioCostCents > 0 ? round1((totalPortfolioPnlCents / totalPortfolioCostCents) * 100) : 0;

  const categorySummaries: PortfolioCategorySummary[] = PORTFOLIO_CATEGORIES.map((cat) => {
    const meta = PORTFOLIO_CATEGORY_META[cat];
    const b = bucketMap.get(cat)!;
    const pnl = b.valueCents - b.costCents;
    return {
      category: cat,
      label: meta.label,
      shortLabel: meta.shortLabel,
      description: meta.description,
      valueCents: b.valueCents,
      costCents: b.costCents,
      pnlCents: pnl,
      returnPct: b.costCents > 0 ? round1((pnl / b.costCents) * 100) : 0,
      sharePct: totalPortfolioValueCents > 0 ? round1((b.valueCents / totalPortfolioValueCents) * 100) : 0,
      holdingsCount: b.holdingsCount,
      dayChangeWeightedPct: b.valueCents > 0 ? round1(b.weightedDayNum / b.valueCents) : 0,
      color: isDark ? meta.darkColor : meta.lightColor,
      excluded: excludedSet.has(cat),
    };
  }).sort((a, b) => b.valueCents - a.valueCents);

  const isAllMode = !selectedCategory || selectedCategory === 'all';
  const filteredHoldings = validHoldings
    .filter((h) => {
      const cat = PORTFOLIO_CATEGORY_META[h.category] ? h.category : 'other';
      if (isAllMode) return !excludedSet.has(cat);
      return cat === selectedCategory;
    })
    .sort((a, b) => computeHoldingValueCents(b) - computeHoldingValueCents(a));

  const filteredValueCents = filteredHoldings.reduce((acc, h) => acc + computeHoldingValueCents(h), 0);
  const filteredCostCents = filteredHoldings.reduce((acc, h) => acc + computeHoldingCostCents(h), 0);
  const filteredPnlCents = filteredValueCents - filteredCostCents;
  const filteredReturnPct =
    filteredCostCents > 0 ? round1((filteredPnlCents / filteredCostCents) * 100) : 0;
  const filteredShareOfPortfolioPct =
    totalPortfolioValueCents > 0 ? round1((filteredValueCents / totalPortfolioValueCents) * 100) : 0;

  let chartSlices: PortfolioAllocationSlice[];
  if (isAllMode) {
    chartSlices = categorySummaries
      .filter((c) => c.valueCents > 0 && !c.excluded)
      .map((c) => ({
        id: c.category,
        label: c.label,
        subtitle: `${c.holdingsCount} ${c.holdingsCount === 1 ? 'position' : 'positions'}`,
        category: c.category,
        valueCents: c.valueCents,
        costCents: c.costCents,
        pnlCents: c.pnlCents,
        returnPct: c.returnPct,
        sharePct: filteredValueCents > 0 ? round1((c.valueCents / filteredValueCents) * 100) : 0,
        portfolioSharePct: c.sharePct,
        holdingsCount: c.holdingsCount,
        dayChangePct: c.dayChangeWeightedPct,
        color: c.color,
        isHoldingLevel: false,
      }));
  } else {
    const palette = isDark ? HOLDING_SLICE_DARK : HOLDING_SLICE_LIGHT;
    chartSlices = filteredHoldings
      .filter((h) => computeHoldingValueCents(h) > 0)
      .map((h, idx) => {
        const val = computeHoldingValueCents(h);
        const cost = computeHoldingCostCents(h);
        const pnl = val - cost;
        return {
          id: `${h.category}-${h.id}-${h.symbol}`,
          label: h.symbol,
          subtitle: h.name,
          category: h.category,
          valueCents: val,
          costCents: cost,
          pnlCents: pnl,
          returnPct: cost > 0 ? round1((pnl / cost) * 100) : 0,
          sharePct: filteredValueCents > 0 ? round1((val / filteredValueCents) * 100) : 0,
          portfolioSharePct: totalPortfolioValueCents > 0 ? round1((val / totalPortfolioValueCents) * 100) : 0,
          holdingsCount: 1,
          dayChangePct: round1(Number(h.day_change_pct) || 0),
          color: palette[idx % palette.length],
          isHoldingLevel: true,
        };
      });
  }

  return {
    totalPortfolioValueCents,
    totalPortfolioCostCents,
    totalPortfolioPnlCents,
    totalPortfolioReturnPct,
    filteredValueCents,
    filteredCostCents,
    filteredPnlCents,
    filteredReturnPct,
    filteredShareOfPortfolioPct,
    activeHoldingsCount: validHoldings.length,
    filteredHoldingsCount: filteredHoldings.length,
    categorySummaries,
    chartSlices,
    filteredHoldings,
  };
}

export function sortAllocationSlices(
  slices: PortfolioAllocationSlice[],
  sortBy: AllocationSortKey
): PortfolioAllocationSlice[] {
  return [...slices].sort((a, b) => {
    if (sortBy === 'return') return b.returnPct - a.returnPct;
    if (sortBy === 'pnl') return b.pnlCents - a.pnlCents;
    return b.valueCents - a.valueCents;
  });
}
