import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { useToast } from '../context/ToastContext';
import { formatCents, formatCentsExact } from '../utils/finance';
import { getPrivacyPreferences, savePrivacyPreferences } from '../utils/analytics';
import {
  buildExecutiveHeadlineSummary,
  formatPostureLabel,
  formatSignedPct,
  readExecutiveCardOpen,
  sanitizeExecutiveBriefText,
  writeExecutiveCardOpen,
  type ExecutiveSummaryResponse,
} from '../utils/executiveSummary';
import {
  parseMonthKeyFromAnomalyId,
  type VarianceBreakdownTarget,
} from '../utils/varianceBreakdown';
import { AiObservationNotice } from './DesignPrimitives';
import { MotionCollapse } from './MotionPrimitives';
import { VarianceBreakdownModal } from './VarianceBreakdownModal';

interface ExecutiveSummaryCardProps {
  scope?: string;
  rangeDays?: number;
}

export function ExecutiveSummaryCard({
  scope = 'all',
  rangeDays = 30,
}: ExecutiveSummaryCardProps) {
  const { user, refreshUser } = useAuth();
  const { currency, convertCents } = useCurrency();
  const { pushToast } = useToast();

  const [isOpen, setIsOpen] = useState<boolean>(() => readExecutiveCardOpen(user?.id));
  const [data, setData] = useState<ExecutiveSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [enablingConsent, setEnablingConsent] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [drillTarget, setDrillTarget] = useState<VarianceBreakdownTarget | null>(null);

  useEffect(() => {
    setIsOpen(readExecutiveCardOpen(user?.id));
  }, [user?.id]);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<ExecutiveSummaryResponse>(
        `/dashboard/executive-summary?days=${rangeDays}&scope=${encodeURIComponent(scope)}`
      );
      setData(res);
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.detail : 'Unable to load executive summary.');
    } finally {
      setLoading(false);
    }
  }, [rangeDays, scope]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const refresh = () => void loadSummary();
    window.addEventListener('aurelis:ledger-updated', refresh);
    window.addEventListener('aurelis:risk-thresholds-updated', refresh);
    return () => {
      window.removeEventListener('aurelis:ledger-updated', refresh);
      window.removeEventListener('aurelis:risk-thresholds-updated', refresh);
    };
  }, [loadSummary]);

  const handleToggleOpen = () => {
    setIsOpen((prev) => {
      const next = !prev;
      writeExecutiveCardOpen(user?.id, next);
      return next;
    });
  };

  const handleGenerateBrief = async () => {
    if (generating) return;
    setGenerating(true);
    setErrorMsg('');
    try {
      const res = await apiClient.post<ExecutiveSummaryResponse>(
        '/dashboard/executive-summary',
        { days: rangeDays, scope },
        { timeoutMs: 45_000 }
      );
      setData(res);
      pushToast({
        title: 'Executive brief updated',
        description: 'Latest financial variances and drawdown risks synthesized.',
        variant: 'success',
      });
    } catch (err) {
      const detail = err instanceof ApiError ? err.detail : 'Could not synthesize AI executive brief.';
      setErrorMsg(detail);
      pushToast({ title: 'Brief unavailable', description: detail, variant: 'error' });
    } finally {
      setGenerating(false);
    }
  };

  const handleEnableAi = async () => {
    setEnablingConsent(true);
    setErrorMsg('');
    try {
      await apiClient.post('/privacy/consent', {
        method: 'assistant_opt_in',
        categories: { ai_assistant: true },
      });
      const currentPrefs = getPrivacyPreferences();
      savePrivacyPreferences(
        {
          analytics: currentPrefs.analytics,
          personalization: currentPrefs.personalization,
          ai_assistant: true,
        },
        'assistant_opt_in',
        false
      );
      await refreshUser();
      await loadSummary();
      await handleGenerateBrief();
    } catch {
      pushToast({ title: 'Could not enable AI sharing', variant: 'error' });
    } finally {
      setEnablingConsent(false);
    }
  };

  const snapshot = data?.snapshot;
  const brief = data?.ai_brief;
  const posture = data?.posture ?? 'healthy';
  const aiConsented = Boolean(data?.ai_consent_enabled);
  const geminiConfigured = Boolean(data?.gemini_configured);

  const postureClass =
    posture === 'elevated'
      ? 'text-[#B83232] dark:text-[#F07878]'
      : posture === 'watch'
        ? 'text-[#8F610C] dark:text-[#E6BD72]'
        : 'text-[#186F50] dark:text-[#54C99A]';

  const formatConvertedExact = (cents: number) =>
    formatCentsExact(convertCents(cents), currency);

  const formatConvertedCompact = (cents: number) =>
    formatCents(convertCents(cents), currency, true);

  return (
    <section
      data-testid="executive-summary-card"
      aria-label="AI Executive Summary of Financial Variances and Drawdown Risks"
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] overflow-hidden"
    >
      {/* Always-Visible Compact Header Bar */}
      <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Sparkles className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A] shrink-0" aria-hidden="true" />
            <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Executive Summary
            </span>
            <span aria-hidden="true" className="text-[#636363] dark:text-[#A3A3A3]">·</span>
            <span
              data-testid="exec-summary-posture"
              className={`font-medium ${postureClass}`}
            >
              {loading && !data ? 'Evaluating...' : formatPostureLabel(posture)}
            </span>
            <span aria-hidden="true" className="hidden sm:inline text-[#636363] dark:text-[#A3A3A3]">·</span>
            <span className="hidden sm:inline text-[#636363] dark:text-[#A3A3A3]">
              {rangeDays === 365 ? '12M' : `${rangeDays}D`} view
            </span>
          </div>
          {snapshot && (
            <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] truncate">
              {buildExecutiveHeadlineSummary(snapshot)}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isOpen && aiConsented && geminiConfigured && (
            <button
              type="button"
              disabled={generating || loading}
              data-testid="exec-summary-generate-btn"
              onClick={() => void handleGenerateBrief()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-1.5 text-[11px] font-medium whitespace-nowrap hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <RefreshCw className={`w-3 h-3 ${generating ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{generating ? 'Synthesizing...' : brief ? 'Refresh Brief' : 'Generate Brief'}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="exec-summary-toggle-btn"
            aria-expanded={isOpen}
            onClick={handleToggleOpen}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3 py-1.5 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#303030] whitespace-nowrap transition-colors"
          >
            <span>{isOpen ? 'Hide' : 'Show'}</span>
            {isOpen ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      <MotionCollapse open={isOpen}>
        <div
          data-testid="exec-summary-body"
          className="px-5 pb-5 pt-4 border-t border-[#E6E6E3] dark:border-[#303030] space-y-4"
        >
          {loading && !snapshot ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5" aria-busy="true">
              <div className="h-24 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
              <div className="h-24 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
            </div>
          ) : snapshot ? (
            <>
              {/* Dual Column: Variances vs Drawdown Risks */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Financial Variances Column */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      Financial Variances
                    </h3>
                    <Link
                      to="/analytics"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#186F50] dark:text-[#54C99A] hover:underline"
                    >
                      <span>Analytics</span>
                      <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                    </Link>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pb-3 border-b border-[#E6E6E3] dark:border-[#303030]">
                    <button
                      type="button"
                      data-testid="exec-kpi-revenue-delta-btn"
                      onClick={() =>
                        setDrillTarget({
                          kind: 'revenue_delta',
                          title: 'Period Revenue Breakdown',
                          label: `${rangeDays === 365 ? '12M' : `${rangeDays}D`} view`,
                          variancePct: snapshot.revenueDeltaPct,
                          scope,
                          days: rangeDays,
                        })
                      }
                      className="text-left rounded-lg px-2 py-1.5 -mx-2 hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors group"
                      title="Inspect revenue line items"
                    >
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-0.5">
                        <span>Revenue Δ</span>
                        <ChevronRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                      </p>
                      <p
                        className={`text-sm font-semibold font-mono-num tabular-nums mt-0.5 ${
                          snapshot.revenueDeltaPct >= 0
                            ? 'text-[#186F50] dark:text-[#54C99A]'
                            : 'text-[#B83232] dark:text-[#F07878]'
                        }`}
                      >
                        {formatSignedPct(snapshot.revenueDeltaPct)}
                      </p>
                    </button>
                    <button
                      type="button"
                      data-testid="exec-kpi-expenses-delta-btn"
                      onClick={() =>
                        setDrillTarget({
                          kind: 'expenses_delta',
                          title: 'Period Expenses Breakdown',
                          label: `${rangeDays === 365 ? '12M' : `${rangeDays}D`} view`,
                          variancePct: snapshot.expensesDeltaPct,
                          scope,
                          days: rangeDays,
                        })
                      }
                      className="text-left rounded-lg px-2 py-1.5 -mx-2 hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors group"
                      title="Inspect expense line items"
                    >
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-0.5">
                        <span>Expenses Δ</span>
                        <ChevronRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                      </p>
                      <p
                        className={`text-sm font-semibold font-mono-num tabular-nums mt-0.5 ${
                          snapshot.expensesDeltaPct > 15
                            ? 'text-[#B83232] dark:text-[#F07878]'
                            : 'text-[#171717] dark:text-[#F5F5F5]'
                        }`}
                      >
                        {formatSignedPct(snapshot.expensesDeltaPct)}
                      </p>
                    </button>
                    <button
                      type="button"
                      data-testid="exec-kpi-net-cashflow-btn"
                      onClick={() =>
                        setDrillTarget({
                          kind: 'net_cashflow',
                          title: 'Net Cash Flow Breakdown',
                          label: `${rangeDays === 365 ? '12M' : `${rangeDays}D`} view`,
                          impactCents: snapshot.netCashflowCents,
                          scope,
                          days: rangeDays,
                        })
                      }
                      className="text-left rounded-lg px-2 py-1.5 -mx-2 hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors group min-w-0"
                      title="Inspect all period cash flow line items"
                    >
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-0.5">
                        <span className="truncate">Net Cash Flow</span>
                        <ChevronRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                      </p>
                      <p
                        className={`text-sm font-semibold font-mono-num tabular-nums mt-0.5 truncate ${
                          snapshot.netCashflowCents >= 0
                            ? 'text-[#186F50] dark:text-[#54C99A]'
                            : 'text-[#B83232] dark:text-[#F07878]'
                        }`}
                      >
                        {formatConvertedCompact(snapshot.netCashflowCents)}
                      </p>
                    </button>
                  </div>

                  {snapshot.topVariances.length === 0 ? (
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                      No material cash flow variance spikes detected across trailing months.
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {snapshot.topVariances.map((v) => {
                        const isNeg = v.kind === 'inflow_drop' || v.kind === 'negative_net';
                        const monthKey = v.monthKey || parseMonthKeyFromAnomalyId(v.id) || undefined;
                        return (
                          <li key={v.id}>
                            <button
                              type="button"
                              data-testid={`exec-variance-row-${v.id}`}
                              onClick={() =>
                                setDrillTarget({
                                  kind: v.kind,
                                  title: v.title,
                                  label: v.label,
                                  monthKey,
                                  category: v.category,
                                  severity: v.severity,
                                  variancePct: v.variancePct,
                                  zScore: v.zScore,
                                  impactCents: v.impactCents,
                                  scope,
                                  days: rangeDays,
                                })
                              }
                              className="w-full flex items-center justify-between gap-3 text-xs rounded-lg px-2 py-1.5 -mx-2 hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors group text-left"
                              title="Click to inspect detailed line-item breakdown"
                            >
                              <span className="min-w-0 truncate text-[#171717] dark:text-[#F5F5F5]">
                                <span className="font-mono-num text-[11px] text-[#636363] dark:text-[#A3A3A3] mr-1.5">
                                  {v.label}
                                </span>
                                {v.title.replace(v.label, '').trim() || v.title}
                              </span>
                              <span className="inline-flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`font-mono-num tabular-nums text-[11px] font-medium ${
                                    v.severity === 'elevated' || isNeg
                                      ? 'text-[#B83232] dark:text-[#F07878]'
                                      : 'text-[#8F610C] dark:text-[#E6BD72]'
                                  }`}
                                >
                                  {formatSignedPct(v.variancePct)} · z {v.zScore}
                                </span>
                                <ChevronRight
                                  className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] group-hover:text-[#171717] dark:group-hover:text-[#F5F5F5] group-hover:translate-x-0.5 transition-all"
                                  aria-hidden="true"
                                />
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Drawdown & Liquidity Risks Column */}
                <div className="space-y-3 lg:pl-6 lg:border-l lg:border-[#E6E6E3] lg:dark:border-[#303030]">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      Drawdown &amp; Liquidity Risks
                    </h3>
                    <Link
                      to="/investments"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#186F50] dark:text-[#54C99A] hover:underline"
                    >
                      <span>Risk &amp; Stress</span>
                      <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                    </Link>
                  </div>

                  <div className="grid grid-cols-3 gap-3 pb-3 border-b border-[#E6E6E3] dark:border-[#303030]">
                    <div>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Peak Drawdown</p>
                      <p
                        className={`text-sm font-semibold font-mono-num tabular-nums mt-0.5 ${
                          snapshot.portfolioDrawdownPct >= 10
                            ? 'text-[#B83232] dark:text-[#F07878]'
                            : snapshot.portfolioDrawdownPct >= 5
                              ? 'text-[#8F610C] dark:text-[#E6BD72]'
                              : 'text-[#186F50] dark:text-[#54C99A]'
                        }`}
                      >
                        {snapshot.portfolioDrawdownPct.toFixed(1)}%
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">1D 95% VaR</p>
                      <p
                        className={`text-sm font-semibold font-mono-num tabular-nums mt-0.5 ${
                          snapshot.var95Pct >= 4
                            ? 'text-[#B83232] dark:text-[#F07878]'
                            : 'text-[#171717] dark:text-[#F5F5F5]'
                        }`}
                      >
                        {snapshot.var95Pct.toFixed(2)}%
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Cash Runway</p>
                      <p className="text-sm font-semibold font-mono-num tabular-nums mt-0.5 text-[#171717] dark:text-[#F5F5F5]">
                        {snapshot.runwayMonths === null
                          ? 'Positive'
                          : `${snapshot.runwayMonths.toFixed(1)} mo`}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#636363] dark:text-[#A3A3A3]">Portfolio Value / Reserve</span>
                      <span className="font-mono-num tabular-nums text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5]">
                        {formatConvertedExact(snapshot.portfolioValueCents)} /{' '}
                        {formatConvertedExact(snapshot.cashReserveCents)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#636363] dark:text-[#A3A3A3]">Alert Guardrails</span>
                      {snapshot.breachedAlertCount > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B83232] dark:text-[#F07878]">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          {snapshot.breachedAlertCount} breached
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]">
                          All configured thresholds healthy
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* AI Executive Narrative Strip */}
              <div className="pt-3.5 border-t border-[#E6E6E3] dark:border-[#303030]">
                {!aiConsented ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
                      <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Enable AI sharing to generate a concise Gemini narrative synthesizing variances and drawdown risks.
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={enablingConsent}
                      data-testid="exec-summary-enable-ai-btn"
                      onClick={() => void handleEnableAi()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-[11px] font-medium whitespace-nowrap hover:opacity-90 disabled:opacity-50"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{enablingConsent ? 'Enabling...' : 'Enable AI Brief'}</span>
                    </button>
                  </div>
                ) : errorMsg ? (
                  <p className="text-xs text-[#B83232] dark:text-[#F07878]">{errorMsg}</p>
                ) : brief ? (
                  <div className="space-y-2.5" data-testid="exec-summary-ai-brief">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        {sanitizeExecutiveBriefText(brief.headline, currency)}
                      </p>
                      <AiObservationNotice
                        label={`AI brief · ${brief.model}${brief.is_stale ? ' · outdated' : ''}`}
                      />
                    </div>
                    <p className="text-xs leading-relaxed text-[#636363] dark:text-[#A3A3A3]">
                      {sanitizeExecutiveBriefText(brief.executive_summary, currency)}
                    </p>
                    {brief.priority_actions.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
                        {brief.priority_actions.map((action, i) => (
                          <div
                            key={`${i}-${action.slice(0, 12)}`}
                            className="text-[11px] text-[#186F50] dark:text-[#54C99A] pt-2 border-t border-[#E6E6E3] dark:border-[#303030] leading-snug"
                          >
                            {sanitizeExecutiveBriefText(action, currency)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : generating ? (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#186F50] dark:text-[#54C99A]">
                      Synthesizing variances and portfolio drawdown risks...
                    </p>
                    <div className="h-3 w-3/4 rounded bg-[#E9E9E5] dark:bg-[#222222] animate-pulse" />
                  </div>
                ) : (
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                    {geminiConfigured
                      ? 'Select Generate Brief above for a concise AI narrative synthesizing these variances and drawdown risks.'
                      : 'Live ledger variance and drawdown metrics above are active. Configure a Gemini API key to enable narrative briefs.'}
                  </p>
                )}
              </div>
            </>
          ) : errorMsg ? (
            <p className="text-xs text-[#B83232] dark:text-[#F07878]">{errorMsg}</p>
          ) : null}
        </div>
      </MotionCollapse>
      <VarianceBreakdownModal
        target={drillTarget}
        onClose={() => setDrillTarget(null)}
      />
    </section>
  );
}
