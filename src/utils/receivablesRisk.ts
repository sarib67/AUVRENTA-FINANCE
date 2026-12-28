export type CreditRiskTier = 'low' | 'moderate' | 'elevated' | 'high';

export interface CounterpartyInvoiceSample {
  id: number;
  client_id?: number | null;
  client_name: string;
  client_email: string;
  status: string;
  issue_date: string;
  due_date: string;
  paid_at?: string | null;
  total_cents: number;
}

export interface CounterpartyRiskAssessment {
  counterparty_key: string;
  client_id: number | null;
  client_name: string;
  client_email: string;
  credit_score: number; // 300 - 850
  risk_tier: CreditRiskTier;
  risk_label: string;
  recommended_terms: string;
  recommended_credit_limit_cents: number;
  open_exposure_cents: number;
  overdue_exposure_cents: number;
  paid_total_cents: number;
  total_invoices: number;
  overdue_count: number;
  paid_count: number;
  overdue_ratio_pct: number;
  on_time_rate_pct: number;
  avg_days_past_due: number;
  exposure_share_pct: number;
  managed_assets_cents: number;
  risk_factors: string[];
}

export interface ReceivablesRiskPortfolioSummary {
  weighted_avg_score: number;
  portfolio_tier: CreditRiskTier;
  total_open_ar_cents: number;
  high_risk_exposure_cents: number;
  top_concentration_name: string;
  top_concentration_pct: number;
  counterparty_count: number;
  counterparties: CounterpartyRiskAssessment[];
}

