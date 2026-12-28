export interface FxCurrencyMeta {
  code: string;
  name: string;
  symbol: string;
  region: string;
}

export const TREASURY_CURRENCIES: FxCurrencyMeta[] = [
  { code: 'USD', name: 'US Dollar', symbol: '$', region: 'United States' },
  { code: 'EUR', name: 'Euro', symbol: '€', region: 'Eurozone' },
  { code: 'GBP', name: 'British Pound', symbol: '£', region: 'United Kingdom' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', region: 'India' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', region: 'Switzerland' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', region: 'Japan' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', region: 'Singapore' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'د.إ', region: 'UAE' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', region: 'Canada' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', region: 'Australia' },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', region: 'Hong Kong' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', region: 'China' },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr', region: 'Sweden' },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr', region: 'Norway' },
];

export const ALLOWED_FX_CODES = new Set(TREASURY_CURRENCIES.map((c) => c.code));

export const FALLBACK_REFERENCE_RATES: Record<string, number> = {
  USD: 1.0,
  EUR: 0.934,
  GBP: 0.782,
  INR: 92.38,
  CHF: 0.866,
  JPY: 161.62,
  SGD: 1.301,
  AED: 3.6725,
  CAD: 1.441,
  AUD: 1.543,
  HKD: 7.83,
  CNY: 6.704,
  SEK: 10.504,
  NOK: 9.95,
};

export interface FxRatesResponse {
  base: string;
  is_live: boolean;
  is_demo: boolean;
  is_stale?: boolean;
  provider: string;
  label: string;
  updated_at: string;
  next_update_at?: string;
  rates: Record<string, number>;
}

export interface FxHistoryPoint {
  date: string;
  rate: number;
}

export interface FxHistorySummary {
  start_rate: number;
  end_rate: number;
  high_rate: number;
  low_rate: number;
  avg_rate: number;
  change_pct: number;
}

export interface FxHistoryResponse {
  from: string;
  to: string;
  days: number;
  available: boolean;
  provider: string;
  reason?: string;
  points: FxHistoryPoint[];
  summary: FxHistorySummary | null;
}

export function isValidCurrencyCode(code: string): boolean {
  return typeof code === 'string' && ALLOWED_FX_CODES.has(code.trim().toUpperCase());
}

export function getCurrencyMeta(code: string): FxCurrencyMeta {
  const upper = code.toUpperCase();
  return (
    TREASURY_CURRENCIES.find((c) => c.code === upper) ?? {
      code: upper,
      name: upper,
      symbol: upper,
      region: 'Global',
    }
  );
}

export function computeCrossRate(
  rates: Record<string, number>,
  from: string,
  to: string
): number {
  const fromCode = from.toUpperCase();
  const toCode = to.toUpperCase();
  if (fromCode === toCode) return 1;
  const fromRate = Number(rates[fromCode]);
  const toRate = Number(rates[toCode]);
  if (!Number.isFinite(fromRate) || fromRate <= 0 || !Number.isFinite(toRate) || toRate <= 0) {
    return 0;
  }
  return toRate / fromRate;
}

export function convertCurrencyAmount(params: {
  amount: number;
  rates: Record<string, number>;
  from: string;
  to: string;
  spreadBps?: number;
}): {
  mid_rate: number;
  effective_rate: number;
  mid_converted: number;
  converted: number;
  spread_cost: number;
  inverse_rate: number;
} {
  const safeAmount = Number.isFinite(params.amount) && params.amount > 0 ? params.amount : 0;
  const clampedBps = Math.max(0, Math.min(500, Number(params.spreadBps || 0)));
  const midRate = computeCrossRate(params.rates, params.from, params.to);
  if (midRate <= 0) {
    return {
      mid_rate: 0,
      effective_rate: 0,
      mid_converted: 0,
      converted: 0,
      spread_cost: 0,
      inverse_rate: 0,
    };
  }
  const effectiveRate = params.from.toUpperCase() === params.to.toUpperCase()
    ? 1
    : midRate * (1 - clampedBps / 10_000);
  const midConverted = safeAmount * midRate;
  const converted = safeAmount * effectiveRate;
  const spreadCost = Math.max(0, midConverted - converted);
  const inverseRate = midRate > 0 ? 1 / midRate : 0;

  return {
    mid_rate: midRate,
    effective_rate: effectiveRate,
    mid_converted: midConverted,
    converted,
    spread_cost: spreadCost,
    inverse_rate: inverseRate,
  };
}

export interface FxMatrixRow {
  code: string;
  name: string;
  region: string;
  rate: number;
  converted: number;
}

