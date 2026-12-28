import type { InvestmentHolding } from '../types';
import type { PerformancePoint } from './portfolioMetrics';

export type VarConfidence = 90 | 95 | 99 | 99.9;
export type VarHorizonDays = 1 | 10 | 21;

export const VAR_CONFIDENCE_PRESETS: ReadonlyArray<{
  value: VarConfidence;
  label: string;
  tailOddsLabel: string;
}> = [
  { value: 90, label: '90%', tailOddsLabel: '1-in-10 tail' },
  { value: 95, label: '95%', tailOddsLabel: '1-in-20 tail' },
  { value: 99, label: '99%', tailOddsLabel: '1-in-100 tail' },
  { value: 99.9, label: '99.9%', tailOddsLabel: '1-in-1000 tail' },
];

export interface AssetRiskProfile {
  annualVolPct: number;
  beta: number;
  durationYears: number;
}

export interface HoldingRiskContribution {
  holdingId: number;
  symbol: string;
  name: string;
  category: InvestmentHolding['category'];
  marketValueCents: number;
  weightPct: number;
  annualVolPct: number;
  beta: number;
  componentVarCents: number;
  componentVarPct: number;
  varSharePct: number;
  standaloneVarCents: number;
  standaloneVarPct: number;
  diversificationOffsetCents: number;
  marginalVarPct: number;
  incrementalVarCents: number;
  varWithoutHoldingCents: number;
  riskWeightMultiplier: number;
}

export interface ReturnDistributionPoint {
  returnPct: number;
  label: string;
  density: number;
  tailDensity: number | null;
  coreDensity: number | null;
  pnlCents: number;
  isBeyondVar: boolean;
}

export interface StressScenarioEstimate {
  id: string;
  label: string;
  description: string;
  impactPct: number;
  impactCents: number;
}

export interface VarConfidenceComparisonPoint {
  horizonDays: VarHorizonDays;
  horizonLabel: '1D' | '10D' | '1M';
  horizonTitle: string;
  var90Pct: number;
  var95Pct: number;
  var99Pct: number;
  var999Pct: number;
  cvar90Pct: number;
  cvar95Pct: number;
  cvar99Pct: number;
  cvar999Pct: number;
  var90Cents: number;
  var95Cents: number;
  var99Cents: number;
  var999Cents: number;
  cvar90Cents: number;
  cvar95Cents: number;
  cvar99Cents: number;
  cvar999Cents: number;
  var90Units: number;
  var95Units: number;
  var99Units: number;
  var999Units: number;
  cvar90Units: number;
  cvar95Units: number;
  cvar99Units: number;
  cvar999Units: number;
  tailSpreadCents: number;
  tailSpreadPct: number;
  relativeStepUpPct: number;
}

export interface PortfolioRiskSummary {
  totalValueCents: number;
  holdingsCount: number;
  confidence: VarConfidence;
  horizonDays: VarHorizonDays;
  varPct: number;
  varCents: number;
  var90Pct: number;
  var95Pct: number;
  var99Pct: number;
  var999Pct: number;
  var90Cents: number;
  var95Cents: number;
  var99Cents: number;
  var999Cents: number;
  cvarPct: number;
  cvarCents: number;
  undiversifiedVarCents: number;
  totalDiversificationOffsetCents: number;
  annualVolPct: number;
  undiversifiedVolPct: number;
  diversificationReductionPct: number;
  dailyVolPct: number;
  monthlyVolPct: number;
  realizedVolPct: number | null;
  downsideVolPct: number | null;
  maxDrawdownPct: number;
  returnToVolRatio: number | null;
  portfolioBeta: number;
  riskTier: 'Low' | 'Moderate' | 'Growth' | 'Elevated' | 'None';
  topContributor: HoldingRiskContribution | null;
}

export interface PortfolioRiskAnalytics {
  summary: PortfolioRiskSummary;
  contributions: HoldingRiskContribution[];
  distributionCurve: ReturnDistributionPoint[];
  confidenceComparison: VarConfidenceComparisonPoint[];
  stressScenarios: StressScenarioEstimate[];
}

