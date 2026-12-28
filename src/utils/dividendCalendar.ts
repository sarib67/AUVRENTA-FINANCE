import type { InvestmentHolding } from '../types';

export type PayoutFrequency = 'monthly' | 'quarterly' | 'semi_annual' | 'annual' | 'none';

export interface DividendScheduleProfile {
  annualYieldPct: number;
  frequency: PayoutFrequency;
  /** 1-indexed UTC calendar months (1..12) when distributions normally pay */
  months: number[];
  /** Typical day of month for distribution (1..28) */
  payDay: number;
  /** Typical days before payDate for ex-dividend cutoff */
  exDateOffsetDays: number;
}

export interface DividendOverride {
  annualYieldPct: number;
  frequency: PayoutFrequency;
  payDay?: number;
}

export type DividendOverrideMap = Record<string, DividendOverride>;

export interface DividendPayoutEvent {
  id: string;
  holdingId: number;
  symbol: string;
  name: string;
  category: InvestmentHolding['category'];
  payDate: string; // YYYY-MM-DD
  exDate: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. Jan 2027
  dayOfMonth: number;
  daysUntil: number;
  amountCents: number;
  perShareCents: number;
  annualYieldPct: number;
  frequency: PayoutFrequency;
  isDueSoon: boolean;
  isCustomized: boolean;
}

export interface DividendMonthlyBar {
  monthKey: string; // YYYY-MM
  shortLabel: string; // Jan
  label: string; // Jan '27
  totalCents: number;
  totalUnits: number;
  monthlyYieldPct: number;
  annualizedYieldPct: number;
  cumulativeYieldPct: number;
  payoutsCount: number;
  events: DividendPayoutEvent[];
}

export interface DividendAssetSummary {
  holdingId: number;
  symbol: string;
  name: string;
  category: InvestmentHolding['category'];
  marketValueCents: number;
  annualYieldPct: number;
  frequency: PayoutFrequency;
  annualPayoutCents: number;
  nextPayDate: string | null;
  nextAmountCents: number;
  isCustomized: boolean;
}

export interface DividendCalendarSummary {
  totalPortfolioValueCents: number;
  annualProjectedCents: number;
  monthlyAvgCents: number;
  next30dCents: number;
  next30dCount: number;
  next90dCents: number;
  next90dCount: number;
  weightedYieldPct: number;
  payingHoldingsCount: number;
  totalHoldingsCount: number;
  nextPayout: DividendPayoutEvent | null;
}

export interface DividendCalendarResult {
  summary: DividendCalendarSummary;
  events: DividendPayoutEvent[];
  monthlyBars: DividendMonthlyBar[];
  assetSummaries: DividendAssetSummary[];
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const DIVIDEND_FREQUENCY_LABELS: Record<PayoutFrequency, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  semi_annual: 'Semi-Annual',
  annual: 'Annual',
  none: 'Non-paying',
};

