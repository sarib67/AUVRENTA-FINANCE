export type NotificationChannel = 'push' | 'sms' | 'email';
export type NotificationCadence = 'instant' | 'fewer';

export type NotificationAlertKey =
  | 'transactions'
  | 'payments'
  | 'accounts'
  | 'investments'
  | 'fx_alerts'
  | 'security'
  | 'weekly_summary'
  | 'monthly_reports';

export interface QuietHoursConfig {
  enabled: boolean;
  start: string; // HH:MM (24h)
  end: string; // HH:MM (24h)
}

export interface RichNotificationPrefs {
  transactions: boolean;
  payments: boolean;
  accounts: boolean;
  investments: boolean;
  fx_alerts: boolean;
  security: boolean;
  weekly_summary: boolean;
  monthly_reports: boolean;
  channels: Record<NotificationAlertKey, NotificationChannel>;
  cadence: Record<NotificationAlertKey, NotificationCadence>;
  quiet_hours: QuietHoursConfig;
}

export interface NotificationAlertMeta {
  key: NotificationAlertKey;
  label: string;
  shortLabel: string;
  group: 'critical' | 'activity' | 'digests';
  defaultChannel: NotificationChannel;
  bypassQuietHours: boolean;
  sampleTitle: string;
  buildSampleBody: (currencySymbol: string) => string;
  sampleTime: string;
}

export const NOTIFICATION_CHANNEL_OPTIONS: Array<{
  id: NotificationChannel;
  label: string;
}> = [
  { id: 'push', label: 'Push' },
  { id: 'sms', label: 'SMS' },
  { id: 'email', label: 'Email' },
];

export const NOTIFICATION_ALERT_TYPES: NotificationAlertMeta[] = [
  {
    key: 'security',
    label: 'Security & Sign-in',
    shortLabel: 'Security',
    group: 'critical',
    defaultChannel: 'sms',
    bypassQuietHours: true,
    sampleTitle: 'New session verified',
    buildSampleBody: () => 'Chrome on macOS signed in from New York · 2FA verified',
    sampleTime: 'Just now',
  },
  {
    key: 'payments',
    label: 'Payments & Transfers',
    shortLabel: 'Payments',
    group: 'critical',
    defaultChannel: 'sms',
    bypassQuietHours: true,
    sampleTitle: 'Wire transfer settled',
    buildSampleBody: (sym) => `WIRE-US-88412 to Northstar Labs cleared · ${sym}25,000.00`,
    sampleTime: '2m ago',
  },
  {
    key: 'transactions',
    label: 'Ledger Transactions',
    shortLabel: 'Transactions',
    group: 'activity',
    defaultChannel: 'push',
    bypassQuietHours: false,
    sampleTitle: 'Retainer deposit cleared',
    buildSampleBody: (sym) => `Northstar Labs advisory fee is now +${sym}48,500.00`,
    sampleTime: '14m ago',
  },
  {
    key: 'fx_alerts',
    label: 'FX Rate Thresholds',
    shortLabel: 'FX alerts',
    group: 'activity',
    defaultChannel: 'push',
    bypassQuietHours: false,
    sampleTitle: 'USD/INR hit target',
    buildSampleBody: () => 'Live spot rate reached 84.150 — above your 84.000 alert',
    sampleTime: '1h ago',
  },
  {
    key: 'accounts',
    label: 'Account Balance Shifts',
    shortLabel: 'Balance alerts',
    group: 'activity',
    defaultChannel: 'push',
    bypassQuietHours: false,
    sampleTitle: 'Reserve milestone reached',
    buildSampleBody: (sym) => `Operating Treasury crossed ${sym}4,85,000 available cash`,
    sampleTime: '3h ago',
  },
  {
    key: 'investments',
    label: 'Portfolio Movements',
    shortLabel: 'Investments',
    group: 'activity',
    defaultChannel: 'email',
    bypassQuietHours: false,
    sampleTitle: 'Vanguard S&P 500 moved',
    buildSampleBody: (sym) => `Holdings gained +1.84% today (+${sym}12,420 unrealized)`,
    sampleTime: '5h ago',
  },
  {
    key: 'weekly_summary',
    label: 'Weekly Cash Flow Digest',
    shortLabel: 'Weekly digest',
    group: 'digests',
    defaultChannel: 'email',
    bypassQuietHours: false,
    sampleTitle: 'Your week in treasury',
    buildSampleBody: (sym) => `Net cash flow +${sym}1,10,410 · 2 reconciliation items open`,
    sampleTime: 'Mon 08:00',
  },
  {
    key: 'monthly_reports',
    label: 'Monthly Close Reports',
    shortLabel: 'Monthly reports',
    group: 'digests',
    defaultChannel: 'email',
    bypassQuietHours: false,
    sampleTitle: 'December statement ready',
    buildSampleBody: () => 'Exportable P&L, aging breakdown & CSV close pack ready',
    sampleTime: '1st 09:00',
  },
];

export const ALERT_META_BY_KEY: Record<NotificationAlertKey, NotificationAlertMeta> =
  NOTIFICATION_ALERT_TYPES.reduce(
    (acc, item) => {
      acc[item.key] = item;
      return acc;
    },
    {} as Record<NotificationAlertKey, NotificationAlertMeta>
  );

