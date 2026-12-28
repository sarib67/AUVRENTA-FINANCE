import type { InvestmentHolding } from '../types';
import { resolveAssetRiskProfile } from './portfolioRisk';

export type CrisisScenarioId =
  | '2008_gfc'
  | '2020_covid'
  | '2022_rate_hike'
  | '2000_dotcom'
  | '2011_euro_debt'
  | 'custom';

export interface CustomShockParams {
  equityPct: number;
  bondPct: number;
  fixedIncomePct: number;
  otherPct: number;
}

export interface CrisisScenarioDefinition {
  id: Exclude<CrisisScenarioId, 'custom'>;
  shortLabel: string;
  title: string;
  period: string;
  summary: string;
  drawdownMonths: number;
  recoveryMonths: number;
  benchmarkShockPct: number;
  categoryShocks: Record<InvestmentHolding['category'], number>;
  tickerOverrides?: Record<string, number>;
}

export interface HoldingStressImpact {
  holdingId: number;
  symbol: string;
  name: string;
  category: InvestmentHolding['category'];
  preValueCents: number;
  weightPct: number;
  shockPct: number;
  impactCents: number;
  postValueCents: number;
}

export interface StressTrajectoryPoint {
  step: string;
  monthIndex: number;
  portfolioUnits: number;
  benchmarkUnits: number;
  portfolioCents: number;
  benchmarkCents: number;
  portfolioDeltaPct: number;
  benchmarkDeltaPct: number;
}

export interface ScenarioComparisonBar {
  id: Exclude<CrisisScenarioId, 'custom'>;
  shortLabel: string;
  title: string;
  portfolioShockPct: number;
  benchmarkShockPct: number;
  impactCents: number;
  postValueCents: number;
}

export interface PortfolioStressSimulation {
  scenarioId: CrisisScenarioId;
  title: string;
  period: string;
  summary: string;
  preTotalCents: number;
  postTotalCents: number;
  netImpactCents: number;
  netImpactPct: number;
  benchmarkShockPct: number;
  relativeOutperformancePct: number;
  defensiveOffsetCents: number;
  estimatedRecoveryMonths: number;
  worstHit: HoldingStressImpact | null;
  bestCushion: HoldingStressImpact | null;
  holdingImpacts: HoldingStressImpact[];
  trajectory: StressTrajectoryPoint[];
}

export const DEFAULT_CUSTOM_SHOCKS: CustomShockParams = {
  equityPct: -25,
  bondPct: 4.5,
  fixedIncomePct: 0.5,
  otherPct: -18,
};

