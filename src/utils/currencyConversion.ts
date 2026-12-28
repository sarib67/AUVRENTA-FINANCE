import type { Account, InvestmentHolding, Payment } from '../types';
import type { CashflowBucketPoint } from './cashflowChart';
import { computeCrossRate, FALLBACK_REFERENCE_RATES } from './fxConverter';

export const GLOBAL_DISPLAY_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'INR',
  'AED',
  'JPY',
  'SGD',
  'CAD',
  'AUD',
  'CHF',
] as const;

export type GlobalDisplayCurrency = (typeof GLOBAL_DISPLAY_CURRENCIES)[number];

export const BASE_LEDGER_CURRENCY: GlobalDisplayCurrency = 'USD';

export interface GlobalCurrencyMeta {
  code: GlobalDisplayCurrency;
  symbol: string;
  name: string;
  decimals: 0 | 2;
}

export const GLOBAL_CURRENCY_META: Record<GlobalDisplayCurrency, GlobalCurrencyMeta> = {
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', decimals: 2 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', decimals: 2 },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', decimals: 2 },
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', decimals: 2 },
  AED: { code: 'AED', symbol: 'DH', name: 'UAE Dirham', decimals: 2 },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen', decimals: 0 },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', decimals: 2 },
  CAD: { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', decimals: 2 },
  AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', decimals: 2 },
  CHF: { code: 'CHF', symbol: 'Fr', name: 'Swiss Franc', decimals: 2 },
};

export const GLOBAL_CURRENCY_STORAGE_KEY = 'auvrenta_display_currency';

export function isGlobalDisplayCurrency(value: unknown): value is GlobalDisplayCurrency {
  if (typeof value !== 'string') return false;
  const upper = value.trim().toUpperCase();
  return (GLOBAL_DISPLAY_CURRENCIES as readonly string[]).includes(upper);
}

export function normalizeGlobalCurrency(value: unknown): GlobalDisplayCurrency {
  if (typeof value === 'string') {
    const upper = value.trim().toUpperCase();
    if (isGlobalDisplayCurrency(upper)) return upper;
  }
  return BASE_LEDGER_CURRENCY;
}

export function getConversionRate(
  rates: Record<string, number>,
  targetCurrency: string,
  baseCurrency: string = BASE_LEDGER_CURRENCY
): number {
  const from = baseCurrency.toUpperCase();
  const to = targetCurrency.toUpperCase();
  if (from === to) return 1;

  const liveRate = computeCrossRate(rates, from, to);
  if (Number.isFinite(liveRate) && liveRate > 0) {
    return liveRate;
  }
  const fallbackRate = computeCrossRate(FALLBACK_REFERENCE_RATES, from, to);
  return Number.isFinite(fallbackRate) && fallbackRate > 0 ? fallbackRate : 1;
}

export function convertCentsValue(cents: number, rate: number): number {
  if (!Number.isFinite(cents) || !Number.isFinite(rate) || rate <= 0) return 0;
  return Math.round(cents * rate);
}

export function convertMajorValue(amount: number, rate: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(rate) || rate <= 0) return 0;
  return Math.round(amount * rate * 100) / 100;
}

export function convertCentsToBase(centsInDisplay: number, rate: number): number {
  if (!Number.isFinite(centsInDisplay) || !Number.isFinite(rate) || rate <= 0) return 0;
  return Math.round(centsInDisplay / rate);
}

export function convertHoldingsForDisplay(
  holdings: InvestmentHolding[],
  rate: number
): InvestmentHolding[] {
  if (rate === 1) return holdings;
  return holdings.map((h) => ({
    ...h,
    avg_cost_cents: convertCentsValue(h.avg_cost_cents, rate),
    current_price_cents: convertCentsValue(h.current_price_cents, rate),
    market_value_cents: convertCentsValue(h.market_value_cents, rate),
    cost_basis_cents: convertCentsValue(h.cost_basis_cents, rate),
    unrealised_pnl_cents: convertCentsValue(h.unrealised_pnl_cents, rate),
  }));
}

export function convertAccountsForDisplay(accounts: Account[], rate: number): Account[] {
  if (rate === 1) return accounts;
  return accounts.map((a) => ({
    ...a,
    balance_cents: convertCentsValue(a.balance_cents, rate),
  }));
}

export function convertPaymentsForDisplay(payments: Payment[], rate: number): Payment[] {
  if (rate === 1) return payments;
  return payments.map((p) => ({
    ...p,
    amount_cents: convertCentsValue(p.amount_cents, rate),
  }));
}

const MONETARY_SERIES_KEYS = new Set([
  'cash_in',
  'cash_out',
  'revenue',
  'expenses',
  'profit',
  'cashflow',
  'assets',
  'previous_revenue',
  'previous_expenses',
  'previous_profit',
  'previous_cashflow',
]);

export function convertMonthlySeriesForDisplay<T extends Record<string, unknown>>(
  series: T[],
  rate: number
): T[] {
  if (rate === 1) return series;
  return series.map((point) => {
    const next: Record<string, unknown> = { ...point };
    for (const key of MONETARY_SERIES_KEYS) {
      if (typeof next[key] === 'number' && Number.isFinite(next[key] as number)) {
        next[key] = convertMajorValue(next[key] as number, rate);
      }
    }
    return next as T;
  });
}

export function convertCashflowBucketsForDisplay(
  buckets: CashflowBucketPoint[],
  rate: number
): CashflowBucketPoint[] {
  if (rate === 1) return buckets;
  return buckets.map((b) => ({
    ...b,
    inflow_cents: convertCentsValue(b.inflow_cents, rate),
    outflow_cents: convertCentsValue(b.outflow_cents, rate),
    net_cents: convertCentsValue(b.net_cents, rate),
    cumulative_net_cents: convertCentsValue(b.cumulative_net_cents, rate),
    inflow: convertMajorValue(b.inflow, rate),
    outflow: convertMajorValue(b.outflow, rate),
    net: convertMajorValue(b.net, rate),
    cumulative_net: convertMajorValue(b.cumulative_net, rate),
  }));
}

export function formatGlobalRateHint(rate: number, code: GlobalDisplayCurrency): string {
  if (code === BASE_LEDGER_CURRENCY) return 'Base ledger';
  const decimals = code === 'JPY' || code === 'INR' ? 2 : 3;
  return `1 USD = ${rate.toFixed(decimals)} ${code}`;
}
