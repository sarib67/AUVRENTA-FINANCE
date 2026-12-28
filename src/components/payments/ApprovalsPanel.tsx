import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, XCircle, ShieldAlert, Lock } from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import type { PaymentApprovalItem } from '../../types';
import { formatCentsExact } from '../../utils/finance';
import { formatShortDateTime, getPaymentStatusMeta, getRiskLevelMeta } from './paymentStatusUi';
import { useToast } from '../../context/ToastContext';

interface ApprovalsPanelProps {
  defaultCurrency: string;
  onMutated: () => Promise<void>;
}

function parseRiskReasons(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function ApprovalsPanel({ defaultCurrency, onMutated }: ApprovalsPanelProps) {
  const { pushToast } = useToast();
  const [approvals, setApprovals] = useState<PaymentApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notesById, setNotesById] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.get<{ approvals: PaymentApprovalItem[] }>('/payment-approvals');
      setApprovals(data.approvals || []);
    } catch {
      pushToast({ title: 'Could not load approval queue', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (id: number, decision: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      await apiClient.post(`/payment-approvals/${id}/${decision}`, {
        reason: (notesById[id] || '').trim(),
      });
      pushToast({
        title: decision === 'approve' ? 'Payment approved & executed (demo)' : 'Payment rejected',
      });
      await load();
      await onMutated();
    } catch (err) {
      pushToast({
        title: `Could not ${decision} payment`,
        description: err instanceof ApiError ? err.detail : 'Try again.',
        variant: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#8F610C]/35 dark:border-[#E6BD72]/35 bg-[#8F610C]/10 dark:bg-[#E6BD72]/10 px-4 py-3 flex items-start gap-2.5 text-xs">
        <ShieldAlert className="w-4 h-4 text-[#8F610C] dark:text-[#E6BD72] shrink-0 mt-0.5" />
        <p className="text-[#636363] dark:text-[#A3A3A3]">
          High-value or elevated-risk payments are held before debiting balances and cryptographically locked to their exact approval terms.
          Adjust thresholds anytime in the <strong className="text-[#171717] dark:text-[#F5F5F5]">Security</strong> tab.
        </p>
      </div>

      {loading ? (
        <div className="h-32 rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
      ) : approvals.length === 0 ? (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-dashed border-[#E6E6E3] dark:border-[#303030] p-10 text-center text-sm text-[#636363] dark:text-[#A3A3A3]">
          Approval queue is clear. Payments meeting your approval threshold will appear here.
        </div>
      ) : (
        <div className="space-y-3">
          {approvals.map((a) => {
            const meta = getPaymentStatusMeta(a.status);
            const riskMeta = getRiskLevelMeta(a.risk_level);
            const reasons = parseRiskReasons(a.risk_reasons_json);
            const busy = busyId === a.id;
            return (
              <div
                key={a.id}
                className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold font-mono-num">
                        {a.payment_reference || `PAY-${a.payment_id}`}
                      </span>
                      <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${meta.className}`}>
                        <span aria-hidden="true">{meta.symbol}</span>
                        {meta.label}
                      </span>
                      {a.risk_level && (
                        <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${riskMeta.className}`}>
                          {riskMeta.label}
                        </span>
                      )}
                      {a.payload_hash && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2 py-0.5 text-[10px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                          <Lock className="w-2.5 h-2.5" />
                          Hash-bound {a.payload_hash.slice(0, 8)}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold mt-1">
                      {a.beneficiary_name || `Payment #${a.payment_id}`}
                      {typeof a.amount_cents === 'number' && (
                        <span className="ml-2 font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                          {formatCentsExact(a.amount_cents, a.currency || defaultCurrency)}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                      Requested by {a.initiator_name || 'Member'} · {formatShortDateTime(a.created_at)}
                      {a.expires_at ? ` · Expires ${formatShortDateTime(a.expires_at)}` : ''}
                    </p>
                    {reasons.length > 0 && (
                      <p className="text-[11px] text-[#8F610C] dark:text-[#E6BD72] mt-1">
                        Triggers: {reasons.join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
                {a.decision_reason && (
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">{a.decision_reason}</p>
                )}

                {a.status === 'pending' ? (
                  <div className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-[#E6E6E3] dark:border-[#303030]">
                    <input
                      type="text"
                      value={notesById[a.id] || ''}
                      onChange={(e) => setNotesById((prev) => ({ ...prev, [a.id]: e.target.value }))}
                      placeholder="Optional reviewer note…"
                      className="flex-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(a.id, 'approve')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#186F50] hover:bg-[#145C42] text-white dark:bg-[#54C99A] dark:text-[#171717] px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(a.id, 'reject')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#B83232]/40 dark:border-[#F07878]/40 text-[#B83232] dark:text-[#F07878] px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] pt-3 border-t border-[#E6E6E3] dark:border-[#303030] capitalize">
                    {a.status} by {a.reviewer_name || 'Reviewer'} · {formatShortDateTime(a.reviewed_at)}
                    {a.decision_reason ? ` — "${a.decision_reason}"` : ''}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
