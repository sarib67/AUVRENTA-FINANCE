import type { InvestmentHolding } from '../types';
import {
  buildPortfolioRiskAnalytics,
  getAssetPairCorrelation,
  resolveAssetRiskProfile,
  type VarConfidence,
  type VarHorizonDays,
} from './portfolioRisk';

export type MacroShockPresetId =
  | 'stagflation'
  | 'hard_landing'
  | 'hawkish_shock'
  | 'credit_crunch'
  | 'custom';

export type MacroCorrelationRegime =
  | 'flight_to_safety'
  | 'inflation_flip'
  | 'systemic_crisis';

export interface MacroShockParams {
  rateShockBps: number;
  inflationShockPct: number;
  gdpShockPct: number;
  creditSpreadBps: number;
  vixMultiplier: number;
  correlationRegime: MacroCorrelationRegime;
}

export interface MacroShockPreset {
  id: Exclude<MacroShockPresetId, 'custom'>;
  shortLabel: string;
  title: string;
  subtitle: string;
  summary: string;
  params: MacroShockParams;
}

export interface MacroVarHorizonComparison {
  horizonDays: VarHorizonDays;
  horizonLabel: '1D' | '10D' | '1M';
  horizonTitle: string;
  baselineVarCents: number;
  stressedVarCents: number;
  baselineVarPct: number;
  stressedVarPct: number;
  baselineCvarCents: number;
  stressedCvarCents: number;
  baselineVarUnits: number;
  stressedVarUnits: number;
  baselineCvarUnits: number;
  stressedCvarUnits: number;
  varDeltaCents: number;
  amplificationRatio: number;
}

export interface MacroDistributionPoint {
  returnPct: number;
  label: string;
  baselineDensity: number;
  stressedDensity: number;
  stressedTailDensity: number | null;
  baselinePnlCents: number;
  stressedPnlCents: number;
}

export interface MacroHoldingVarImpact {
  holdingId: number;
  symbol: string;
  name: string;
  category: InvestmentHolding['category'];
  preValueCents: number;
  postValueCents: number;
  valuationShockPct: number;
  valuationImpactCents: number;
  baselineVolPct: number;
  stressedVolPct: number;
  baselineComponentVarCents: number;
  stressedComponentVarCents: number;
  varDeltaCents: number;
  varDeltaPct: number;
  stressedVarSharePct: number;
}

export interface MacroVarStressResult {
  presetId: MacroShockPresetId;
  title: string;
  subtitle: string;
  summary: string;
  confidence: VarConfidence;
  horizonDays: VarHorizonDays;
  params: MacroShockParams;
  holdingsCount: number;
  preTotalCents: number;
  postTotalCents: number;
  macroValuationImpactCents: number;
  macroValuationImpactPct: number;
  baselineVarPct: number;
  baselineVarCents: number;
  stressedVarPct: number;
  stressedVarCents: number;
  varDeltaCents: number;
  varDeltaPctPoints: number;
  varAmplificationRatio: number;
  baselineCvarCents: number;
  stressedCvarCents: number;
  baselineAnnualVolPct: number;
  stressedAnnualVolPct: number;
  equityBondCorrelation: number;
  combinedCapitalAtRiskCents: number;
  combinedCapitalAtRiskPct: number;
  worstVarDriver: MacroHoldingVarImpact | null;
  holdingImpacts: MacroHoldingVarImpact[];
  horizonComparisons: MacroVarHorizonComparison[];
  distributionComparison: MacroDistributionPoint[];
}

export const DEFAULT_CUSTOM_MACRO_PARAMS: MacroShockParams = {
  rateShockBps: 200,
  inflationShockPct: 3.0,
  gdpShockPct: -2.0,
  creditSpreadBps: 200,
  vixMultiplier: 1.85,
  correlationRegime: 'inflation_flip',
};