export function createDefaultNotificationPrefs(): RichNotificationPrefs {
  return {
    transactions: true,
    payments: true,
    accounts: true,
    investments: true,
    fx_alerts: true,
    security: true,
    weekly_summary: true,
    monthly_reports: true,
    channels: {
      transactions: 'push',
      payments: 'sms',
      accounts: 'push',
      investments: 'email',
      fx_alerts: 'push',
      security: 'sms',
      weekly_summary: 'email',
      monthly_reports: 'email',
    },
    cadence: {
      transactions: 'instant',
      payments: 'instant',
      accounts: 'instant',
      investments: 'instant',
      fx_alerts: 'instant',
      security: 'instant',
      weekly_summary: 'fewer',
      monthly_reports: 'fewer',
    },
    quiet_hours: {
      enabled: false,
      start: '22:00',
      end: '07:00',
    },
  };
}

function isValidChannel(value: unknown): value is NotificationChannel {
  return value === 'push' || value === 'sms' || value === 'email';
}

function isValidCadence(value: unknown): value is NotificationCadence {
  return value === 'instant' || value === 'fewer';
}

function normalizeTimeHHMM(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return fallback;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
  return `${match[1]}:${match[2]}`;
}

export function parseRichNotificationPrefs(raw?: string | null): RichNotificationPrefs {
  const defaults = createDefaultNotificationPrefs();
  if (!raw || !raw.trim()) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<RichNotificationPrefs> & {
      channels?: Partial<Record<NotificationAlertKey, unknown>>;
      cadence?: Partial<Record<NotificationAlertKey, unknown>>;
      quiet_hours?: Partial<QuietHoursConfig>;
    };

    const next = createDefaultNotificationPrefs();
    for (const meta of NOTIFICATION_ALERT_TYPES) {
      const k = meta.key;
      if (typeof parsed[k] === 'boolean') next[k] = parsed[k]!;
      const rawCh = parsed.channels?.[k];
      if (isValidChannel(rawCh)) next.channels[k] = rawCh;
      const rawCad = parsed.cadence?.[k];
      if (isValidCadence(rawCad)) next.cadence[k] = rawCad;
    }

    if (parsed.quiet_hours && typeof parsed.quiet_hours === 'object') {
      next.quiet_hours = {
        enabled: Boolean(parsed.quiet_hours.enabled),
        start: normalizeTimeHHMM(parsed.quiet_hours.start, defaults.quiet_hours.start),
        end: normalizeTimeHHMM(parsed.quiet_hours.end, defaults.quiet_hours.end),
      };
    }

    return next;
  } catch {
    return defaults;
  }
}

export function getCurrencySymbol(currency: string): string {
  switch ((currency || 'USD').toUpperCase()) {
    case 'INR':
      return '₹';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'JPY':
    case 'CNY':
      return '¥';
    case 'CHF':
      return 'CHF ';
    case 'SGD':
      return 'S$';
    case 'CAD':
      return 'CA$';
    case 'AUD':
      return 'A$';
    case 'AED':
      return 'AED ';
    default:
      return '$';
  }
}

export function mapNotificationCategoryToKey(category?: string): NotificationAlertKey {
  const c = (category || '').trim().toLowerCase();
  if (c === 'security' || c === 'auth') return 'security';
  if (c === 'payment' || c === 'payments' || c === 'transfer' || c === 'invoice') return 'payments';
  if (c === 'fx_alert' || c === 'fx' || c === 'currency') return 'fx_alerts';
  if (c === 'account' || c === 'accounts' || c === 'balance') return 'accounts';
  if (c === 'investment' || c === 'investments' || c === 'portfolio') return 'investments';
  if (c === 'analytics' || c === 'report' || c === 'reports') return 'monthly_reports';
  if (c === 'digest' || c === 'weekly_summary') return 'weekly_summary';
  return 'transactions';
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

export function isWithinQuietHours(quietHours: QuietHoursConfig, nowMinutes: number): boolean {
  if (!quietHours.enabled) return false;
  const start = hhmmToMinutes(quietHours.start);
  const end = hhmmToMinutes(quietHours.end);
  if (start === end) return false;
  const cur = ((nowMinutes % 1440) + 1440) % 1440;
  // Overnight window (e.g. 22:00 -> 07:00)
  if (start > end) {
    return cur >= start || cur < end;
  }
  // Same-day window (e.g. 13:00 -> 15:00)
  return cur >= start && cur < end;
}

export function shouldHoldForQuietHours(
  prefs: RichNotificationPrefs,
  alertKey: NotificationAlertKey,
  nowMinutes: number
): boolean {
  const meta = ALERT_META_BY_KEY[alertKey];
  if (meta.bypassQuietHours) return false;
  return isWithinQuietHours(prefs.quiet_hours, nowMinutes);
}

export function applyAlertQuickAction(
  prefs: RichNotificationPrefs,
  alertKey: NotificationAlertKey,
  action: 'fewer' | 'mute'
): { nextPrefs: RichNotificationPrefs; previousPrefs: RichNotificationPrefs; description: string } {
  const previousPrefs: RichNotificationPrefs = {
    ...prefs,
    channels: { ...prefs.channels },
    cadence: { ...prefs.cadence },
    quiet_hours: { ...prefs.quiet_hours },
  };
  const nextPrefs: RichNotificationPrefs = {
    ...prefs,
    channels: { ...prefs.channels },
    cadence: { ...prefs.cadence },
    quiet_hours: { ...prefs.quiet_hours },
  };
  const meta = ALERT_META_BY_KEY[alertKey];

  if (action === 'mute') {
    nextPrefs[alertKey] = false;
    return {
      nextPrefs,
      previousPrefs,
      description: `Turned off ${meta.shortLabel} notifications`,
    };
  }

  nextPrefs.cadence[alertKey] = 'fewer';
  return {
    nextPrefs,
    previousPrefs,
    description: `Switched ${meta.shortLabel} to fewer alerts (digest pace)`,
  };
}