export const HISTORICAL_CRISIS_SCENARIOS: readonly CrisisScenarioDefinition[] = [
  {
    id: '2008_gfc',
    shortLabel: '2008 GFC',
    title: '2008 Global Financial Crisis',
    period: 'Sep 2008 – Mar 2009',
    summary: 'Systemic banking deleveraging paired with a sharp flight-to-safety Treasury rally.',
    drawdownMonths: 6,
    recoveryMonths: 24,
    benchmarkShockPct: -48.5,
    categoryShocks: {
      equities: -48.5,
      etfs: -42.0,
      mutual_funds: -38.5,
      bonds: 9.4,
      fixed_income: 1.2,
      other: -32.0,
    },
    tickerOverrides: {
      JPM: -56.0,
      MSFT: -44.0,
      AAPL: -48.0,
      NVDA: -62.0,
      VOO: -46.5,
      SPY: -46.5,
      VFIAX: -46.5,
      QQQ: -44.0,
      SCHD: -36.0,
      UST10Y: 14.2,
      TLT: 21.5,
      BND: 4.8,
      SGOV: 1.1,
    },
  },
  {
    id: '2020_covid',
    shortLabel: '2020 Pandemic',
    title: '2020 Pandemic Liquidity Shock',
    period: 'Feb – Mar 2020',
    summary: 'Fastest global equity drawdown on record followed by rapid policy-led V-shaped recovery.',
    drawdownMonths: 2,
    recoveryMonths: 5,
    benchmarkShockPct: -33.9,
    categoryShocks: {
      equities: -32.5,
      etfs: -33.5,
      mutual_funds: -30.5,
      bonds: 4.6,
      fixed_income: 0.4,
      other: -24.0,
    },
    tickerOverrides: {
      JPM: -38.5,
      MSFT: -24.5,
      AAPL: -28.0,
      NVDA: -26.0,
      VOO: -33.8,
      SPY: -33.9,
      VFIAX: -33.8,
      QQQ: -27.5,
      SCHD: -31.5,
      UST10Y: 8.5,
      TLT: 16.0,
      BND: 3.1,
      SGOV: 0.3,
    },
  },
  {
    id: '2022_rate_hike',
    shortLabel: '2022 Rate Shock',
    title: '2022 Inflation & Tightening Cycle',
    period: 'Jan – Oct 2022',
    summary: 'Aggressive central bank tightening broke stock-bond diversification, pressuring both equities and long bonds.',
    drawdownMonths: 9,
    recoveryMonths: 16,
    benchmarkShockPct: -24.5,
    categoryShocks: {
      equities: -29.0,
      etfs: -22.5,
      mutual_funds: -20.5,
      bonds: -14.5,
      fixed_income: 1.6,
      other: -18.0,
    },
    tickerOverrides: {
      NVDA: -52.0,
      MSFT: -29.5,
      AAPL: -26.5,
      JPM: -22.0,
      VOO: -24.2,
      SPY: -24.3,
      VFIAX: -24.2,
      QQQ: -33.0,
      SCHD: -11.5,
      TLT: -31.0,
      UST10Y: -16.5,
      BND: -13.2,
      SGOV: 1.6,
    },
  },
  {
    id: '2000_dotcom',
    shortLabel: '2000 Dot-Com',
    title: '2000–02 Tech & Valuation Bust',
    period: 'Mar 2000 – Oct 2002',
    summary: 'Multi-year valuation compression in growth equities while high-grade Treasuries delivered strong gains.',
    drawdownMonths: 18,
    recoveryMonths: 36,
    benchmarkShockPct: -44.7,
    categoryShocks: {
      equities: -54.0,
      etfs: -41.0,
      mutual_funds: -35.0,
      bonds: 18.5,
      fixed_income: 6.5,
      other: -25.0,
    },
    tickerOverrides: {
      NVDA: -72.0,
      QQQ: -78.0,
      MSFT: -58.0,
      AAPL: -62.0,
      JPM: -36.0,
      VOO: -44.5,
      SPY: -44.7,
      VFIAX: -44.5,
      UST10Y: 22.0,
      TLT: 26.5,
      BND: 16.0,
      SGOV: 6.2,
    },
  },
  {
    id: '2011_euro_debt',
    shortLabel: '2011 Debt Crisis',
    title: '2011 Sovereign Debt & Downgrade',
    period: 'May – Oct 2011',
    summary: 'Eurozone sovereign stress and US credit downgrade triggered an equity correction and Treasury bid.',
    drawdownMonths: 5,
    recoveryMonths: 7,
    benchmarkShockPct: -19.4,
    categoryShocks: {
      equities: -21.5,
      etfs: -18.5,
      mutual_funds: -16.0,
      bonds: 7.8,
      fixed_income: 0.2,
      other: -14.0,
    },
    tickerOverrides: {
      JPM: -33.0,
      UST10Y: 11.4,
      TLT: 19.5,
      BND: 4.5,
      SGOV: 0.2,
    },
  },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function getValueCents(h: InvestmentHolding): number {
  if (Number.isFinite(h.market_value_cents) && h.market_value_cents > 0) {
    return Math.round(h.market_value_cents);
  }
  return Math.max(0, Math.round((Number(h.quantity) || 0) * (Number(h.current_price_cents) || 0)));
}

function clampShockPct(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(-95, Math.min(60, round2(val)));
}

function resolveHoldingShockPct(
  holding: InvestmentHolding,
  scenarioId: CrisisScenarioId,
  customShocks: CustomShockParams
): number {
  const sym = holding.symbol.trim().toUpperCase();
  if (scenarioId === 'custom') {
    if (holding.category === 'bonds') return clampShockPct(customShocks.bondPct);
    if (holding.category === 'fixed_income') return clampShockPct(customShocks.fixedIncomePct);
    if (holding.category === 'other') return clampShockPct(customShocks.otherPct);
    // Scale equity-like holdings gently by relative beta for realistic differentiation
    const profile = resolveAssetRiskProfile(holding);
    const betaFactor = Math.max(0.55, Math.min(1.45, profile.beta));
    return clampShockPct(customShocks.equityPct * betaFactor);
  }

  const def =
    HISTORICAL_CRISIS_SCENARIOS.find((s) => s.id === scenarioId) ?? HISTORICAL_CRISIS_SCENARIOS[0];
  if (def.tickerOverrides && typeof def.tickerOverrides[sym] === 'number') {
    return clampShockPct(def.tickerOverrides[sym]);
  }
  return clampShockPct(def.categoryShocks[holding.category] ?? -20);
}

function buildStressTrajectory(params: {
  preTotalCents: number;
  netImpactPct: number;
  benchmarkShockPct: number;
  drawdownMonths: number;
  recoveryMonths: number;
}): StressTrajectoryPoint[] {
  const { preTotalCents, netImpactPct, benchmarkShockPct, drawdownMonths, recoveryMonths } = params;
  const totalSpan = Math.max(6, drawdownMonths + recoveryMonths);
  const pointsCount = 13; // M0 .. M12 normalized timeline slots or explicit month labels

  const points: StressTrajectoryPoint[] = [];
  for (let i = 0; i < pointsCount; i++) {
    const tMonth = (i / (pointsCount - 1)) * totalSpan;
    let progressRatio = 0;
    if (tMonth === 0) {
      progressRatio = 0;
    } else if (tMonth <= drawdownMonths) {
      // Smooth drawdown acceleration toward trough
      const u = tMonth / Math.max(1, drawdownMonths);
      progressRatio = Math.sin((u * Math.PI) / 2);
    } else {
      // Gradual recovery from trough back toward 0% drawdown
      const u = (tMonth - drawdownMonths) / Math.max(1, recoveryMonths);
      progressRatio = Math.max(0, 1 - Math.pow(u, 0.85));
    }

    const portfolioDeltaPct = round2(netImpactPct * progressRatio);
    const benchmarkDeltaPct = round2(benchmarkShockPct * progressRatio);
    const portfolioCents = Math.max(0, Math.round(preTotalCents * (1 + portfolioDeltaPct / 100)));
    const benchmarkCents = Math.max(0, Math.round(preTotalCents * (1 + benchmarkDeltaPct / 100)));
    const roundedMonth = Math.round(tMonth);

    points.push({
      step: i === 0 ? 'Pre' : `M${roundedMonth}`,
      monthIndex: roundedMonth,
      portfolioUnits: Math.round(portfolioCents / 100),
      benchmarkUnits: Math.round(benchmarkCents / 100),
      portfolioCents,
      benchmarkCents,
      portfolioDeltaPct,
      benchmarkDeltaPct,
    });
  }
  return points;
}

export function simulatePortfolioStressTest(params: {
  holdings: InvestmentHolding[];
  scenarioId: CrisisScenarioId;
  customShocks?: CustomShockParams;
}): PortfolioStressSimulation {
  const customShocks = params.customShocks ?? DEFAULT_CUSTOM_SHOCKS;
  const activeHoldings = params.holdings.filter((h) => getValueCents(h) > 0);
  const scenarioDef =
    params.scenarioId === 'custom'
      ? null
      : HISTORICAL_CRISIS_SCENARIOS.find((s) => s.id === params.scenarioId) ??
        HISTORICAL_CRISIS_SCENARIOS[0];

  const title = scenarioDef ? scenarioDef.title : 'Custom Multi-Asset Shock';
  const period = scenarioDef ? scenarioDef.period : 'User-defined parameters';
  const summary = scenarioDef
    ? scenarioDef.summary
    : 'Interactive multi-asset shock testing custom equity, duration, and liquidity assumptions.';
  const benchmarkShockPct = scenarioDef ? scenarioDef.benchmarkShockPct : clampShockPct(customShocks.equityPct);
  const drawdownMonths = scenarioDef ? scenarioDef.drawdownMonths : 6;
  const baseRecoveryMonths = scenarioDef
    ? scenarioDef.recoveryMonths
    : Math.max(4, Math.round(Math.abs(customShocks.equityPct) * 0.65));

  if (activeHoldings.length === 0) {
    return {
      scenarioId: params.scenarioId,
      title,
      period,
      summary,
      preTotalCents: 0,
      postTotalCents: 0,
      netImpactCents: 0,
      netImpactPct: 0,
      benchmarkShockPct,
      relativeOutperformancePct: 0,
      defensiveOffsetCents: 0,
      estimatedRecoveryMonths: 0,
      worstHit: null,
      bestCushion: null,
      holdingImpacts: [],
      trajectory: [],
    };
  }

  const preTotalCents = activeHoldings.reduce((sum, h) => sum + getValueCents(h), 0);

  const holdingImpacts: HoldingStressImpact[] = activeHoldings.map((h) => {
    const preValueCents = getValueCents(h);
    const shockPct = resolveHoldingShockPct(h, params.scenarioId, customShocks);
    const impactCents = Math.round(preValueCents * (shockPct / 100));
    const postValueCents = Math.max(0, preValueCents + impactCents);
    return {
      holdingId: h.id,
      symbol: h.symbol,
      name: h.name,
      category: h.category,
      preValueCents,
      weightPct: preTotalCents > 0 ? round1((preValueCents / preTotalCents) * 100) : 0,
      shockPct,
      impactCents,
      postValueCents,
    };
  });

  holdingImpacts.sort((a, b) => a.impactCents - b.impactCents);

  const netImpactCents = holdingImpacts.reduce((s, i) => s + i.impactCents, 0);
  const postTotalCents = Math.max(0, preTotalCents + netImpactCents);
  const netImpactPct = preTotalCents > 0 ? round2((netImpactCents / preTotalCents) * 100) : 0;
  const relativeOutperformancePct = round2(netImpactPct - benchmarkShockPct);

  const defensiveOffsetCents = holdingImpacts
    .filter((h) => h.category === 'bonds' || h.category === 'fixed_income')
    .reduce((sum, h) => sum + h.impactCents, 0);

  const severityRatio =
    Math.abs(benchmarkShockPct) > 0
      ? Math.max(0, Math.min(1.5, Math.abs(Math.min(0, netImpactPct)) / Math.abs(benchmarkShockPct)))
      : 1;
  const estimatedRecoveryMonths =
    netImpactPct >= 0 ? 0 : Math.max(1, Math.round(baseRecoveryMonths * severityRatio));

  const byImpactDesc = [...holdingImpacts].sort((a, b) => b.impactCents - a.impactCents);
  const worstHit = holdingImpacts[0]?.impactCents < 0 ? holdingImpacts[0] : null;
  const bestCushion = byImpactDesc[0] ?? null;

  const trajectory = buildStressTrajectory({
    preTotalCents,
    netImpactPct,
    benchmarkShockPct,
    drawdownMonths,
    recoveryMonths: Math.max(2, estimatedRecoveryMonths || baseRecoveryMonths),
  });

  return {
    scenarioId: params.scenarioId,
    title,
    period,
    summary,
    preTotalCents,
    postTotalCents,
    netImpactCents,
    netImpactPct,
    benchmarkShockPct,
    relativeOutperformancePct,
    defensiveOffsetCents,
    estimatedRecoveryMonths,
    worstHit,
    bestCushion,
    holdingImpacts,
    trajectory,
  };
}

export function compareHistoricalCrises(
  holdings: InvestmentHolding[]
): ScenarioComparisonBar[] {
  return HISTORICAL_CRISIS_SCENARIOS.map((sc) => {
    const sim = simulatePortfolioStressTest({
      holdings,
      scenarioId: sc.id,
    });
    return {
      id: sc.id,
      shortLabel: sc.shortLabel,
      title: sc.title,
      portfolioShockPct: sim.netImpactPct,
      benchmarkShockPct: sc.benchmarkShockPct,
      impactCents: sim.netImpactCents,
      postValueCents: sim.postTotalCents,
    };
  });
}
