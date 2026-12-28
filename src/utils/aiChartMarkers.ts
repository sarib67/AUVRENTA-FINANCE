import type { ForecastGeminiInsights } from '../types';
import type { ForecastMonthPoint } from './cashflowForecast';

export interface AiChartMarker {
  id: string;
  code: string;
  kind: 'risk' | 'optimization';
  severity: 'high' | 'medium' | 'watch' | 'opportunity';
  title: string;
  detail: string;
  action: string;
  startIndex: number;
  endIndex: number;
  anchorIndex: number;
  startLabel: string;
  endLabel: string;
  anchorLabel: string;
  timeTag: string;
}

export interface HonestChartDomains {
  balanceDomain: [number, number];
  flowDomain: [number, number];
}

const MONTH_ABBR_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function normalizeLabelToken(raw: string): string {
  return raw.toLowerCase().replace(/[\u2018\u2019`]/g, "'").replace(/\s+/g, ' ').trim();
}

function findMatchingMonthIndex(rawToken: string, points: Array<{ label: string; monthKey?: string }>): number | null {
  if (points.length === 0) return null;
  const token = normalizeLabelToken(rawToken);
  if (!token) return null;

  // Direct label substring match (e.g. "jan '27")
  const exactIdx = points.findIndex((p) => normalizeLabelToken(p.label) === token);
  if (exactIdx >= 0) return exactIdx;

  // Match "month N" / "mN"
  const mMatch = token.match(/^(?:month\s*|m)(\d{1,2})$/);
  if (mMatch) {
    const n = Number(mMatch[1]);
    if (n >= 1 && n <= points.length) return n - 1;
  }

  // Match month name + optional year
  const monYearMatch = token.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s*(?:'?(\d{2,4}))?/);
  if (monYearMatch) {
    const monNum = MONTH_ABBR_INDEX[monYearMatch[1]];
    const yrRaw = monYearMatch[2];
    const yrShort = yrRaw ? yrRaw.slice(-2) : null;
    if (monNum !== undefined) {
      const idx = points.findIndex((p) => {
        const pNorm = normalizeLabelToken(p.label);
        const monRegex = new RegExp(`^${Object.keys(MONTH_ABBR_INDEX).find((k) => MONTH_ABBR_INDEX[k] === monNum)}`);
        if (!monRegex.test(pNorm)) return false;
        if (!yrShort) return true;
        return pNorm.includes(`'${yrShort}`) || pNorm.endsWith(yrShort);
      });
      if (idx >= 0) return idx;
    }
  }

  return null;
}

function parseMonthRange(
  rawText: string,
  points: Array<{ label: string; monthKey?: string }>,
  fallbackStart: number,
  fallbackEnd: number
): { startIndex: number; endIndex: number } {
  const n = points.length;
  if (n === 0) return { startIndex: 0, endIndex: 0 };
  const clampedStart = Math.min(n - 1, Math.max(0, fallbackStart));
  const clampedEnd = Math.min(n - 1, Math.max(clampedStart, fallbackEnd));
  const norm = normalizeLabelToken(rawText || '');
  if (!norm) return { startIndex: clampedStart, endIndex: clampedEnd };

  // Handle full horizon keywords
  if (/\b(12[- ]?month|full year|all months|entire horizon|ongoing|throughout)\b/.test(norm)) {
    return { startIndex: 0, endIndex: n - 1 };
  }

  // Handle quarters (e.g. Q1, Q2, H1, H2)
  const qMatch = norm.match(/\bq([1-4])\b/);
  if (qMatch) {
    const q = Number(qMatch[1]);
    const s = Math.min(n - 1, (q - 1) * 3);
    const e = Math.min(n - 1, s + 2);
    return { startIndex: s, endIndex: e };
  }
  if (/\bh1\b|first half/.test(norm)) return { startIndex: 0, endIndex: Math.min(n - 1, Math.floor(n / 2) - 1) };
  if (/\bh2\b|second half/.test(norm)) return { startIndex: Math.min(n - 1, Math.floor(n / 2)), endIndex: n - 1 };

  // Range split on "-", "–", "—", or "to"
  const rangeParts = norm.split(/\s*(?:[-–—]|\bto\b)\s*/);
  if (rangeParts.length >= 2) {
    const s = findMatchingMonthIndex(rangeParts[0], points);
    const e = findMatchingMonthIndex(rangeParts[1], points);
    if (s !== null && e !== null) {
      return { startIndex: Math.min(s, e), endIndex: Math.max(s, e) };
    }
    if (s !== null) return { startIndex: s, endIndex: s };
    if (e !== null) return { startIndex: e, endIndex: e };
  }

  const single = findMatchingMonthIndex(norm, points);
  if (single !== null) {
    return { startIndex: single, endIndex: single };
  }

  return { startIndex: clampedStart, endIndex: clampedEnd };
}

/**
 * Maps Gemini forecast runway risks and optimization opportunities onto chart points
 * so they render directly on Recharts graphs instead of overflowing text lists below.
 */