const KNOWN_TICKER_RISK: Record<string, AssetRiskProfile> = {
  SGOV: { annualVolPct: 0.85, beta: 0.02, durationYears: 0.25 },
  SHV: { annualVolPct: 0.9, beta: 0.02, durationYears: 0.3 },
  BIL: { annualVolPct: 0.8, beta: 0.01, durationYears: 0.2 },
  BND: { annualVolPct: 5.8, beta: 0.1, durationYears: 6.1 },
  AGG: { annualVolPct: 5.7, beta: 0.1, durationYears: 6.0 },
  UST10Y: { annualVolPct: 7.9, beta: -0.06, durationYears: 8.2 },
  IEF: { annualVolPct: 7.6, beta: -0.05, durationYears: 7.5 },
  TLT: { annualVolPct: 14.8, beta: -0.18, durationYears: 16.5 },
  VOO: { annualVolPct: 15.4, beta: 1.0, durationYears: 0 },
  SPY: { annualVolPct: 15.5, beta: 1.0, durationYears: 0 },
  IVV: { annualVolPct: 15.4, beta: 1.0, durationYears: 0 },
  VTI: { annualVolPct: 15.9, beta: 1.02, durationYears: 0 },
  VFIAX: { annualVolPct: 15.4, beta: 1.0, durationYears: 0 },
  SCHD: { annualVolPct: 13.8, beta: 0.84, durationYears: 0 },
  QQQ: { annualVolPct: 21.4, beta: 1.18, durationYears: 0 },
  MSFT: { annualVolPct: 24.5, beta: 1.14, durationYears: 0 },
  AAPL: { annualVolPct: 25.8, beta: 1.2, durationYears: 0 },
  NVDA: { annualVolPct: 46.5, beta: 1.75, durationYears: 0 },
  GOOGL: { annualVolPct: 27.2, beta: 1.12, durationYears: 0 },
  AMZN: { annualVolPct: 29.4, beta: 1.24, durationYears: 0 },
  META: { annualVolPct: 33.8, beta: 1.32, durationYears: 0 },
  JPM: { annualVolPct: 23.4, beta: 1.12, durationYears: 0 },
  BRK: { annualVolPct: 17.5, beta: 0.88, durationYears: 0 },
};

const CATEGORY_DEFAULT_RISK: Record<InvestmentHolding['category'], AssetRiskProfile> = {
  fixed_income: { annualVolPct: 2.8, beta: 0.08, durationYears: 1.2 },
  bonds: { annualVolPct: 7.5, beta: 0.12, durationYears: 7.0 },
  etfs: { annualVolPct: 16.2, beta: 0.98, durationYears: 0 },
  mutual_funds: { annualVolPct: 14.8, beta: 0.92, durationYears: 0 },
  equities: { annualVolPct: 28.0, beta: 1.18, durationYears: 0 },
  other: { annualVolPct: 24.0, beta: 0.9, durationYears: 0 },
};

const Z_SCORE_MAP: Record<VarConfidence, number> = {
  90: 1.2815516,
  95: 1.6448536,
  99: 2.3263479,
  99.9: 3.0902323,
};

// Standard normal CVaR multiplier: phi(z_alpha) / (1 - alpha)
const CVAR_MULTIPLIER_MAP: Record<VarConfidence, number> = {
  90: 1.7549833,
  95: 2.0627128,
  99: 2.6652142,
  99.9: 3.3670901,
};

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

export function resolveAssetRiskProfile(
  holding: Pick<InvestmentHolding, 'symbol' | 'category' | 'day_change_pct'>
): AssetRiskProfile {
  const sym = holding.symbol.trim().toUpperCase();
  const base = KNOWN_TICKER_RISK[sym] ?? CATEGORY_DEFAULT_RISK[holding.category] ?? CATEGORY_DEFAULT_RISK.other;

  // Gently adjust baseline vol if recent daily shock exceeds typical daily sigma
  const impliedDailyPct = base.annualVolPct / Math.sqrt(252);
  const absDayMove = Math.abs(Number(holding.day_change_pct) || 0);
  if (absDayMove > impliedDailyPct * 1.5) {
    const blendedVol = Math.min(85, base.annualVolPct * 0.85 + absDayMove * Math.sqrt(252) * 0.15);
    return {
      ...base,
      annualVolPct: round2(blendedVol),
    };
  }
  return base;
}

