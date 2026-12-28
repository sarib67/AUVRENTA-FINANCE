export type PortfolioRiskProfile = 'conservative' | 'balanced' | 'growth';
export type PortfolioHorizon = '3y' | '5y' | '10y+';

export interface PortfolioHoldingInput {
  id: number;
  symbol: string;
  name: string;
  category: string;
  quantity: number;
  avg_cost_cents: number;
  current_price_cents: number;
  day_change_pct: number;
}

export interface PortfolioAccountInput {
  account_type: string;
  balance_cents: number;
  status: string;
}

export interface PortfolioCategoryExposure {
  category: string;
  label: string;
  holdings_count: number;
  value_cents: number;
  cost_cents: number;
  pnl_cents: number;
  return_pct: number;
  weight_pct: number;
}

export interface PortfolioHoldingSnapshot {
  symbol: string;
  name: string;
  category: string;
  quantity: number;
  value_cents: number;
  cost_cents: number;
  pnl_cents: number;
  return_pct: number;
  day_change_pct: number;
  weight_pct: number;
}

export interface PortfolioRiskSnapshot {
  holdings_count: number;
  total_value_cents: number;
  total_cost_cents: number;
  unrealised_pnl_cents: number;
  total_return_pct: number;
  weighted_day_change_pct: number;
  liquid_cash_cents: number;
  cash_to_portfolio_pct: number;
  hhi_score: number;
  effective_positions: number;
  diversification_label:
    | 'Well diversified'
    | 'Moderately concentrated'
    | 'Highly concentrated'
    | 'No positions';
  top_holding: {
    symbol: string;
    name: string;
    weight_pct: number;
    category: string;
  } | null;
  top_category: {
    category: string;
    label: string;
    weight_pct: number;
  } | null;
  gainers_count: number;
  losers_count: number;
  categories: PortfolioCategoryExposure[];
  holdings: PortfolioHoldingSnapshot[];
}

export interface PortfolioAiInsightsResponse {
  executive_summary: string;
  risk_score: number;
  risk_band: 'low' | 'moderate' | 'elevated' | 'high';
  diversification_verdict: string;
  key_risks: Array<{
    title: string;
    severity: 'high' | 'medium' | 'watch';
    exposure: string;
    detail: string;
    mitigation: string;
  }>;
  recommendations: Array<{
    title: string;
    priority: 'high' | 'medium' | 'low';
    category: string;
    rationale: string;
    action_step: string;
  }>;
  rebalancing_targets: Array<{
    asset_class: string;
    current_pct: number;
    target_pct: number;
    delta_pct: number;
    note: string;
  }>;
  model: string;
  generated_at: string;
  risk_profile: PortfolioRiskProfile;
  horizon: PortfolioHorizon;
  display_currency: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  equities: 'Equities',
  etfs: 'ETFs',
  bonds: 'Bonds',
  fixed_income: 'Fixed Income',
  mutual_funds: 'Mutual Funds',
  other: 'Other Assets',
};