function diffDaysUtc(earlierIso: string, laterIso: string): number {
  const a = Date.parse(earlierIso.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(laterIso.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function classifyRiskTier(score: number): {
  tier: CreditRiskTier;
  label: string;
  recommendedTerms: string;
} {
  if (score >= 740) {
    return { tier: 'low', label: 'Low Risk', recommendedTerms: 'Net 45' };
  }
  if (score >= 650) {
    return { tier: 'moderate', label: 'Moderate', recommendedTerms: 'Net 30' };
  }
  if (score >= 540) {
    return { tier: 'elevated', label: 'Elevated', recommendedTerms: 'Net 15' };
  }
  return { tier: 'high', label: 'High Risk', recommendedTerms: '50% Deposit / Net 7' };
}

export function assessCounterpartyCreditRisk(params: {
  counterparty_key: string;
  client_id?: number | null;
  client_name: string;
  client_email: string;
  invoices: CounterpartyInvoiceSample[];
  managed_assets_cents?: number;
  total_open_ar_cents?: number;
  todayIso?: string;
}): CounterpartyRiskAssessment {
  const todayIso = (params.todayIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const managedAssets = Math.max(0, Number(params.managed_assets_cents || 0));
  const validInvoices = params.invoices.filter((i) => i.status !== 'void');

  let openExposure = 0;
  let overdueExposure = 0;
  let paidTotal = 0;
  let overdueCount = 0;
  let paidCount = 0;
  let onTimePaidCount = 0;
  let totalPastDueDays = 0;
  let pastDueSamples = 0;

  for (const inv of validInvoices) {
    const amount = Math.max(0, Number(inv.total_cents || 0));
    if (inv.status === 'paid') {
      paidCount += 1;
      paidTotal += amount;
      const paidDate = inv.paid_at ? inv.paid_at.slice(0, 10) : todayIso;
      const daysLate = Math.max(0, diffDaysUtc(inv.due_date, paidDate));
      if (daysLate <= 3) {
        onTimePaidCount += 1;
      } else {
        totalPastDueDays += daysLate;
        pastDueSamples += 1;
      }
    } else {
      // Open (draft, sent, overdue)
      openExposure += amount;
      const daysPastDue = diffDaysUtc(inv.due_date, todayIso);
      const isOverdue = inv.status === 'overdue' || (inv.status === 'sent' && daysPastDue > 0);
      if (isOverdue) {
        overdueCount += 1;
        overdueExposure += amount;
        totalPastDueDays += Math.max(1, daysPastDue);
        pastDueSamples += 1;
      }
    }
  }

  const totalOpenPortfolio = Math.max(openExposure, Number(params.total_open_ar_cents || 0));
  const exposureSharePct = totalOpenPortfolio > 0 ? Math.round((openExposure / totalOpenPortfolio) * 1000) / 10 : 0;
  const overdueRatioPct = openExposure > 0 ? Math.round((overdueExposure / openExposure) * 1000) / 10 : 0;
  const onTimeRatePct = paidCount > 0 ? Math.round((onTimePaidCount / paidCount) * 100) : validInvoices.length > 0 ? 100 : 100;
  const avgDaysPastDue = pastDueSamples > 0 ? Math.round(totalPastDueDays / pastDueSamples) : 0;

  // Transparent deterministic credit scoring model (base 690, bounded 300–850)
  let score = 690;
  const riskFactors: string[] = [];

  if (paidCount > 0) {
    const onTimeBonus = Math.round(((onTimeRatePct - 50) / 50) * 75);
    score += onTimeBonus;
    if (onTimeRatePct >= 90) {
      riskFactors.push(`Strong settlement record (${onTimeRatePct}% paid on time).`);
    } else if (onTimeRatePct < 65) {
      riskFactors.push(`Frequent late settlements (${onTimeRatePct}% on-time rate).`);
    }
  } else {
    riskFactors.push('Limited settled invoice history — baseline underwriting applied.');
  }

  if (overdueCount > 0) {
    const overduePenalty = Math.min(190, Math.round(overdueRatioPct * 1.45) + overdueCount * 18);
    score -= overduePenalty;
    riskFactors.push(`${overdueCount} overdue invoice${overdueCount === 1 ? '' : 's'} totaling ${overdueRatioPct}% of open balance.`);
  }

  if (avgDaysPastDue > 0) {
    const latenessPenalty = Math.min(110, Math.round(avgDaysPastDue * 1.6));
    score -= latenessPenalty;
    if (avgDaysPastDue >= 30) {
      riskFactors.push(`Aging delay averaging ${avgDaysPastDue} days past due.`);
    }
  }

  if (managedAssets >= 3_000_000_00) {
    score += 48;
    riskFactors.push('High-value mandate backing ($3M+ managed assets).');
  } else if (managedAssets >= 500_000_00) {
    score += 24;
  }

  if (totalOpenPortfolio > 0 && openExposure > 0 && exposureSharePct >= 45 && validInvoices.length >= 2) {
    score -= 28;
    riskFactors.push(`High portfolio concentration (${exposureSharePct}% of open AR).`);
  }

  score = Math.max(300, Math.min(850, Math.round(score)));
  const { tier, label, recommendedTerms } = classifyRiskTier(score);

  // Recommended credit limit scales conservatively off settled history & mandate AUM
  const baseLimit = Math.max(
    paidTotal > 0 ? Math.round(paidTotal * 1.25) : 0,
    managedAssets > 0 ? Math.round(managedAssets * 0.05) : 0,
    250_000 // $2,500 floor baseline
  );
  const tierFactor = tier === 'low' ? 1.5 : tier === 'moderate' ? 1.0 : tier === 'elevated' ? 0.6 : 0.25;
  const recommendedCreditLimitCents = Math.round(baseLimit * tierFactor);

  return {
    counterparty_key: params.counterparty_key,
    client_id: params.client_id ?? null,
    client_name: params.client_name,
    client_email: params.client_email,
    credit_score: score,
    risk_tier: tier,
    risk_label: label,
    recommended_terms: recommendedTerms,
    recommended_credit_limit_cents: recommendedCreditLimitCents,
    open_exposure_cents: openExposure,
    overdue_exposure_cents: overdueExposure,
    paid_total_cents: paidTotal,
    total_invoices: validInvoices.length,
    overdue_count: overdueCount,
    paid_count: paidCount,
    overdue_ratio_pct: overdueRatioPct,
    on_time_rate_pct: onTimeRatePct,
    avg_days_past_due: avgDaysPastDue,
    exposure_share_pct: exposureSharePct,
    managed_assets_cents: managedAssets,
    risk_factors: riskFactors.slice(0, 3),
  };
}

export function buildReceivablesPortfolioRiskSummary(params: {
  invoices: CounterpartyInvoiceSample[];
  clients?: Array<{ id: number; name: string; company?: string; email: string; managed_assets_cents?: number }>;
  todayIso?: string;
}): ReceivablesRiskPortfolioSummary {
  const todayIso = (params.todayIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const clientById = new Map<number, { id: number; name: string; company?: string; email: string; managed_assets_cents?: number }>();
  const clientByEmail = new Map<string, { id: number; name: string; company?: string; email: string; managed_assets_cents?: number }>();
  for (const c of params.clients ?? []) {
    clientById.set(c.id, c);
    if (c.email) clientByEmail.set(c.email.trim().toLowerCase(), c);
  }

  const grouped = new Map<
    string,
    {
      client_id: number | null;
      client_name: string;
      client_email: string;
      managed_assets_cents: number;
      invoices: CounterpartyInvoiceSample[];
    }
  >();

  let totalOpenArCents = 0;
  for (const inv of params.invoices) {
    if (inv.status === 'void') continue;
    if (inv.status !== 'paid') {
      totalOpenArCents += Math.max(0, Number(inv.total_cents || 0));
    }
    const emailKey = (inv.client_email || '').trim().toLowerCase();
    const matchedClient =
      (inv.client_id ? clientById.get(inv.client_id) : undefined) || clientByEmail.get(emailKey);
    const key = matchedClient ? `client:${matchedClient.id}` : `email:${emailKey || inv.client_name.toLowerCase()}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        client_id: matchedClient?.id ?? inv.client_id ?? null,
        client_name: matchedClient?.company || matchedClient?.name || inv.client_name,
        client_email: matchedClient?.email || inv.client_email,
        managed_assets_cents: matchedClient?.managed_assets_cents ?? 0,
        invoices: [],
      });
    }
    grouped.get(key)!.invoices.push(inv);
  }

  // Also include clients with zero invoices yet so outbound invoicing shows baseline risk score
  for (const c of params.clients ?? []) {
    const key = `client:${c.id}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        client_id: c.id,
        client_name: c.company || c.name,
        client_email: c.email,
        managed_assets_cents: c.managed_assets_cents ?? 0,
        invoices: [],
      });
    }
  }

  const counterparties: CounterpartyRiskAssessment[] = [];
  for (const [key, g] of grouped.entries()) {
    counterparties.push(
      assessCounterpartyCreditRisk({
        counterparty_key: key,
        client_id: g.client_id,
        client_name: g.client_name,
        client_email: g.client_email,
        invoices: g.invoices,
        managed_assets_cents: g.managed_assets_cents,
        total_open_ar_cents: totalOpenArCents,
        todayIso,
      })
    );
  }

  counterparties.sort((a, b) => {
    if (b.open_exposure_cents !== a.open_exposure_cents) return b.open_exposure_cents - a.open_exposure_cents;
    return a.credit_score - b.credit_score;
  });

  const exposureWeighted =
    totalOpenArCents > 0
      ? counterparties.reduce((sum, c) => sum + c.credit_score * c.open_exposure_cents, 0) / totalOpenArCents
      : counterparties.length > 0
        ? counterparties.reduce((sum, c) => sum + c.credit_score, 0) / counterparties.length
        : 700;

  const weightedAvgScore = Math.round(exposureWeighted);
  const highRiskExposureCents = counterparties
    .filter((c) => c.risk_tier === 'high' || c.risk_tier === 'elevated')
    .reduce((sum, c) => sum + c.open_exposure_cents, 0);

  const topConcentration = counterparties.reduce<CounterpartyRiskAssessment | null>(
    (best, curr) => (!best || curr.open_exposure_cents > best.open_exposure_cents ? curr : best),
    null
  );

  return {
    weighted_avg_score: weightedAvgScore,
    portfolio_tier: classifyRiskTier(weightedAvgScore).tier,
    total_open_ar_cents: totalOpenArCents,
    high_risk_exposure_cents: highRiskExposureCents,
    top_concentration_name: topConcentration && topConcentration.open_exposure_cents > 0 ? topConcentration.client_name : '',
    top_concentration_pct: topConcentration ? topConcentration.exposure_share_pct : 0,
    counterparty_count: counterparties.length,
    counterparties,
  };
}