function isEquityLike(cat: InvestmentHolding['category']): boolean {
  return cat === 'equities' || cat === 'etfs' || cat === 'mutual_funds';
}

export function getAssetPairCorrelation(
  a: Pick<InvestmentHolding, 'id' | 'symbol' | 'category'>,
  b: Pick<InvestmentHolding, 'id' | 'symbol' | 'category'>
): number {
  if (a.id === b.id || a.symbol.trim().toUpperCase() === b.symbol.trim().toUpperCase()) {
    return 1.0;
  }
  if (a.category === b.category) {
    switch (a.category) {
      case 'etfs':
      case 'mutual_funds':
        return 0.84;
      case 'equities':
        return 0.62;
      case 'bonds':
        return 0.72;
      case 'fixed_income':
        return 0.78;
      case 'other':
      default:
        return 0.45;
    }
  }

  const pair = [a.category, b.category].sort().join('|');
  if (pair === 'bonds|fixed_income') return 0.38;
  if (pair === 'etfs|mutual_funds') return 0.86;
  if (pair === 'equities|etfs' || pair === 'equities|mutual_funds') return 0.78;
  if (pair.includes('bonds') && (isEquityLike(a.category) || isEquityLike(b.category))) {
    return -0.12; // Classic equity/duration diversification offset
  }
  if (pair.includes('fixed_income') && (isEquityLike(a.category) || isEquityLike(b.category))) {
    return 0.04;
  }
  if (pair.includes('other')) {
    return pair.includes('bonds') || pair.includes('fixed_income') ? 0.12 : 0.35;
  }
  return 0.25;
}

export function computeHistoricalVolatilityStats(
  series: PerformancePoint[]
): { realizedVolPct: number | null; downsideVolPct: number | null; maxDrawdownPct: number } {
  const active = series.filter((pt) => Number.isFinite(pt.portfolio) && pt.portfolio > 0);
  if (active.length < 3) {
    return { realizedVolPct: null, downsideVolPct: null, maxDrawdownPct: 0 };
  }

  const monthlyReturns: number[] = [];
  let peak = active[0].portfolio;
  let maxDd = 0;

  for (let i = 0; i < active.length; i++) {
    const val = active[i].portfolio;
    if (val > peak) peak = val;
    if (peak > 0) {
      const dd = ((peak - val) / peak) * 100;
      if (dd > maxDd) maxDd = dd;
    }
    if (i > 0 && active[i - 1].portfolio > 0) {
      monthlyReturns.push((val - active[i - 1].portfolio) / active[i - 1].portfolio);
    }
  }

  if (monthlyReturns.length < 2) {
    return { realizedVolPct: null, downsideVolPct: null, maxDrawdownPct: round2(maxDd) };
  }

  const mean = monthlyReturns.reduce((s, r) => s + r, 0) / monthlyReturns.length;
  const variance =
    monthlyReturns.reduce((s, r) => s + (r - mean) * (r - mean), 0) / (monthlyReturns.length - 1);
  const realizedAnnualPct = Math.sqrt(variance) * Math.sqrt(12) * 100;

  const downsideSq = monthlyReturns.reduce((s, r) => (r < 0 ? s + r * r : s), 0) / monthlyReturns.length;
  const downsideAnnualPct = Math.sqrt(downsideSq) * Math.sqrt(12) * 100;

  return {
    realizedVolPct: round2(realizedAnnualPct),
    downsideVolPct: round2(downsideAnnualPct),
    maxDrawdownPct: round2(maxDd),
  };
}

function classifyRiskTier(annualVolPct: number, count: number): PortfolioRiskSummary['riskTier'] {
  if (count === 0) return 'None';
  if (annualVolPct < 8) return 'Low';
  if (annualVolPct < 15) return 'Moderate';
  if (annualVolPct < 22) return 'Growth';
  return 'Elevated';
}

