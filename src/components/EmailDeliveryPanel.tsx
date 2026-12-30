import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Mail,
  MailCheck,
  RefreshCw,
  RotateCw,
  Send,
  Server,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient, ApiError } from '../api/client';
import { wsService } from '../api/websocket';
import { useToast } from '../context/ToastContext';

interface EmailEnvCheck {
  key: string;
  label: string;
  present: boolean;
  required: boolean;
  note: string;
}

interface EmailDeliveryStatus {
  configured: boolean;
  provider: 'resend' | 'brevo' | 'sendgrid' | 'webhook' | 'dev_mailbox' | 'unconfigured';
  is_production: boolean;
  sender_name: string;
  sender_address: string;
  sender_is_placeholder: boolean;
  reply_to_configured: boolean;
  otp_store: 'redis' | 'sqlite' | 'memory';
  redis_required: boolean;
  otp_expiry_seconds: number;
  otp_max_attempts: number;
  otp_resend_cooldown_seconds: number;
  env_checks: EmailEnvCheck[];
}

interface EmailStatusResponse {
  status: EmailDeliveryStatus;
  recipient_email: string;
  metrics_24h: {
    otp_issued: number;
    test_sent: number;
    failed: number;
  };
}

interface EmailDeliveryEventItem {
  id: number;
  event_id: string;
  user_id: number | null;
  recipient_masked: string;
  purpose: string;
  provider: string;
  provider_message_id: string;
  status: 'queued' | 'sent' | 'delivered' | 'deferred' | 'bounced' | 'failed' | 'retried';
  http_status: number | null;
  latency_ms: number | null;
  error_detail: string;
  retry_count: number;
  can_retry: boolean;
  parent_event_id: string;
  is_diagnostic: boolean;
  created_at: string;
  updated_at: string;
}

interface EmailPerformanceBucket {
  label: string;
  bucket_start: string;
  delivered: number;
  sent: number;
  bounced: number;
  failed: number;
  deferred: number;
  total: number;
  delivery_rate_pct: number;
  bounce_rate_pct: number;
}

interface EmailPerformanceSummary {
  total: number;
  delivered: number;
  sent: number;
  bounced: number;
  failed: number;
  deferred: number;
  delivery_rate_pct: number;
  bounce_rate_pct: number;
  avg_latency_ms: number;
}

interface EmailEventsResponse {
  window: '24h' | '7d';
  summary: EmailPerformanceSummary;
  series: EmailPerformanceBucket[];
  events: EmailDeliveryEventItem[];
  webhook_signing_configured: boolean;
}

interface TestDispatchResult {
  ok: boolean;
  channel: string;
  recipient: string;
  latency_ms: number;
  notice?: string;
  detail?: string;
  status?: EmailDeliveryStatus;
}

type ProviderGuideKey = 'brevo' | 'resend' | 'sendgrid' | 'webhook';
type EventFilterKey = 'all' | 'delivered' | 'bounced' | 'failed' | 'sent' | 'queued';

const EVENT_FILTERS: Array<{ id: EventFilterKey; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'bounced', label: 'Bounced' },
  { id: 'failed', label: 'Failed' },
  { id: 'sent', label: 'Sent' },
  { id: 'queued', label: 'Queued' },
];

const PROVIDER_GUIDES: Record<
  ProviderGuideKey,
  { label: string; summary: string; snippet: string; steps: string[] }
