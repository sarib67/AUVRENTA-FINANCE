export type ExecutivePosture = 'healthy' | 'watch' | 'elevated';

export interface ExecutiveVarianceSignal {
  id: string;
  monthKey?: string;
  label: string;
  title: string;
  kind: 'outflow_spike' | 'inflow_drop' | 'negative_net' | 'category_spike';
  severity: 'elevated' | 'watch' | 'info';
  variancePct: number;
  zScore: number;
  impactCents: number;
  category?: string;
}

export interface ExecutiveRiskSnapshot {
  scope: string;
  rangeDays: number;
  currency: string;
  revenueDeltaPct: number;
  expensesDeltaPct: number;
  netCashflowCents: number;
  avgMonthlyInflowCents: number;
  avgMonthlyOutflowCents: number;
  avgMonthlyNetCents: number;
  topVariances: ExecutiveVarianceSignal[];
  anomalyCount: number;
  portfolioValueCents: number;
  portfolioDrawdownPct: number;
  var95Pct: number;
  var95AmountCents: number;
  cashReserveCents: number;
  runwayMonths: number | null;
  breachedAlertCount: number;
  breachedAlertTitles: string[];
  hasHoldings: boolean;
  hasLedgerActivity: boolean;
}

export interface ExecutiveAiBrief {
  headline: string;
  executive_summary: string;
  posture: ExecutivePosture;
  variance_highlight: string;
  drawdown_highlight: string;
  priority_actions: string[];
  model: string;
  generated_at: string;
  fingerprint: string;
  is_stale: boolean;
}

export interface ExecutiveSummaryResponse {
  snapshot: ExecutiveRiskSnapshot;
  posture: ExecutivePosture;
  gemini_configured: boolean;
  ai_consent_enabled: boolean;
  ai_brief: ExecutiveAiBrief | null;
}

export function deriveExecutivePosture(snapshot: ExecutiveRiskSnapshot): ExecutivePosture {
  const hasElevatedAnomaly = snapshot.topVariances.some((v) => v.severity === 'elevated');
  const hasWatchAnomaly = snapshot.topVariances.some((v) => v.severity === 'watch');

  if (
    snapshot.breachedAlertCount >= 2 ||
    snapshot.portfolioDrawdownPct >= 15 ||
    snapshot.var95Pct >= 4.5 ||
    (snapshot.runwayMonths !== null && snapshot.runwayMonths < 3)
  ) {
    return 'elevated';
  }

  if (
    snapshot.breachedAlertCount === 1 ||
    snapshot.portfolioDrawdownPct >= 7 ||
    snapshot.var95Pct >= 2.5 ||
    hasElevatedAnomaly ||
    hasWatchAnomaly ||
    (snapshot.runwayMonths !== null && snapshot.runwayMonths < 6)
  ) {
    return 'watch';
  }

  return 'healthy';
}

export function formatPostureLabel(posture: ExecutivePosture): string {
  if (posture === 'elevated') return 'Elevated Risk';
  if (posture === 'watch') return 'Watch Closely';
  return 'Healthy Posture';
}

export function formatSignedPct(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}%`;
}

export function buildExecutiveHeadlineSummary(snapshot: ExecutiveRiskSnapshot): string {
  const variancePart =
    snapshot.anomalyCount > 0
      ? `${snapshot.anomalyCount} variance ${snapshot.anomalyCount === 1 ? 'signal' : 'signals'}`
      : 'No variance spikes';
  const drawdownPart = `${snapshot.portfolioDrawdownPct.toFixed(1)}% drawdown`;
  const varPart = `${snapshot.var95Pct.toFixed(2)}% 1D VaR`;
  const alertPart =
    snapshot.breachedAlertCount > 0
      ? `${snapshot.breachedAlertCount} alert${snapshot.breachedAlertCount === 1 ? '' : 's'} breached`
      : 'Alerts clear';
  return `${variancePart} · ${drawdownPart} · ${varPart} · ${alertPart}`;
}

export function sanitizeExecutiveBriefText(text: string, currency: string): string {
  if (!text) return text;
  if (currency.toUpperCase() === 'USD' && text.includes('₹')) {
    return text.replace(/₹/g, '$');
  }
  return text;
}

export function getExecutiveCardStorageKey(userId: number | undefined): string {
  return `aurelis_exec_summary_open_v1:${userId ?? 'anon'}`;
}

export function readExecutiveCardOpen(userId: number | undefined): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(getExecutiveCardStorageKey(userId));
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function writeExecutiveCardOpen(userId: number | undefined, open: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getExecutiveCardStorageKey(userId), open ? '1' : '0');
  } catch {
    // Ignore storage quota errors
  }
}