export const MACRO_SHOCK_PRESETS: readonly MacroShockPreset[] = [
  {
    id: 'stagflation',
    shortLabel: 'Stagflation',
    title: 'Stagflation & Policy Trap',
    subtitle: '+250 bps rates · +4.0% CPI · -2.4% GDP',
    summary:
      'Persistent inflation forces restrictive yields while growth stalls, flipping stock-bond correlation positive and expanding tail VaR.',
    params: {
      rateShockBps: 250,
      inflationShockPct: 4.0,
      gdpShockPct: -2.4,
      creditSpreadBps: 240,
      vixMultiplier: 1.95,
      correlationRegime: 'inflation_flip',
    },
  },
  {
    id: 'hard_landing',
    shortLabel: 'Hard Landing',
    title: 'Deflationary Hard Landing',
    subtitle: '-4.5% GDP · +380 bps spreads · -150 bps cuts',
    summary:
      'Sharp recessionary contraction widens credit spreads and triggers emergency rate cuts, rewarding high-grade Treasury ballast.',
    params: {
      rateShockBps: -150,
      inflationShockPct: -1.2,
      gdpShockPct: -4.5,
      creditSpreadBps: 380,
      vixMultiplier: 2.35,
      correlationRegime: 'flight_to_safety',
    },
  },
  {
    id: 'hawkish_shock',
    shortLabel: 'Hawkish Hike',
    title: 'Hawkish Central Bank Shock',
    subtitle: '+300 bps rates · +2.5% CPI · 1.7× Vol',
    summary:
      'Unexpected central bank tightening compresses long-duration bond valuations and high-multiple growth equities simultaneously.',
    params: {
      rateShockBps: 300,
      inflationShockPct: 2.5,
      gdpShockPct: -1.0,
      creditSpreadBps: 150,
      vixMultiplier: 1.7,
      correlationRegime: 'inflation_flip',
    },
  },
  {
    id: 'credit_crunch',
    shortLabel: 'Credit Crunch',
    title: 'Systemic Credit Crunch',
    subtitle: '+450 bps spreads · 2.65× Vol · Crisis Corr',
    summary:
      'Wholesale funding stress spikes implied volatility and drives cross-asset correlations toward 0.8+, eroding diversification offsets.',
    params: {
      rateShockBps: 50,
      inflationShockPct: 0.6,
      gdpShockPct: -3.2,
      creditSpreadBps: 450,
      vixMultiplier: 2.65,
      correlationRegime: 'systemic_crisis',
    },
  },
];

const Z_SCORE_MAP: Record<VarConfidence, number> = {
  90: 1.2815516,
  95: 1.6448536,
  99: 2.3263479,
  99.9: 3.0902323,
};

const CVAR_MULTIPLIER_MAP: Record<VarConfidence, number> = {
  90: 1.7549833,
  95: 2.0627128,
  99: 2.6652142,
  99.9: 3.3670901,
};

const HORIZON_SPECS: ReadonlyArray<{
  horizonDays: VarHorizonDays;
  horizonLabel: '1D' | '10D' | '1M';
  horizonTitle: string;
}> = [
  { horizonDays: 1, horizonLabel: '1D', horizonTitle: '1-Day Horizon' },
  { horizonDays: 10, horizonLabel: '10D', horizonTitle: '10-Day Horizon' },
  { horizonDays: 21, horizonLabel: '1M', horizonTitle: '1-Month (21D)' },
];

const SOVEREIGN_BOND_SYMBOLS = new Set(['UST10Y', 'IEF', 'TLT', 'SHV', 'SGOV', 'BIL']);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function getValueCents(h: InvestmentHolding): number {
  if (Number.isFinite(h.market_value_cents) && h.market_value_cents > 0) {
    return Math.round(h.market_value_cents);
  }
  return Math.max(0, Math.round((Number(h.quantity) || 0) * (Number(h.current_price_cents) || 0)));
}