> = {
  brevo: {
    label: 'Brevo',
    summary: 'Free tier (300 emails/day). Works with a single verified email—no custom domain needed.',
    snippet: [
      'BREVO_API_KEY=your_brevo_api_key',
      'EMAIL_FROM_ADDRESS=your-verified-sender@example.com',
      'EMAIL_FROM_NAME=AUVRENTA',
    ].join('\n'),
    steps: [
      'Verify a single sender address inside Brevo under Senders, Domains & Dedicated IPs.',
      'Generate an API key under SMTP & API → API Keys.',
      'Add these variables in your host Secrets / Environment Variables and republish.',
    ],
  },
  resend: {
    label: 'Resend',
    summary: 'Ideal for production apps sending from a verified custom domain.',
    snippet: [
      'RESEND_API_KEY=your_resend_api_key',
      'EMAIL_FROM_ADDRESS=verify@yourdomain.com',
      'EMAIL_FROM_NAME=AUVRENTA',
    ].join('\n'),
    steps: [
      'Add and verify your sending domain inside Resend.',
      'Create a sending-access API key in the Resend dashboard.',
      'Add these variables in your host Secrets / Environment Variables and republish.',
    ],
  },
  sendgrid: {
    label: 'SendGrid',
    summary: 'Supports Single Sender Verification as well as full domain authentication.',
    snippet: [
      'SENDGRID_API_KEY=your_sendgrid_api_key',
      'EMAIL_FROM_ADDRESS=verify@yourdomain.com',
      'EMAIL_FROM_NAME=AUVRENTA',
    ].join('\n'),
    steps: [
      'Complete Single Sender Verification or Domain Authentication in SendGrid.',
      'Create an API key with Mail Send permissions.',
      'Add these variables in your host Secrets / Environment Variables and republish.',
    ],
  },
  webhook: {
    label: 'HTTPS Webhook',
    summary: 'Forward transactional email JSON payloads to your own secure HTTPS mail relay.',
    snippet: [
      'EMAIL_PROVIDER=webhook',
      'EMAIL_WEBHOOK_URL=https://your-relay.example.com/send',
      'EMAIL_WEBHOOK_SIGNING_SECRET=your_hmac_secret',
      'EMAIL_FROM_ADDRESS=verify@yourdomain.com',
    ].join('\n'),
    steps: [
      'Expose an HTTPS POST endpoint accepting { from, to, subject, html, text, purpose }.',
      'Send delivery callbacks to POST /api/v1/webhooks/email signed with x-auvrenta-signature (HMAC-SHA256).',
      'Add these variables in your host Secrets / Environment Variables and republish.',
    ],
  },
};

function providerLabel(provider: EmailDeliveryStatus['provider']): string {
  switch (provider) {
    case 'resend':
      return 'Resend (Live)';
    case 'brevo':
      return 'Brevo (Live)';
    case 'sendgrid':
      return 'SendGrid (Live)';
    case 'webhook':
      return 'HTTPS Webhook (Live)';
    case 'dev_mailbox':
      return 'Local Preview Sandbox';
    default:
      return 'Not Configured';
  }
}

function purposeLabel(purpose: string): string {
  switch (purpose) {
    case 'diagnostic_test':
      return 'Diagnostic Test';
    case 'register_workspace':
      return 'Signup OTP';
    case 'login':
      return 'Sign-In OTP';
    case 'forgot_password':
      return 'Password Reset OTP';
    default:
      return purpose.replace(/_/g, ' ');
  }
}

function statusStyle(status: EmailDeliveryEventItem['status']): { label: string; className: string } {
  switch (status) {
    case 'delivered':
      return { label: 'Delivered', className: 'text-[#186F50] dark:text-[#54C99A]' };
    case 'sent':
      return { label: 'Sent', className: 'text-[#1D4ED8] dark:text-[#93C5FD]' };
    case 'queued':
      return { label: 'Queued', className: 'text-[#8F610C] dark:text-[#E6BD72]' };
    case 'deferred':
      return { label: 'Deferred', className: 'text-[#8F610C] dark:text-[#E6BD72]' };
    case 'bounced':
      return { label: 'Bounced', className: 'text-[#B45309] dark:text-[#FBBF24]' };
    case 'failed':
      return { label: 'Failed', className: 'text-[#9E2B25] dark:text-[#F07A74]' };
    case 'retried':
      return { label: 'Retried', className: 'text-[#636363] dark:text-[#A3A3A3]' };
    default:
      return { label: status, className: 'text-[#636363] dark:text-[#A3A3A3]' };
  }
}