export function mapAiInsightsToChartMarkers(
  insights: ForecastGeminiInsights | null | undefined,
  points: Array<{ label: string; monthKey?: string }>
): AiChartMarker[] {
  if (!insights || points.length === 0) return [];
  const markers: AiChartMarker[] = [];

  insights.runway_risks.forEach((risk, idx) => {
    const fallbackIdx = Math.min(points.length - 1, idx * 3);
    const { startIndex, endIndex } = parseMonthRange(
      risk.month_label,
      points,
      fallbackIdx,
      fallbackIdx
    );
    const anchorIndex = startIndex;
    markers.push({
      id: `risk-${idx}`,
      code: `R${idx + 1}`,
      kind: 'risk',
      severity: risk.severity,
      title: risk.title,
      detail: risk.impact,
      action: risk.mitigation,
      startIndex,
      endIndex,
      anchorIndex,
      startLabel: points[startIndex].label,
      endLabel: points[endIndex].label,
      anchorLabel: points[anchorIndex].label,
      timeTag: risk.month_label || points[anchorIndex].label,
    });
  });

  insights.optimization_opportunities.forEach((opt, idx) => {
    const fallbackStart = Math.min(points.length - 1, idx * 2 + 1);
    const fallbackEnd = Math.min(points.length - 1, fallbackStart + 2);
    const { startIndex, endIndex } = parseMonthRange(
      opt.timeframe,
      points,
      fallbackStart,
      fallbackEnd
    );
    // Anchor optimization dot near the midpoint of its active window (or offset slightly if colliding)
    const rawAnchor = startIndex === endIndex ? startIndex : Math.round((startIndex + endIndex) / 2);
    const usedAnchors = new Set(markers.map((m) => m.anchorIndex));
    let anchorIndex = rawAnchor;
    if (usedAnchors.has(anchorIndex)) {
      for (let offset = 1; offset < points.length; offset++) {
        if (endIndex - offset >= startIndex && !usedAnchors.has(endIndex - offset)) {
          anchorIndex = endIndex - offset;
          break;
        }
        if (rawAnchor + offset <= endIndex && !usedAnchors.has(rawAnchor + offset)) {
          anchorIndex = rawAnchor + offset;
          break;
        }
      }
    }

    markers.push({
      id: `opt-${idx}`,
      code: `O${idx + 1}`,
      kind: 'optimization',
      severity: 'opportunity',
      title: opt.title,
      detail: opt.potential_impact,
      action: opt.action_step,
      startIndex,
      endIndex,
      anchorIndex,
      startLabel: points[startIndex].label,
      endLabel: points[endIndex].label,
      anchorLabel: points[anchorIndex].label,
      timeTag: opt.timeframe || `${points[startIndex].label} – ${points[endIndex].label}`,
    });
  });

  return markers;
}

/**
 * Returns honest, mathematically proportional dual-axis domains:
 * - Left axis (balanceDomain) tightly frames the real balance curves & safety floor so slopes are truthful.
 * - Right axis (flowDomain) starts at 0 and caps at 1.25x max actual inflow/outflow so bars match real ticks.
 */
export function computeHonestChartDomains(
  points: ForecastMonthPoint[],
  safetyThreshold: number,
  mode: 'comparison' | 'single',
  includeScenarios = true
): HonestChartDomains {
  const balanceValues: number[] = [];
  if (safetyThreshold > 0) balanceValues.push(safetyThreshold);

  let maxFlow = 0;
  for (const p of points) {
    if (mode === 'comparison') {
      balanceValues.push(p.growthBalance, p.conservativeBalance);
      maxFlow = Math.max(
        maxFlow,
        p.optimisticInflow,
        p.optimisticOutflow,
        p.conservativeInflow,
        p.conservativeOutflow
      );
    } else {
      balanceValues.push(p.projectedBalance);
      if (includeScenarios) {
        balanceValues.push(p.growthBalance, p.stressBalance);
      }
      maxFlow = Math.max(maxFlow, p.projectedInflow, p.projectedOutflow);
    }
  }

  let balanceDomain: [number, number] = [0, 100];
  if (balanceValues.length > 0) {
    const rawMin = Math.min(...balanceValues);
    const rawMax = Math.max(...balanceValues);
    const span = Math.max(100, rawMax - rawMin);
    const padLow = rawMin < 0 ? span * 0.14 : span * 0.16;
    const padHigh = span * 0.16;
    const minBound = rawMin >= 0 ? Math.max(0, Math.floor(rawMin - padLow)) : Math.floor(rawMin - padLow);
    const maxBound = Math.ceil(rawMax + padHigh);
    balanceDomain = [minBound, maxBound > minBound ? maxBound : minBound + 100];
  }

  const flowDomain: [number, number] = [0, Math.max(100, Math.ceil(maxFlow * 1.25))];
  return { balanceDomain, flowDomain };
}

/**
 * Formats currency axis ticks without duplicate rounded labels on narrow balance ranges
 * (e.g. displays "$2.36M", "$2.40M", "$2.44M" instead of repeating "$2.4M", "$2.4M").
 */
export function formatAxisCurrencyTick(
  value: number,
  domain: [number, number],
  currency: string,
  locale: string
): string {
  const spread = Math.abs(domain[1] - domain[0]);
  const ref = Math.max(Math.abs(domain[1]), Math.abs(domain[0]), 1);
  const useExtraDecimal = spread / ref < 0.35 && Math.abs(value) >= 1_000_000;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: 'compact',
    minimumFractionDigits: useExtraDecimal ? 2 : 0,
    maximumFractionDigits: useExtraDecimal ? 2 : 1,
  }).format(value);
}

/**
 * Computes which AI markers apply to a specific month label (either anchored directly
 * or spanning across that month window).
 */
export function getMarkersForMonth(
  markers: AiChartMarker[],
  monthLabel: string,
  monthIndex?: number
): AiChartMarker[] {
  const norm = normalizeLabelToken(monthLabel);
  return markers.filter((m) => {
    if (normalizeLabelToken(m.anchorLabel) === norm) return true;
    if (typeof monthIndex === 'number' && monthIndex >= m.startIndex && monthIndex <= m.endIndex) {
      return true;
    }
    return false;
  });
}