function sanitizeMacroParams(raw: MacroShockParams): MacroShockParams {
  return {
    rateShockBps: clamp(raw.rateShockBps, -250, 450),
    inflationShockPct: clamp(raw.inflationShockPct, -3, 7),
    gdpShockPct: clamp(raw.gdpShockPct, -7, 4),
    creditSpreadBps: clamp(raw.creditSpreadBps, -100, 600),
    vixMultiplier: round2(clamp(raw.vixMultiplier, 0.75, 3.25)),
    correlationRegime: raw.correlationRegime,
  };
}

function isEquityLike(cat: InvestmentHolding['category']): boolean {
  return cat === 'equities' || cat === 'etfs' || cat === 'mutual_funds';
}

export function getStressedPairCorrelation(
  a: Pick<InvestmentHolding, 'id' | 'symbol' | 'category'>,
  b: Pick<InvestmentHolding, 'id' | 'symbol' | 'category'>,
  regime: MacroCorrelationRegime
): number {
  const baseRho = getAssetPairCorrelation(a, b);
  if (a.id === b.id || a.symbol.trim().toUpperCase() === b.symbol.trim().toUpperCase()) {
    return 1.0;
  }

  const eqBondPair =
    (isEquityLike(a.category) && b.category === 'bonds') ||
    (isEquityLike(b.category) && a.category === 'bonds');

  if (eqBondPair) {
    if (regime === 'inflation_flip') return 0.38;
    if (regime === 'systemic_crisis') return 0.18;
    return -0.28; // flight_to_safety
  }

  if (a.category === 'fixed_income' || b.category === 'fixed_income') {
    if (regime === 'systemic_crisis') return round2(Math.min(0.65, baseRho + 0.12));
    return baseRho;
  }

  if (regime === 'systemic_crisis') {
    return round2(Math.min(0.94, baseRho * 0.4 + 0.82 * 0.6));
  }
  if (regime === 'inflation_flip') {
    return round2(Math.min(0.9, baseRho * 0.65 + 0.78 * 0.35));
  }
  return round2(Math.min(0.88, baseRho * 0.7 + 0.76 * 0.3));
}

function computeMacroAssetShockPct(
  holding: InvestmentHolding,
  params: MacroShockParams
): number {
  const sym = holding.symbol.trim().toUpperCase();
  const profile = resolveAssetRiskProfile(holding);
  const ratePct = params.rateShockBps / 100;
  const spreadPct = params.creditSpreadBps / 100;

  if (holding.category === 'fixed_income') {
    // Short-term bills/cash reserves benefit modestly from higher policy rates, minimal spread drag
    const carryEffect = ratePct * 0.35 - Math.max(0, spreadPct) * 0.15;
    return round2(clamp(carryEffect, -4.5, 4.5));
  }

  if (holding.category === 'bonds') {
    const duration = Math.max(1.5, profile.durationYears || 6.5);
    const rateComponent = -duration * ratePct;
    const convexityAdjust = 0.04 * duration * ratePct * ratePct;
    const creditFactor = SOVEREIGN_BOND_SYMBOLS.has(sym) ? 0.15 : 1.1;
    const creditComponent = -creditFactor * spreadPct;
    const inflationDrag = -Math.max(0, params.inflationShockPct) * 0.45;
    return round2(clamp(rateComponent + convexityAdjust + creditComponent + inflationDrag, -65, 42));
  }

  if (holding.category === 'other') {
    const altImpact =
      params.gdpShockPct * 2.8 -
      ratePct * 1.6 -
      Math.max(0, spreadPct) * 1.9 -
      Math.max(0, params.inflationShockPct) * 0.6;
    return round2(clamp(altImpact, -70, 35));
  }

  // Equities, ETFs, Mutual Funds
  const betaScale = clamp(profile.beta, 0.55, 1.55);
  const gdpComponent = params.gdpShockPct * 4.2;
  const discountRateComponent = -ratePct * 2.1;
  const inflationMarginDrag = -Math.max(0, params.inflationShockPct) * 1.4;
  const creditDrag = -spreadPct * 2.8;
  const rawEquityShock = (gdpComponent + discountRateComponent + inflationMarginDrag + creditDrag) * betaScale;
  return round2(clamp(rawEquityShock, -78, 45));
}

