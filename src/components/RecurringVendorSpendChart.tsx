import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Repeat } from 'lucide-react';
import { apiClient } from '../api/client';
import { useTheme } from '../context/ThemeContext';
import type { RecurringVendorBreakdownResult } from '../utils/agingAndVendors';
import { formatCents, formatCentsExact } from '../utils/finance';
import { MotionCard } from './MotionPrimitives';

const formatCentsCompact = (cents: number, currency: string, _locale?: string) =>
  formatCents(cents, currency, true);

interface RecurringVendorSpendChartProps {
  currency: string;
  locale: string;
}

export function RecurringVendorSpendChart({ currency, locale }: RecurringVendorSpendChartProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [data, setData] = useState<RecurringVendorBreakdownResult | null>(null);
  const [loading, setLoading] = useState(true);

  const loadBreakdown = useCallback(async () => {
    try {
      const res = await apiClient.get<RecurringVendorBreakdownResult>('/analytics/recurring-vendors');
      setData(res);
    } catch {
      // Preserve last loaded state on transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBreakdown();
    const onRefresh = () => void loadBreakdown();
    window.addEventListener('aurelis:ledger-updated', onRefresh);
    window.addEventListener('aurelis:gmail-synced', onRefresh);
    return () => {
      window.removeEventListener('aurelis:ledger-updated', onRefresh);
      window.removeEventListener('aurelis:gmail-synced', onRefresh);
    };
  }, [loadBreakdown]);

  const chartData = useMemo(() => {
    return (data?.vendors ?? []).slice(0, 8).map((v) => ({
      vendor: v.vendor.length > 20 ? `${v.vendor.slice(0, 19)}…` : v.vendor,
      fullVendor: v.vendor,
      spend: Math.round(v.total_spend_cents / 100),
      total_spend_cents: v.total_spend_cents,
      annualized_spend_cents: v.annualized_spend_cents,
      cadence: v.cadence,
      share_pct: v.share_pct,
      has_autopost_rule: v.has_autopost_rule,
      category: v.category,
    }));
  }, [data]);

  const hasVendors = (data?.vendors.length ?? 0) > 0;
  const chartHeight = Math.max(210, chartData.length * 36);

  return (
    <MotionCard
      index={4}
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5"
    >
      <div data-testid="recurring-vendor-spend-panel" className="space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
              <Repeat className="w-4 h-4 text-[#171717] dark:text-[#F5F5F5]" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Recurring Vendor Expenditure</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Cadence detection, annualized run-rate, and Gmail auto-post rule coverage across repeat vendors
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#186F50] dark:bg-[#54C99A]" />
              Auto-Post Rule
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#525252] dark:bg-[#737373]" />
              Manual Review
            </span>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Recurring Spend</p>
            <p className="text-xl font-semibold font-mono-num tabular-nums mt-1">
              {formatCentsCompact(data?.recurring_spend_cents ?? 0, currency, locale)}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
              of {formatCentsCompact(data?.total_outflow_cents ?? 0, currency, locale)} outflows
            </p>
          </div>

          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Annualized Run-Rate</p>
            <p className="text-xl font-semibold font-mono-num tabular-nums mt-1">
              {formatCentsCompact(data?.annualized_run_rate_cents ?? 0, currency, locale)}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">Projected 12M commitment</p>
          </div>

          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Recurring Vendors</p>
            <p className="text-xl font-semibold font-mono-num tabular-nums mt-1">
              {data?.recurring_vendor_count ?? 0}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">Repeat or subscription</p>
          </div>

          <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-5">
            <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Auto-Post Coverage</p>
            <p className="text-xl font-semibold font-mono-num tabular-nums mt-1 text-[#186F50] dark:text-[#54C99A]">
              {data?.rule_coverage_pct ?? 0}%
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5 font-mono-num">
              {data?.autopost_covered_count ?? 0} of {data?.recurring_vendor_count ?? 0} vendors
            </p>
          </div>
        </div>

        {loading ? (
          <div className="h-56 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
        ) : !hasVendors ? (
          <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] py-10 px-6 text-center space-y-2">
            <p className="text-sm font-semibold">No vendor expenditures recorded yet</p>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md mx-auto">
              Log recurring expenses or sync SaaS/infrastructure invoices from Gmail to visualize top recurring vendor commitments and annualized run-rate.
            </p>
            <div className="pt-2">
              <Link
                to="/transactions"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90"
              >
                <span>Open Ledger</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Horizontal Bar Chart */}
            <div className="lg:col-span-7 w-full" style={{ height: chartHeight }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)'}
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                    tickFormatter={(v) => formatCentsCompact(Math.round(Number(v) * 100), currency, locale)}
                  />
                  <YAxis
                    type="category"
                    dataKey="vendor"
                    axisLine={false}
                    tickLine={false}
                    width={164}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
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
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.fullVendor || 'Vendor'
                    }
                    formatter={(_val: unknown, _name: unknown, props: { payload?: { total_spend_cents: number; annualized_spend_cents: number; cadence: string; share_pct: number } }) => {
                      const p = props?.payload;
                      if (!p) return ['', ''];
                      return [
                        `${formatCentsExact(p.total_spend_cents, currency)} (${p.share_pct}% · ${p.cadence})`,
                        'Recorded Spend',
                      ];
                    }}
                  />
                  <Bar dataKey="spend" name="Vendor Spend" radius={[0, 6, 6, 0]} barSize={20}>
                    {chartData.map((entry, idx) => (
                      <Cell
                        key={`${entry.fullVendor}-${idx}`}
                        fill={
                          entry.has_autopost_rule
                            ? isDark
                              ? '#54C99A'
                              : '#186F50'
                            : isDark
                              ? '#737373'
                              : '#525252'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Structured Vendor Drill-down List */}
            <div className="lg:col-span-5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] divide-y divide-[#E6E6E3] dark:divide-[#303030] overflow-hidden">
              {(data?.vendors ?? []).slice(0, 8).map((v) => (
                <div
                  key={v.vendor}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[#F5F5F3]/50 dark:hover:bg-[#222222]/40"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#171717] dark:text-[#F5F5F5] truncate">{v.vendor}</div>
                    <div className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-1.5 flex-wrap">
                      <span>{v.category}</span>
                      <span>·</span>
                      <span>{v.cadence}</span>
                      <span>·</span>
                      <span className="font-mono-num">{v.tx_count}x</span>
                      {v.has_autopost_rule ? (
                        <span className="text-[#186F50] dark:text-[#54C99A] font-medium">Auto-Post</span>
                      ) : (
                        <Link to="/" className="underline hover:text-[#171717] dark:hover:text-white">
                          Add Rule
                        </Link>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono-num tabular-nums font-semibold">
                      {formatCentsCompact(v.total_spend_cents, currency, locale)}
                    </div>
                    <div className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                      {v.share_pct}% · {formatCentsCompact(v.annualized_spend_cents, currency, locale)}/yr
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </MotionCard>
  );
}
