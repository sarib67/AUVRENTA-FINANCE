import React, { useCallback, useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { ArrowUpRight, ArrowDownLeft, Clock, AlertCircle, RotateCcw, TrendingUp, Activity, ShieldAlert } from 'lucide-react';
import { apiClient } from '../../api/client';
import type { PaymentOverviewResponse } from '../../types';
import { formatCentsExact } from '../../utils/finance';
import { AnimatedNumber } from '../AnimatedNumber';
import { formatShortDateTime, getPaymentStatusMeta } from './paymentStatusUi';
import { MotionCard } from '../MotionPrimitives';
import { useTheme } from '../../context/ThemeContext';

interface PaymentsOverviewPanelProps {
  defaultCurrency: string;
  refreshToken: number;
  onInspectPayment: (id: number) => void;
  onNavigateTab: (tab: string) => void;
}

export function PaymentsOverviewPanel({
  defaultCurrency,
  refreshToken,
  onInspectPayment,
  onNavigateTab,
}: PaymentsOverviewPanelProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [range, setRange] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [data, setData] = useState<PaymentOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<PaymentOverviewResponse>(`/payments/overview?range=${range}`);
      setData(res);
    } catch {
      // handled softly by empty state
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const kpis = data?.kpis;
  const chartData = (data?.volume_series || []).map((pt) => ({
    label: pt.label,
    Sent: Number((pt.sent_cents / 100).toFixed(2)),
    Received: Number((pt.received_cents / 100).toFixed(2)),
  }));

  const cards = [
    { label: 'Total Sent', cents: kpis?.total_sent_cents || 0, icon: ArrowUpRight, tone: 'text-[#171717] dark:text-[#F5F5F5]', delta: kpis?.sent_delta_pct },
    { label: 'Total Received', cents: kpis?.total_received_cents || 0, icon: ArrowDownLeft, tone: 'text-[#186F50] dark:text-[#54C99A]' },
    { label: 'Monthly Volume', cents: kpis?.monthly_volume_cents || 0, icon: TrendingUp, tone: 'text-[#171717] dark:text-[#F5F5F5]', delta: kpis?.monthly_volume_delta_pct },
    { label: 'Avg Payment', cents: kpis?.avg_transaction_cents || 0, icon: Activity, tone: 'text-[#171717] dark:text-[#F5F5F5]' },
    { label: 'Refunds Issued', cents: kpis?.total_refunds_cents || 0, icon: RotateCcw, tone: 'text-[#B83232] dark:text-[#F07878]' },
    { label: 'Completed Count', count: kpis?.successful_count || 0, icon: ArrowUpRight, tone: 'text-[#186F50] dark:text-[#54C99A]' },
    { label: 'Pending / Scheduled', count: kpis?.pending_count || 0, icon: Clock, tone: 'text-[#8F610C] dark:text-[#E6BD72]' },
    { label: 'Failed Count', count: kpis?.failed_count || 0, icon: AlertCircle, tone: 'text-[#B83232] dark:text-[#F07878]' },
  ];

  return (
    <div className="space-y-5">
      {data && data.pending_approvals_count > 0 && (
        <button
          type="button"
          onClick={() => onNavigateTab('approvals')}
          className="w-full rounded-xl border border-[#8F610C]/40 dark:border-[#E6BD72]/40 bg-[#8F610C]/10 dark:bg-[#E6BD72]/10 px-4 py-3 flex items-center justify-between text-xs text-left hover:bg-[#8F610C]/15 dark:hover:bg-[#E6BD72]/15 transition-colors"
        >
          <span className="flex items-center gap-2 font-medium text-[#8F610C] dark:text-[#E6BD72]">
            <ShieldAlert className="w-4 h-4" />
            {data.pending_approvals_count} high-value payment{data.pending_approvals_count > 1 ? 's' : ''} awaiting approval
          </span>
          <span className="underline font-medium text-[#8F610C] dark:text-[#E6BD72]">Review queue →</span>
        </button>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c, idx) => {
          const Icon = c.icon;
          return (
            <MotionCard
              key={c.label}
              index={idx}
              hoverLift
              className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
                <span>{c.label}</span>
                <Icon className="w-3.5 h-3.5" />
              </div>
              <p className={`text-lg sm:text-xl font-semibold tabular-nums font-mono-num ${c.tone}`}>
                {'cents' in c && typeof c.cents === 'number' ? (
                  <AnimatedNumber
                    value={c.cents}
                    formatter={(val) => formatCentsExact(Math.round(val), defaultCurrency)}
                    delayMs={idx * 40}
                  />
                ) : (
                  <AnimatedNumber
                    value={c.count || 0}
                    formatter={(val) => String(Math.round(val))}
                    delayMs={idx * 40}
                  />
                )}
              </p>
              {typeof c.delta === 'number' && (
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                  {c.delta >= 0 ? '+' : ''}{c.delta}% vs prior window
                </p>
              )}
            </MotionCard>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Sent vs Received Volume</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Demo ledger cashflow ({defaultCurrency})</p>
            </div>
            <div className="inline-flex rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1 gap-1">
              {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`rounded-[8px] px-3 py-1 text-xs font-medium capitalize transition-colors ${
                    range === r
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[240px] w-full">
            {loading && !data ? (
              <div className="h-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
            ) : chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-[#636363] dark:text-[#A3A3A3]">
                No volume data in this window yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#303030' : '#E6E6E3'} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }} axisLine={false} tickLine={false} width={56} />
                  <Tooltip
                    formatter={(val: unknown) => `${defaultCurrency} ${Number(val).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
                    contentStyle={{
                      backgroundColor: isDark ? '#191919' : '#FFFFFF',
                      borderRadius: 12,
                      border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                      color: isDark ? '#F5F5F5' : '#171717',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="Sent" fill={isDark ? '#F5F5F5' : '#171717'} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Received" fill={isDark ? '#54C99A' : '#186F50'} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <h2 className="text-base font-semibold tracking-[-0.015em]">Activity Timeline</h2>
          {!data || data.activity_timeline.length === 0 ? (
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">No recent audit activity yet.</p>
          ) : (
            <ul className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {data.activity_timeline.slice(0, 6).map((ev) => (
                <li key={ev.id} className="py-2.5 first:pt-0 last:pb-0 text-xs">
                  <p className="font-medium truncate text-[#171717] dark:text-[#F5F5F5]">{ev.summary}</p>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num mt-0.5">
                    {ev.action} · {formatShortDateTime(ev.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold tracking-[-0.015em]">Recent Payments</h2>
            <button type="button" onClick={() => onNavigateTab('transactions')} className="text-xs font-medium text-[#186F50] dark:text-[#54C99A] hover:underline">
              View all →
            </button>
          </div>
          {!data || data.recent_payments.length === 0 ? (
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">No payments recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {data.recent_payments.slice(0, 5).map((p) => {
                const meta = getPaymentStatusMeta(p.status);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onInspectPayment(p.id)}
                    className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F3]/70 dark:hover:bg-[#222222] rounded-xl px-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{p.recipient_name}</p>
                      <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                        {p.payment_reference || `PAY-${p.id}`} · {p.scheduled_date}
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <p className="text-sm font-semibold font-mono-num tabular-nums">
                        {formatCentsExact(p.amount_cents, p.currency || defaultCurrency)}
                      </p>
                      <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${meta.className}`}>
                        {meta.symbol} {meta.label}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold tracking-[-0.015em]">Upcoming Scheduled</h2>
            <button type="button" onClick={() => onNavigateTab('scheduled')} className="text-xs font-medium text-[#186F50] dark:text-[#54C99A] hover:underline">
              Manage →
            </button>
          </div>
          {!data || data.upcoming_payments.length === 0 ? (
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">No upcoming scheduled payments.</p>
          ) : (
            <div className="space-y-2">
              {data.upcoming_payments.slice(0, 5).map((p) => (
                <div key={p.id} className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{p.recipient_name}</p>
                    <p className="text-[#636363] dark:text-[#A3A3A3] font-mono-num">{p.scheduled_date} · {p.frequency}</p>
                  </div>
                  <span className="font-semibold font-mono-num tabular-nums shrink-0">
                    {formatCentsExact(p.amount_cents, p.currency || defaultCurrency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
