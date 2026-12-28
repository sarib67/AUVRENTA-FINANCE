import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Lock,
  Save,
  Search,
  ServerCrash,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import type { PaymentSecurityIncidentItem, PaymentSecurityResponse } from '../../types';
import { parseCurrencyToCents } from '../../utils/finance';
import { formatShortDateTime, getPaymentStatusMeta, getRiskLevelMeta } from './paymentStatusUi';
import { useToast } from '../../context/ToastContext';
import { AppSelect } from '../AppSelect';

export function PaymentSecurityPanel({ defaultCurrency }: { defaultCurrency: string }) {
  const { pushToast } = useToast();
  const [data, setData] = useState<PaymentSecurityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [singleLimit, setSingleLimit] = useState('100000.00');
  const [dailyLimit, setDailyLimit] = useState('250000.00');
  const [approvalThreshold, setApprovalThreshold] = useState('50000.00');
  const [duplicateWindowSec, setDuplicateWindowSec] = useState('120');
  const [requireApproval, setRequireApproval] = useState(true);

  const [auditQuery, setAuditQuery] = useState('');
  const [auditOutcome, setAuditOutcome] = useState<'all' | 'success' | 'blocked' | 'failed'>('all');
  const [auditAction, setAuditAction] = useState('all');

  const [incidentNotes, setIncidentNotes] = useState<Record<number, string>>({});
  const [busyIncidentId, setBusyIncidentId] = useState<number | null>(null);

  const load = useCallback(
    async (opts?: { q?: string; outcome?: string; action?: string }) => {
      setLoading(true);
      try {
        const qVal = opts?.q ?? auditQuery;
        const outVal = opts?.outcome ?? auditOutcome;
        const actVal = opts?.action ?? auditAction;
        const params = new URLSearchParams();
        if (qVal.trim()) params.set('q', qVal.trim());
        if (outVal !== 'all') params.set('outcome', outVal);
        if (actVal !== 'all') params.set('action', actVal);
        const qs = params.toString();

        const res = await apiClient.get<PaymentSecurityResponse>(`/payments/security${qs ? `?${qs}` : ''}`);
        setData(res);
        setSingleLimit((res.settings.single_tx_limit_cents / 100).toFixed(2));
        setDailyLimit((res.settings.daily_limit_cents / 100).toFixed(2));
        setApprovalThreshold((res.settings.approval_threshold_cents / 100).toFixed(2));
        setDuplicateWindowSec(String(res.settings.block_duplicate_window_seconds ?? 120));
        setRequireApproval(Boolean(res.settings.require_approval_above_threshold));
      } catch {
        pushToast({ title: 'Could not load security center', variant: 'error' });
      } finally {
        setLoading(false);
      }
    },
    [pushToast, auditQuery, auditOutcome, auditAction]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const singleCents = parseCurrencyToCents(singleLimit);
    const dailyCents = parseCurrencyToCents(dailyLimit);
    const thresholdCents = parseCurrencyToCents(approvalThreshold);
    const dupSec = Math.max(0, Math.min(3600, Math.round(Number(duplicateWindowSec) || 0)));

    setSaving(true);
    try {
      await apiClient.put('/payments/security/settings', {
        single_tx_limit_cents: singleCents,
        daily_limit_cents: dailyCents,
        approval_threshold_cents: thresholdCents,
        require_approval_above_threshold: requireApproval,
        block_duplicate_window_seconds: dupSec,
      });
      pushToast({ title: 'Payment security controls updated' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Could not save settings',
        description: err instanceof ApiError ? err.detail : 'Verify limit values.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const updateIncidentStatus = async (
    inc: PaymentSecurityIncidentItem,
    nextStatus: 'investigating' | 'escalated' | 'resolved'
  ) => {
    setBusyIncidentId(inc.id);
    try {
      const notes = (incidentNotes[inc.id] ?? inc.investigation_notes ?? '').trim();
      await apiClient.post(`/payments/security/incidents/${inc.id}/update`, {
        status: nextStatus,
        investigation_notes: notes,
      });
      pushToast({ title: `Incident ${inc.incident_reference} marked ${nextStatus}` });
      await load();
    } catch (err) {
      pushToast({
        title: 'Could not update incident',
        description: err instanceof ApiError ? err.detail : 'Verify permissions.',
        variant: 'error',
      });
    } finally {
      setBusyIncidentId(null);
    }
  };

  if (loading && !data) {
    return <div className="h-64 rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />;
  }

  const distinctActions = Array.from(new Set((data?.audit_logs || []).map((a) => a.action))).slice(0, 20);
  const openIncidentCount = (data?.incidents || []).filter((i) => i.status !== 'resolved').length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSave}
          className="lg:col-span-6 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A] flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Limits, Duplication &amp; Approval Policy</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Enforced server-side on every disbursement ({defaultCurrency}).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-medium space-y-1">
              <span>Single-Transaction Limit</span>
              <input
                value={singleLimit}
                onChange={(e) => setSingleLimit(e.target.value)}
                className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            <label className="text-xs font-medium space-y-1">
              <span>Daily Outgoing Limit</span>
              <input
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-medium space-y-1">
              <span>Approval Required At/Above</span>
              <input
                value={approvalThreshold}
                onChange={(e) => setApprovalThreshold(e.target.value)}
                className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            <label className="text-xs font-medium space-y-1">
              <span>Duplicate Block Window (sec)</span>
              <input
                type="number"
                min={0}
                max={3600}
                value={duplicateWindowSec}
                onChange={(e) => setDuplicateWindowSec(e.target.value)}
                className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={(e) => setRequireApproval(e.target.checked)}
              className="rounded"
            />
            Hold high-value &amp; high-risk payments for hash-bound approval
          </label>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving…' : 'Save Security Controls'}
          </button>
        </form>

        <div className="lg:col-span-6 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Live Provider &amp; Webhook Readiness</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Live gateway charges stay blocked until keys and HMAC secrets are provisioned.
              </p>
            </div>
            <span className="rounded-lg px-2.5 py-0.5 text-[11px] font-medium bg-[#8F610C]/15 dark:bg-[#E6BD72]/15 text-[#8F610C] dark:text-[#E6BD72]">
              {data?.provider_readiness.operating_mode === 'live' ? 'Live' : 'Demo Only'}
            </span>
          </div>

          <div className="space-y-2.5">
            {data?.provider_readiness.providers.map((prov) => (
              <div
                key={prov.id}
                className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-semibold flex items-center gap-1.5">
                    {prov.status === 'configured' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                    ) : (
                      <ServerCrash className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
                    )}
                    {prov.name}
                  </p>
                  <p className="text-[#636363] dark:text-[#A3A3A3]">{prov.region}</p>
                </div>
                <span
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-medium ${
                    prov.status === 'configured'
                      ? 'bg-[#186F50]/15 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]'
                      : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3]'
                  }`}
                >
                  {prov.status === 'configured' ? 'Configured' : 'Not Configured'}
                </span>
              </div>
            ))}
          </div>

          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
            Webhook HMAC verification secret:{' '}
            <strong className="text-[#171717] dark:text-[#F5F5F5]">
              {data?.provider_readiness.webhook_secret_configured ? 'Configured' : 'Not Configured (returns 503)'}
            </strong>
          </p>
        </div>
      </div>

      {/* Security Incidents & Anomaly Queue */}
      <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#8F610C] dark:text-[#E6BD72]" />
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Security Incidents &amp; Blocked Events</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Webhook signature failures, approval payload tampering, high-risk holds, and repeated link probes.
              </p>
            </div>
          </div>
          <span className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] px-2.5 py-1 text-xs font-mono-num">
            {openIncidentCount} active {openIncidentCount === 1 ? 'incident' : 'incidents'}
          </span>
        </div>

        {!data?.incidents || data.incidents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] p-6 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
            No security incidents recorded. Blocked webhook mismatches, payload tampering, or anomalies appear here automatically.
          </div>
        ) : (
          <div className="space-y-3">
            {data.incidents.map((inc) => {
              const sevMeta = getRiskLevelMeta(inc.severity);
              const statusMeta = getPaymentStatusMeta(inc.status);
              const busy = busyIncidentId === inc.id;
              return (
                <div
                  key={inc.id}
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num font-semibold">{inc.incident_reference}</span>
                      <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${sevMeta.className}`}>
                        {sevMeta.label}
                      </span>
                      <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${statusMeta.className}`}>
                        {statusMeta.label}
                      </span>
                    </div>
                    <span className="font-mono-num text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      {formatShortDateTime(inc.created_at)}
                    </span>
                  </div>
                  <p className="font-semibold text-sm">{inc.title}</p>
                  <p className="text-[#636363] dark:text-[#A3A3A3]">{inc.detail}</p>
                  <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#E6E6E3] dark:border-[#303030]">
                    <input
                      type="text"
                      value={incidentNotes[inc.id] ?? inc.investigation_notes ?? ''}
                      onChange={(e) => setIncidentNotes((prev) => ({ ...prev, [inc.id]: e.target.value }))}
                      placeholder="Add investigation notes…"
                      className="flex-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-1.5 text-xs"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {inc.status !== 'investigating' && inc.status !== 'resolved' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateIncidentStatus(inc, 'investigating')}
                          className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
                        >
                          Investigate
                        </button>
                      )}
                      {inc.status !== 'escalated' && inc.status !== 'resolved' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateIncidentStatus(inc, 'escalated')}
                          className="rounded-xl border border-[#B83232]/35 text-[#B83232] dark:text-[#F07878] px-2.5 py-1.5 font-medium hover:bg-[#B83232]/10 disabled:opacity-50"
                        >
                          Escalate
                        </button>
                      )}
                      {inc.status !== 'resolved' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateIncidentStatus(inc, 'resolved')}
                          className="rounded-xl bg-[#186F50] dark:bg-[#54C99A] text-white dark:text-[#171717] px-3 py-1.5 font-semibold disabled:opacity-50"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Searchable Append-Only Audit Log */}
      <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
            <h2 className="text-base font-semibold tracking-[-0.015em]">Append-Only Payment Audit Log</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#636363]" />
              <input
                type="text"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Search actor, ref, summary…"
                className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <AppSelect
              value={auditOutcome}
              onChange={(e) => setAuditOutcome(e.target.value as typeof auditOutcome)}
              className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-2.5 py-1.5 text-xs"
            >
              <option value="all">All outcomes</option>
              <option value="success">Success</option>
              <option value="blocked">Blocked</option>
              <option value="failed">Failed</option>
            </AppSelect>
            <AppSelect
              value={auditAction}
              onChange={(e) => setAuditAction(e.target.value)}
              className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-2.5 py-1.5 text-xs"
            >
              <option value="all">All actions</option>
              {distinctActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </AppSelect>
          </div>
        </div>

        {!data || data.audit_logs.length === 0 ? (
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">No matching payment audit events.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[#636363] dark:text-[#A3A3A3] border-b border-[#E6E6E3] dark:border-[#303030]">
                <tr>
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 pr-3 font-medium">Actor</th>
                  <th className="py-2 pr-3 font-medium">Action &amp; Entity</th>
                  <th className="py-2 pr-3 font-medium">State Transition</th>
                  <th className="py-2 pr-3 font-medium">Outcome</th>
                  <th className="py-2 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                {data.audit_logs.slice(0, 30).map((log) => {
                  const outcomeMeta = getPaymentStatusMeta(log.outcome || 'success');
                  return (
                    <tr key={log.id}>
                      <td className="py-2 pr-3 font-mono-num whitespace-nowrap text-[#636363] dark:text-[#A3A3A3]">
                        {formatShortDateTime(log.created_at)}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <p className="font-medium">{log.actor_name || 'System'}</p>
                        {log.actor_role && (
                          <p className="text-[10px] uppercase text-[#636363] dark:text-[#A3A3A3]">{log.actor_role}</p>
                        )}
                      </td>
                      <td className="py-2 pr-3 font-mono-num">
                        <p className="font-medium">{log.action}</p>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          {log.entity_type} #{log.entity_id}
                        </p>
                      </td>
                      <td className="py-2 pr-3 font-mono-num text-[11px] whitespace-nowrap">
                        {log.previous_state || log.new_state
                          ? `${log.previous_state || '—'} → ${log.new_state || '—'}`
                          : '—'}
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${outcomeMeta.className}`}>
                          {outcomeMeta.label}
                        </span>
                      </td>
                      <td className="py-2">{log.summary}</td>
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
