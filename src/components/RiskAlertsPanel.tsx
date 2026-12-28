import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Mail,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useCurrency } from '../context/CurrencyContext';
import { formatCentsExact } from '../utils/finance';
import {
  evaluateRiskThresholds,
  type LiveRiskMetrics,
  type RiskAlertEventLog,
  type RiskAlertSettings,
  type TriggeredRiskAlert,
} from '../utils/riskAlerts';
import { MotionCard } from './MotionPrimitives';
import { AppSelect } from './AppSelect';

interface RiskAlertsPanelProps {
  defaultTab?: 'portfolio' | 'liquidity';
  onReserveFloorSynced?: (floorMajor: number) => void;
}

interface RiskAlertsPayload {
  settings: RiskAlertSettings;
  metrics: LiveRiskMetrics;
  triggered_alerts: TriggeredRiskAlert[];
  recent_events: RiskAlertEventLog[];
}

interface EmailPreviewItem {
  id: string;
  to: string;
  subject: string;
  textPreview?: string;
  createdAt: string;
}

const COOLDOWN_OPTIONS = [
  { value: '15', label: '15 min' },
  { value: '60', label: '1 hour' },
  { value: '360', label: '6 hours' },
  { value: '1440', label: '24 hours' },
];

export function RiskAlertsPanel({
  defaultTab = 'portfolio',
  onReserveFloorSynced,
}: RiskAlertsPanelProps) {
  const [activeTab, setActiveTab] = useState<'portfolio' | 'liquidity'>(defaultTab);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const [metrics, setMetrics] = useState<LiveRiskMetrics | null>(null);
  const [recentEvents, setRecentEvents] = useState<RiskAlertEventLog[]>([]);
  const [emailPreviews, setEmailPreviews] = useState<EmailPreviewItem[]>([]);

  // Form fields (currency values in major units for easy editing)
  const [inAppEnabled, setInAppEnabled] = useState(true);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [cooldownMinutes, setCooldownMinutes] = useState('60');
  const [maxDrawdownPct, setMaxDrawdownPct] = useState('10');
  const [var95LimitPct, setVar95LimitPct] = useState('4');
  const [portfolioFloor, setPortfolioFloor] = useState('0');
  const [cashReserveFloor, setCashReserveFloor] = useState('0');
  const [minRunwayMonths, setMinRunwayMonths] = useState('6');
  const [monthlyBurnLimit, setMonthlyBurnLimit] = useState('0');

  const { pushToast } = useToast();
  const { currency } = useCurrency();

  const applySettingsToForm = useCallback((s: RiskAlertSettings) => {
    setInAppEnabled(s.in_app_enabled === 1);
    setEmailEnabled(s.email_enabled === 1);
    setRecipientEmail(s.recipient_email || '');
    setCooldownMinutes(String(s.cooldown_minutes || 60));
    setMaxDrawdownPct(String(s.max_drawdown_pct ?? 10));
    setVar95LimitPct(String(s.var_95_limit_pct ?? 4));
    setPortfolioFloor(String(Math.round((s.portfolio_floor_cents || 0) / 100)));
    setCashReserveFloor(String(Math.round((s.cash_reserve_floor_cents || 0) / 100)));
    setMinRunwayMonths(String(s.min_runway_months ?? 6));
    setMonthlyBurnLimit(String(Math.round((s.monthly_net_burn_limit_cents || 0) / 100)));
  }, []);

  const loadRules = useCallback(async () => {
    try {
      const res = await apiClient.get<RiskAlertsPayload>('/alerts/thresholds');
      applySettingsToForm(res.settings);
      setMetrics(res.metrics);
      setRecentEvents(res.recent_events || []);
    } catch {
      pushToast({ title: 'Unable to load alert thresholds', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [applySettingsToForm, pushToast]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiClient.get<{
        events: RiskAlertEventLog[];
        email_previews: EmailPreviewItem[];
      }>('/alerts/thresholds/history');
      setRecentEvents(res.events || []);
      setEmailPreviews(res.email_previews || []);
    } catch {
      // ignore non-blocking history error
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const draftSettings = useMemo<RiskAlertSettings>(
    () => ({
      in_app_enabled: inAppEnabled ? 1 : 0,
      email_enabled: emailEnabled ? 1 : 0,
      recipient_email: recipientEmail.trim(),
      cooldown_minutes: Math.max(5, Number(cooldownMinutes) || 60),
      max_drawdown_pct: Math.max(0, Number(maxDrawdownPct) || 0),
      var_95_limit_pct: Math.max(0, Number(var95LimitPct) || 0),
      portfolio_floor_cents: Math.max(0, Math.round((Number(portfolioFloor) || 0) * 100)),
      cash_reserve_floor_cents: Math.max(0, Math.round((Number(cashReserveFloor) || 0) * 100)),
      min_runway_months: Math.max(0, Number(minRunwayMonths) || 0),
      monthly_net_burn_limit_cents: Math.max(0, Math.round((Number(monthlyBurnLimit) || 0) * 100)),
      last_evaluated_at: '',
      last_triggered_at: '',
      last_triggered_fingerprint: '',
    }),
    [
      inAppEnabled,
      emailEnabled,
      recipientEmail,
      cooldownMinutes,
      maxDrawdownPct,
      var95LimitPct,
      portfolioFloor,
      cashReserveFloor,
      minRunwayMonths,
      monthlyBurnLimit,
    ]
  );

  const liveTriggered = useMemo(
    () => (metrics ? evaluateRiskThresholds(draftSettings, metrics) : []),
    [draftSettings, metrics]
  );

  const breachedRuleKeys = useMemo(
    () => new Set(liveTriggered.map((a) => a.ruleKey)),
    [liveTriggered]
  );

  const portfolioBreaches = liveTriggered.filter((a) => a.domain === 'portfolio').length;
  const liquidityBreaches = liveTriggered.filter((a) => a.domain === 'liquidity').length;

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        in_app_enabled: inAppEnabled,
        email_enabled: emailEnabled,
        recipient_email: recipientEmail.trim(),
        cooldown_minutes: Math.min(1440, Math.max(5, Math.round(Number(cooldownMinutes) || 60))),
        max_drawdown_pct: Math.min(95, Math.max(0, Number(maxDrawdownPct) || 0)),
        var_95_limit_pct: Math.min(95, Math.max(0, Number(var95LimitPct) || 0)),
        portfolio_floor_cents: Math.max(0, Math.round((Number(portfolioFloor) || 0) * 100)),
        cash_reserve_floor_cents: Math.max(0, Math.round((Number(cashReserveFloor) || 0) * 100)),
        min_runway_months: Math.min(120, Math.max(0, Number(minRunwayMonths) || 0)),
        monthly_net_burn_limit_cents: Math.max(0, Math.round((Number(monthlyBurnLimit) || 0) * 100)),
      };
      const res = await apiClient.put<RiskAlertsPayload>('/alerts/thresholds', payload);
      applySettingsToForm(res.settings);
      setMetrics(res.metrics);
      const syncedFloorMajor = Math.round((res.settings.cash_reserve_floor_cents || 0) / 100);
      onReserveFloorSynced?.(syncedFloorMajor);
      window.dispatchEvent(
        new CustomEvent('aurelis:risk-thresholds-updated', {
          detail: { cashReserveFloorMajor: syncedFloorMajor },
        })
      );
      pushToast({
        title: 'Alert thresholds saved',
        description:
          res.triggered_alerts.length > 0
            ? `${res.triggered_alerts.length} rule(s) currently breached.`
            : 'Monitoring portfolio drawdowns and liquidity risks.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Could not save alert thresholds',
        description: err instanceof ApiError ? err.detail : 'Check email and numeric values.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleEvaluate = async (forceTest = false) => {
    if (forceTest) setTesting(true);
    else setEvaluating(true);
    try {
      const res = await apiClient.post<{
        dispatched: boolean;
        channels?: string[];
        email_channel: string;
        email_notice: string;
        triggered_alerts: TriggeredRiskAlert[];
        recent_events?: RiskAlertEventLog[];
        metrics: LiveRiskMetrics;
      }>('/alerts/thresholds/evaluate', {
        force_test: forceTest,
        bypass_cooldown: true,
      });
      setMetrics(res.metrics);
      if (res.recent_events) setRecentEvents(res.recent_events);
      if (showHistory) void loadHistory();
      // Refresh notification bell
      window.dispatchEvent(new CustomEvent('aurelis:ledger-updated'));
      pushToast({
        title: res.dispatched
          ? forceTest
            ? 'Test alert dispatched'
            : `${res.triggered_alerts.length} risk alert(s) sent`
          : 'No thresholds breached',
        description: res.email_notice,
        variant: res.dispatched ? 'success' : 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Alert check failed',
        description: err instanceof ApiError ? err.detail : 'Unable to evaluate risk thresholds.',
        variant: 'error',
      });
    } finally {
      setEvaluating(false);
      setTesting(false);
    }
  };

  const handleToggleHistory = () => {
    const next = !showHistory;
    setShowHistory(next);
    if (next) void loadHistory();
  };

  const formatMetricCurrency = (cents: number) =>
    formatCentsExact(cents, metrics?.currency || currency);

  const renderStatusLabel = (
    ruleKey: TriggeredRiskAlert['ruleKey'],
    thresholdVal: number
  ) => {
    if (thresholdVal <= 0) {
      return <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Disabled</span>;
    }
    if (breachedRuleKeys.has(ruleKey)) {
      const match = liveTriggered.find((a) => a.ruleKey === ruleKey);
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B83232] dark:text-[#F07878]">
          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
          {match?.severity === 'critical' ? 'Critical' : 'Breached'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        Healthy
      </span>
    );
  };

  return (
    <MotionCard
      index={4}
      data-testid="risk-alerts-panel"
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" aria-hidden="true" />
          </span>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-[-0.015em]">
                Portfolio Drawdown &amp; Liquidity Alerts
              </h2>
              <span
                data-testid="risk-alerts-status-summary"
                className={`text-[11px] font-semibold ${
                  liveTriggered.length > 0
                    ? 'text-[#B83232] dark:text-[#F07878]'
                    : 'text-[#186F50] dark:text-[#54C99A]'
                }`}
              >
                {loading
                  ? 'Loading...'
                  : liveTriggered.length > 0
                    ? `${liveTriggered.length} threshold${liveTriggered.length === 1 ? '' : 's'} breached`
                    : 'All thresholds healthy'}
              </span>
            </div>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              Customize email and in-app notification bell guardrails for equity drawdowns, VaR spikes, cash reserve floors, and burn limits.
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Alert threshold category"
          className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
        >
          <button
            type="button"
            data-testid="risk-alerts-tab-portfolio"
            aria-pressed={activeTab === 'portfolio'}
            onClick={() => setActiveTab('portfolio')}
            className={`px-3 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
              activeTab === 'portfolio'
                ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
            }`}
          >
            Portfolio Drawdowns{portfolioBreaches > 0 ? ` (${portfolioBreaches})` : ''}
          </button>
          <button
            type="button"
            data-testid="risk-alerts-tab-liquidity"
            aria-pressed={activeTab === 'liquidity'}
            onClick={() => setActiveTab('liquidity')}
            className={`px-3 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
              activeTab === 'liquidity'
                ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
            }`}
          >
            Liquidity Risks{liquidityBreaches > 0 ? ` (${liquidityBreaches})` : ''}
          </button>
        </div>
      </div>

      {/* Delivery Channels Bar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-xl bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4 items-end">
        <div className="md:col-span-5 flex flex-wrap items-center gap-4 pb-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="risk-alerts-inapp-toggle"
              checked={inAppEnabled}
              onChange={(e) => setInAppEnabled(e.target.checked)}
              className="rounded border-[#C8C8C4] dark:border-[#404040] accent-[#186F50]"
            />
            <Bell className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" aria-hidden="true" />
            <span>In-App Bell Alerts</span>
          </label>

          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="risk-alerts-email-toggle"
              checked={emailEnabled}
              onChange={(e) => setEmailEnabled(e.target.checked)}
              className="rounded border-[#C8C8C4] dark:border-[#404040] accent-[#186F50]"
            />
            <Mail className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" aria-hidden="true" />
            <span>Email Alerts</span>
          </label>
        </div>

        <label className="md:col-span-5 block space-y-1">
          <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
            Recipient Email Address
          </span>
          <input
            type="email"
            data-testid="risk-alerts-email-input"
            disabled={!emailEnabled}
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            placeholder="treasury@company.com"
            className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs disabled:opacity-50"
          />
        </label>

        <label className="md:col-span-2 block space-y-1">
          <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
            Cooldown
          </span>
          <AppSelect
            aria-label="Alert cooldown window"
            value={cooldownMinutes}
            onChange={(e) => setCooldownMinutes(e.target.value)}
            className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs"
          >
            {COOLDOWN_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </AppSelect>
        </label>
      </div>

      {/* Threshold Rule Cards */}
      {activeTab === 'portfolio' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <MotionCard
            index={0}
            hoverLift
            className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Max Drawdown %</span>
              {renderStatusLabel('max_drawdown_pct', Number(maxDrawdownPct) || 0)}
            </div>
            <p className="text-xl font-semibold font-mono-num tabular-nums">
              {metrics ? `${metrics.portfolio_drawdown_pct.toFixed(1)}%` : '—'}
              <span className="ml-1.5 text-[11px] font-normal text-[#636363] dark:text-[#A3A3A3]">current</span>
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Alert at or above (%, 0 = off)</span>
              <input
                type="number"
                min={0}
                max={95}
                step={0.5}
                data-testid="risk-threshold-drawdown-input"
                value={maxDrawdownPct}
                onChange={(e) => setMaxDrawdownPct(e.target.value)}
                className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num tabular-nums"
              />
            </label>
          </MotionCard>

          <MotionCard
            index={1}
            hoverLift
            className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">1D 95% VaR Limit</span>
              {renderStatusLabel('var_95_limit_pct', Number(var95LimitPct) || 0)}
            </div>
            <p className="text-xl font-semibold font-mono-num tabular-nums">
              {metrics ? `${metrics.var_95_1d_pct.toFixed(2)}%` : '—'}
              <span className="ml-1.5 text-[11px] font-normal text-[#636363] dark:text-[#A3A3A3]">current</span>
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Alert at or above (%, 0 = off)</span>
              <input
                type="number"
                min={0}
                max={95}
                step={0.25}
                data-testid="risk-threshold-var-input"
                value={var95LimitPct}
                onChange={(e) => setVar95LimitPct(e.target.value)}
                className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num tabular-nums"
              />
            </label>
          </MotionCard>

          <MotionCard
            index={2}
            hoverLift
            className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Portfolio Value Floor</span>
              {renderStatusLabel('portfolio_floor_cents', Number(portfolioFloor) || 0)}
            </div>
            <p className="text-xl font-semibold font-mono-num tabular-nums truncate">
              {metrics ? formatMetricCurrency(metrics.portfolio_value_cents) : '—'}
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Alert below ({metrics?.currency || currency}, 0 = off)
              </span>
              <input
                type="number"
                min={0}
                step={1000}
                data-testid="risk-threshold-portfolio-floor-input"
                value={portfolioFloor}
                onChange={(e) => setPortfolioFloor(e.target.value)}
                className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num tabular-nums"
              />
            </label>
          </MotionCard>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <MotionCard
            index={0}
            hoverLift
            className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Cash Reserve Floor</span>
              {renderStatusLabel('cash_reserve_floor_cents', Number(cashReserveFloor) || 0)}
            </div>
            <p className="text-xl font-semibold font-mono-num tabular-nums truncate">
              {metrics ? formatMetricCurrency(metrics.cash_reserve_cents) : '—'}
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Alert below ({metrics?.currency || currency}, synced w/ chart)
              </span>
              <input
                type="number"
                min={0}
                step={5000}
                data-testid="risk-threshold-cash-floor-input"
                value={cashReserveFloor}
                onChange={(e) => setCashReserveFloor(e.target.value)}
                className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num tabular-nums"
              />
            </label>
          </MotionCard>

          <MotionCard
            index={1}
            hoverLift
            className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Min Cash Runway</span>
              {renderStatusLabel('min_runway_months', Number(minRunwayMonths) || 0)}
            </div>
            <p className="text-xl font-semibold font-mono-num tabular-nums">
              {metrics
                ? metrics.runway_months === null
                  ? 'Positive Flow'
                  : `${metrics.runway_months.toFixed(1)} mo`
                : '—'}
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Alert below (months, 0 = off)</span>
              <input
                type="number"
                min={0}
                max={120}
                step={0.5}
                data-testid="risk-threshold-runway-input"
                value={minRunwayMonths}
                onChange={(e) => setMinRunwayMonths(e.target.value)}
                className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num tabular-nums"
              />
            </label>
          </MotionCard>

          <MotionCard
            index={2}
            hoverLift
            className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Monthly Net Burn Cap</span>
              {renderStatusLabel('monthly_net_burn_limit_cents', Number(monthlyBurnLimit) || 0)}
            </div>
            <p className="text-xl font-semibold font-mono-num tabular-nums truncate">
              {metrics ? `${formatMetricCurrency(metrics.avg_monthly_net_burn_cents)}/mo` : '—'}
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Alert above ({metrics?.currency || currency}/mo, 0 = off)
              </span>
              <input
                type="number"
                min={0}
                step={1000}
                data-testid="risk-threshold-burn-input"
                value={monthlyBurnLimit}
                onChange={(e) => setMonthlyBurnLimit(e.target.value)}
                className="w-full rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num tabular-nums"
              />
            </label>
          </MotionCard>
        </div>
      )}

      {/* Active Breaches Callout */}
      {liveTriggered.length > 0 && (
        <div
          data-testid="risk-alerts-breach-banner"
          className="rounded-xl border border-[#B83232]/35 dark:border-[#F07878]/35 bg-[#B83232]/8 dark:bg-[#F07878]/10 p-3.5 space-y-1.5 text-xs"
        >
          <div className="flex items-center gap-2 font-semibold text-[#B83232] dark:text-[#F07878]">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {liveTriggered.length} Active Risk {liveTriggered.length === 1 ? 'Threshold' : 'Thresholds'} Breached
            </span>
          </div>
          <ul className="space-y-1 pl-6 list-disc text-[#171717] dark:text-[#F5F5F5]">
            {liveTriggered.map((alert) => (
              <li key={alert.ruleKey}>
                <span className="font-medium">{alert.title}</span> — {alert.metricValueLabel} ({alert.thresholdLabel})
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Action Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E6E6E3] dark:border-[#303030]">
        <button
          type="button"
          data-testid="risk-alerts-history-toggle"
          aria-expanded={showHistory}
          onClick={handleToggleHistory}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]"
        >
          <History className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Alert History &amp; Email Previews ({recentEvents.length})</span>
          {showHistory ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={testing || saving}
            data-testid="risk-alerts-test-btn"
            onClick={() => void handleEvaluate(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{testing ? 'Sending...' : 'Send Test Alert'}</span>
          </button>
          <button
            type="button"
            disabled={evaluating || saving}
            data-testid="risk-alerts-evaluate-btn"
            onClick={() => void handleEvaluate(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#8E744B] dark:border-[#D5BE97] text-[#8E744B] dark:text-[#D5BE97] px-3 py-2 text-xs font-medium hover:bg-[#8E744B]/8 dark:hover:bg-[#D5BE97]/10 disabled:opacity-50"
          >
            <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{evaluating ? 'Checking...' : 'Check & Dispatch'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            data-testid="risk-alerts-save-btn"
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50"
          >
            <span>{saving ? 'Saving...' : 'Save Thresholds'}</span>
          </button>
        </div>
      </div>

      {/* Dispatch History & Preview Outbox */}
      {showHistory && (
        <div
          data-testid="risk-alerts-history-drawer"
          className="rounded-xl bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-4 text-xs"
        >
          <div className="space-y-2">
            <h3 className="font-semibold text-[#171717] dark:text-[#F5F5F5]">Recent Dispatch Events</h3>
            {recentEvents.length === 0 ? (
              <p className="text-[#636363] dark:text-[#A3A3A3]">
                No risk or liquidity alerts dispatched yet. Click &ldquo;Send Test Alert&rdquo; or &ldquo;Check &amp; Dispatch&rdquo; to verify delivery.
              </p>
            ) : (
              <ul className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                {recentEvents.slice(0, 6).map((evt) => (
                  <li key={evt.id} className="py-2 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-[#171717] dark:text-[#F5F5F5]">{evt.title}</p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] break-words">{evt.message}</p>
                    </div>
                    <div className="text-right font-mono-num text-[10.5px] text-[#636363] dark:text-[#A3A3A3] shrink-0">
                      <p>{evt.channels} · {evt.email_status}</p>
                      <p>{new Date(evt.created_at + (evt.created_at.endsWith('Z') ? '' : 'Z')).toLocaleString()}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {emailPreviews.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-[#E6E6E3] dark:border-[#303030]">
              <h3 className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                Preview Outbox Emails (Local Sandbox)
              </h3>
              <div className="space-y-2">
                {emailPreviews.slice(0, 3).map((mail) => (
                  <div
                    key={mail.id}
                    className="rounded-lg bg-white dark:bg-[#171717] border border-[#E6E6E3] dark:border-[#303030] p-3 space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{mail.subject}</span>
                      <span className="font-mono-num text-[10.5px] text-[#636363] dark:text-[#A3A3A3]">
                        To: {mail.to}
                      </span>
                    </div>
                    {mail.textPreview && (
                      <pre className="whitespace-pre-wrap break-words text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono leading-relaxed max-h-36 overflow-y-auto">
                        {mail.textPreview}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </MotionCard>
  );
}
