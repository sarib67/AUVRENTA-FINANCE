import React, { useCallback, useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Download } from 'lucide-react';
import { apiClient } from '../../api/client';
import type { PaymentAnalyticsResponse } from '../../types';
import { formatCentsExact } from '../../utils/finance';
import { escapeCsvCell } from './paymentStatusUi';
import { AppSelect } from '../AppSelect';
import { useTheme } from '../../context/ThemeContext';

export function PaymentAnalyticsPanel({ defaultCurrency, refreshToken }: { defaultCurrency: string; refreshToken: number }) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [data, setData] = useState<PaymentAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (typeFilter !== 'all') qs.set('payment_type', typeFilter);
      const res = await apiClient.get<PaymentAnalyticsResponse>(`/payments/analytics?${qs.toString()}`);
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const exportCsv = () => {
    if (!data) return;
    const rows: string[] = [
      ['Month', 'Volume', 'Count'].map(escapeCsvCell).join(','),
      ...data.monthly_trend.map((m) =>
        [m.month, (m.volume_cents / 100).toFixed(2), m.count].map(escapeCsvCell).join(',')
      ),
      '',
      ['Top Beneficiary', 'Total Volume', 'Transactions'].map(escapeCsvCell).join(','),
      ...data.top_beneficiaries.map((b) =>
        [b.name, (b.total_cents / 100).toFixed(2), b.count].map(escapeCsvCell).join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auvrenta-payment-analytics-${statusFilter}-${typeFilter}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const s = data?.summary;
  const trendData = (data?.monthly_trend || []).map((m) => ({
    month: m.month,
    Volume: Number((m.volume_cents / 100).toFixed(2)),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter analytics by status"
            className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3 py-1.5 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="scheduled">Scheduled</option>
            <option value="awaiting_approval">Awaiting Approval</option>
            <option value="partially_refunded">Partially Refunded</option>
            <option value="refunded">Refunded</option>
            <option value="failed">Failed</option>
          </AppSelect>
          <AppSelect
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter analytics by payment type"
            className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3 py-1.5 text-xs"
          >
            <option value="all">All Types</option>
            <option value="send">Send</option>
            <option value="receive">Receive</option>
            <option value="internal_transfer">Internal Transfer</option>
            <option value="scheduled">Scheduled</option>
            <option value="recurring">Recurring</option>
          </AppSelect>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          disabled={!data}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Total Volume</p>
          <p className="text-lg font-semibold font-mono-num tabular-nums mt-1">{formatCentsExact(s?.total_volume_cents || 0, defaultCurrency)}</p>
        </div>
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Success Rate</p>
          <p className="text-lg font-semibold font-mono-num tabular-nums mt-1 text-[#186F50] dark:text-[#54C99A]">{s?.success_rate_pct ?? 0}%</p>
        </div>
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Failure Rate</p>
          <p className="text-lg font-semibold font-mono-num tabular-nums mt-1 text-[#B83232] dark:text-[#F07878]">{s?.failure_rate_pct ?? 0}%</p>
        </div>
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Refund Rate</p>
          <p className="text-lg font-semibold font-mono-num tabular-nums mt-1">{s?.refund_rate_pct ?? 0}%</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3">
          <h2 className="text-base font-semibold tracking-[-0.015em]">Monthly Payment Trend</h2>
          <div className="h-[240px] w-full">
            {loading ? (
              <div className="h-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
            ) : trendData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-[#636363] dark:text-[#A3A3A3]">No trend data for selected filters.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#303030' : '#E6E6E3'} vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }} axisLine={false} tickLine={false} width={56} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#191919' : '#FFFFFF',
                      borderRadius: 12,
                      border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                      color: isDark ? '#F5F5F5' : '#171717',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="Volume" fill={isDark ? '#54C99A' : '#186F50'} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3">
          <h2 className="text-base font-semibold tracking-[-0.015em]">Top Beneficiaries</h2>
          {!data || data.top_beneficiaries.length === 0 ? (
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">No matching recipients.</p>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {data.top_beneficiaries.map((b) => (
                <li key={b.name} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{b.name}</span>
                  <span className="font-mono-num tabular-nums shrink-0 text-[#636363] dark:text-[#A3A3A3]">
                    {formatCentsExact(b.total_cents, defaultCurrency)} ({b.count})
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h3 className="text-sm font-semibold pt-3 border-t border-[#E6E6E3] dark:border-[#303030]">Method Share</h3>
          {!data || data.method_breakdown.length === 0 ? (
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">No method breakdown yet.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {data.method_breakdown.map((m) => (
                <li key={m.method} className="flex items-center justify-between gap-2">
                  <span className="truncate">{m.method}</span>
                  <span className="font-mono-num tabular-nums shrink-0">{formatCentsExact(m.total_cents, defaultCurrency)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