function formatEventTime(iso: string): string {
  if (!iso) return '';
  const clean = iso.includes('T') ? iso.slice(5, 19).replace('T', ' ') : iso.slice(5, 19);
  return `${clean} UTC`;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: EmailPerformanceBucket }>;
  label?: string;
}

function EmailTelemetryTooltip({ active, payload, label }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3 py-2.5 text-[11px] shadow-sm space-y-1">
      <div className="font-semibold text-[#171717] dark:text-[#F5F5F5] font-mono-num">{label} UTC</div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#186F50] dark:text-[#54C99A]">Delivered / Sent</span>
        <span className="font-mono-num font-semibold">{point.delivered + point.sent}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#8F610C] dark:text-[#E6BD72]">Bounced</span>
        <span className="font-mono-num font-semibold">{point.bounced}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#9E2B25] dark:text-[#F07A74]">Failed</span>
        <span className="font-mono-num font-semibold">{point.failed}</span>
      </div>
      <div className="pt-1 border-t border-[#E6E6E3] dark:border-[#303030] flex items-center justify-between gap-4 text-[#636363] dark:text-[#A3A3A3]">
        <span>Delivery Rate</span>
        <span className="font-mono-num font-semibold text-[#171717] dark:text-[#F5F5F5]">
          {point.total > 0 ? `${point.delivery_rate_pct}%` : '—'}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 text-[#636363] dark:text-[#A3A3A3]">
        <span>Bounce Rate</span>
        <span className="font-mono-num font-semibold text-[#171717] dark:text-[#F5F5F5]">
          {point.total > 0 ? `${point.bounce_rate_pct}%` : '—'}
        </span>
      </div>
    </div>
  );
}