export function buildTargetConversionMatrix(params: {
  amount: number;
  rates: Record<string, number>;
  from: string;
  targetCodes?: string[];
  spreadBps?: number;
}): FxMatrixRow[] {
  const fromUpper = params.from.toUpperCase();
  const candidates =
    params.targetCodes ?? ['USD', 'EUR', 'GBP', 'INR', 'CHF', 'JPY', 'SGD', 'AED', 'CAD'];
  return candidates
    .map((c) => c.toUpperCase())
    .filter((c) => c !== fromUpper && Number(params.rates[c]) > 0)
    .slice(0, 8)
    .map((code) => {
      const meta = getCurrencyMeta(code);
      const calc = convertCurrencyAmount({
        amount: params.amount,
        rates: params.rates,
        from: fromUpper,
        to: code,
        spreadBps: params.spreadBps,
      });
      return {
        code,
        name: meta.name,
        region: meta.region,
        rate: calc.effective_rate,
        converted: calc.converted,
      };
    });
}

export function summarizeFxSeries(points: FxHistoryPoint[]): FxHistorySummary | null {
  const valid = points.filter((p) => Number.isFinite(p.rate) && p.rate > 0);
  if (valid.length === 0) return null;
  let high = valid[0].rate;
  let low = valid[0].rate;
  let sum = 0;
  for (const p of valid) {
    if (p.rate > high) high = p.rate;
    if (p.rate < low) low = p.rate;
    sum += p.rate;
  }
  const start = valid[0].rate;
  const end = valid[valid.length - 1].rate;
  const changePct = start > 0 ? Math.round(((end - start) / start) * 10000) / 100 : 0;
  return {
    start_rate: start,
    end_rate: end,
    high_rate: high,
    low_rate: low,
    avg_rate: sum / valid.length,
    change_pct: changePct,
  };
}

export function formatFxCurrency(amount: number, currencyCode: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const upper = currencyCode.toUpperCase();
  const locale = upper === 'INR' ? 'en-IN' : 'en-US';
  const maxFrac = upper === 'JPY' ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: upper,
      minimumFractionDigits: maxFrac,
      maximumFractionDigits: maxFrac,
    }).format(safe);
  } catch {
    return `${safe.toFixed(maxFrac)} ${upper}`;
  }
}

export function formatFxRate(rate: number, targetCode?: string): string {
  if (!Number.isFinite(rate) || rate <= 0) return '—';
  if (targetCode?.toUpperCase() === 'JPY' || rate >= 50) return rate.toFixed(2);
  if (rate >= 5) return rate.toFixed(3);
  if (rate < 0.05) return rate.toFixed(5);
  return rate.toFixed(4);
}

export const EXECUTIVE_FX_PRESETS = [10_000, 50_000, 100_000, 250_000, 1_000_000] as const;

export const DEFAULT_MATRIX_CODES = [
  'USD',
  'EUR',
  'GBP',
  'INR',
  'CHF',
  'JPY',
  'SGD',
  'AED',
  'CAD',
] as const;

export const NON_ECB_FX_CODES = new Set<string>(['AED']);

export interface FxSparklineSeries {
  code: string;
  points: number[];
  change_pct: number;
}

export interface FxSparklinesResponse {
  from: string;
  days: number;
  provider: string;
  available: boolean;
  series: Record<string, FxSparklineSeries>;
}

export interface SparklineGeometry {
  linePath: string;
  areaPath: string;
  lastX: number;
  lastY: number;
}

export function buildSparklineGeometry(
  points: number[],
  width = 72,
  height = 24,
  padding = 2
): SparklineGeometry | null {
  const valid = points.filter((p) => Number.isFinite(p) && p > 0);
  if (valid.length < 2 || width <= padding * 2 || height <= padding * 2) return null;

  let min = valid[0];
  let max = valid[0];
  for (const v of valid) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const innerW = width - padding * 2;
  const innerH = height - padding * 2;
  const range = max - min;

  const coords = valid.map((val, idx) => {
    const x = padding + (idx / (valid.length - 1)) * innerW;
    const y = range === 0 ? height / 2 : padding + (1 - (val - min) / range) * innerH;
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  });

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`)
    .join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const baseline = Number((height - padding).toFixed(2));
  const areaPath = `${linePath} L${last.x} ${baseline} L${first.x} ${baseline} Z`;

  return { linePath, areaPath, lastX: last.x, lastY: last.y };
}

export function formatFxPresetLabel(amount: number, currencyCode: string): string {
  const meta = getCurrencyMeta(currencyCode);
  const compact =
    amount >= 1_000_000
      ? `${(amount / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 1 })}M`
      : amount >= 1_000
        ? `${(amount / 1_000).toLocaleString('en-US', { maximumFractionDigits: 0 })}K`
        : String(amount);
  if (meta.code === 'AED') return `${meta.code} ${compact}`;
  if (/^[A-Za-z]{2,}$/.test(meta.symbol)) return `${meta.symbol} ${compact}`;
  return `${meta.symbol}${compact}`;
}