function computeStressedAssetAnnualVolPct(
  holding: InvestmentHolding,
  params: MacroShockParams
): number {
  const profile = resolveAssetRiskProfile(holding);
  const rateAbsPct = Math.abs(params.rateShockBps) / 100;
  const gdpContraction = Math.max(0, -params.gdpShockPct);
  const spreadExpansion = Math.max(0, params.creditSpreadBps / 100);

  if (holding.category === 'fixed_income') {
    const mutedMult = 1 + (params.vixMultiplier - 1) * 0.25 + rateAbsPct * 0.05;
    return round2(clamp(profile.annualVolPct * mutedMult, 0.4, 14));
  }

  if (holding.category === 'bonds') {
    const durationMult = 1 + rateAbsPct * 0.14 * Math.min(2, (profile.durationYears || 6) / 6);
    const volScale = (0.65 + 0.35 * params.vixMultiplier) * durationMult + spreadExpansion * 0.04;
    return round2(clamp(profile.annualVolPct * volScale, 1.5, 48));
  }

  const macroExtra =
    (gdpContraction * 0.035 + spreadExpansion * 0.04 + Math.max(0, params.inflationShockPct) * 0.02) *
    clamp(profile.beta, 0.65, 1.4);
  const totalMult = params.vixMultiplier + macroExtra;
  return round2(clamp(profile.annualVolPct * totalMult, 2.0, 95));
}

function buildCovarianceVarMetrics(params: {
  holdings: InvestmentHolding[];
  valuesCents: number[];
  annualVolsPct: number[];
  correlationFn: (a: InvestmentHolding, b: InvestmentHolding) => number;
  confidence: VarConfidence;
  horizonDays: VarHorizonDays;
}) {
  const { holdings, valuesCents, annualVolsPct, correlationFn, confidence, horizonDays } = params;
  const n = holdings.length;
  const totalValueCents = valuesCents.reduce((s, v) => s + v, 0);
  if (n === 0 || totalValueCents <= 0) {
    return {
      totalValueCents: 0,
      annualVolPct: 0,
      dailyVolDecimal: 0,
      varPct: 0,
      varCents: 0,
      cvarPct: 0,
      cvarCents: 0,
      componentVarCents: new Array<number>(n).fill(0),
      varSharesPct: new Array<number>(n).fill(0),
    };
  }

  const weights = valuesCents.map((v) => v / totalValueCents);
  const marginalCov = new Array<number>(n).fill(0);
  let portfolioVariance = 0;

  for (let i = 0; i < n; i++) {
    const sigmaI = annualVolsPct[i] / 100;
    let covSum = 0;
    for (let j = 0; j < n; j++) {
      const sigmaJ = annualVolsPct[j] / 100;
      const rho = correlationFn(holdings[i], holdings[j]);
      covSum += rho * sigmaI * sigmaJ * weights[j];
    }
    marginalCov[i] = covSum;
    portfolioVariance += weights[i] * covSum;
  }

  const annualVolDecimal = Math.sqrt(Math.max(0, portfolioVariance));
  const dailyVolDecimal = annualVolDecimal / Math.sqrt(252);
  const horizonVolDecimal = dailyVolDecimal * Math.sqrt(horizonDays);

  const z = Z_SCORE_MAP[confidence];
  const cvarMult = CVAR_MULTIPLIER_MAP[confidence];
  const varDecimal = z * horizonVolDecimal;
  const cvarDecimal = cvarMult * horizonVolDecimal;

  const varPct = round2(varDecimal * 100);
  const cvarPct = round2(cvarDecimal * 100);
  const varCents = Math.round(totalValueCents * varDecimal);
  const cvarCents = Math.round(totalValueCents * cvarDecimal);

  const rawShares = weights.map((w, idx) =>
    portfolioVariance > 0 ? Math.max(0, (w * marginalCov[idx]) / portfolioVariance) : w
  );
  const sumShares = rawShares.reduce((s, r) => s + r, 0) || 1;
  const componentVarCents = rawShares.map((r) => Math.round(varCents * (r / sumShares)));
  const varSharesPct = rawShares.map((r) => round1((r / sumShares) * 100));

  return {
    totalValueCents,
    annualVolPct: round2(annualVolDecimal * 100),
    dailyVolDecimal,
    varPct,
    varCents,
    cvarPct,
    cvarCents,
    componentVarCents,
    varSharesPct,
  };
}

