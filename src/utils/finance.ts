export function resolveCurrencyLocale(currency = 'USD'): string {
  return currency.toUpperCase() === 'INR' ? 'en-IN' : 'en-US';
}

export function formatCents(cents: number, currency = 'USD', compact = false): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const upper = currency.toUpperCase();
  const amount = safeCents / 100;
  const locale = resolveCurrencyLocale(upper);
  const isZeroDecimal = upper === 'JPY';
  if (compact && Math.abs(amount) >= 1_000_000) {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: upper,
      notation: 'compact',
      maximumFractionDigits: isZeroDecimal ? 1 : 2,
    }).format(amount);
  }
  if (isZeroDecimal) {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: upper,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(Math.round(amount));
  }
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: upper,
    minimumFractionDigits: Math.abs(safeCents) % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatCentsExact(cents: number, currency = 'USD'): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const upper = currency.toUpperCase();
  const locale = resolveCurrencyLocale(upper);
  const frac = upper === 'JPY' ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: upper,
    minimumFractionDigits: frac,
    maximumFractionDigits: frac,
  }).format(upper === 'JPY' ? Math.round(safeCents / 100) : safeCents / 100);
}

// UX Law 01 — Visual Chunking Formatters (display only; never alters underlying values)
export function formatIndianCurrency(amountRupees: number, decimals = 2): string {
  const safe = Number.isFinite(amountRupees) ? amountRupees : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatPhoneChunked(rawPhone: string): string {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+91') && digits.length === 12) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (trimmed.startsWith('+') && digits.length > 6) {
    const ccLen = digits.length - 10;
    if (ccLen >= 1 && ccLen <= 3) {
      const cc = digits.slice(0, ccLen);
      const rest = digits.slice(ccLen);
      return `+${cc} ${rest.slice(0, 5)} ${rest.slice(5)}`.trim();
    }
  }
  return trimmed;
}

export function maskAccountNumber(accountNumber: string, revealed = false): string {
  const cleaned = (accountNumber || '').trim();
  if (!cleaned) return 'XXXX XXXX 0000';
  if (revealed) return cleaned;
  const alnum = cleaned.replace(/[^A-Za-z0-9]/g, '');
  const last4 = alnum.slice(-4).padStart(4, '0');
  return `XXXX XXXX ${last4}`;
}

export function chunkReferenceCode(reference: string): string {
  const cleaned = (reference || '').trim();
  if (!cleaned) return '';
  if (cleaned.includes('-')) return cleaned.toUpperCase();
  const alnum = cleaned.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return alnum.match(/.{1,4}/g)?.join('-') || cleaned;
}

export function formatOtpChunked(digits: string): string {
  const clean = digits.replace(/\D/g, '').slice(0, 6);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3)}`;
}

export function parseCurrencyToCents(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 0;
    return Math.round(input * 100);
  }
  const cleaned = input.replace(/[^0-9.-]/g, '');
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function calculateDeltaPct(current: number, previous: number): number {
  if (previous === 0) {
    if (current === 0) return 0;
    return current > 0 ? 100 : -100;
  }
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return Math.round(pct * 10) / 10;
}

export function calculateProfitMarginPct(revenueCents: number, expensesCents: number): number {
  if (revenueCents <= 0) return 0;
  const profit = revenueCents - expensesCents;
  return Math.round((profit / revenueCents) * 1000) / 10;
}

export interface HealthScoreInput {
  revenueCents: number;
  expensesCents: number;
  totalAssetsCents: number;
  liabilitiesCents: number;
  targetRevenueCents: number;
}

export function calculateFinancialHealthScore(input: HealthScoreInput): {
  score: number;
  targetAchievementPct: number;
  tierLabel: string;
} {
  const { revenueCents, expensesCents, totalAssetsCents, liabilitiesCents, targetRevenueCents } = input;
  if (revenueCents === 0 && expensesCents === 0 && totalAssetsCents === 0 && liabilitiesCents === 0) {
    return { score: 0, targetAchievementPct: 0, tierLabel: 'No activity yet' };
  }

  const targetAchievementPct =
    targetRevenueCents > 0 ? Math.min(150, Math.round((revenueCents / targetRevenueCents) * 100)) : 100;
  const marginPct = calculateProfitMarginPct(revenueCents, expensesCents);
  const assetToDebtRatio =
    liabilitiesCents <= 0 ? 4 : Math.min(4, Math.max(0, totalAssetsCents / liabilitiesCents));

  const targetComponent = Math.min(40, (targetAchievementPct / 100) * 38);
  const marginComponent = Math.min(35, Math.max(0, marginPct * 0.75));
  const solvencyComponent = Math.min(25, (assetToDebtRatio / 4) * 25);

  const score = Math.max(0, Math.min(100, Math.round(targetComponent + marginComponent + solvencyComponent)));

  let tierLabel = 'Needs Attention';
  if (score >= 80) tierLabel = 'Ahead of plan';
  else if (score >= 65) tierLabel = 'On track';
  else if (score >= 45) tierLabel = 'Steady pace';

  return { score, targetAchievementPct, tierLabel };
}

const FORMULA_TRIGGER_RE = /^[\s]*[=+\t\r@]/;
const NEGATIVE_NUMERIC_RE = /^-\d+(\.\d+)?$/;

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsFormulaGuard =
    FORMULA_TRIGGER_RE.test(raw) || (raw.startsWith('-') && !NEGATIVE_NUMERIC_RE.test(raw));
  const str = needsFormulaGuard ? `'${raw}` : raw;
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\n');
}

