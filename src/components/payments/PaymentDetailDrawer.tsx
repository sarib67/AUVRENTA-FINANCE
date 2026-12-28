import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, Printer, Ban, Play, Pause, RotateCcw, Clock, CheckCircle2, ShieldAlert } from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import type { Payment, PaymentApprovalItem, PaymentRefundItem, PaymentStatusHistoryItem } from '../../types';
import { formatCentsExact } from '../../utils/finance';
import { formatShortDateTime, getPaymentStatusMeta } from './paymentStatusUi';
import { BACKDROP_ENTER_TRANSITION, BACKDROP_EXIT_TRANSITION, MODAL_ENTER_TRANSITION, MODAL_EXIT_TRANSITION } from '../../utils/motionCurves';
import { useToast } from '../../context/ToastContext';

interface PaymentDetailDrawerProps {
  paymentId: number | null;
  defaultCurrency: string;
  onClose: () => void;
  onMutated: () => Promise<void> | void;
  onOpenRefund: (payment: Payment) => void;
}

export function PaymentDetailDrawer({
  paymentId,
  defaultCurrency,
  onClose,
  onMutated,
  onOpenRefund,
}: PaymentDetailDrawerProps) {
  const { pushToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [history, setHistory] = useState<PaymentStatusHistoryItem[]>([]);
  const [refunds, setRefunds] = useState<PaymentRefundItem[]>([]);
  const [approval, setApproval] = useState<PaymentApprovalItem | null>(null);

  useEffect(() => {
    if (!paymentId) {
      setPayment(null);
      return;
    }
    let active = true;
    setLoading(true);
    apiClient
      .get<{
        payment: Payment;
        status_history: PaymentStatusHistoryItem[];
        refunds: PaymentRefundItem[];
        approval: PaymentApprovalItem | null;
      }>(`/payments/${paymentId}`)
      .then((data) => {
        if (!active) return;
        setPayment(data.payment);
        setHistory(data.status_history || []);
        setRefunds(data.refunds || []);
        setApproval(data.approval || null);
      })
      .catch((err) => {
        if (!active) return;
        pushToast({
          title: 'Could not load payment details',
          description: err instanceof ApiError ? err.detail : 'Try again shortly.',
          variant: 'error',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [paymentId, pushToast]);

  const runAction = async (path: string, successTitle: string, body?: Record<string, unknown>) => {
    if (!payment) return;
    setBusy(true);
    try {
      await apiClient.post(path, body);
      pushToast({ title: successTitle });
      await onMutated();
      const refreshed = await apiClient.get<{
        payment: Payment;
        status_history: PaymentStatusHistoryItem[];
        refunds: PaymentRefundItem[];
        approval: PaymentApprovalItem | null;
      }>(`/payments/${payment.id}`);
      setPayment(refreshed.payment);
      setHistory(refreshed.status_history || []);
      setRefunds(refreshed.refunds || []);
      setApproval(refreshed.approval || null);
    } catch (err) {
      pushToast({
        title: 'Action failed',
        description: err instanceof ApiError ? err.detail : 'Unable to update payment.',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadReceipt = () => {
    if (!payment) return;
    const ccy = payment.currency || defaultCurrency;
    const ref = payment.payment_reference || `PAY-${payment.id}`;
    const lines = [
      'AUVRENTA — DEMO PAYMENT RECEIPT',
      '========================================',
      'MODE: DEMO / SIMULATED (NO REAL MONEY MOVED)',
      `Reference: ${ref}`,
      `Status: ${payment.status.toUpperCase()}`,
      `Type: ${payment.payment_type}`,
      `Recipient / Sender: ${payment.recipient_name}`,
      `Counterparty Ref: ${payment.recipient_reference}`,
      `Source Account: ${payment.from_account_name || `#${payment.from_account_id}`}`,
      payment.to_account_name ? `Destination Account: ${payment.to_account_name}` : '',
      `Amount: ${formatCentsExact(payment.amount_cents, ccy)} (${ccy})`,
      `Fee: ${formatCentsExact(payment.fee_cents || 0, ccy)}`,
      `Refunded: ${formatCentsExact(payment.refunded_cents || 0, ccy)}`,
      `Purpose: ${payment.purpose || 'General Payment'}`,
      `Payment Rail: ${payment.payment_method || 'Simulated Wire'}`,
      `Scheduled Date: ${payment.scheduled_date}`,
      `Created At: ${payment.created_at}`,
      payment.notes ? `Notes: ${payment.notes}` : '',
    ].filter(Boolean);
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ref}-demo-receipt.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const ccy = payment?.currency || defaultCurrency;
  const remainingRefundable = payment
    ? Math.max(0, payment.amount_cents - (payment.refunded_cents || 0))
    : 0;
  const canExecute = payment && (payment.status === 'scheduled' || payment.status === 'pending');
  const canPause = payment && payment.status === 'scheduled';
  const canResume = payment && payment.status === 'paused';
  const canCancel =
    payment &&
    ['initiated', 'pending', 'awaiting_approval', 'scheduled', 'paused'].includes(payment.status);
  const canRefund =
    payment &&
    (payment.status === 'completed' || payment.status === 'partially_refunded') &&
    remainingRefundable > 0;

  return (
    <AnimatePresence>
      {paymentId !== null && (
        <>
          <motion.div
            key="detail-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ enter: BACKDROP_ENTER_TRANSITION, exit: BACKDROP_EXIT_TRANSITION } as never}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]"
          />
          <motion.aside
            key="detail-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Payment details"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={MODAL_ENTER_TRANSITION}
            className="fixed inset-y-0 right-0 z-50 w-full max-w-lg bg-white dark:bg-[#191919] border-l border-[#E6E6E3] dark:border-[#303030] shadow-2xl flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6E6E3] dark:border-[#303030]">
              <div>
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
                  Payment Inspection
                </p>
                <h2 className="text-base font-semibold tracking-[-0.015em] font-mono-num">
                  {payment?.payment_reference || (paymentId ? `PAY-${paymentId}` : '—')}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close payment details"
                className="rounded-xl p-2 text-[#636363] hover:bg-[#F5F5F3] dark:text-[#A3A3A3] dark:hover:bg-[#222222]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {loading && !payment ? (
                <div className="space-y-3 animate-pulse">
                  <div className="h-20 rounded-xl bg-[#F5F5F3] dark:bg-[#222222]" />
                  <div className="h-32 rounded-xl bg-[#F5F5F3] dark:bg-[#222222]" />
                </div>
              ) : payment ? (
                <>
                  <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/70 dark:bg-[#222222] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                          {payment.payment_type === 'receive' ? 'Received From' : 'Recipient'}
                        </p>
                        <p className="text-base font-semibold">{payment.recipient_name}</p>
                        <p className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                          {payment.recipient_reference}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                          getPaymentStatusMeta(payment.status).className
                        }`}
                      >
                        <span aria-hidden="true">{getPaymentStatusMeta(payment.status).symbol}</span>
                        {getPaymentStatusMeta(payment.status).label}
                      </span>
                    </div>
                    <div className="mt-4 flex items-baseline justify-between gap-2">
                      <span className="text-2xl font-semibold tabular-nums font-mono-num">
                        {formatCentsExact(payment.amount_cents, ccy)}
                      </span>
                      <span className="text-[11px] font-medium text-[#8F610C] dark:text-[#E6BD72]">
                        Demo · No Real Money Moved
                      </span>
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3">
                      <dt className="text-[#636363] dark:text-[#A3A3A3]">Source Account</dt>
                      <dd className="font-medium mt-0.5">{payment.from_account_name || `#${payment.from_account_id}`}</dd>
                    </div>
                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3">
                      <dt className="text-[#636363] dark:text-[#A3A3A3]">Payment Rail</dt>
                      <dd className="font-medium mt-0.5">{payment.payment_method || 'Simulated Wire'}</dd>
                    </div>
                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3">
                      <dt className="text-[#636363] dark:text-[#A3A3A3]">Purpose</dt>
                      <dd className="font-medium mt-0.5">{payment.purpose || 'General Payment'}</dd>
                    </div>
                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3">
                      <dt className="text-[#636363] dark:text-[#A3A3A3]">Fee / Refunded</dt>
                      <dd className="font-medium font-mono-num tabular-nums mt-0.5">
                        {formatCentsExact(payment.fee_cents || 0, ccy)} / {formatCentsExact(payment.refunded_cents || 0, ccy)}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3">
                      <dt className="text-[#636363] dark:text-[#A3A3A3]">Scheduled / Cycle</dt>
                      <dd className="font-medium font-mono-num mt-0.5">
                        {payment.scheduled_date}
                        {payment.payment_type === 'recurring'
                          ? ` (${payment.completed_executions || 0}${payment.max_executions ? `/${payment.max_executions}` : ''})`
                          : ''}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3">
                      <dt className="text-[#636363] dark:text-[#A3A3A3]">Provider</dt>
                      <dd className="font-medium capitalize mt-0.5">{payment.provider || 'demo'}</dd>
                    </div>
                  </dl>

                  {payment.notes && (
                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3 text-xs">
                      <p className="text-[#636363] dark:text-[#A3A3A3] mb-1">Notes</p>
                      <p>{payment.notes}</p>
                    </div>
                  )}

                  {approval && (
                    <div className="rounded-xl border border-[#8F610C]/40 dark:border-[#E6BD72]/40 bg-[#8F610C]/10 dark:bg-[#E6BD72]/10 p-3 text-xs space-y-1">
                      <p className="font-semibold flex items-center gap-1.5 text-[#8F610C] dark:text-[#E6BD72] capitalize">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Approval Record · {approval.status}
                      </p>
                      {approval.decision_reason && (
                        <p className="text-[#636363] dark:text-[#A3A3A3]">{approval.decision_reason}</p>
                      )}
                      {approval.reviewer_name && (
                        <p className="text-[#636363] dark:text-[#A3A3A3]">Reviewed by {approval.reviewer_name}</p>
                      )}
                    </div>
                  )}

                  <div>
                    <h3 className="text-xs font-semibold text-[#636363] dark:text-[#A3A3A3] mb-2">
                      Lifecycle History
                    </h3>
                    {history.length === 0 ? (
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                        Created {formatShortDateTime(payment.created_at)} (legacy record).
                      </p>
                    ) : (
                      <ol className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                        {history.map((h) => (
                          <li key={h.id} className="py-2 first:pt-0 last:pb-0 text-xs">
                            <p className="font-medium">
                              {h.from_status} → {h.to_status}
                              <span className="ml-2 text-[11px] font-normal text-[#636363] dark:text-[#A3A3A3]">
                                {formatShortDateTime(h.created_at)}
                              </span>
                            </p>
                            <p className="text-[#636363] dark:text-[#A3A3A3]">
                              {h.actor_name}{h.reason ? ` — ${h.reason}` : ''}
                            </p>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>

                  {refunds.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-[#636363] dark:text-[#A3A3A3] mb-2">
                        Refunds &amp; Reversals
                      </h3>
                      <div className="space-y-2">
                        {refunds.map((rf) => (
                          <div
                            key={rf.id}
                            className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3 flex items-center justify-between text-xs"
                          >
                            <div>
                              <p className="font-medium font-mono-num">{rf.refund_reference}</p>
                              <p className="text-[#636363] dark:text-[#A3A3A3]">{rf.reason}</p>
                            </div>
                            <span className="font-semibold font-mono-num tabular-nums text-[#B83232] dark:text-[#F07878]">
                              -{formatCentsExact(rf.amount_cents, ccy)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {payment && (
              <div className="border-t border-[#E6E6E3] dark:border-[#303030] px-6 py-3.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleDownloadReceipt}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Receipt
                </button>
                {canExecute && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(`/payments/${payment.id}/execute`, 'Demo payment executed')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#186F50] hover:bg-[#145C42] text-white dark:bg-[#54C99A] dark:text-[#171717] px-3 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Execute Demo
                  </button>
                )}
                {canPause && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(`/payments/${payment.id}/pause`, 'Payment paused')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                )}
                {canResume && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(`/payments/${payment.id}/resume`, 'Payment resumed')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#186F50]/40 dark:border-[#54C99A]/40 text-[#186F50] dark:text-[#54C99A] px-3 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Resume
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(`/payments/${payment.id}/cancel`, 'Payment cancelled', {
                        reason: 'Cancelled from Payment Details drawer',
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#B83232]/40 dark:border-[#F07878]/40 text-[#B83232] dark:text-[#F07878] px-3 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                )}
                {canRefund && (
                  <button
                    type="button"
                    onClick={() => onOpenRefund(payment)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#636363]/40 px-3 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] ml-auto"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Refund / Reverse
                  </button>
                )}
                {!canExecute && !canCancel && !canRefund && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-auto">
                    <Clock className="w-3.5 h-3.5" />
                    Finalized state
                  </span>
                )}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