const COMPARISON_HORIZONS: ReadonlyArray<{
  horizonDays: VarHorizonDays;
  horizonLabel: '1D' | '10D' | '1M';
  horizonTitle: string;
}> = [
  { horizonDays: 1, horizonLabel: '1D', horizonTitle: '1-Day Horizon' },
  { horizonDays: 10, horizonLabel: '10D', horizonTitle: '10-Day Horizon' },
  { horizonDays: 21, horizonLabel: '1M', horizonTitle: '1-Month (21D)' },
];

export function buildVarConfidenceComparison(
  totalValueCents: number,
  dailyVolDecimal: number
): VarConfidenceComparisonPoint[] {
  if (!Number.isFinite(totalValueCents) || totalValueCents <= 0 || !Number.isFinite(dailyVolDecimal) || dailyVolDecimal < 0) {
    return [];
  }
  const relativeStepUpPct = round1(((Z_SCORE_MAP[99] - Z_SCORE_MAP[95]) / Z_SCORE_MAP[95]) * 100);

  return COMPARISON_HORIZONS.map((h) => {
    const hVol = dailyVolDecimal * Math.sqrt(h.horizonDays);
    const var90Decimal = Z_SCORE_MAP[90] * hVol;
    const var95Decimal = Z_SCORE_MAP[95] * hVol;
    const var99Decimal = Z_SCORE_MAP[99] * hVol;
    const var999Decimal = Z_SCORE_MAP[99.9] * hVol;
    const cvar90Decimal = CVAR_MULTIPLIER_MAP[90] * hVol;
    const cvar95Decimal = CVAR_MULTIPLIER_MAP[95] * hVol;
    const cvar99Decimal = CVAR_MULTIPLIER_MAP[99] * hVol;
    const cvar999Decimal = CVAR_MULTIPLIER_MAP[99.9] * hVol;

    const var90Pct = round2(var90Decimal * 100);
    const var95Pct = round2(var95Decimal * 100);
    const var99Pct = round2(var99Decimal * 100);
    const var999Pct = round2(var999Decimal * 100);
    const cvar90Pct = round2(cvar90Decimal * 100);
    const cvar95Pct = round2(cvar95Decimal * 100);
    const cvar99Pct = round2(cvar99Decimal * 100);
    const cvar999Pct = round2(cvar999Decimal * 100);

    const var90Cents = Math.round(totalValueCents * var90Decimal);
    const var95Cents = Math.round(totalValueCents * var95Decimal);
    const var99Cents = Math.round(totalValueCents * var99Decimal);
    const var999Cents = Math.round(totalValueCents * var999Decimal);
    const cvar90Cents = Math.round(totalValueCents * cvar90Decimal);
    const cvar95Cents = Math.round(totalValueCents * cvar95Decimal);
    const cvar99Cents = Math.round(totalValueCents * cvar99Decimal);
    const cvar999Cents = Math.round(totalValueCents * cvar999Decimal);

    return {
      horizonDays: h.horizonDays,
      horizonLabel: h.horizonLabel,
      horizonTitle: h.horizonTitle,
      var90Pct,
      var95Pct,
      var99Pct,
      var999Pct,
      cvar90Pct,
      cvar95Pct,
      cvar99Pct,
      cvar999Pct,
      var90Cents,
      var95Cents,
      var99Cents,
      var999Cents,
      cvar90Cents,
      cvar95Cents,
      cvar99Cents,
      cvar999Cents,
      var90Units: Math.round(var90Cents / 100),
      var95Units: Math.round(var95Cents / 100),
      var99Units: Math.round(var99Cents / 100),
      var999Units: Math.round(var999Cents / 100),
      cvar90Units: Math.round(cvar90Cents / 100),
      cvar95Units: Math.round(cvar95Cents / 100),
      cvar99Units: Math.round(cvar99Cents / 100),
      cvar999Units: Math.round(cvar999Cents / 100),
      tailSpreadCents: Math.max(0, var99Cents - var95Cents),
      tailSpreadPct: round2(Math.max(0, var99Pct - var95Pct)),
      relativeStepUpPct,
    };
  });
}

