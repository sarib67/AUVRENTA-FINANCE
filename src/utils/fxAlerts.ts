import { computeCrossRate } from './fxConverter.ts';

export type FxAlertCondition = 'above' | 'below';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'critical';

export interface FxRateAlert {
  id: number;
  base_currency: string;
  target_currency: string;
  condition: FxAlertCondition;
  target_rate: number;
  note: string;
  is_active: number;
  last_triggered_at: string | null;
  last_triggered_rate: number | null;
  trigger_count: number;
  created_at: string;
  updated_at?: string;
  current_rate?: number;
  distance_pct?: number;
  is_currently_met?: boolean;
}

export interface FxAlertEvaluation {
  current_rate: number;
  is_met: boolean;
  distance_pct: number;
}

export function evaluateFxAlert(
  alert: Pick<FxRateAlert, 'base_currency' | 'target_currency' | 'condition' | 'target_rate'>,
  rates: Record<string, number>
): FxAlertEvaluation {
  const current = computeCrossRate(rates, alert.base_currency, alert.target_currency);
  if (current <= 0 || !Number.isFinite(alert.target_rate) || alert.target_rate <= 0) {
    return { current_rate: 0, is_met: false, distance_pct: 0 };
  }
  const isMet =
    alert.condition === 'above'
      ? current >= alert.target_rate
      : current <= alert.target_rate;
  const distancePct =
    Math.round(((alert.target_rate - current) / current) * 10000) / 100;
  return {
    current_rate: current,
    is_met: isMet,
    distance_pct: distancePct,
  };
}

export function suggestAlertTargetRate(
  currentRate: number,
  condition: FxAlertCondition
): number {
  if (!Number.isFinite(currentRate) || currentRate <= 0) return 1;
  const factor = condition === 'above' ? 1.005 : 0.995;
  const raw = currentRate * factor;
  if (raw >= 50) return Number(raw.toFixed(2));
  if (raw >= 5) return Number(raw.toFixed(3));
  if (raw < 0.05) return Number(raw.toFixed(5));
  return Number(raw.toFixed(4));
}

export function shouldTriggerCooldown(
  lastTriggeredAt: string | null | undefined,
  nowMs = Date.now(),
  cooldownMs = 6 * 60 * 60 * 1000
): boolean {
  if (!lastTriggeredAt) return true;
  const normalized = lastTriggeredAt.includes('T')
    ? lastTriggeredAt
    : `${lastTriggeredAt.replace(' ', 'T')}Z`;
  const lastMs = Date.parse(normalized);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= cooldownMs;
}

export function formatRelativeTime(isoString: string, nowMs = Date.now()): string {
  if (!isoString) return '';
  const normalized = isoString.includes('T')
    ? isoString
    : `${isoString.replace(' ', 'T')}Z`;
  const ts = Date.parse(normalized);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export type NotificationFilterTab = 'all' | 'unread' | 'fx_alert' | 'finance' | 'security';

export interface NotificationFilterable {
  id: number;
  title: string;
  message: string;
  category: string;
  is_read: number;
  is_pinned?: number;
  severity?: string;
}

export function matchesNotificationFilter(
  item: NotificationFilterable,
  tab: NotificationFilterTab,
  query = ''
): boolean {
  const cat = (item.category || '').toLowerCase();
  if (tab === 'unread' && item.is_read) return false;
  if (tab === 'fx_alert' && cat !== 'fx_alert') return false;
  if (
    tab === 'finance' &&
    !['transactions', 'payments', 'accounts', 'investments', 'invoices', 'budget'].some((k) =>
      cat.includes(k)
    )
  ) {
    return false;
  }
  if (tab === 'security' && !['security', 'auth', 'support', 'system'].some((k) => cat.includes(k))) {
    return false;
  }

  const trimmed = query.trim().toLowerCase();
  if (trimmed) {
    const haystack = `${item.title} ${item.message} ${cat}`.toLowerCase();
    if (!haystack.includes(trimmed)) return false;
  }
  return true;
}

export function sortNotifications<T extends { is_pinned?: number; created_at: string; id: number }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const pinDiff = (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    if (b.created_at !== a.created_at) return b.created_at.localeCompare(a.created_at);
    return b.id - a.id;
  });
}