export function calculateCompoundGrowth(
  principal: number,
  monthlyContribution: number,
  annualRatePct: number,
  years: number
): Array<{ year: number; totalValue: number; principalContributed: number; interestEarned: number }> {
  const monthlyRate = annualRatePct / 100 / 12;
  let balance = principal;
  let contributed = principal;
  const schedule: Array<{ year: number; totalValue: number; principalContributed: number; interestEarned: number }> = [
    { year: 0, totalValue: Math.round(balance), principalContributed: Math.round(contributed), interestEarned: 0 },
  ];

  for (let y = 1; y <= years; y++) {
    for (let m = 0; m < 12; m++) {
      balance = balance * (1 + monthlyRate) + monthlyContribution;
      contributed += monthlyContribution;
    }
    schedule.push({
      year: y,
      totalValue: Math.round(balance),
      principalContributed: Math.round(contributed),
      interestEarned: Math.round(balance - contributed),
    });
  }
  return schedule;
}

export function calculateEmi(principal: number, annualRatePct: number, months: number): {
  monthlyEmi: number;
  totalRepayment: number;
  totalInterest: number;
} {
  if (principal <= 0 || months <= 0) {
    return { monthlyEmi: 0, totalRepayment: 0, totalInterest: 0 };
  }
  const r = annualRatePct / 100 / 12;
  if (r <= 0) {
    const monthlyEmi = principal / months;
    return { monthlyEmi, totalRepayment: principal, totalInterest: 0 };
  }
  const factor = Math.pow(1 + r, months);
  const monthlyEmi = (principal * r * factor) / (factor - 1);
  const totalRepayment = monthlyEmi * months;
  const totalInterest = Math.max(0, totalRepayment - principal);
  return {
    monthlyEmi: Math.round(monthlyEmi * 100) / 100,
    totalRepayment: Math.round(totalRepayment * 100) / 100,
    totalInterest: Math.round(totalInterest * 100) / 100,
  };
}

export function calculateLoanSchedule(
  principal: number,
  annualRatePct: number,
  years: number
): {
  monthlyPayment: number;
  totalRepayment: number;
  interestPayable: number;
  yearlySchedule: Array<{ year: number; principalPaid: number; interestPaid: number; remainingBalance: number }>;
} {
  const months = Math.max(1, Math.round(years * 12));
  const { monthlyEmi, totalRepayment, totalInterest } = calculateEmi(principal, annualRatePct, months);
  const r = annualRatePct / 100 / 12;
  let balance = principal;
  const yearlySchedule: Array<{ year: number; principalPaid: number; interestPaid: number; remainingBalance: number }> = [];

  for (let y = 1; y <= Math.max(1, Math.round(years)); y++) {
    let yearPrincipal = 0;
    let yearInterest = 0;
    for (let m = 0; m < 12; m++) {
      if (balance <= 0) break;
      const interest = balance * r;
      const principalPart = Math.min(balance, Math.max(0, monthlyEmi - interest));
      balance = Math.max(0, balance - principalPart);
      yearPrincipal += principalPart;
      yearInterest += interest;
    }
    yearlySchedule.push({
      year: y,
      principalPaid: Math.round(yearPrincipal * 100) / 100,
      interestPaid: Math.round(yearInterest * 100) / 100,
      remainingBalance: Math.round(balance * 100) / 100,
    });
  }

  return {
    monthlyPayment: monthlyEmi,
    totalRepayment,
    interestPayable: totalInterest,
    yearlySchedule,
  };
}