const KNOWN_TICKER_PROFILES: Record<string, DividendScheduleProfile> = {
  VOO: { annualYieldPct: 1.35, frequency: 'quarterly', months: [3, 6, 9, 12], payDay: 28, exDateOffsetDays: 4 },
  SPY: { annualYieldPct: 1.28, frequency: 'quarterly', months: [1, 4, 7, 10], payDay: 30, exDateOffsetDays: 10 },
  IVV: { annualYieldPct: 1.34, frequency: 'quarterly', months: [3, 6, 9, 12], payDay: 22, exDateOffsetDays: 5 },
  VFIAX: { annualYieldPct: 1.36, frequency: 'quarterly', months: [3, 6, 9, 12], payDay: 26, exDateOffsetDays: 3 },
  MSFT: { annualYieldPct: 0.74, frequency: 'quarterly', months: [3, 6, 9, 12], payDay: 14, exDateOffsetDays: 21 },
  NVDA: { annualYieldPct: 0.03, frequency: 'quarterly', months: [1, 4, 7, 10], payDay: 3, exDateOffsetDays: 18 },
  AAPL: { annualYieldPct: 0.48, frequency: 'quarterly', months: [2, 5, 8, 11], payDay: 15, exDateOffsetDays: 7 },
  JPM: { annualYieldPct: 2.25, frequency: 'quarterly', months: [1, 4, 7, 10], payDay: 28, exDateOffsetDays: 22 },
  SCHD: { annualYieldPct: 3.45, frequency: 'quarterly', months: [3, 6, 9, 12], payDay: 25, exDateOffsetDays: 5 },
  QQQ: { annualYieldPct: 0.58, frequency: 'quarterly', months: [3, 6, 9, 12], payDay: 27, exDateOffsetDays: 7 },
  SGOV: { annualYieldPct: 4.85, frequency: 'monthly', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], payDay: 7, exDateOffsetDays: 6 },
  UST10Y: { annualYieldPct: 4.15, frequency: 'semi_annual', months: [2, 8], payDay: 15, exDateOffsetDays: 10 },
  BND: { annualYieldPct: 4.25, frequency: 'monthly', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], payDay: 6, exDateOffsetDays: 5 },
  TLT: { annualYieldPct: 4.4, frequency: 'monthly', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], payDay: 8, exDateOffsetDays: 5 },
};

const CATEGORY_DEFAULT_PROFILES: Record<InvestmentHolding['category'], DividendScheduleProfile> = {
  fixed_income: {
    annualYieldPct: 4.5,
    frequency: 'monthly',
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    payDay: 10,
    exDateOffsetDays: 5,
  },
  bonds: {
    annualYieldPct: 4.0,
    frequency: 'semi_annual',
    months: [2, 8],
    payDay: 15,
    exDateOffsetDays: 10,
  },
  etfs: {
    annualYieldPct: 1.4,
    frequency: 'quarterly',
    months: [3, 6, 9, 12],
    payDay: 24,
    exDateOffsetDays: 5,
  },
  mutual_funds: {
    annualYieldPct: 1.3,
    frequency: 'quarterly',
    months: [3, 6, 9, 12],
    payDay: 20,
    exDateOffsetDays: 4,
  },
  equities: {
    annualYieldPct: 0.9,
    frequency: 'quarterly',
    months: [2, 5, 8, 11],
    payDay: 18,
    exDateOffsetDays: 14,
  },
  other: {
    annualYieldPct: 0,
    frequency: 'none',
    months: [],
    payDay: 15,
    exDateOffsetDays: 5,
  },
};

export const DIVIDEND_OVERRIDES_STORAGE_KEY = 'auvrenta_dividend_overrides_v1';

