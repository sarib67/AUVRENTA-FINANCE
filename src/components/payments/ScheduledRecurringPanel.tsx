import React, { useState } from 'react';
import { CalendarClock, Play, Pause, RotateCw, Ban, Info } from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import type { Payment } from '../../types';
import { formatCentsExact } from '../../utils/finance';
import { getPaymentStatusMeta } from './paymentStatusUi';
import { useToast } from '../../context/ToastContext';

interface ScheduledRecurringPanelProps {
  mode: 'scheduled' | 'recurring';
  payments: Payment[];
  defaultCurrency: string;
  onMutated: () => Promise<void>;
  onInspect: (id: number) => void;
}

export function ScheduledRecurringPanel({
  mode,
  payments,
  defaultCurrency,
  onMutated,
  onInspect,
}: ScheduledRecurringPanelProps) {
  const { pushToast } = useToast();
  const [busyId, setBusyId] = useState<number | null>(null);

  const filtered = payments.filter((p) =>
    mode === 'recurring'
      ? p.payment_type === 'recurring'
      : p.payment_type === 'scheduled' || p.status === 'scheduled' || p.status === 'paused'
  );

  const runAction = async (id: number, action: 'execute' | 'pause' | 'resume' | 'cancel') => {
    setBusyId(id);
    try {
      await apiClient.post(`/payments/${id}/${action}`, action === 'cancel' ? { reason: 'Cancelled from schedule manager' } : undefined);
      pushToast({ title: `Payment ${action === 'execute' ? 'executed (demo)' : `${action}d`}` });
      await onMutated();
    } catch (err) {
      pushToast({
        title: `Could not ${action} payment`,
        description: err instanceof ApiError ? err.detail : 'Try again shortly.',
        variant: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-4 py-3 flex items-start gap-2.5 text-xs">
        <Info className="w-4 h-4 text-[#8E744B] dark:text-[#D5BE97] shrink-0 mt-0.5" />
        <p className="text-[#636363] dark:text-[#A3A3A3]">
          <strong className="text-[#171717] dark:text-[#F5F5F5]">Manual demo execution:</strong> Automated background cron/scheduler workers are not enabled in demo mode.
          Use <strong className="text-[#171717] dark:text-[#F5F5F5]">Execute Demo</strong> to advance a cycle and verify ledger entries and recurring next-date calculation.
        </p>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-dashed border-[#E6E6E3] dark:border-[#303030] p-10 text-center space-y-2">
          <CalendarClock className="w-6 h-6 mx-auto text-[#636363] dark:text-[#A3A3A3]" />
          <p className="text-sm font-medium">No {mode} payments yet</p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Create one from the Send Money tab by selecting Scheduled / Recurring mode.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((p) => {
            const meta = getPaymentStatusMeta(p.status);
            const ccy = p.currency || defaultCurrency;
            const busy = busyId === p.id;
            return (
              <div
                key={p.id}
                className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button type="button" onClick={() => onInspect(p.id)} className="text-left min-w-0 hover:underline">
                    <p className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                      {p.payment_reference || `PAY-${p.id}`}
                    </p>
                    <p className="text-sm font-semibold truncate">{p.recipient_name}</p>
                  </button>
                  <span className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-[11px] font-medium shrink-0 ${meta.className}`}>
                    <span aria-hidden="true">{meta.symbol}</span>
                    {meta.label}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <p className="text-[#636363] dark:text-[#A3A3A3]">Amount</p>
                    <p className="font-semibold font-mono-num tabular-nums">{formatCentsExact(p.amount_cents, ccy)}</p>
                  </div>
                  <div>
                    <p className="text-[#636363] dark:text-[#A3A3A3]">Frequency</p>
                    <p className="font-medium capitalize">{p.frequency}</p>
                  </div>
                  <div>
                    <p className="text-[#636363] dark:text-[#A3A3A3]">Next Date</p>
                    <p className="font-mono-num font-medium">{p.scheduled_date}</p>
                  </div>
                </div>

                {p.payment_type === 'recurring' && (
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                    Cycles completed: {p.completed_executions || 0}
                    {p.max_executions ? ` / ${p.max_executions}` : ' (until cancelled)'}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030]">
                  {(p.status === 'scheduled' || p.status === 'pending') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction(p.id, 'execute')}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#186F50] hover:bg-[#145C42] text-white dark:bg-[#54C99A] dark:text-[#171717] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Execute Demo
                    </button>
                  )}
                  {p.status === 'scheduled' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction(p.id, 'pause')}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                  )}
                  {p.status === 'paused' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction(p.id, 'resume')}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#186F50]/40 dark:border-[#54C99A]/40 text-[#186F50] dark:text-[#54C99A] px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Resume
                    </button>
                  )}
                  {['scheduled', 'paused', 'pending', 'awaiting_approval'].includes(p.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction(p.id, 'cancel')}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#B83232]/35 dark:border-[#F07878]/35 text-[#B83232] dark:text-[#F07878] px-3 py-1.5 text-xs font-medium disabled:opacity-50 ml-auto"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