export function buildPortfolioRiskAnalytics(params: {
  holdings: InvestmentHolding[];
  historicalSeries?: PerformancePoint[];
  confidence?: VarConfidence;
  horizonDays?: VarHorizonDays;
}): PortfolioRiskAnalytics {
  const confidence: VarConfidence = params.confidence ?? 95;
  const horizonDays: VarHorizonDays = params.horizonDays ?? 1;
  const activeHoldings = params.holdings.filter((h) => getValueCents(h) > 0);
  const historical = computeHistoricalVolatilityStats(params.historicalSeries ?? []);

  if (activeHoldings.length === 0) {
    return {
      summary: {
        totalValueCents: 0,
        holdingsCount: 0,
        confidence,
        horizonDays,
        varPct: 0,
        varCents: 0,
        var90Pct: 0,
        var95Pct: 0,
        var99Pct: 0,
        var999Pct: 0,
        var90Cents: 0,
        var95Cents: 0,
        var99Cents: 0,
        var999Cents: 0,
        cvarPct: 0,
        cvarCents: 0,
        undiversifiedVarCents: 0,
        totalDiversificationOffsetCents: 0,
        annualVolPct: 0,
        undiversifiedVolPct: 0,
        diversificationReductionPct: 0,
        dailyVolPct: 0,
        monthlyVolPct: 0,
        realizedVolPct: historical.realizedVolPct,
        downsideVolPct: historical.downsideVolPct,
        maxDrawdownPct: historical.maxDrawdownPct,
        returnToVolRatio: null,
        portfolioBeta: 0,
        riskTier: 'None',
        topContributor: null,
      },
      contributions: [],
      distributionCurve: [],
      confidenceComparison: [],
      stressScenarios: [],
    };
  }

  const values = activeHoldings.map(getValueCents);
  const totalValueCents = values.reduce((s, v) => s + v, 0);
  const weights = values.map((v) => v / totalValueCents);
  const profiles = activeHoldings.map(resolveAssetRiskProfile);

  // Build w^T Sigma w and marginal covariance vector (Sigma * w) in decimal variance units
  const n = activeHoldings.length;
  const marginalCov = new Array<number>(n).fill(0);
  let portfolioVariance = 0;
  let undiversifiedVolDecimal = 0;
  let portfolioBeta = 0;
  let weightedDurationYears = 0;

  for (let i = 0; i < n; i++) {
    const sigmaI = profiles[i].annualVolPct / 100;
    undiversifiedVolDecimal += weights[i] * sigmaI;
    portfolioBeta += weights[i] * profiles[i].beta;
    weightedDurationYears += weights[i] * profiles[i].durationYears;

    let covSum = 0;
    for (let j = 0; j < n; j++) {
      const sigmaJ = profiles[j].annualVolPct / 100;
      const rho = getAssetPairCorrelation(activeHoldings[i], activeHoldings[j]);
      covSum += rho * sigmaI * sigmaJ * weights[j];
    }
    marginalCov[i] = covSum;
    portfolioVariance += weights[i] * covSum;
  }

  const portfolioAnnualVolDecimal = Math.sqrt(Math.max(0, portfolioVariance));
  const annualVolPct = round2(portfolioAnnualVolDecimal * 100);
  const undiversifiedVolPct = round2(undiversifiedVolDecimal * 100);
  const diversificationReductionPct =
    undiversifiedVolPct > 0
      ? Math.max(0, round1(((undiversifiedVolPct - annualVolPct) / undiversifiedVolPct) * 100))
      : 0;

  const dailyVolDecimal = portfolioAnnualVolDecimal / Math.sqrt(252);
  const horizonVolDecimal = dailyVolDecimal * Math.sqrt(horizonDays);
  const z = Z_SCORE_MAP[confidence];
  const cvarMult = CVAR_MULTIPLIER_MAP[confidence];

  const varDecimal = z * horizonVolDecimal;
  const cvarDecimal = cvarMult * horizonVolDecimal;

  const varPct = round2(varDecimal * 100);
  const cvarPct = round2(cvarDecimal * 100);
  const varCents = Math.round(totalValueCents * varDecimal);
  const cvarCents = Math.round(totalValueCents * cvarDecimal);

  const var90Pct = round2(Z_SCORE_MAP[90] * horizonVolDecimal * 100);
  const var95Pct = round2(Z_SCORE_MAP[95] * horizonVolDecimal * 100);
  const var99Pct = round2(Z_SCORE_MAP[99] * horizonVolDecimal * 100);
  const var999Pct = round2(Z_SCORE_MAP[99.9] * horizonVolDecimal * 100);
  const var90Cents = Math.round(totalValueCents * Z_SCORE_MAP[90] * horizonVolDecimal);
  const var95Cents = Math.round(totalValueCents * Z_SCORE_MAP[95] * horizonVolDecimal);
  const var99Cents = Math.round(totalValueCents * Z_SCORE_MAP[99] * horizonVolDecimal);
  const var999Cents = Math.round(totalValueCents * Z_SCORE_MAP[99.9] * horizonVolDecimal);

  const confidenceComparison = buildVarConfidenceComparison(totalValueCents, dailyVolDecimal);

  const dailyVolPct = round2(dailyVolDecimal * 100);
  const monthlyVolPct = round2((portfolioAnnualVolDecimal / Math.sqrt(12)) * 100);

  // Euler decomposition: component_i = (w_i * (Sigma * w)_i) / portfolioVariance
  const rawShares = weights.map((w, idx) =>
    portfolioVariance > 0 ? Math.max(0, (w * marginalCov[idx]) / portfolioVariance) : w
  );
  const sumRawShares = rawShares.reduce((s, r) => s + r, 0) || 1;
  const horizonScale = z * Math.sqrt(horizonDays / 252);
  const totalDollarVariance = totalValueCents * totalValueCents * portfolioVariance;

  const contributions: HoldingRiskContribution[] = activeHoldings
    .map((h, idx) => {
      const share = rawShares[idx] / sumRawShares;
      const componentVarCents = Math.round(varCents * share);
      const componentVarPct = round2(varPct * share);
      const sigmaI = profiles[idx].annualVolPct / 100;
      const valI = values[idx];
      const weightPctVal = weights[idx] * 100;
      const varSharePctVal = share * 100;

      const standaloneVarDecimal = horizonScale * sigmaI;
      const standaloneVarCents = Math.round(valI * standaloneVarDecimal);
      const standaloneVarPct = round2(standaloneVarDecimal * 100);
      const diversificationOffsetCents = standaloneVarCents - componentVarCents;

      const marginalVarPct =
        portfolioVariance > 0 ? round2((varPct * marginalCov[idx]) / portfolioVariance) : varPct;

      // Leave-one-out dollar variance: V_P^2 - 2 * v_i * (V * marginalCov_i) + v_i^2 * sigma_i^2
      const totalDollarCovI = totalValueCents * marginalCov[idx];
      const dollarVarWithout = Math.max(
        0,
        totalDollarVariance - 2 * valI * totalDollarCovI + valI * valI * sigmaI * sigmaI
      );
      const varWithoutHoldingCents =
        activeHoldings.length <= 1 ? 0 : Math.round(horizonScale * Math.sqrt(dollarVarWithout));
      const incrementalVarCents = varCents - varWithoutHoldingCents;

      const riskWeightMultiplier =
        weightPctVal > 0 ? round2(varSharePctVal / weightPctVal) : 0;

      return {
        holdingId: h.id,
        symbol: h.symbol,
        name: h.name,
        category: h.category,
        marketValueCents: valI,
        weightPct: round1(weightPctVal),
        annualVolPct: profiles[idx].annualVolPct,
        beta: profiles[idx].beta,
        componentVarCents,
        componentVarPct,
        varSharePct: round1(varSharePctVal),
        standaloneVarCents,
        standaloneVarPct,
        diversificationOffsetCents,
        marginalVarPct,
        incrementalVarCents,
        varWithoutHoldingCents,
        riskWeightMultiplier,
      };
    })
    .sort((a, b) => b.componentVarCents - a.componentVarCents);

  const undiversifiedVarCents = contributions.reduce((s, c) => s + c.standaloneVarCents, 0);
  const totalDiversificationOffsetCents = Math.max(0, undiversifiedVarCents - varCents);

  // Portfolio total cost / unrealized return vs modeled vol for indicative return-to-vol ratio
  const totalCostCents = activeHoldings.reduce((s, h) => s + Math.max(0, Number(h.cost_basis_cents) || 0), 0);
  const totalReturnPct =
    totalCostCents > 0 ? ((totalValueCents - totalCostCents) / totalCostCents) * 100 : null;
  const returnToVolRatio =
    totalReturnPct !== null && annualVolPct > 0 ? round2(totalReturnPct / annualVolPct) : null;

  // Build smooth parametric return distribution curve (-3.8σ to +3.8σ) with shaded loss tail beyond -VaR
  const horizonSigmaPct = Math.max(0.05, horizonVolDecimal * 100);
  const steps = 57;
  const minZ = -3.8;
  const maxZ = 3.8;
  const distributionCurve: ReturnDistributionPoint[] = [];

  for (let s = 0; s < steps; s++) {
    const zVal = minZ + ((maxZ - minZ) * s) / (steps - 1);
    const retPct = round2(zVal * horizonSigmaPct);
    const density = Math.round((Math.exp(-0.5 * zVal * zVal) / Math.sqrt(2 * Math.PI)) * 1000) / 1000;
    const isBeyondVar = retPct <= -varPct;
    const pnlCents = Math.round(totalValueCents * (retPct / 100));
    distributionCurve.push({
      returnPct: retPct,
      label: `${retPct >= 0 ? '+' : ''}${retPct.toFixed(2)}%`,
      density,
      tailDensity: isBeyondVar ? density : null,
      coreDensity: isBeyondVar ? null : density,
      pnlCents,
      isBeyondVar,
    });
  }

  // Bridge the transition point so the tail and core Area segments meet seamlessly
  for (let i = 1; i < distributionCurve.length; i++) {
    if (distributionCurve[i - 1].isBeyondVar && !distributionCurve[i].isBeyondVar) {
      distributionCurve[i - 1].coreDensity = distributionCurve[i - 1].density;
      break;
    }
  }

  // Deterministic stress scenarios grounded in portfolio beta, duration, and volatility
  const eqShockPct = round2(-10 * portfolioBeta);
  const rateShockPct = round2(-1.0 * weightedDurationYears);
  const volSpikePct = round2(-(varPct * 2));

  const stressScenarios: StressScenarioEstimate[] = [
    {
      id: 'equity_pullback',
      label: 'Equity Market -10%',
      description: `Beta-adjusted (β ${round2(portfolioBeta)})`,
      impactPct: eqShockPct,
      impactCents: Math.round(totalValueCents * (eqShockPct / 100)),
    },
    {
      id: 'vol_spike',
      label: '2× Volatility Regime',
      description: `Doubled ${horizonDays}D ${confidence}% VaR tail`,
      impactPct: volSpikePct,
      impactCents: Math.round(totalValueCents * (volSpikePct / 100)),
    },
    {
      id: 'rate_shock',
      label: 'Rates +100 bps',
      description: `Effective duration ${round1(weightedDurationYears)} yrs`,
      impactPct: rateShockPct,
      impactCents: Math.round(totalValueCents * (rateShockPct / 100)),
    },
  ];

  return {
    summary: {
      totalValueCents,
      holdingsCount: activeHoldings.length,
      confidence,
      horizonDays,
      varPct,
      varCents,
      var90Pct,
      var95Pct,
      var99Pct,
      var999Pct,
      var90Cents,
      var95Cents,
      var99Cents,
      var999Cents,
      cvarPct,
      cvarCents,
      undiversifiedVarCents,
      totalDiversificationOffsetCents,
      annualVolPct,
      undiversifiedVolPct,
      diversificationReductionPct,
      dailyVolPct,
      monthlyVolPct,
      realizedVolPct: historical.realizedVolPct,
      downsideVolPct: historical.downsideVolPct,
      maxDrawdownPct: historical.maxDrawdownPct,
      returnToVolRatio,
      portfolioBeta: round2(portfolioBeta),
      riskTier: classifyRiskTier(annualVolPct, activeHoldings.length),
      topContributor: contributions[0] ?? null,
    },
    contributions,
    distributionCurve,
    confidenceComparison,
    stressScenarios,
  };
}
