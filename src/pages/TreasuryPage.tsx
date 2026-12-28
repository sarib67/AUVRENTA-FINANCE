import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  ArrowUpRight,
  RefreshCw,
  Send,
  Wallet,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { wsService } from '../api/websocket';
import type { AnalyticsOverview, Payment } from '../types';
import type { LayoutOutletContext } from '../layouts/DashboardLayout';
import { useCurrency } from '../context/CurrencyContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import {
  convertAccountsForDisplay,
  convertMonthlySeriesForDisplay,
  convertPaymentsForDisplay,
} from '../utils/currencyConversion';
import { formatCents, formatCentsExact, maskAccountNumber, resolveCurrencyLocale } from '../utils/finance';
import { computeTreasuryLiquidity, type RunwayHealthStatus, type TreasuryCommitmentItem } from '../utils/treasuryMetrics';
import { PageHeader } from '../components/DesignPrimitives';
import { DashboardSkeleton } from '../components/Skeletons';
import { CashflowChartPanel } from '../components/CashflowChartPanel';
import { TreasuryLiquidityForecastCard } from '../components/TreasuryLiquidityForecastCard';
import { TreasuryRunwayPanel } from '../components/TreasuryRunwayPanel';
import { PortfolioAssetAllocationPanel } from '../components/PortfolioAssetAllocationPanel';
import { PortfolioAiDrawer } from '../components/PortfolioAiDrawer';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';

const RUNWAY_STATUS_COPY: Record<RunwayHealthStatus, { label: string; className: string }> = {
  self_sustaining: {
    label: 'Cash-Flow Positive',
    className: 'text-[#186F50] dark:text-[#54C99A]',
  },
  healthy: {
    label: 'Healthy Buffer (12m+)',
    className: 'text-[#186F50] dark:text-[#54C99A]',
  },
  watch: {
    label: 'Watch (6–12m Runway)',
    className: 'text-[#8F610C] dark:text-[#E6BD72]',
  },
  critical: {
    label: 'Action Required (<6m)',
    className: 'text-[#B83232] dark:text-[#F07878]',
  },
  no_data: {
    label: 'Awaiting Ledger Activity',
    className: 'text-[#636363] dark:text-[#A3A3A3]',
  },
};

const URGENCY_COPY: Record<TreasuryCommitmentItem['urgency'], { label: string; className: string }> = {
  overdue: { label: 'Overdue', className: 'text-[#B83232] dark:text-[#F07878]' },
  due_soon: { label: 'Due within 7d', className: 'text-[#8F610C] dark:text-[#E6BD72]' },
  upcoming: { label: 'Within 30d', className: 'text-[#171717] dark:text-[#E5E5E5]' },
  scheduled: { label: 'Scheduled', className: 'text-[#636363] dark:text-[#A3A3A3]' },
};