const TARGET_BENCHMARKS: Record<PortfolioRiskProfile, Record<string, number>> = {
  conservative: {
    fixed_income: 35,
    bonds: 25,
    etfs: 25,
    equities: 10,
    mutual_funds: 5,
  },
  balanced: {
    etfs: 35,
    equities: 25,
    bonds: 20,
    fixed_income: 12,
    mutual_funds: 8,
  },
  growth: {
    equities: 40,
    etfs: 40,
    mutual_funds: 10,
    bonds: 6,
    fixed_income: 4,
  },
};

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function buildPortfolioRiskSnapshot(params: {
  holdings: PortfolioHoldingInput[];
  accounts: PortfolioAccountInput[];
}): PortfolioRiskSnapshot {
  const validHoldings = params.holdings.filter(
    (h) => Number.isFinite(h.quantity) && h.quantity > 0 && h.current_price_cents > 0
  );

  const liquidCashCents = params.accounts
    .filter(
      (a) =>
        a.status !== 'closed' &&
        (a.account_type === 'current' ||
          a.account_type === 'savings' ||
          a.account_type === 'fixed_deposit')
    )
    .reduce((sum, a) => sum + Math.max(0, Math.round(a.balance_cents || 0)), 0);

  if (validHoldings.length === 0) {
    return {
      holdings_count: 0,
      total_value_cents: 0,
      total_cost_cents: 0,
      unrealised_pnl_cents: 0,
      total_return_pct: 0,
      weighted_day_change_pct: 0,
      liquid_cash_cents: liquidCashCents,
      cash_to_portfolio_pct: 0,
      hhi_score: 0,
      effective_positions: 0,
      diversification_label: 'No positions',
      top_holding: null,
      top_category: null,
      gainers_count: 0,
      losers_count: 0,
      categories: [],
      holdings: [],
    };
  }

  let totalValueCents = 0;
  let totalCostCents = 0;
  let weightedDayNum = 0;
  let gainersCount = 0;
  let losersCount = 0;

  const categoryMap = new Map<
    string,
    { count: number; valueCents: number; costCents: number }
  >();

  const enrichedHoldings = validHoldings.map((h) => {
    const valueCents = Math.round(h.quantity * h.current_price_cents);
    const costCents = Math.round(h.quantity * Math.max(0, h.avg_cost_cents));
    const pnlCents = valueCents - costCents;
    const returnPct = costCents > 0 ? round2((pnlCents / costCents) * 100) : 0;
    const dayPct = Number.isFinite(h.day_change_pct) ? round2(h.day_change_pct) : 0;

    totalValueCents += valueCents;
    totalCostCents += costCents;
    weightedDayNum += valueCents * dayPct;
    if (pnlCents > 0) gainersCount += 1;
    else if (pnlCents < 0) losersCount += 1;

    const bucket = categoryMap.get(h.category) ?? { count: 0, valueCents: 0, costCents: 0 };
    bucket.count += 1;
    bucket.valueCents += valueCents;
    bucket.costCents += costCents;
    categoryMap.set(h.category, bucket);

    return {
      symbol: h.symbol,
      name: h.name,
      category: h.category,
      quantity: h.quantity,
      value_cents: valueCents,
      cost_cents: costCents,
      pnl_cents: pnlCents,
      return_pct: returnPct,
      day_change_pct: dayPct,
    };
  });

  let hhiRaw = 0;
  const holdingsSnapshot: PortfolioHoldingSnapshot[] = enrichedHoldings
    .map((h) => {
      const sharePct = totalValueCents > 0 ? (h.value_cents / totalValueCents) * 100 : 0;
      hhiRaw += sharePct * sharePct;
      return { ...h, weight_pct: round1(sharePct) };
    })
    .sort((a, b) => b.value_cents - a.value_cents);

  const categories: PortfolioCategoryExposure[] = [...categoryMap.entries()]
    .map(([category, agg]) => {
      const pnlCents = agg.valueCents - agg.costCents;
      return {
        category,
        label: CATEGORY_LABELS[category] ?? category,
        holdings_count: agg.count,
        value_cents: agg.valueCents,
        cost_cents: agg.costCents,
        pnl_cents: pnlCents,
        return_pct: agg.costCents > 0 ? round2((pnlCents / agg.costCents) * 100) : 0,
        weight_pct: totalValueCents > 0 ? round1((agg.valueCents / totalValueCents) * 100) : 0,
      };
    })
    .sort((a, b) => b.value_cents - a.value_cents);

  const hhiScore = Math.round(hhiRaw);
  const effectivePositions = hhiScore > 0 ? round1(10000 / hhiScore) : 0;
  const diversificationLabel =
    hhiScore >= 4000
      ? 'Highly concentrated'
      : hhiScore >= 2000
        ? 'Moderately concentrated'
        : 'Well diversified';

  const unrealisedPnlCents = totalValueCents - totalCostCents;
  const totalReturnPct =
    totalCostCents > 0 ? round2((unrealisedPnlCents / totalCostCents) * 100) : 0;
  const weightedDayChangePct =
    totalValueCents > 0 ? round2(weightedDayNum / totalValueCents) : 0;
  const cashToPortfolioPct =
    totalValueCents > 0 ? round1((liquidCashCents / totalValueCents) * 100) : 0;

  return {
    holdings_count: holdingsSnapshot.length,
    total_value_cents: totalValueCents,
    total_cost_cents: totalCostCents,
    unrealised_pnl_cents: unrealisedPnlCents,
    total_return_pct: totalReturnPct,
    weighted_day_change_pct: weightedDayChangePct,
    liquid_cash_cents: liquidCashCents,
    cash_to_portfolio_pct: cashToPortfolioPct,
    hhi_score: hhiScore,
    effective_positions: effectivePositions,
    diversification_label: diversificationLabel,
    top_holding: holdingsSnapshot[0]
      ? {
          symbol: holdingsSnapshot[0].symbol,
          name: holdingsSnapshot[0].name,
          weight_pct: holdingsSnapshot[0].weight_pct,
          category: holdingsSnapshot[0].category,
        }
      : null,
    top_category: categories[0]
      ? {
          category: categories[0].category,
          label: categories[0].label,
          weight_pct: categories[0].weight_pct,
        }
      : null,
    gainers_count: gainersCount,
    losers_count: losersCount,
    categories,
    holdings: holdingsSnapshot,
  };
}

