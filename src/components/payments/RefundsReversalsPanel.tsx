import React, { useCallback, useEffect, useState } from 'react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import type { Payment, PaymentRefundItem } from '../../types';
import { formatCentsExact, parseCurrencyToCents } from '../../utils/finance';
import { formatShortDateTime, generateIdempotencyKey, getPaymentStatusMeta } from './paymentStatusUi';
import { useToast } from '../../context/ToastContext';
import { AppSelect } from '../AppSelect';

interface RefundsReversalsPanelProps {
  payments: Payment[];
  defaultCurrency: string;
  preselectedPaymentId?: number | null;
  onMutated: () => Promise<void>;
}

export function RefundsReversalsPanel({
  payments,
  defaultCurrency,
  preselectedPaymentId,
  onMutated,
}: RefundsReversalsPanelProps) {
  const { pushToast } = useToast();
  const [refunds, setRefunds] = useState<PaymentRefundItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const eligible = payments.filter((p) => {
    const remaining = p.amount_cents - (p.refunded_cents || 0);
    return (p.status === 'completed' || p.status === 'partially_refunded') && remaining > 0;
  });

  const [paymentId, setPaymentId] = useState<number>(preselectedPaymentId || eligible[0]?.id || 0);
  const [kind, setKind] = useState<'refund' | 'reversal'>('refund');
  const [amountInput, setAmountInput] = useState('');
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());

  useEffect(() => {
    if (preselectedPaymentId) {
      setPaymentId(preselectedPaymentId);
    } else if (!paymentId && eligible.length > 0) {
      setPaymentId(eligible[0].id);
    }
  }, [preselectedPaymentId, eligible, paymentId]);

  const selected = eligible.find((p) => p.id === Number(paymentId)) || null;
  const remainingCents = selected ? Math.max(0, selected.amount_cents - (selected.refunded_cents || 0)) : 0;

  useEffect(() => {
    if (selected && !amountInput) {
      setAmountInput((remainingCents / 100).toFixed(2));
    }
  }, [selected, remainingCents, amountInput]);

  const loadRefunds = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.get<{ refunds: PaymentRefundItem[] }>('/refunds');
      setRefunds(data.refunds || []);
    } catch {
      pushToast({ title: 'Could not load refunds', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadRefunds();
  }, [loadRefunds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const requestedCents = parseCurrencyToCents(amountInput);
    if (requestedCents <= 0 || requestedCents > remainingCents) {
      pushToast({
        title: 'Invalid refund amount',
        description: `Enter an amount between 0.01 and ${formatCentsExact(remainingCents, selected.currency || defaultCurrency)}.`,
        variant: 'error',
      });
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.post(
        '/refunds',
        {
          payment_id: selected.id,
          kind,
          amount_cents: requestedCents,
          reason: reason.trim(),
          idempotency_key: idempotencyKey,
        },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      pushToast({
        title: `${kind === 'reversal' ? 'Reversal' : 'Refund'} recorded (demo)`,
        description: 'Original payment amount remains immutable.',
      });
      setAmountInput('');
      setReason('');
      setIdempotencyKey(generateIdempotencyKey());
      await loadRefunds();
      await onMutated();
    } catch (err) {
      pushToast({
        title: 'Refund failed',
        description: err instanceof ApiError ? err.detail : 'Unable to process refund.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#636363]/12 flex items-center justify-center">
            <RotateCcw className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-[-0.015em]">Issue Refund or Reversal</h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              Records a separate immutable ledger adjustment.
            </p>
          </div>
        </div>

        <label className="block text-xs font-medium space-y-1">
          <span>Eligible Settled Payment</span>
          <AppSelect
            value={paymentId}
            onChange={(e) => {
              const nextId = Number(e.target.value);
              setPaymentId(nextId);
              const nextPay = eligible.find((p) => p.id === nextId);
              if (nextPay) {
                const rem = Math.max(0, nextPay.amount_cents - (nextPay.refunded_cents || 0));
                setAmountInput((rem / 100).toFixed(2));
              }
            }}
            className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
          >
            {eligible.length === 0 ? (
              <option value={0}>No eligible completed payments</option>
            ) : (
              eligible.map((p) => (
                <option key={p.id} value={p.id}>
                  {(p.payment_reference || `PAY-${p.id}`)} · {p.recipient_name} (Left: {formatCentsExact(p.amount_cents - (p.refunded_cents || 0), p.currency || defaultCurrency)})
                </option>
              ))
            )}
          </AppSelect>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-medium space-y-1">
            <span>Adjustment Kind</span>
            <AppSelect
              value={kind}
              onChange={(e) => setKind(e.target.value as 'refund' | 'reversal')}
              className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
            >
              <option value="refund">Refund (Partial / Full)</option>
              <option value="reversal">Reversal</option>
            </AppSelect>
          </label>
          <label className="block text-xs font-medium space-y-1">
            <span>Amount</span>
            <input
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.00"
              required
              className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
            />
          </label>
        </div>

        {selected && (
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num">
            Remaining refundable cap: <strong className="text-[#171717] dark:text-[#F5F5F5]">{formatCentsExact(remainingCents, selected.currency || defaultCurrency)}</strong>
          </p>
        )}

        <label className="block text-xs font-medium space-y-1">
          <span>Reason (audit required)</span>
          <textarea
            rows={2}
            required
            minLength={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Duplicate vendor invoice, returned service, or settlement correction"
            className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
          />
        </label>

        <button
          type="submit"
          disabled={submitting || !selected}
          className="w-full rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2.5 text-sm font-medium disabled:opacity-50"
        >
          {submitting ? 'Submitting…' : `Record Demo ${kind === 'reversal' ? 'Reversal' : 'Refund'}`}
        </button>

        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
          Over-refunds beyond remaining settled balance are blocked server-side.
        </p>
      </form>

      <div className="lg:col-span-7 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3">
        <h2 className="text-base font-semibold tracking-[-0.015em]">Refund &amp; Reversal Log</h2>
        {loading ? (
          <div className="h-32 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
        ) : refunds.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] p-8 text-center text-sm text-[#636363] dark:text-[#A3A3A3]">
            No refunds or reversals recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[#636363] dark:text-[#A3A3A3] border-b border-[#E6E6E3] dark:border-[#303030]">
                <tr>
                  <th className="py-2 pr-3 font-medium">Reference</th>
                  <th className="py-2 pr-3 font-medium">Payment</th>
                  <th className="py-2 pr-3 font-medium">Kind</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                {refunds.map((rf) => {
                  const meta = getPaymentStatusMeta(rf.status);
                  return (
                    <tr key={rf.id}>
                      <td className="py-2.5 pr-3 font-mono-num">
                        <p className="font-medium">{rf.refund_reference}</p>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{formatShortDateTime(rf.created_at)}</p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium">{rf.recipient_name || `Payment #${rf.payment_id}`}</p>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate max-w-[200px]">{rf.reason}</p>
                      </td>
                      <td className="py-2.5 pr-3 capitalize">{rf.kind}</td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${meta.className}`}>
                          <span aria-hidden="true">{meta.symbol}</span>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-mono-num tabular-nums font-semibold text-[#B83232] dark:text-[#F07878]">
                        -{formatCentsExact(rf.amount_cents, defaultCurrency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