export function loadDividendOverrides(): DividendOverrideMap {
  try {
    const raw = window.localStorage.getItem(DIVIDEND_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as DividendOverrideMap;
  } catch {
    return {};
  }
}

export function saveDividendOverrides(overrides: DividendOverrideMap): void {
  try {
    window.localStorage.setItem(DIVIDEND_OVERRIDES_STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota issues
  }
}

function monthsForFrequency(frequency: PayoutFrequency, baseMonths?: number[]): number[] {
  if (frequency === 'none') return [];
  if (frequency === 'monthly') return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  if (frequency === 'quarterly') {
    return baseMonths && baseMonths.length === 4 ? baseMonths : [3, 6, 9, 12];
  }
  if (frequency === 'semi_annual') {
    return baseMonths && baseMonths.length === 2 ? baseMonths : [2, 8];
  }
  return baseMonths && baseMonths.length === 1 ? baseMonths : [12];
}

function payoutsPerYear(frequency: PayoutFrequency): number {
  switch (frequency) {
    case 'monthly':
      return 12;
    case 'quarterly':
      return 4;
    case 'semi_annual':
      return 2;
    case 'annual':
      return 1;
    case 'none':
    default:
      return 0;
  }
}

export function resolveDividendProfile(
  holding: Pick<InvestmentHolding, 'symbol' | 'category'>,
  overrides: DividendOverrideMap = {}
): { profile: DividendScheduleProfile; isCustomized: boolean } {
  const sym = holding.symbol.trim().toUpperCase();
  const base = KNOWN_TICKER_PROFILES[sym] ?? CATEGORY_DEFAULT_PROFILES[holding.category] ?? CATEGORY_DEFAULT_PROFILES.other;
  const ov = overrides[sym];
  if (!ov) {
    return { profile: base, isCustomized: false };
  }
  const safeYield = Number.isFinite(ov.annualYieldPct)
    ? Math.max(0, Math.min(25, Math.round(ov.annualYieldPct * 100) / 100))
    : base.annualYieldPct;
  const safeFreq: PayoutFrequency =
    ov.frequency === 'monthly' ||
    ov.frequency === 'quarterly' ||
    ov.frequency === 'semi_annual' ||
    ov.frequency === 'annual' ||
    ov.frequency === 'none'
      ? ov.frequency
      : base.frequency;
  const safeDay = Number.isFinite(ov.payDay)
    ? Math.max(1, Math.min(28, Math.round(ov.payDay!)))
    : base.payDay;

  return {
    profile: {
      annualYieldPct: safeFreq === 'none' ? 0 : safeYield,
      frequency: safeFreq,
      months: monthsForFrequency(safeFreq, base.months),
      payDay: safeDay,
      exDateOffsetDays: base.exDateOffsetDays,
    },
    isCustomized: true,
  };
}

function toIsoDateUtc(year: number, month1Based: number, day: number): string {
  const d = new Date(Date.UTC(year, month1Based - 1, day));
  return d.toISOString().slice(0, 10);
}

function subtractDaysIso(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  return new Date(ms - days * 86_400_000).toISOString().slice(0, 10);
}

function startOfUtcDayMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function buildDividendCalendar(params: {
  holdings: InvestmentHolding[];
  nowDate?: Date;
  horizonMonths?: number;
  overrides?: DividendOverrideMap;
}): DividendCalendarResult {
  const nowDate = params.nowDate ?? new Date();
  const todayMs = startOfUtcDayMs(nowDate);
  const horizonMonths = Math.max(1, Math.min(12, params.horizonMonths ?? 12));
  const overrides = params.overrides ?? {};

  const startYear = nowDate.getUTCFullYear();
  const startMonth0 = nowDate.getUTCMonth();

  // Build ordered month slots from current month forward (horizonMonths)
  const monthBuckets: DividendMonthlyBar[] = Array.from({ length: horizonMonths }, (_, idx) => {
    const dt = new Date(Date.UTC(startYear, startMonth0 + idx, 1));
    const y = dt.getUTCFullYear();
    const m0 = dt.getUTCMonth();
    const m1 = m0 + 1;
    const monthKey = `${y}-${String(m1).padStart(2, '0')}`;
    const shortLabel = MONTH_SHORT[m0];
    const yrShort = String(y).slice(-2);
    return {
      monthKey,
      shortLabel,
      label: `${shortLabel} '${yrShort}`,
      totalCents: 0,
      totalUnits: 0,
      monthlyYieldPct: 0,
      annualizedYieldPct: 0,
      cumulativeYieldPct: 0,
      payoutsCount: 0,
      events: [],
    };
  });

  const bucketByKey = new Map<string, DividendMonthlyBar>(
    monthBuckets.map((b) => [b.monthKey, b])
  );

  let totalPortfolioValueCents = 0;
  let annualProjectedCents = 0;
  let payingHoldingsCount = 0;

  const events: DividendPayoutEvent[] = [];
  const assetSummaries: DividendAssetSummary[] = [];

  for (const h of params.holdings) {
    const qty = Number(h.quantity) || 0;
    const marketValueCents =
      Number.isFinite(h.market_value_cents) && h.market_value_cents > 0
        ? Math.round(h.market_value_cents)
        : Math.max(0, Math.round(qty * (Number(h.current_price_cents) || 0)));

    if (marketValueCents <= 0 || qty <= 0) continue;
    totalPortfolioValueCents += marketValueCents;

    const { profile, isCustomized } = resolveDividendProfile(h, overrides);
    const freqCount = payoutsPerYear(profile.frequency);
    const annualPayoutCents =
      freqCount > 0 && profile.annualYieldPct > 0
        ? Math.round(marketValueCents * (profile.annualYieldPct / 100))
        : 0;

    annualProjectedCents += annualPayoutCents;
    if (annualPayoutCents > 0) payingHoldingsCount += 1;

    const holdingEvents: DividendPayoutEvent[] = [];
    if (freqCount > 0 && annualPayoutCents > 0) {
      const perPayoutCents = Math.round(annualPayoutCents / freqCount);
      const perShareCents = Math.max(0, Math.round(perPayoutCents / qty));

      // Scan horizon months + 1 extra month to catch upcoming dates after today in current month
      for (let idx = 0; idx < horizonMonths + 1; idx++) {
        const dt = new Date(Date.UTC(startYear, startMonth0 + idx, 1));
        const y = dt.getUTCFullYear();
        const m0 = dt.getUTCMonth();
        const m1 = m0 + 1;
        if (!profile.months.includes(m1)) continue;

        const maxDay = new Date(Date.UTC(y, m1, 0)).getUTCDate();
        const day = Math.min(profile.payDay, maxDay);
        const payDate = toIsoDateUtc(y, m1, day);
        const payMs = Date.parse(`${payDate}T00:00:00Z`);
        if (payMs < todayMs) continue;

        const daysUntil = Math.round((payMs - todayMs) / 86_400_000);
        const maxDaysInHorizon = Math.ceil(horizonMonths * 31);
        if (daysUntil > maxDaysInHorizon) continue;

        const monthKey = `${y}-${String(m1).padStart(2, '0')}`;
        const bucket = bucketByKey.get(monthKey);
        if (!bucket) continue;

        const event: DividendPayoutEvent = {
          id: `${h.id}-${payDate}`,
          holdingId: h.id,
          symbol: h.symbol,
          name: h.name,
          category: h.category,
          payDate,
          exDate: subtractDaysIso(payDate, profile.exDateOffsetDays),
          monthKey,
          monthLabel: `${MONTH_SHORT[m0]} ${y}`,
          dayOfMonth: day,
          daysUntil,
          amountCents: perPayoutCents,
          perShareCents,
          annualYieldPct: profile.annualYieldPct,
          frequency: profile.frequency,
          isDueSoon: daysUntil <= 14,
          isCustomized,
        };

        holdingEvents.push(event);
        events.push(event);
        bucket.totalCents += perPayoutCents;
        bucket.payoutsCount += 1;
        bucket.events.push(event);
      }
    }

    holdingEvents.sort((a, b) => a.payDate.localeCompare(b.payDate));
    assetSummaries.push({
      holdingId: h.id,
      symbol: h.symbol,
      name: h.name,
      category: h.category,
      marketValueCents,
      annualYieldPct: profile.annualYieldPct,
      frequency: profile.frequency,
      annualPayoutCents,
      nextPayDate: holdingEvents[0]?.payDate ?? null,
      nextAmountCents: holdingEvents[0]?.amountCents ?? 0,
      isCustomized,
    });
  }

  events.sort((a, b) => a.payDate.localeCompare(b.payDate) || b.amountCents - a.amountCents);
  assetSummaries.sort((a, b) => b.annualPayoutCents - a.annualPayoutCents);

  let runningYieldPct = 0;
  for (const b of monthBuckets) {
    b.events.sort((a, c) => a.payDate.localeCompare(c.payDate) || c.amountCents - a.amountCents);
    b.totalUnits = Math.round(b.totalCents / 100);
    if (totalPortfolioValueCents > 0) {
      b.monthlyYieldPct = Math.round((b.totalCents / totalPortfolioValueCents) * 10000) / 100;
      b.annualizedYieldPct = Math.round(((b.totalCents * 12) / totalPortfolioValueCents) * 10000) / 100;
      runningYieldPct += b.monthlyYieldPct;
      b.cumulativeYieldPct = Math.round(runningYieldPct * 100) / 100;
    }
  }

  const next30Events = events.filter((e) => e.daysUntil <= 30);
  const next90Events = events.filter((e) => e.daysUntil <= 90);
  const next30dCents = next30Events.reduce((sum, e) => sum + e.amountCents, 0);
  const next90dCents = next90Events.reduce((sum, e) => sum + e.amountCents, 0);

  const weightedYieldPct =
    totalPortfolioValueCents > 0
      ? Math.round((annualProjectedCents / totalPortfolioValueCents) * 10000) / 100
      : 0;

  return {
    summary: {
      totalPortfolioValueCents,
      annualProjectedCents,
      monthlyAvgCents: Math.round(annualProjectedCents / 12),
      next30dCents,
      next30dCount: next30Events.length,
      next90dCents,
      next90dCount: next90Events.length,
      weightedYieldPct,
      payingHoldingsCount,
      totalHoldingsCount: params.holdings.length,
      nextPayout: events[0] ?? null,
    },
    events,
    monthlyBars: monthBuckets,
    assetSummaries,
  };
}

export function filterMonthlyYieldSeries(
  monthlyBars: DividendMonthlyBar[],
  totalPortfolioValueCents: number,
  freqFilter: 'all' | PayoutFrequency
): DividendMonthlyBar[] {
  if (freqFilter === 'all') return monthlyBars;

  let runningYieldPct = 0;
  return monthlyBars.map((bar) => {
    const filteredEvents = bar.events.filter((ev) => ev.frequency === freqFilter);
    const totalCents = filteredEvents.reduce((sum, ev) => sum + ev.amountCents, 0);
    const monthlyYieldPct =
      totalPortfolioValueCents > 0
        ? Math.round((totalCents / totalPortfolioValueCents) * 10000) / 100
        : 0;
    const annualizedYieldPct =
      totalPortfolioValueCents > 0
        ? Math.round(((totalCents * 12) / totalPortfolioValueCents) * 10000) / 100
        : 0;
    runningYieldPct += monthlyYieldPct;
    return {
      ...bar,
      totalCents,
      totalUnits: Math.round(totalCents / 100),
      monthlyYieldPct,
      annualizedYieldPct,
      cumulativeYieldPct: Math.round(runningYieldPct * 100) / 100,
      payoutsCount: filteredEvents.length,
      events: filteredEvents,
    };
  });
}

export interface DividendPayoutBreakdownItem {
  event: DividendPayoutEvent;
  shareOfMonthPct: number;
  portfolioYieldContributionPct: number;
}

export function computeMonthlyPayoutBreakdown(
  bar: Pick<DividendMonthlyBar, 'totalCents' | 'events'>,
  totalPortfolioValueCents: number
): DividendPayoutBreakdownItem[] {
  if (!bar.events || bar.events.length === 0) return [];
  const sorted = [...bar.events].sort(
    (a, b) =>
      b.amountCents - a.amountCents ||
      a.exDate.localeCompare(b.exDate) ||
      a.symbol.localeCompare(b.symbol)
  );
  return sorted.map((event) => ({
    event,
    shareOfMonthPct:
      bar.totalCents > 0 ? Math.round((event.amountCents / bar.totalCents) * 1000) / 10 : 0,
    portfolioYieldContributionPct:
      totalPortfolioValueCents > 0
        ? Math.round((event.amountCents / totalPortfolioValueCents) * 10000) / 100
        : 0,
  }));
}

export function formatExactUtcDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