function formatMoneyForPrompt(cents: number, currency: string, fxRate: number): string {
  const rate = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 1;
  const converted = (cents / 100) * rate;
  const decimals = currency.toUpperCase() === 'JPY' ? 0 : 2;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(converted);
  } catch {
    return `${currency.toUpperCase()} ${converted.toFixed(decimals)}`;
  }
}

export function buildPortfolioAnalysisPrompt(params: {
  snapshot: PortfolioRiskSnapshot;
  riskProfile: PortfolioRiskProfile;
  horizon: PortfolioHorizon;
  displayCurrency: string;
  fxRate: number;
  focusPrompt?: string;
}): string {
  const { snapshot, riskProfile, horizon, displayCurrency, fxRate, focusPrompt } = params;
  const targetWeights = TARGET_BENCHMARKS[riskProfile];

  const payload = {
    investor_preferences: {
      risk_profile: riskProfile,
      investment_horizon: horizon,
      display_currency: displayCurrency,
      target_benchmark_weights_pct: targetWeights,
      user_focus_note: focusPrompt?.trim() || undefined,
    },
    portfolio_summary: {
      total_value: formatMoneyForPrompt(snapshot.total_value_cents, displayCurrency, fxRate),
      total_cost_basis: formatMoneyForPrompt(snapshot.total_cost_cents, displayCurrency, fxRate),
      unrealised_pnl: formatMoneyForPrompt(snapshot.unrealised_pnl_cents, displayCurrency, fxRate),
      total_return_pct: snapshot.total_return_pct,
      weighted_day_change_pct: snapshot.weighted_day_change_pct,
      liquid_cash_reserve: formatMoneyForPrompt(snapshot.liquid_cash_cents, displayCurrency, fxRate),
      cash_to_portfolio_ratio_pct: snapshot.cash_to_portfolio_pct,
      hhi_concentration_index: snapshot.hhi_score,
      effective_positions: snapshot.effective_positions,
      diversification_label: snapshot.diversification_label,
      holdings_count: snapshot.holdings_count,
      gainers_count: snapshot.gainers_count,
      losers_count: snapshot.losers_count,
    },
    asset_class_allocation: snapshot.categories.map((c) => ({
      asset_class: c.label,
      key: c.category,
      weight_pct: c.weight_pct,
      market_value: formatMoneyForPrompt(c.value_cents, displayCurrency, fxRate),
      return_pct: c.return_pct,
      holdings_count: c.holdings_count,
      reference_target_pct: targetWeights[c.category] ?? 0,
    })),
    holdings: snapshot.holdings.map((h) => ({
      symbol: h.symbol,
      name: h.name,
      category: CATEGORY_LABELS[h.category] ?? h.category,
      weight_pct: h.weight_pct,
      market_value: formatMoneyForPrompt(h.value_cents, displayCurrency, fxRate),
      return_pct: h.return_pct,
      day_change_pct: h.day_change_pct,
    })),
  };

  return `Analyze this live portfolio snapshot and produce a personalized risk assessment, rebalancing plan, and concrete recommendations calibrated to the investor's ${riskProfile} profile and ${horizon} horizon. Express all monetary amounts in ${displayCurrency} exactly matching the supplied figures.\n\n${JSON.stringify(payload)}`;
}

