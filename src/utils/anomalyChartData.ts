import type {
  CashflowAnomalyBrief,
  CashflowAnomalyItem,
  MonthlyCashflowBucket,
} from '../types';

export interface AnomalyChartPoint {
  monthKey: string;
  label: string;
  shortLabel: string;
  inflow: number;
  outflow: number;
  net: number;
  txCount: number;
  topExpenseCategory: string;
  topExpense: number;
  avgInflow: number;
  avgOutflow: number;
  avgNet: number;
  outflowBandRange: [number, number];
  isInactive: boolean;
  isOutflowSpike: boolean;
  isInflowDrop: boolean;
  isDeficit: boolean;
  markerCodes: string[];
  primaryAnomaly: (CashflowAnomalyItem & { code: string }) | null;
  anomalies: Array<CashflowAnomalyItem & { code: string }>;
}

export interface VarianceDivergenceBar {
  id: string;
  code: string;
  monthKey: string;
  label: string;
  title: string;
  shortTitle: string;
  kind: CashflowAnomalyItem['kind'];
  severity: CashflowAnomalyItem['severity'];
  variancePct: number;
  zScore: number;
  impactMajor: number;
  category?: string;
  detail: string;
}

export interface InactiveWindowSpan {
  startLabel: string;
  endLabel: string;
  count: number;
}

export interface IndexedAnomalyItem extends CashflowAnomalyItem {
  code: string;
}

export interface AnomalyChartModel {
  points: AnomalyChartPoint[];
  indexedAnomalies: IndexedAnomalyItem[];
  inactiveWindows: InactiveWindowSpan[];
  varianceBars: VarianceDivergenceBar[];
  categoryDrivers: Array<{
    label: string;
    shortLabel: string;
    category: string;
    amount: number;
    shareOfOutflowPct: number;
    totalOutflow: number;
  }>;
  activeMonths: number;
  inactiveMonths: number;
  maxFlowDomain: number;
  netDomain: [number, number];
}

export function indexAnomalies(anomalies: CashflowAnomalyItem[]): IndexedAnomalyItem[] {
  return anomalies.map((item, idx) => ({
    ...item,
    code: `A${idx + 1}`,
  }));
}

export function findInactiveWindows(points: AnomalyChartPoint[]): InactiveWindowSpan[] {
  const spans: InactiveWindowSpan[] = [];
  let startIdx: number | null = null;

  for (let i = 0; i < points.length; i++) {
    if (points[i].isInactive) {
      if (startIdx === null) startIdx = i;
    } else if (startIdx !== null) {
      spans.push({
        startLabel: points[startIdx].label,
        endLabel: points[i - 1].label,
        count: i - startIdx,
      });
      startIdx = null;
    }
  }
  if (startIdx !== null && points.length > 0) {
    spans.push({
      startLabel: points[startIdx].label,
      endLabel: points[points.length - 1].label,
      count: points.length - startIdx,
    });
  }
  return spans;
}

function abbreviateSignalTitle(item: CashflowAnomalyItem): string {
  const clean = item.title
    .replace(item.label, '')
    .replace(/\(\s*\)/g, '')
    .trim();
  const base = clean || item.title;
  return `${item.label} · ${base.length > 22 ? `${base.slice(0, 21).trimEnd()}…` : base}`;
}