export function EmailDeliveryPanel() {
  const { pushToast } = useToast();
  const [data, setData] = useState<EmailStatusResponse | null>(null);
  const [eventsData, setEventsData] = useState<EmailEventsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [restricted, setRestricted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [testing, setTesting] = useState(false);
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [lastTest, setLastTest] = useState<TestDispatchResult | null>(null);
  const [activeGuide, setActiveGuide] = useState<ProviderGuideKey>('brevo');
  const [copiedKey, setCopiedKey] = useState<ProviderGuideKey | null>(null);
  const [timeWindow, setTimeWindow] = useState<'24h' | '7d'>('24h');
  const [statusFilter, setStatusFilter] = useState<EventFilterKey>('all');
  const [expandedEventId, setExpandedEventId] = useState<number | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    setRestricted(false);
    try {
      const res = await apiClient.get<EmailStatusResponse>('/system/email-status');
      setData(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setRestricted(true);
      } else {
        setErrorMsg(err instanceof ApiError ? err.detail : 'Unable to load email delivery status.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadEvents = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingEvents(true);
      try {
        const res = await apiClient.get<EmailEventsResponse>(
          `/system/email-events?window=${timeWindow}&status=${statusFilter}&limit=50`
        );
        setEventsData(res);
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          setRestricted(true);
        }
      } finally {
        if (!silent) setLoadingEvents(false);
      }
    },
    [timeWindow, statusFilter]
  );

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (restricted) return;
    void loadEvents();
  }, [loadEvents, restricted]);

  // Real-time WebSocket updates + gentle 15s fallback poll while panel is mounted
  useEffect(() => {
    if (restricted) return;
    const unsub = wsService.subscribe('email.delivery_updated', () => {
      void loadEvents(true);
    });
    const timer = window.setInterval(() => {
      void loadEvents(true);
    }, 15_000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [loadEvents, restricted]);

  const handleSendTest = async () => {
    setTesting(true);
    setLastTest(null);
    setErrorMsg('');
    try {
      const res = await apiClient.post<TestDispatchResult>('/system/email-test', {});
      setLastTest(res);
      if (res.status) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                status: res.status!,
                metrics_24h: { ...prev.metrics_24h, test_sent: prev.metrics_24h.test_sent + 1 },
              }
            : prev
        );
      }
      pushToast({
        title: res.channel === 'dev_mailbox' ? 'Queued in preview sandbox' : 'Test email dispatched',
        description: res.notice || `Sent to ${res.recipient} (${res.latency_ms} ms).`,
        variant: 'success',
      });
      void loadEvents(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setLastTest({
          ok: false,
          channel: data?.status.provider || 'unconfigured',
          recipient: data?.recipient_email || '',
          latency_ms: 0,
          detail: err.detail,
        });
        pushToast({ title: 'Test email failed', description: err.detail, variant: 'error' });
      } else {
        setLastTest({
          ok: false,
          channel: data?.status.provider || 'unconfigured',
          recipient: data?.recipient_email || '',
          latency_ms: 0,
          detail: 'Unable to dispatch test email right now.',
        });
      }
      void loadStatus();
      void loadEvents(true);
    } finally {
      setTesting(false);
    }
  };

  const handleRetryEvent = async (eventId: number) => {
    setRetryingId(eventId);
    try {
      const res = await apiClient.post<{ ok: boolean; notice: string }>(`/system/email-events/${eventId}/retry`, {});
      pushToast({
        title: 'Dispatch retried',
        description: res.notice,
        variant: 'success',
      });
      void loadEvents(true);
      void loadStatus();
    } catch (err) {
      pushToast({
        title: 'Retry failed',
        description: err instanceof ApiError ? err.detail : 'Unable to retry email dispatch.',
        variant: 'error',
      });
      void loadEvents(true);
    } finally {
      setRetryingId(null);
    }
  };

  const handleCopySnippet = async (key: ProviderGuideKey) => {
    try {
      await navigator.clipboard.writeText(PROVIDER_GUIDES[key].snippet);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  const status = data?.status;
  const summary = eventsData?.summary;
  const series = eventsData?.series || [];
  const events = eventsData?.events || [];
  const guide = PROVIDER_GUIDES[activeGuide];

  return (
    <div className="space-y-5" data-testid="email-delivery-panel">
      {/* Header & Test Dispatch Card */}
      <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
              <h3 className="text-base font-semibold tracking-[-0.015em]">
                Email Verification &amp; OTP Delivery
              </h3>
            </div>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-xl">
              Verify transactional email and 6-digit OTP dispatching to your signed-in administrator
              address. Provider credentials are read strictly from server environment secrets.
            </p>
          </div>

          {!restricted && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading || testing}
                onClick={() => {
                  void loadStatus();
                  void loadEvents();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                data-testid="send-test-email-btn"
                disabled={loading || testing || !data}
                onClick={() => void handleSendTest()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                <Send className={`w-3.5 h-3.5 ${testing ? 'animate-pulse' : ''}`} />
                <span>{testing ? 'Dispatching…' : 'Send Test Email'}</span>
              </button>
            </div>
          )}
        </div>

        {restricted ? (
          <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-4 py-3 text-xs text-[#636363] dark:text-[#A3A3A3] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Only authorized workspace administrators can inspect email delivery status or send test emails.</span>
          </div>
        ) : errorMsg ? (
          <div className="rounded-xl border border-[#9E2B25]/30 bg-[#9E2B25]/5 px-4 py-3 text-xs text-[#9E2B25] dark:text-[#F07A74] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : loading && !status ? (
          <div className="text-xs text-[#636363] dark:text-[#A3A3A3] py-4">Checking server email delivery status…</div>
        ) : status ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5 space-y-1">
                <div className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Active Provider</div>
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  {status.configured ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A] shrink-0" />
                  ) : status.provider === 'dev_mailbox' ? (
                    <MailCheck className="w-3.5 h-3.5 text-[#8F610C] dark:text-[#E6BD72] shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-[#9E2B25] dark:text-[#F07A74] shrink-0" />
                  )}
                  <span className="truncate">{providerLabel(status.provider)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5 space-y-1">
                <div className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Sender Address</div>
                <div className="text-sm font-semibold truncate font-mono-num" title={status.sender_address}>
                  {status.sender_address}
                </div>
              </div>

              <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5 space-y-1">
                <div className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">OTP Storage</div>
                <div className="text-sm font-semibold uppercase tracking-wide">{status.otp_store}</div>
              </div>

              <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5 space-y-1">
                <div className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Test Recipient</div>
                <div className="text-sm font-semibold truncate" title={data?.recipient_email}>
                  {data?.recipient_email}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] text-[#636363] dark:text-[#A3A3A3] pt-1">
              <span>
                OTP Expiry:{' '}
                <strong className="text-[#171717] dark:text-[#F5F5F5] font-mono-num">
                  {Math.round(status.otp_expiry_seconds / 60)} min
                </strong>
              </span>
              <span>
                Max Attempts:{' '}
                <strong className="text-[#171717] dark:text-[#F5F5F5] font-mono-num">
                  {status.otp_max_attempts}
                </strong>
              </span>
              <span>
                Resend Cooldown:{' '}
                <strong className="text-[#171717] dark:text-[#F5F5F5] font-mono-num">
                  {status.otp_resend_cooldown_seconds}s
                </strong>
              </span>
              <span>
                24h OTPs Issued:{' '}
                <strong className="text-[#171717] dark:text-[#F5F5F5] font-mono-num">
                  {data?.metrics_24h.otp_issued ?? 0}
                </strong>
              </span>
              <span>
                24h Tests Sent:{' '}
                <strong className="text-[#171717] dark:text-[#F5F5F5] font-mono-num">
                  {data?.metrics_24h.test_sent ?? 0}
                </strong>
              </span>
              <span>
                24h Failures:{' '}
                <strong className="text-[#171717] dark:text-[#F5F5F5] font-mono-num">
                  {data?.metrics_24h.failed ?? 0}
                </strong>
              </span>
            </div>

            {lastTest && (
              <div
                data-testid="test-email-result"
                className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
                  lastTest.ok
                    ? 'border-[#186F50]/30 bg-[#186F50]/5 text-[#186F50] dark:text-[#54C99A]'
                    : 'border-[#9E2B25]/30 bg-[#9E2B25]/5 text-[#9E2B25] dark:text-[#F07A74]'
                }`}
              >
                {lastTest.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {lastTest.ok ? 'Dispatcher check succeeded' : 'Dispatcher check failed'}
                    {lastTest.latency_ms > 0 ? ` · ${lastTest.latency_ms} ms` : ''}
                  </p>
                  <p className="opacity-90">{lastTest.notice || lastTest.detail}</p>
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>

      {/* Real-Time Delivery & Bounce Rate Chart (Recharts) */}
      {!restricted && (
        <div
          data-testid="email-performance-chart"
          className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
                <h4 className="text-sm font-semibold">Transactional Email Delivery &amp; Bounce Performance</h4>
              </div>
              <p className="text-[11.5px] text-[#636363] dark:text-[#A3A3A3]">
                Live delivery, bounce, and failure volume updated automatically via WebSocket and webhook callbacks.
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-0.5">
              {(['24h', '7d'] as const).map((win) => (
                <button
                  key={win}
                  type="button"
                  onClick={() => setTimeWindow(win)}
                  className={`rounded-lg px-3 py-1 text-[11px] font-semibold uppercase tracking-wide transition-colors ${
                    timeWindow === win
                      ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] shadow-xs'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {win}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
              <div className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Delivery Rate</div>
              <div className="mt-1 text-lg font-semibold font-mono-num text-[#186F50] dark:text-[#54C99A]">
                {summary && summary.total > 0 ? `${summary.delivery_rate_pct}%` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
              <div className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Bounce &amp; Failure Rate</div>
              <div className="mt-1 text-lg font-semibold font-mono-num text-[#8F610C] dark:text-[#E6BD72]">
                {summary && summary.total > 0 ? `${summary.bounce_rate_pct}%` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
              <div className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Total Dispatches</div>
              <div className="mt-1 text-lg font-semibold font-mono-num">
                {summary?.total ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
              <div className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Avg Dispatch Latency</div>
              <div className="mt-1 text-lg font-semibold font-mono-num">
                {summary && summary.avg_latency_ms > 0 ? `${summary.avg_latency_ms} ms` : '—'}
              </div>
            </div>
          </div>

          <div className="relative h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="emailDeliveredFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#186F50" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#186F50" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.18)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10.5, fill: '#737373' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10.5, fill: '#737373' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<EmailTelemetryTooltip />} />
                <Area
                  type="monotone"
                  dataKey="delivered"
                  name="Delivered"
                  stroke="#186F50"
                  strokeWidth={2}
                  fill="url(#emailDeliveredFill)"
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="failed"
                  name="Failed"
                  fill="#9E2B25"
                  barSize={10}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="bounced"
                  name="Bounced"
                  stroke="#B45309"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>

            {!loadingEvents && summary && summary.total === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white/95 dark:bg-[#191919]/95 px-4 py-2.5 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                  No email dispatch events recorded in this window yet. Click{' '}
                  <strong className="text-[#171717] dark:text-[#F5F5F5]">Send Test Email</strong> above to populate live telemetry.
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-5 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#186F50]" />
              Delivered ({summary?.delivered ?? 0})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#B45309]" />
              Bounced ({summary?.bounced ?? 0})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#9E2B25]" />
              Failed ({summary?.failed ?? 0})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1D4ED8]" />
              Sent / Queued ({summary?.sent ?? 0})
            </span>
          </div>
        </div>
      )}

      {/* Live Webhook Delivery Status Monitor */}
      {!restricted && (
        <div
          data-testid="webhook-delivery-monitor"
          className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Webhook className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
                <h4 className="text-sm font-semibold">Live Webhook Delivery Monitor</h4>
              </div>
              <p className="text-[11.5px] text-[#636363] dark:text-[#A3A3A3]">
                Inspect recent transactional email events, webhook callbacks, and retry failed diagnostic dispatches.
                {eventsData && !eventsData.webhook_signing_configured
                  ? ' Set EMAIL_WEBHOOK_SIGNING_SECRET to enable signed callback updates.'
                  : ' Signed webhook callbacks active at POST /api/v1/webhooks/email.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {EVENT_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    statusFilter === f.id
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {loadingEvents && events.length === 0 ? (
            <div className="text-xs text-[#636363] dark:text-[#A3A3A3] py-6 text-center">
              Loading live delivery events…
            </div>
          ) : events.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] px-4 py-8 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
              No matching delivery events yet for <strong className="text-[#171717] dark:text-[#F5F5F5]">{statusFilter}</strong>.
            </div>
          ) : (
            <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030] border border-[#E6E6E3] dark:border-[#303030] rounded-xl overflow-hidden">
              {events.map((ev) => {
                const st = statusStyle(ev.status);
                const isExpanded = expandedEventId === ev.id;
                const retryable = ev.can_retry && (ev.status === 'failed' || ev.status === 'bounced');
                return (
                  <div key={ev.id} className="bg-white dark:bg-[#191919]">
                    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/60 transition-colors">
                      <button
                        type="button"
                        onClick={() => setExpandedEventId(isExpanded ? null : ev.id)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[#636363] shrink-0 transition-transform ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                        <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <span className={`sm:col-span-2 text-xs font-semibold ${st.className}`}>
                            {st.label}
                          </span>
                          <span className="sm:col-span-3 text-xs font-medium truncate">
                            {purposeLabel(ev.purpose)}
                          </span>
                          <span className="sm:col-span-3 text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3] truncate">
                            {ev.recipient_masked || '—'}
                          </span>
                          <span className="sm:col-span-2 text-[11px] uppercase tracking-wide text-[#636363] dark:text-[#A3A3A3]">
                            {ev.provider}
                          </span>
                          <span className="sm:col-span-2 text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3] inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 shrink-0" />
                            {formatEventTime(ev.created_at)}
                          </span>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {ev.latency_ms !== null && (
                          <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                            {ev.latency_ms} ms
                          </span>
                        )}
                        {retryable ? (
                          <button
                            type="button"
                            data-testid={`retry-email-event-${ev.id}`}
                            disabled={retryingId === ev.id}
                            onClick={() => void handleRetryEvent(ev.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-2.5 py-1 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] disabled:opacity-50"
                          >
                            <RotateCw className={`w-3 h-3 ${retryingId === ev.id ? 'animate-spin' : ''}`} />
                            <span>{retryingId === ev.id ? 'Retrying…' : 'Retry'}</span>
                          </button>
                        ) : (ev.status === 'failed' || ev.status === 'bounced') && !ev.is_diagnostic ? (
                          <span className="text-[10.5px] text-[#636363] dark:text-[#A3A3A3]">
                            Fresh OTP required
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 py-3 bg-[#F5F5F3]/70 dark:bg-[#222222]/70 border-t border-[#E6E6E3] dark:border-[#303030] text-[11px] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <div className="text-[#636363] dark:text-[#A3A3A3]">Event ID</div>
                          <div className="font-mono-num font-medium truncate">{ev.event_id}</div>
                        </div>
                        <div>
                          <div className="text-[#636363] dark:text-[#A3A3A3]">Provider Message ID</div>
                          <div className="font-mono-num font-medium truncate">
                            {ev.provider_message_id || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#636363] dark:text-[#A3A3A3]">HTTP Status / Retries</div>
                          <div className="font-mono-num font-medium">
                            {ev.http_status ?? '—'} · {ev.retry_count} retry{ev.retry_count === 1 ? '' : 's'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#636363] dark:text-[#A3A3A3]">Parent Event</div>
                          <div className="font-mono-num font-medium truncate">{ev.parent_event_id || '—'}</div>
                        </div>
                        {ev.error_detail && (
                          <div className="sm:col-span-2 lg:col-span-4 text-[#9E2B25] dark:text-[#F07A74]">
                            <strong>Detail:</strong> {ev.error_detail}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!restricted && status && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Read-only Environment Secret Checklist */}
          <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-6 space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
                <h4 className="text-sm font-semibold">Server Environment Checklist</h4>
              </div>
              <p className="text-[11.5px] text-[#636363] dark:text-[#A3A3A3]">
                For security, API keys and sender credentials are managed exclusively in your host
                environment variables and are never entered or stored in browser forms.
              </p>
            </div>

            <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {status.env_checks.map((item) => (
                <div key={item.key} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold">{item.label}</span>
                      <code className="text-[10.5px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                        {item.key}
                      </code>
                    </div>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{item.note}</p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold ${
                      item.present
                        ? 'text-[#186F50] dark:text-[#54C99A]'
                        : 'text-[#636363] dark:text-[#A3A3A3]'
                    }`}
                  >
                    {item.present ? 'Configured' : 'Not set'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Setup Guide Tabs */}
          <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-6 space-y-4">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold">Provider Setup Guide</h4>
              <p className="text-[11.5px] text-[#636363] dark:text-[#A3A3A3]">
                Choose a provider below, add the variables to your published app secrets, and republish.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-[#E6E6E3] dark:border-[#303030] pb-2">
              {(Object.keys(PROVIDER_GUIDES) as ProviderGuideKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveGuide(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeGuide === key
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                  }`}
                >
                  {PROVIDER_GUIDES[key].label}
                </button>
              ))}
            </div>

            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">{guide.summary}</p>

            <div className="relative rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
              <button
                type="button"
                onClick={() => void handleCopySnippet(activeGuide)}
                aria-label="Copy environment variable names"
                className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-2 py-1 text-[10.5px] font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A]"
              >
                {copiedKey === activeGuide ? (
                  <>
                    <Check className="w-3 h-3 text-[#186F50] dark:text-[#54C99A]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
              <pre className="text-[11px] font-mono-num leading-relaxed pr-16 whitespace-pre-wrap text-[#171717] dark:text-[#F5F5F5]">
                {guide.snippet}
              </pre>
            </div>

            <ol className="space-y-1.5 text-xs text-[#636363] dark:text-[#A3A3A3] list-decimal list-inside">
              {guide.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