export const PORTFOLIO_INSIGHTS_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    executive_summary: {
      type: 'string',
      description:
        '2-3 crisp sentences evaluating current asset allocation, concentration, and fit with the chosen risk profile.',
    },
    risk_score: {
      type: 'integer',
      description: 'Composite risk score from 0 (ultra-defensive) to 100 (highly concentrated/aggressive).',
    },
    risk_band: {
      type: 'string',
      enum: ['low', 'moderate', 'elevated', 'high'],
    },
    diversification_verdict: {
      type: 'string',
      description: 'One concise sentence interpreting the HHI score and effective position count.',
    },
    key_risks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          severity: { type: 'string', enum: ['high', 'medium', 'watch'] },
          exposure: { type: 'string', description: 'Exact symbol, class, or percentage cited from snapshot.' },
          detail: { type: 'string' },
          mitigation: { type: 'string' },
        },
        required: ['title', 'severity', 'exposure', 'detail', 'mitigation'],
      },
    },
    recommendations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          priority: { type: 'string', enum: ['high', 'medium', 'low'] },
          category: { type: 'string' },
          rationale: { type: 'string' },
          action_step: { type: 'string' },
        },
        required: ['title', 'priority', 'category', 'rationale', 'action_step'],
      },
    },
    rebalancing_targets: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          asset_class: { type: 'string' },
          current_pct: { type: 'number' },
          target_pct: { type: 'number' },
          delta_pct: { type: 'number' },
          note: { type: 'string' },
        },
        required: ['asset_class', 'current_pct', 'target_pct', 'delta_pct', 'note'],
      },
    },
  },
  required: [
    'executive_summary',
    'risk_score',
    'risk_band',
    'diversification_verdict',
    'key_risks',
    'recommendations',
    'rebalancing_targets',
  ],
};

export function normalizePortfolioInsightsOutput(
  raw: Record<string, unknown>,
  meta: {
    model: string;
    riskProfile: PortfolioRiskProfile;
    horizon: PortfolioHorizon;
    displayCurrency: string;
  }
): PortfolioAiInsightsResponse {
  const scoreRaw = Number(raw.risk_score);
  const riskScore = Number.isFinite(scoreRaw)
    ? Math.max(0, Math.min(100, Math.round(scoreRaw)))
    : 50;

  const bandRaw = String(raw.risk_band || '');
  const riskBand: PortfolioAiInsightsResponse['risk_band'] =
    bandRaw === 'low' || bandRaw === 'moderate' || bandRaw === 'elevated' || bandRaw === 'high'
      ? bandRaw
      : riskScore >= 75
        ? 'high'
        : riskScore >= 55
          ? 'elevated'
          : riskScore >= 30
            ? 'moderate'
            : 'low';

  const keyRisks = Array.isArray(raw.key_risks)
    ? raw.key_risks.slice(0, 4).map((item) => {
        const obj = (item ?? {}) as Record<string, unknown>;
        const sev = String(obj.severity || '');
        return {
          title: String(obj.title || 'Portfolio Risk').trim(),
          severity: (sev === 'high' || sev === 'medium' ? sev : 'watch') as 'high' | 'medium' | 'watch',
          exposure: String(obj.exposure || 'Portfolio').trim(),
          detail: String(obj.detail || '').trim(),
          mitigation: String(obj.mitigation || '').trim(),
        };
      })
    : [];

  const recommendations = Array.isArray(raw.recommendations)
    ? raw.recommendations.slice(0, 4).map((item) => {
        const obj = (item ?? {}) as Record<string, unknown>;
        const prio = String(obj.priority || '');
        return {
          title: String(obj.title || 'Rebalancing Action').trim(),
          priority: (prio === 'high' || prio === 'low' ? prio : 'medium') as 'high' | 'medium' | 'low',
          category: String(obj.category || 'Allocation').trim(),
          rationale: String(obj.rationale || '').trim(),
          action_step: String(obj.action_step || '').trim(),
        };
      })
    : [];

  const rebalancingTargets = Array.isArray(raw.rebalancing_targets)
    ? raw.rebalancing_targets.slice(0, 5).map((item) => {
        const obj = (item ?? {}) as Record<string, unknown>;
        const cur = Number(obj.current_pct);
        const tgt = Number(obj.target_pct);
        const safeCur = Number.isFinite(cur) ? round1(Math.max(0, Math.min(100, cur))) : 0;
        const safeTgt = Number.isFinite(tgt) ? round1(Math.max(0, Math.min(100, tgt))) : 0;
        const delta = round1(safeTgt - safeCur);
        return {
          asset_class: String(obj.asset_class || 'Other').trim(),
          current_pct: safeCur,
          target_pct: safeTgt,
          delta_pct: delta,
          note: String(obj.note || '').trim(),
        };
      })
    : [];

  return {
    executive_summary: String(raw.executive_summary || '').trim(),
    risk_score: riskScore,
    risk_band: riskBand,
    diversification_verdict: String(raw.diversification_verdict || '').trim(),
    key_risks: keyRisks,
    recommendations,
    rebalancing_targets: rebalancingTargets,
    model: meta.model,
    generated_at: new Date().toISOString(),
    risk_profile: meta.riskProfile,
    horizon: meta.horizon,
    display_currency: meta.displayCurrency,
  };
}