export function buildAnomalyChartModel(params: {
  monthlySeries: MonthlyCashflowBucket[];
  baseline: {
    avgInflowCents: number;
    avgOutflowCents: number;
    avgNetCents: number;
    stdDevOutflowCents: number;
    stdDevNetCents: number;
  };
  anomalies: CashflowAnomalyItem[];
  convertCents?: (cents: number) => number;
}): AnomalyChartModel {
  const { monthlySeries, baseline, anomalies } = params;
  const toMajor = (cents: number) => {
    const converted = params.convertCents ? params.convertCents(cents) : cents;
    return Math.round(converted) / 100;
  };

  const indexedAnomalies = indexAnomalies(anomalies);
  const byMonth = new Map<string, IndexedAnomalyItem[]>();
  for (const item of indexedAnomalies) {
    const list = byMonth.get(item.monthKey) ?? [];
    list.push(item);
    byMonth.set(item.monthKey, list);
  }

  const avgInflow = toMajor(baseline.avgInflowCents);
  const avgOutflow = toMajor(baseline.avgOutflowCents);
  const avgNet = toMajor(baseline.avgNetCents);
  const stdOutflow = Math.max(0, toMajor(baseline.stdDevOutflowCents));
  const bandLow = Math.max(0, Math.round((avgOutflow - stdOutflow) * 100) / 100);
  const bandHigh = Math.round((avgOutflow + stdOutflow) * 100) / 100;

  let activeMonths = 0;
  let inactiveMonths = 0;
  let maxBar = Math.max(avgInflow, avgOutflow, bandHigh, 1);
  let minNet = Math.min(0, avgNet);
  let maxNet = Math.max(0, avgNet);

  const points: AnomalyChartPoint[] = monthlySeries.map((bucket) => {
    const inflow = toMajor(bucket.inflowCents);
    const outflow = toMajor(bucket.outflowCents);
    const net = toMajor(bucket.netCents);
    const topExpense = toMajor(bucket.topExpenseCents);
    const isInactive = bucket.txCount === 0 && bucket.inflowCents === 0 && bucket.outflowCents === 0;
    if (isInactive) inactiveMonths += 1;
    else activeMonths += 1;

    const monthAnoms = byMonth.get(bucket.monthKey) ?? [];
    const isOutflowSpike =
      monthAnoms.some((a) => a.kind === 'outflow_spike') ||
      (avgOutflow > 0 && outflow > avgOutflow * 1.25);
    const isInflowDrop = monthAnoms.some((a) => a.kind === 'inflow_drop');
    const isDeficit = net < 0;

    maxBar = Math.max(maxBar, inflow, outflow, Math.abs(net));
    minNet = Math.min(minNet, net);
    maxNet = Math.max(maxNet, net);

    return {
      monthKey: bucket.monthKey,
      label: bucket.label,
      shortLabel: bucket.label.split(' ')[0] || bucket.label,
      inflow,
      outflow,
      net,
      txCount: bucket.txCount,
      topExpenseCategory: bucket.topExpenseCategory || 'None',
      topExpense,
      avgInflow,
      avgOutflow,
      avgNet,
      outflowBandRange: [bandLow, bandHigh],
      isInactive,
      isOutflowSpike,
      isInflowDrop,
      isDeficit,
      markerCodes: monthAnoms.map((a) => a.code),
      primaryAnomaly: monthAnoms[0] ?? null,
      anomalies: monthAnoms,
    };
  });

  const inactiveWindows = findInactiveWindows(points);

  const varianceBars: VarianceDivergenceBar[] = [...indexedAnomalies]
    .sort((a, b) => Math.abs(b.variancePct) - Math.abs(a.variancePct))
    .map((item) => ({
      id: item.id,
      code: item.code,
      monthKey: item.monthKey,
      label: item.label,
      title: item.title,
      shortTitle: abbreviateSignalTitle(item),
      kind: item.kind,
      severity: item.severity,
      variancePct: item.variancePct,
      zScore: item.zScore,
      impactMajor: toMajor(item.metricImpactCents),
      category: item.category,
      detail: item.detail,
    }));

  const categoryDrivers = points
    .filter((p) => !p.isInactive && p.outflow > 0)
    .map((p) => ({
      label: p.label,
      shortLabel: p.shortLabel,
      category: p.topExpenseCategory || 'Operations',
      amount: p.topExpense,
      totalOutflow: p.outflow,
      shareOfOutflowPct: p.outflow > 0 ? Math.min(100, Math.round((p.topExpense / p.outflow) * 100)) : 0,
    }));

  const maxFlowDomain = Math.max(100, Math.ceil((maxBar * 1.18) / 100) * 100);
  const netPad = Math.max(100, Math.abs(maxNet - minNet) * 0.18);
  const netDomain: [number, number] = [
    Math.floor((minNet - netPad) / 100) * 100,
    Math.ceil((maxNet + netPad) / 100) * 100,
  ];

  return {
    points,
    indexedAnomalies,
    inactiveWindows,
    varianceBars,
    categoryDrivers,
    activeMonths,
    inactiveMonths,
    maxFlowDomain,
    netDomain,
  };
}

export function condenseBriefSummary(text: string | undefined | null, maxSentences = 2): string {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  // Split only at sentence-ending punctuation followed by whitespace and a sentence start (never on decimals like 69,676.50 or -1.8)
  const sentences = cleaned
    .split(/(?<=[.!?])\s+(?=[A-Z"'“(])/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return cleaned;
  return sentences.slice(0, Math.max(1, maxSentences)).join(' ').trim();
}

export function matchBriefInsightToAnomaly(
  insight: CashflowAnomalyBrief['bullet_insights'][number],
  indexedAnomalies: IndexedAnomalyItem[]
): IndexedAnomalyItem | null {
  const titleLower = (insight.title || '').toLowerCase();
  const insightLower = (insight.insight || '').toLowerCase();

  // 1. Exact month label match in the takeaway title (highest confidence)
  for (const a of indexedAnomalies) {
    const labelToken = a.label.toLowerCase();
    if (titleLower.includes(labelToken)) return a;
  }

  // 2. Short month + matching anomaly direction in title
  for (const a of indexedAnomalies) {
    const monthToken = a.label.toLowerCase().split(' ')[0];
    if (monthToken && monthToken.length >= 3 && titleLower.includes(monthToken)) {
      if (a.kind === 'outflow_spike' && /outflow|spend|expense|surge|spike/.test(titleLower)) return a;
      if (a.kind === 'inflow_drop' && /inflow|revenue|drop|contract|shortfall/.test(titleLower)) return a;
      if (a.kind === 'negative_net' && /deficit|negative|drawdown/.test(titleLower)) return a;
    }
  }

  // 3. Only if the title mentions no specific month, check exact category match in title
  const titleMentionsOtherMonth = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/.test(titleLower);
  if (!titleMentionsOtherMonth) {
    for (const a of indexedAnomalies) {
      if (a.category && titleLower.includes(a.category.toLowerCase())) return a;
    }
  }

  // 4. Fallback only when the entire insight explicitly cites one month label
  const matchedInBody = indexedAnomalies.filter((a) => insightLower.includes(a.label.toLowerCase()));
  if (matchedInBody.length === 1) return matchedInBody[0];

  return null;
}

export function sanitizeBriefCurrencyText(text: string, currency: string): string {
  if (!text) return text;
  // Normalize stray INR symbols when the active display currency is USD and base ledger values are USD
  if (currency.toUpperCase() === 'USD' && text.includes('₹')) {
    return text.replace(/₹/g, '$');
  }
  return text;
}