export function simulateMacroVarStress(params: {
  holdings: InvestmentHolding[];
  presetId: MacroShockPresetId;
  customParams?: MacroShockParams;
  confidence?: VarConfidence;
  horizonDays?: VarHorizonDays;
}): MacroVarStressResult {
  const confidence: VarConfidence = params.confidence ?? 95;
  const horizonDays: VarHorizonDays = params.horizonDays ?? 10;

  const presetDef =
    params.presetId === 'custom'
      ? null
      : MACRO_SHOCK_PRESETS.find((p) => p.id === params.presetId) ?? MACRO_SHOCK_PRESETS[0];

  const resolvedParams = sanitizeMacroParams(
    presetDef ? presetDef.params : params.customParams ?? DEFAULT_CUSTOM_MACRO_PARAMS
  );

  const title = presetDef ? presetDef.title : 'Custom Macroeconomic Shock';
  const subtitle = presetDef
    ? presetDef.subtitle
    : `${resolvedParams.rateShockBps >= 0 ? '+' : ''}${resolvedParams.rateShockBps} bps rates · ${resolvedParams.gdpShockPct >= 0 ? '+' : ''}${resolvedParams.gdpShockPct.toFixed(1)}% GDP · ${resolvedParams.vixMultiplier.toFixed(2)}× Vol`;
  const summary = presetDef
    ? presetDef.summary
    : 'Interactive multi-factor macro stress model adjusting policy rates, inflation, GDP growth, credit spreads, volatility, and correlation regime.';

  const activeHoldings = params.holdings.filter((h) => getValueCents(h) > 0);
  const baseline = buildPortfolioRiskAnalytics({
    holdings: activeHoldings,
    confidence,
    horizonDays,
  });

  if (activeHoldings.length === 0) {
    return {
      presetId: params.presetId,
      title,
      subtitle,
      summary,
      confidence,
      horizonDays,
      params: resolvedParams,
      holdingsCount: 0,
      preTotalCents: 0,
      postTotalCents: 0,
      macroValuationImpactCents: 0,
      macroValuationImpactPct: 0,
      baselineVarPct: 0,
      baselineVarCents: 0,
      stressedVarPct: 0,
      stressedVarCents: 0,
      varDeltaCents: 0,
      varDeltaPctPoints: 0,
      varAmplificationRatio: 1,
      baselineCvarCents: 0,
      stressedCvarCents: 0,
      baselineAnnualVolPct: 0,
      stressedAnnualVolPct: 0,
      equityBondCorrelation: -0.12,
      combinedCapitalAtRiskCents: 0,
      combinedCapitalAtRiskPct: 0,
      worstVarDriver: null,
      holdingImpacts: [],
      horizonComparisons: [],
      distributionComparison: [],
    };
  }

  const preValues = activeHoldings.map(getValueCents);
  const preTotalCents = preValues.reduce((s, v) => s + v, 0);

  const valuationShocksPct = activeHoldings.map((h) => computeMacroAssetShockPct(h, resolvedParams));
  const postValues = activeHoldings.map((_h, idx) =>
    Math.max(1, Math.round(preValues[idx] * (1 + valuationShocksPct[idx] / 100)))
  );
  const postTotalCents = postValues.reduce((s, v) => s + v, 0);
  const macroValuationImpactCents = postTotalCents - preTotalCents;
  const macroValuationImpactPct = preTotalCents > 0 ? round2((macroValuationImpactCents / preTotalCents) * 100) : 0;

  const baselineVolsPct = activeHoldings.map((h) => resolveAssetRiskProfile(h).annualVolPct);
  const stressedVolsPct = activeHoldings.map((h) => computeStressedAssetAnnualVolPct(h, resolvedParams));

  const baselineVarCalc = buildCovarianceVarMetrics({
    holdings: activeHoldings,
    valuesCents: preValues,
    annualVolsPct: baselineVolsPct,
    correlationFn: (a, b) => getAssetPairCorrelation(a, b),
    confidence,
    horizonDays,
  });

  const stressedVarCalc = buildCovarianceVarMetrics({
    holdings: activeHoldings,
    valuesCents: postValues,
    annualVolsPct: stressedVolsPct,
    correlationFn: (a, b) => getStressedPairCorrelation(a, b, resolvedParams.correlationRegime),
    confidence,
    horizonDays,
  });

  const varDeltaCents = stressedVarCalc.varCents - baselineVarCalc.varCents;
  const varDeltaPctPoints = round2(stressedVarCalc.varPct - baselineVarCalc.varPct);
  const varAmplificationRatio =
    baselineVarCalc.varCents > 0
      ? round2(stressedVarCalc.varCents / baselineVarCalc.varCents)
      : 1;

  const combinedCapitalAtRiskCents =
    Math.max(0, -macroValuationImpactCents) + stressedVarCalc.varCents;
  const combinedCapitalAtRiskPct =
    preTotalCents > 0 ? round2((combinedCapitalAtRiskCents / preTotalCents) * 100) : 0;

  const equityBondCorrelation =
    resolvedParams.correlationRegime === 'inflation_flip'
      ? 0.38
      : resolvedParams.correlationRegime === 'systemic_crisis'
        ? 0.18
        : -0.28;

  const holdingImpacts: MacroHoldingVarImpact[] = activeHoldings
    .map((h, idx) => {
      const baseVar = baselineVarCalc.componentVarCents[idx];
      const stressedVar = stressedVarCalc.componentVarCents[idx];
      const deltaVar = stressedVar - baseVar;
      return {
        holdingId: h.id,
        symbol: h.symbol,
        name: h.name,
        category: h.category,
        preValueCents: preValues[idx],
        postValueCents: postValues[idx],
        valuationShockPct: valuationShocksPct[idx],
        valuationImpactCents: postValues[idx] - preValues[idx],
        baselineVolPct: baselineVolsPct[idx],
        stressedVolPct: stressedVolsPct[idx],
        baselineComponentVarCents: baseVar,
        stressedComponentVarCents: stressedVar,
        varDeltaCents: deltaVar,
        varDeltaPct: baseVar > 0 ? round1((deltaVar / baseVar) * 100) : 0,
        stressedVarSharePct: stressedVarCalc.varSharesPct[idx],
      };
    })
    .sort((a, b) => b.stressedComponentVarCents - a.stressedComponentVarCents);

  const horizonComparisons: MacroVarHorizonComparison[] = HORIZON_SPECS.map((h) => {
    const baseHVol = baselineVarCalc.dailyVolDecimal * Math.sqrt(h.horizonDays);
    const stressHVol = stressedVarCalc.dailyVolDecimal * Math.sqrt(h.horizonDays);
    const z = Z_SCORE_MAP[confidence];
    const cMult = CVAR_MULTIPLIER_MAP[confidence];

    const baselineVarCents = Math.round(preTotalCents * z * baseHVol);
    const stressedVarCents = Math.round(postTotalCents * z * stressHVol);
    const baselineCvarCents = Math.round(preTotalCents * cMult * baseHVol);
    const stressedCvarCents = Math.round(postTotalCents * cMult * stressHVol);

    return {
      horizonDays: h.horizonDays,
      horizonLabel: h.horizonLabel,
      horizonTitle: h.horizonTitle,
      baselineVarCents,
      stressedVarCents,
      baselineVarPct: round2(z * baseHVol * 100),
      stressedVarPct: round2(z * stressHVol * 100),
      baselineCvarCents,
      stressedCvarCents,
      baselineVarUnits: Math.round(baselineVarCents / 100),
      stressedVarUnits: Math.round(stressedVarCents / 100),
      baselineCvarUnits: Math.round(baselineCvarCents / 100),
      stressedCvarUnits: Math.round(stressedCvarCents / 100),
      varDeltaCents: stressedVarCents - baselineVarCents,
      amplificationRatio:
        baselineVarCents > 0 ? round2(stressedVarCents / baselineVarCents) : 1,
    };
  });

  // Shared x-grid spanning -3.8 * stressedSigma to +3.8 * stressedSigma so 99.9% tails render cleanly
  const baseSigmaPct = Math.max(0.05, baselineVarCalc.dailyVolDecimal * Math.sqrt(horizonDays) * 100);
  const stressSigmaPct = Math.max(0.05, stressedVarCalc.dailyVolDecimal * Math.sqrt(horizonDays) * 100);
  const maxSpanPct = Math.max(baseSigmaPct, stressSigmaPct) * 3.8;
  const steps = 49;
  const distributionComparison: MacroDistributionPoint[] = [];

  for (let i = 0; i < steps; i++) {
    const retPct = round2(-maxSpanPct + ((2 * maxSpanPct) * i) / (steps - 1));
    const zBase = retPct / baseSigmaPct;
    const zStress = retPct / stressSigmaPct;
    const baselineDensity =
      Math.round((Math.exp(-0.5 * zBase * zBase) / (Math.sqrt(2 * Math.PI) * baseSigmaPct)) * 1000) / 1000;
    const stressedDensity =
      Math.round((Math.exp(-0.5 * zStress * zStress) / (Math.sqrt(2 * Math.PI) * stressSigmaPct)) * 1000) / 1000;
    const isStressedTail = retPct <= -stressedVarCalc.varPct;

    distributionComparison.push({
      returnPct: retPct,
      label: `${retPct >= 0 ? '+' : ''}${retPct.toFixed(2)}%`,
      baselineDensity,
      stressedDensity,
      stressedTailDensity: isStressedTail ? stressedDensity : null,
      baselinePnlCents: Math.round(preTotalCents * (retPct / 100)),
      stressedPnlCents: Math.round(postTotalCents * (retPct / 100)),
    });
  }

  return {
    presetId: params.presetId,
    title,
    subtitle,
    summary,
    confidence,
    horizonDays,
    params: resolvedParams,
    holdingsCount: activeHoldings.length,
    preTotalCents,
    postTotalCents,
    macroValuationImpactCents,
    macroValuationImpactPct,
    baselineVarPct: baseline.summary.varPct,
    baselineVarCents: baselineVarCalc.varCents,
    stressedVarPct: stressedVarCalc.varPct,
    stressedVarCents: stressedVarCalc.varCents,
    varDeltaCents,
    varDeltaPctPoints,
    varAmplificationRatio,
    baselineCvarCents: baselineVarCalc.cvarCents,
    stressedCvarCents: stressedVarCalc.cvarCents,
    baselineAnnualVolPct: baselineVarCalc.annualVolPct,
    stressedAnnualVolPct: stressedVarCalc.annualVolPct,
    equityBondCorrelation,
    combinedCapitalAtRiskCents,
    combinedCapitalAtRiskPct,
    worstVarDriver: holdingImpacts[0] ?? null,
    holdingImpacts,
    horizonComparisons,
    distributionComparison,
  };
}
