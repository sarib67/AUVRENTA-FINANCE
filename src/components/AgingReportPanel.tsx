import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Clock } from 'lucide-react';
import { apiClient } from '../api/client';
import { useTheme } from '../context/ThemeContext';
import type { AgingBucketKey, AgingEntryItem, AgingReportResult } from '../utils/agingAndVendors';
import { formatCents, formatCentsExact } from '../utils/finance';
import { MotionCard } from './MotionPrimitives';

const formatCentsCompact = (cents: number, currency: string, _locale?: string) =>
  formatCents(cents, currency, true);

interface AgingReportPanelProps {
  currency: string;
  locale: string;
}

const SOURCE_LABELS: Record<AgingEntryItem['source'], string> = {
  invoice: 'AR Invoice',
  gmail_bill: 'Gmail Bill',
  scheduled_payment: 'Scheduled AP',
  pending_tx: 'Pending Expense',
};

export function AgingReportPanel({ currency, locale }: AgingReportPanelProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [report, setReport] = useState<AgingReportResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [sideView, setSideView] = useState<'both' | 'ar' | 'ap'>('both');
  const [selectedBucket, setSelectedBucket] = useState<AgingBucketKey | 'all'>('all');

  const loadReport = useCallback(async () => {
    try {
      const data = await apiClient.get<AgingReportResult>('/analytics/aging-report');
      setReport(data);
    } catch {
      // Leave previous state intact if transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport();
    const onRefresh = () => void loadReport();
    window.addEventListener('aurelis:ledger-updated', onRefresh);
    window.addEventListener('aurelis:gmail-synced', onRefresh);
    return () => {
      window.removeEventListener('aurelis:ledger-updated', onRefresh);
      window.removeEventListener('aurelis:gmail-synced', onRefresh);
    };
  }, [loadReport]);

  const chartData = useMemo(() => {
    return (report?.buckets ?? []).map((b) => ({
      key: b.key,
      label: b.shortLabel,
      fullLabel: b.label,
      ar: Math.round(b.ar_cents / 100),
      ap: Math.round(b.ap_cents / 100),
      ar_cents: b.ar_cents,
      ap_cents: b.ap_cents,
      ar_count: b.ar_count,
      ap_count: b.ap_count,
    }));
  }, [report]);

  const visibleItems = useMemo(() => {
    if (!report) return [];
    const merged: AgingEntryItem[] =
      sideView === 'ar'
        ? report.ar_items
        : sideView === 'ap'
          ? report.ap_items
          : [...report.ar_items, ...report.ap_items];
    const filtered = selectedBucket === 'all' ? merged : merged.filter((it) => it.bucket === selectedBucket);
    return [...filtered].sort((a, b) => b.days_past_due - a.days_past_due || b.amount_cents - a.amount_cents);
  }, [report, sideView, selectedBucket]);

  const hasAnyItems = (report?.ar_items.length ?? 0) + (report?.ap_items.length ?? 0) > 0;
  const gapCents = report?.net_working_capital_gap_cents ?? 0;

  return (
    <MotionCard
      index={3}
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5 scroll-mt-24"
    >
      <div id="aging-report" data-testid="aging-report-panel" className="space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4 text-[#171717] dark:text-[#F5F5F5]" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">AR &amp; AP Aging Report</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Open client receivables and vendor payables grouped by payment terms and days past due
                {report?.as_of_date ? ` · As of ${report.as_of_date}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Filter aging report side"
              className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
            >
              {(
                [
                  { id: 'both', label: 'Both' },
                  { id: 'ar', label: 'AR' },
                  { id: 'ap', label: 'AP' },
                ] as const
              ).map((opt) => {
                const active = sideView === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`aging-side-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => setSideView(opt.id)}
                    className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <Link
              to="/payments?tab=invoices"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
            >
              <span>Manage Invoices</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* KPI Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Total Receivables (AR)</p>
            <p className="text-xl font-semibold font-mono-num tabular-nums mt-1 text-[#186F50] dark:text-[#54C99A]">
              {formatCentsCompact(report?.total_ar_cents ?? 0, currency, locale)}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5 font-mono-num">
              {(report?.ar_items.length ?? 0)} open {(report?.ar_items.length ?? 0) === 1 ? 'invoice' : 'invoices'}
            </p>
          </div>

          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Total Payables (AP)</p>
            <p className="text-xl font-semibold font-mono-num tabular-nums mt-1 text-[#B83232] dark:text-[#F07878]">
              {formatCentsCompact(report?.total_ap_cents ?? 0, currency, locale)}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5 font-mono-num">
              {(report?.ap_items.length ?? 0)} open {(report?.ap_items.length ?? 0) === 1 ? 'bill' : 'bills'}
            </p>
          </div>

          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Past Due Exposure</p>
            <p
              className={`text-xl font-semibold font-mono-num tabular-nums mt-1 ${
                (report?.overdue_ar_cents ?? 0) + (report?.overdue_ap_cents ?? 0) > 0
                  ? 'text-[#B83232] dark:text-[#F07878]'
                  : ''
              }`}
            >
              {formatCentsCompact((report?.overdue_ar_cents ?? 0) + (report?.overdue_ap_cents ?? 0), currency, locale)}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5 font-mono-num">
              AR {formatCentsCompact(report?.overdue_ar_cents ?? 0, currency, locale)} · AP{' '}
              {formatCentsCompact(report?.overdue_ap_cents ?? 0, currency, locale)}
            </p>
          </div>

          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Net Gap (AR − AP)</p>
            <p
              className={`text-xl font-semibold font-mono-num tabular-nums mt-1 ${
                gapCents >= 0 ? 'text-[#186F50] dark:text-[#54C99A]' : 'text-[#B83232] dark:text-[#F07878]'
              }`}
            >
              {gapCents >= 0 ? '+' : ''}
              {formatCentsCompact(gapCents, currency, locale)}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">Working capital timing</p>
          </div>
        </div>

        {loading ? (
          <div className="h-56 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
        ) : !hasAnyItems ? (
          <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] py-10 px-6 text-center space-y-2">
            <p className="text-sm font-semibold">No open receivables or payables to age</p>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md mx-auto">
              Create outbound client invoices, schedule vendor payouts, or sync unpaid bills from Gmail to populate aging buckets and term-level drill-downs.
            </p>
            <div className="pt-2">
              <Link
                to="/payments?tab=invoices"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90"
              >
                <span>Create Invoice</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Recharts Aging Bucket Bar Chart */}
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  onClick={(state) => {
                    const idx = typeof state?.activeTooltipIndex === 'number' ? state.activeTooltipIndex : -1;
                    if (idx >= 0 && chartData[idx]) {
                      const clickedKey = chartData[idx].key;
                      setSelectedBucket((prev) => (prev === clickedKey ? 'all' : clickedKey));
                    }
                  }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={64}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                    tickFormatter={(v) => formatCentsCompact(Math.round(Number(v) * 100), currency, locale)}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #303030',
                      backgroundColor: '#171717',
                      color: '#F5F5F5',
                      fontSize: '11px',
                    }}
                    itemStyle={{ color: '#F5F5F5' }}
                    labelStyle={{ color: '#A3A3A3', fontWeight: 600, marginBottom: 4 }}
                    formatter={(value: unknown, name: unknown) => [
                      formatCentsExact(Math.round(Number(value) * 100), currency),
                      String(name),
                    ]}
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.fullLabel || 'Aging Bucket'
                    }
                  />
                  {(sideView === 'both' || sideView === 'ar') && (
                    <Bar
                      dataKey="ar"
                      name="Receivables (AR)"
                      fill={isDark ? '#54C99A' : '#186F50'}
                      radius={[5, 5, 0, 0]}
                      className="cursor-pointer"
                    />
                  )}
                  {(sideView === 'both' || sideView === 'ap') && (
                    <Bar
                      dataKey="ap"
                      name="Payables (AP)"
                      fill={isDark ? '#F07878' : '#B83232'}
                      radius={[5, 5, 0, 0]}
                      className="cursor-pointer"
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Interactive Bucket Selector */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E6E6E3] dark:border-[#303030] pt-4">
              <button
                type="button"
                data-testid="aging-bucket-all"
                onClick={() => setSelectedBucket('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedBucket === 'all'
                    ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                    : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                }`}
              >
                All Buckets ({(sideView === 'ar' ? report?.ar_items.length : sideView === 'ap' ? report?.ap_items.length : (report?.ar_items.length ?? 0) + (report?.ap_items.length ?? 0)) ?? 0})
              </button>
              {(report?.buckets ?? []).map((b) => {
                const count =
                  sideView === 'ar' ? b.ar_count : sideView === 'ap' ? b.ap_count : b.ar_count + b.ap_count;
                const active = selectedBucket === b.key;
                return (
                  <button
                    key={b.key}
                    type="button"
                    data-testid={`aging-bucket-${b.key}`}
                    onClick={() => setSelectedBucket(b.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium font-mono-num whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                    }`}
                  >
                    {b.shortLabel} ({count})
                  </button>
                );
              })}
            </div>

            {/* Drill-down Breakdown Table */}
            <div className="overflow-x-auto rounded-xl border border-[#E6E6E3] dark:border-[#303030]">
              <table className="w-full text-left text-xs" data-testid="aging-drilldown-table">
                <thead>
                  <tr className="border-b border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/70 dark:bg-[#222222]/60 text-[#636363] dark:text-[#A3A3A3]">
                    <th className="py-2.5 px-4 font-medium">Type</th>
                    <th className="py-2.5 px-4 font-medium">Counterparty</th>
                    <th className="py-2.5 px-4 font-medium">Reference</th>
                    <th className="py-2.5 px-4 font-medium">Terms</th>
                    <th className="py-2.5 px-4 font-medium">Due Date</th>
                    <th className="py-2.5 px-4 font-medium text-right">Days Late</th>
                    <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                  {visibleItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                        No items in the selected aging bucket.
                      </td>
                    </tr>
                  ) : (
                    visibleItems.slice(0, 25).map((item) => (
                      <tr key={item.id} className="hover:bg-[#F5F5F3]/50 dark:hover:bg-[#222222]/40">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-semibold uppercase text-[11px] ${
                              item.side === 'ar'
                                ? 'text-[#186F50] dark:text-[#54C99A]'
                                : 'text-[#B83232] dark:text-[#F07878]'
                            }`}
                          >
                            {item.side}
                          </span>
                          <span className="block text-[10px] text-[#636363] dark:text-[#A3A3A3]">
                            {SOURCE_LABELS[item.source]}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-medium text-[#171717] dark:text-[#F5F5F5] max-w-[200px] truncate">
                          {item.counterparty}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num text-[#636363] dark:text-[#A3A3A3] max-w-[170px] truncate">
                          {item.reference}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap text-[#636363] dark:text-[#A3A3A3]">
                          {item.terms}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num whitespace-nowrap text-[#636363] dark:text-[#A3A3A3]">
                          {item.due_date}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num tabular-nums whitespace-nowrap">
                          {item.days_past_due > 0 ? (
                            <span className="text-[#B83232] dark:text-[#F07878] font-semibold">
                              {item.days_past_due}d
                            </span>
                          ) : (
                            <span className="text-[#186F50] dark:text-[#54C99A]">Current</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num tabular-nums font-semibold whitespace-nowrap">
                          {formatCentsExact(item.amount_cents, currency)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </MotionCard>
  );
}