export function calculateSip(
  monthlyInvestment: number,
  expectedAnnualReturnPct: number,
  years: number
): {
  totalInvested: number;
  estimatedReturns: number;
  maturityValue: number;
  schedule: Array<{ year: number; invested: number; value: number }>;
} {
  const safeYears = Math.max(1, Math.round(years));
  const r = expectedAnnualReturnPct / 100 / 12;
  let value = 0;
  let invested = 0;
  const schedule: Array<{ year: number; invested: number; value: number }> = [{ year: 0, invested: 0, value: 0 }];

  for (let y = 1; y <= safeYears; y++) {
    for (let m = 0; m < 12; m++) {
      value = (value + monthlyInvestment) * (1 + r);
      invested += monthlyInvestment;
    }
    schedule.push({
      year: y,
      invested: Math.round(invested),
      value: Math.round(value),
    });
  }

  return {
    totalInvested: Math.round(invested),
    estimatedReturns: Math.round(Math.max(0, value - invested)),
    maturityValue: Math.round(value),
    schedule,
  };
}

export function calculateCompoundInterest(
  principal: number,
  annualRatePct: number,
  compoundsPerYear: number,
  years: number
): {
  finalAmount: number;
  principal: number;
  accumulatedInterest: number;
} {
  const n = Math.max(1, compoundsPerYear);
  const t = Math.max(0, years);
  const r = annualRatePct / 100;
  const finalAmount = principal * Math.pow(1 + r / n, n * t);
  return {
    finalAmount: Math.round(finalAmount * 100) / 100,
    principal: Math.round(principal * 100) / 100,
    accumulatedInterest: Math.round((finalAmount - principal) * 100) / 100,
  };
}

export function calculateSimpleInterest(
  principal: number,
  annualRatePct: number,
  years: number
): {
  interestEarned: number;
  finalAmount: number;
} {
  const interestEarned = (principal * annualRatePct * years) / 100;
  return {
    interestEarned: Math.round(interestEarned * 100) / 100,
    finalAmount: Math.round((principal + interestEarned) * 100) / 100,
  };
}

export function calculateTaxEstimate(
  grossIncome: number,
  deductions: number,
  effectiveRatePct: number,
  surchargePct = 0
): {
  taxableIncome: number;
  estimatedTax: number;
  effectiveOverallPct: number;
  netAfterTax: number;
} {
  const taxableIncome = Math.max(0, grossIncome - deductions);
  const baseTax = taxableIncome * (Math.max(0, effectiveRatePct) / 100);
  const totalTax = baseTax * (1 + Math.max(0, surchargePct) / 100);
  const effectiveOverallPct = grossIncome > 0 ? Math.round((totalTax / grossIncome) * 1000) / 10 : 0;
  return {
    taxableIncome: Math.round(taxableIncome * 100) / 100,
    estimatedTax: Math.round(totalTax * 100) / 100,
    effectiveOverallPct,
    netAfterTax: Math.round((grossIncome - totalTax) * 100) / 100,
  };
}

export function calculateNetWorth(assetsTotal: number, liabilitiesTotal: number): number {
  return Math.round((assetsTotal - liabilitiesTotal) * 100) / 100;
}

export function calculateProfitMargin(
  revenue: number,
  cogs: number,
  operatingExpenses: number
): {
  grossProfit: number;
  netProfit: number;
  grossMarginPct: number;
  netMarginPct: number;
} {
  const grossProfit = revenue - cogs;
  const netProfit = grossProfit - operatingExpenses;
  const grossMarginPct = revenue > 0 ? Math.round((grossProfit / revenue) * 1000) / 10 : 0;
  const netMarginPct = revenue > 0 ? Math.round((netProfit / revenue) * 1000) / 10 : 0;
  return {
    grossProfit: Math.round(grossProfit * 100) / 100,
    netProfit: Math.round(netProfit * 100) / 100,
    grossMarginPct,
    netMarginPct,
  };
}