export function TreasuryPage() {
  const { accounts, selectedScope, refreshAccounts } = useOutletContext<LayoutOutletContext>();
  const { currency, rateFromBase } = useCurrency();
  const { resolvedTheme } = useTheme();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const locale = useMemo(() => resolveCurrencyLocale(currency), [currency]);
  const isDark = resolvedTheme === 'dark';

  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);

  const loadTreasuryData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [ov, payRes] = await Promise.all([
          apiClient.get<AnalyticsOverview>(`/analytics/overview?days=365&scope=${encodeURIComponent(selectedScope)}`),
          apiClient.get<{ payments: Payment[] }>('/payments').catch(() => ({ payments: [] })),
        ]);
        setOverview(ov);
        setPayments(payRes.payments ?? []);
      } catch {
        pushToast({
          title: 'Unable to load treasury data',
          description: 'Please retry or check your connection.',
          variant: 'error',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedScope, pushToast]
  );

  useEffect(() => {
    void loadTreasuryData(false);
  }, [loadTreasuryData]);

  // Live updates via WebSocket & ledger event bus
  useEffect(() => {
    const refreshLive = () => {
      apiClient.invalidatePrefix('/analytics/');
      apiClient.invalidatePrefix('/payments');
      apiClient.invalidatePrefix('/accounts');
      void refreshAccounts();
      void loadTreasuryData(true);
    };
    const u1 = wsService.subscribe('account.balance_updated', refreshLive);
    const u2 = wsService.subscribe('transaction.created', refreshLive);
    const u3 = wsService.subscribe('transaction.updated', refreshLive);
    const u4 = wsService.subscribe('payment.created', refreshLive);
    const u5 = wsService.subscribe('payment.updated', refreshLive);
    window.addEventListener('aurelis:ledger-updated', refreshLive);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      window.removeEventListener('aurelis:ledger-updated', refreshLive);
    };
  }, [refreshAccounts, loadTreasuryData]);

  const displayAccounts = useMemo(
    () => convertAccountsForDisplay(accounts, rateFromBase),
    [accounts, rateFromBase]
  );

  const displayPayments = useMemo(
    () => convertPaymentsForDisplay(payments, rateFromBase),
    [payments, rateFromBase]
  );

  const displayMonthlySeries = useMemo(
    () => convertMonthlySeriesForDisplay(overview?.monthly_series ?? [], rateFromBase),
    [overview?.monthly_series, rateFromBase]
  );

  const liquidity = useMemo(
    () =>
      computeTreasuryLiquidity({
        accounts: displayAccounts,
        payments: displayPayments,
        monthlySeries: displayMonthlySeries,
        scope: selectedScope,
      }),
    [displayAccounts, displayPayments, displayMonthlySeries, selectedScope]
  );

  const visibleAccounts = useMemo(() => {
    const filtered =
      selectedScope === 'all'
        ? displayAccounts
        : displayAccounts.filter((a) => a.account_type === selectedScope || String(a.id) === selectedScope);
    return [...filtered]
      .filter((a) => a.status !== 'closed')
      .sort((a, b) => b.balance_cents - a.balance_cents);
  }, [displayAccounts, selectedScope]);

  const getTierThemeColor = (id: 'operating' | 'reserves' | 'investments' | 'credit') => {
    if (id === 'operating') return isDark ? '#54C99A' : '#186F50';
    if (id === 'reserves') return isDark ? '#B69B70' : '#A58A60';
    if (id === 'investments') return isDark ? '#E5E5E5' : '#171717';
    return isDark ? '#F07878' : '#B83232';
  };

  const pieTiers = useMemo(
    () =>
      liquidity.allocationTiers
        .filter((t) => t.id !== 'credit' && t.amountCents > 0)
        .map((t) => ({
          ...t,
          themeColor: getTierThemeColor(t.id),
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liquidity.allocationTiers, isDark]
  );

  const statusMeta = RUNWAY_STATUS_COPY[liquidity.runwayStatus];

  const ACCOUNT_TYPE_LABELS: Record<string, string> = {
    current: 'Current',
    savings: 'Savings',
    investment: 'Investment',
    fixed_deposit: 'Fixed Deposit',
    credit: 'Credit Line',
  };

  if (loading && !overview) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-6" data-testid="treasury-dashboard">
      <PageHeader
        kicker="Treasury & Liquidity Operations"
        title="Treasury Dashboard"
        subtitle="Live multi-account liquidity positions, monthly and quarterly cash flow analysis, and cash runway forecasting."
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                apiClient.invalidatePrefix('/analytics/');
                apiClient.invalidatePrefix('/payments');
                apiClient.invalidatePrefix('/accounts');
                void refreshAccounts();
                void loadTreasuryData(true);
              }}
              aria-label="Refresh treasury metrics"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/accounts')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] hover:border-[#A58A60] transition-colors whitespace-nowrap"
            >
              <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Accounts</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/payments')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Transfer Funds</span>
            </button>
          </>
        }
      />

      {/* Primary Liquidity Metrics Strip — unified 18px radius and aligned KPI proportions */}
      <MotionSection>
        <section
          aria-label="Live liquidity metrics"
          data-testid="treasury-liquidity-strip"
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Focal Liquidity Metric */}
            <MotionCard
              index={0}
              hoverLift
              className="lg:col-span-4 rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1.5 flex flex-col justify-center"
            >
              <p className="text-xs font-medium text-[#8E744B] dark:text-[#B69B70]">
                Total Liquid Cash
              </p>
              <p
                data-testid="treasury-total-liquid"
                className="text-3xl sm:text-[34px] font-semibold tracking-[-0.025em] leading-[1.1] font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]"
              >
                {formatCentsExact(liquidity.totalLiquidCashCents, currency)}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
                <span>{liquidity.activeAccountsCount} active accounts</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num tabular-nums">
                  {formatCents(liquidity.netLiquidityAfterCommitmentsCents, currency, true)} after 30D due
                </span>
              </div>
            </MotionCard>

            {/* 4 Supporting Live Liquidity Indicators */}
            <div className="lg:col-span-8 grid grid-cols-2 md:grid-cols-4 gap-3.5">
              <MotionCard
                index={1}
                hoverLift
                className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1 flex flex-col justify-center"
              >
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Operating Cash</p>
                <p className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]">
                  {formatCents(liquidity.availableOperatingCashCents, currency, true)}
                </p>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Immediate working capital</p>
              </MotionCard>

              <MotionCard
                index={2}
                hoverLift
                className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1 flex flex-col justify-center"
              >
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Reserve Buffer</p>
                <p className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]">
                  {formatCents(liquidity.reserveBufferCents, currency, true)}
                </p>
                <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                  {liquidity.reserveCoverageMonths !== null
                    ? `${liquidity.reserveCoverageMonths}m gross expense cover`
                    : 'Savings & fixed deposits'}
                </p>
              </MotionCard>

              <MotionCard
                index={3}
                hoverLift
                className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1 flex flex-col justify-center"
              >
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">30D Commitments</p>
                <p className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]">
                  {formatCents(liquidity.upcomingCommitments30dCents, currency, true)}
                </p>
                <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                  {liquidity.quickLiquidityRatio !== null
                    ? `${liquidity.quickLiquidityRatio}× cash coverage`
                    : 'No payouts due in 30d'}
                </p>
              </MotionCard>

              <MotionCard
                index={4}
                hoverLift
                className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1 flex flex-col justify-center"
              >
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Cash Runway</p>
                <p
                  data-testid="treasury-runway-headline"
                  className={`text-base sm:text-lg 2xl:text-xl font-semibold font-mono-num tabular-nums tracking-tight leading-snug ${statusMeta.className}`}
                >
                  {liquidity.netRunwayMonths !== null
                    ? `${liquidity.netRunwayMonths} mo`
                    : liquidity.runwayStatus === 'self_sustaining'
                      ? 'Self-Sustaining'
                      : liquidity.runwayStatus === 'no_data'
                        ? '—'
                        : '12m+'}
                </p>
                <p className={`text-[11px] font-medium ${statusMeta.className}`}>
                  {liquidity.monthlyNetBurnCents > 0
                    ? `${formatCents(liquidity.monthlyNetBurnCents, currency, true)}/mo burn`
                    : statusMeta.label}
                </p>
              </MotionCard>
            </div>
          </div>
        </section>
      </MotionSection>

      {/* Interactive Monthly & Quarterly Cash Flow Graph */}
      <MotionSection>
        <CashflowChartPanel
          currency={currency}
          scope={selectedScope}
          defaultRangeDays={365}
          defaultGranularity="monthly"
          isDark={isDark}
          onNavigateAnalytics={() => navigate('/analytics')}
          onNavigateTransactions={() => navigate('/transactions')}
        />
      </MotionSection>

      {/* Multi-Scenario Liquidity Forecasting Comparison */}
      <MotionSection>
        <TreasuryLiquidityForecastCard
          monthlySeries={displayMonthlySeries}
          startingLiquidCashCents={liquidity.totalLiquidCashCents}
          currency={currency}
          locale={locale}
          isDark={isDark}
        />
      </MotionSection>

      {/* Runway Forecast & Liquidity Allocation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 min-w-0">
          <TreasuryRunwayPanel
            monthlySeries={displayMonthlySeries}
            startingLiquidCashCents={liquidity.totalLiquidCashCents}
            currency={currency}
            locale={locale}
            isDark={isDark}
          />
        </div>

        <section
          aria-label="Liquidity allocation by tier"
          className="lg:col-span-4 h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-5"
        >
          <div>
            <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
              Liquidity Allocation
            </h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5 leading-relaxed">
              Distribution across operating, reserve, and portfolio tiers
            </p>
          </div>

          {pieTiers.length === 0 ? (
            <div className="flex-1 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6 py-8">
              <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">No active balances yet</p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
                Add an operating or savings account to inspect liquidity mix.
              </p>
            </div>
          ) : (
            <>
              <div className="h-[195px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieTiers}
                      dataKey="amountCents"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={82}
                      paddingAngle={2}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {pieTiers.map((tier) => (
                        <Cell key={tier.id} fill={tier.themeColor} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const item = payload[0].payload;
                        return (
                          <div className="rounded-xl bg-[#171717] border border-[#303030] px-3.5 py-2.5 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.42)]">
                            <p className="font-semibold text-white">{item.label}</p>
                            <p className="font-mono-num tabular-nums mt-0.5 text-[#D4D4D4]">
                              {formatCentsExact(item.amountCents, currency)} · {item.sharePct}%
                            </p>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
                {liquidity.allocationTiers.map((tier) => {
                  const swatch = getTierThemeColor(tier.id);
                  return (
                    <div key={tier.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex items-center gap-2.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: swatch }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                            {tier.label}
                          </p>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                            {tier.accountCount} {tier.accountCount === 1 ? 'account' : 'accounts'}
                            {tier.id !== 'credit' ? ` · ${tier.sharePct}%` : ' · Liability'}
                          </p>
                        </div>
                      </div>
                      <p
                        className={`text-xs font-semibold font-mono-num tabular-nums shrink-0 ${
                          tier.id === 'credit' && tier.amountCents > 0
                            ? 'text-[#B83232] dark:text-[#F07878]'
                            : 'text-[#171717] dark:text-[#F5F5F5]'
                        }`}
                      >
                        {tier.id === 'credit' && tier.amountCents > 0 ? '-' : ''}
                        {formatCents(tier.amountCents, currency, true)}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="pt-3.5 mt-auto border-t border-[#E6E6E3] dark:border-[#303030] flex items-center justify-between text-xs">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Total Gross Assets</span>
                <span className="font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                  {formatCentsExact(liquidity.totalGrossAssetsCents, currency)}
                </span>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Real-Time Portfolio Asset Allocation Breakdown with Interactive Category Filters */}
      <MotionSection>
        <PortfolioAssetAllocationPanel
          currency={currency}
          manageLinkHref="/investments"
          onOpenAiAssistant={() => setAiDrawerOpen(true)}
        />
      </MotionSection>

      {/* Account Positions Matrix & Upcoming Commitments — equal-height aligned grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section
          aria-label="Account liquidity positions"
          className="lg:col-span-7 h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
                Account Liquidity Positions
              </h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5 leading-relaxed">
                Live balances across your workspace accounts
              </p>
            </div>
            <Link
              to="/accounts"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4 whitespace-nowrap"
            >
              <span>Manage</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
            </Link>
          </div>

          {visibleAccounts.length === 0 ? (
            <div className="flex-1 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] px-6 py-10 flex flex-col items-center justify-center text-center space-y-2.5">
              <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                No active accounts connected
              </p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-sm">
                Create an operating, savings, or investment account to start tracking live liquidity.
              </p>
              <button
                type="button"
                onClick={() => navigate('/accounts')}
                className="mt-1 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                Add Account
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[11px] font-semibold text-[#636363] dark:text-[#A3A3A3]">
                    <th className="py-2.5 pr-4 font-semibold">Account</th>
                    <th className="py-2.5 px-3 font-semibold">Type</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 pl-3 font-semibold text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A] text-xs">
                  {visibleAccounts.map((acct) => (
                    <tr
                      key={acct.id}
                      onClick={() => navigate(`/accounts/${acct.id}`)}
                      className="cursor-pointer hover:bg-[#F5F5F3]/70 dark:hover:bg-[#222222]/60 transition-colors"
                    >
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-[#171717] dark:text-[#F5F5F5]">{acct.name}</p>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          {acct.institution || 'Workspace Ledger'} · {maskAccountNumber(acct.account_number)}
                          {acct.currency && acct.currency !== currency ? ` · Base ${acct.currency}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                        {ACCOUNT_TYPE_LABELS[acct.account_type] ?? acct.account_type}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-medium capitalize ${
                            acct.status === 'active'
                              ? 'text-[#186F50] dark:text-[#54C99A]'
                              : 'text-[#8F610C] dark:text-[#E6BD72]'
                          }`}
                        >
                          {acct.status}
                        </span>
                      </td>
                      <td
                        className={`py-3 pl-3 text-right font-semibold font-mono-num tabular-nums whitespace-nowrap ${
                          acct.balance_cents < 0 ? 'text-[#B83232] dark:text-[#F07878]' : 'text-[#171717] dark:text-[#F5F5F5]'
                        }`}
                      >
                        {formatCentsExact(acct.balance_cents, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section
          aria-label="Upcoming payment commitments"
          className="lg:col-span-5 h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
                Upcoming Commitments
              </h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5 font-mono-num tabular-nums leading-relaxed">
                90D total: {formatCentsExact(liquidity.upcomingCommitments90dCents, currency)}
              </p>
            </div>
            <Link
              to="/payments"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4 whitespace-nowrap"
            >
              <span>Payments</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
            </Link>
          </div>

          {liquidity.upcomingCommitments.length === 0 ? (
            <div className="flex-1 rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] px-6 py-10 flex flex-col items-center justify-center text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                No pending outgoing commitments
              </p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Scheduled payouts and recurring disbursements will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
              {liquidity.upcomingCommitments.slice(0, 6).map((item) => {
                const urg = URGENCY_COPY[item.urgency];
                return (
                  <div key={item.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                        {item.recipientName}
                      </p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                        {item.scheduledDate || 'Unscheduled'} · {item.frequency} ·{' '}
                        <span className={`font-medium ${urg.className}`}>{urg.label}</span>
                      </p>
                    </div>
                    <p className="text-xs font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5] shrink-0">
                      -{formatCentsExact(item.amountCents, currency)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Subtle cross-link footer to deep analytics */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
        <span>
          Treasury calculations reflect live workspace accounts, active ledger transactions, and queued payouts.
        </span>
        <Link
          to="/analytics"
          className="inline-flex items-center gap-1 font-semibold text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4 whitespace-nowrap"
        >
          Open Full Analytics &amp; Anomaly Briefings
          <ArrowUpRight className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
        </Link>
      </div>
      <PortfolioAiDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
      />
    </div>
  );
}
