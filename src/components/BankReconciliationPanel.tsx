import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  FileSpreadsheet,
  History,
  Mail,
  Plus,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { formatCents, formatCentsExact } from '../utils/finance';
import { sendGmailMessage } from '../lib/gmail';
import { useAuth } from '../context/AuthContext';
import { useGmailSyncOptional } from '../context/GmailSyncContext';
import { useToast } from '../context/ToastContext';
import { MotionCard } from './MotionPrimitives';
import type {
  ReconAction,
  ReconBatchSummary,
  ReconFlowType,
  ReconRule,
  ReconRuleFlow,
} from '../utils/bankReconciliation';
import { AppSelect } from './AppSelect';

interface BankReconciliationPanelProps {
  currency: string;
  locale: string;
}

interface AccountOption {
  id: number;
  name: string;
  account_type: string;
  currency: string;
  balance_cents: number;
}

interface BatchRecord {
  id: number;
  account_id: number;
  account_name?: string;
  filename: string;
  currency: string;
  total_rows: number;
  matched_duplicates: number;
  auto_categorized: number;
  exceptions_count: number;
  posted_count: number;
  skipped_count: number;
  net_posted_cents: number;
  status: 'preview' | 'completed';
  created_at: string;
  completed_at: string | null;
}

interface StagedRow {
  id: number;
  batch_id: number;
  row_index: number;
  occurred_at: string;
  description: string;
  reference_code: string;
  amount_cents: number;
  flow_type: ReconFlowType;
  suggested_category: string;
  matched_tx_id: number | null;
  matched_ref_code: string;
  match_confidence: number;
  match_reason: string;
  applied_rule_id: number | null;
  applied_rule_label: string;
  action: ReconAction;
  is_exception: number;
  exception_reason: string;
  posted_tx_id: number | null;
}

interface SummaryResponse {
  rules: ReconRule[];
  batches: BatchRecord[];
  accounts: AccountOption[];
}

interface BatchResponse {
  batch: BatchRecord;
  rows: StagedRow[];
  summary: ReconBatchSummary;
  alert_summary?: {
    has_exceptions: boolean;
    exception_count: number;
    duplicate_count: number;
    posted_count: number;
    account_name: string;
    filename: string;
    exception_lines: Array<{
      occurred_at: string;
      description: string;
      amount_cents: number;
      flow_type: ReconFlowType;
      reason: string;
    }>;
  };
}

type RowFilter = 'all' | 'post' | 'duplicates' | 'exceptions' | 'skipped';

const CATEGORY_SUGGESTIONS = [
  'Advisory Revenue',
  'Consulting Revenue',
  'Client Revenue',
  'Yield Income',
  'Payroll',
  'Cloud Infrastructure',
  'Operations',
  'Facilities',
  'Legal & Compliance',
  'Software & SaaS',
  'Travel & Hosting',
  'Payment Processing',
  'Taxes & Filing',
  'Utilities',
  'Uncategorized',
];

export function BankReconciliationPanel({ currency }: BankReconciliationPanelProps) {
  const { user } = useAuth();
  const gmailSync = useGmailSyncOptional();
  const { pushToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<number>(0);
  const [rules, setRules] = useState<ReconRule[]>([]);
  const [batches, setBatches] = useState<BatchRecord[]>([]);

  const [activeBatch, setActiveBatch] = useState<BatchRecord | null>(null);
  const [rows, setRows] = useState<StagedRow[]>([]);
  const [summary, setSummary] = useState<ReconBatchSummary | null>(null);
  const [rowFilter, setRowFilter] = useState<RowFilter>('all');

  const [showRules, setShowRules] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleCategory, setNewRuleCategory] = useState('Software & SaaS');
  const [newRuleFlow, setNewRuleFlow] = useState<ReconRuleFlow>('outflow');

  const [uploading, setUploading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertSent, setAlertSent] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      const res = await apiClient.get<SummaryResponse>('/reconciliation/summary');
      setRules(res.rules || []);
      setBatches(res.batches || []);
      setAccounts(res.accounts || []);
      if (res.accounts?.length) {
        setSelectedAccountId((prev) =>
          prev && res.accounts.some((a) => a.id === prev) ? prev : res.accounts[0].id
        );
      }
    } catch {
      // Quietly keep current state
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const submitCsvText = useCallback(
    async (filename: string, csvText: string) => {
      const accountId = selectedAccountId || accounts[0]?.id;
      if (!accountId) {
        pushToast({ title: 'Create a ledger account first', variant: 'error' });
        return;
      }
      setUploading(true);
      setAlertSent(false);
      try {
        const res = await apiClient.post<BatchResponse>('/reconciliation/preview', {
          account_id: accountId,
          filename,
          csv_text: csvText,
        });
        setActiveBatch(res.batch);
        setRows(res.rows);
        setSummary(res.summary);
        setRowFilter('all');
        void loadSummary();
        pushToast({
          title: 'Statement parsed & auto-matched',
          description: `${res.summary.duplicate_count} duplicate(s) skipped · ${res.summary.exception_count} exception(s) flagged`,
        });
      } catch (err) {
        pushToast({
          title: 'Unable to parse CSV statement',
          description: err instanceof Error ? err.message : 'Check column headers and format.',
          variant: 'error',
        });
      } finally {
        setUploading(false);
      }
    },
    [accounts, loadSummary, pushToast, selectedAccountId]
  );

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && file.type && !file.type.includes('csv') && !file.type.includes('text')) {
      pushToast({ title: 'Please upload a .csv bank statement file', variant: 'error' });
      return;
    }
    if (file.size > 250_000) {
      pushToast({ title: 'CSV file must be 250 KB or smaller', variant: 'error' });
      return;
    }
    const text = await file.text();
    await submitCsvText(file.name, text);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const loadSampleStatement = async () => {
    let dupRef = 'TXN-90412';
    let dupTitle = 'Enterprise Advisory Retainer — Northstar Labs';
    let dupAmount = '48500.00';
    let dupDate = new Date().toISOString().slice(0, 10);

    try {
      const txResp = await apiClient.get<{
        transactions: Array<{ reference_code: string; title: string; amount_cents: number; type: string; occurred_at: string }>;
      }>('/transactions?limit=5');
      const sampleTx = txResp.transactions?.find((t) => t.type === 'income' || t.type === 'expense');
      if (sampleTx) {
        dupRef = sampleTx.reference_code;
        dupTitle = sampleTx.title.replace(/,/g, ' ');
        const sign = sampleTx.type === 'expense' ? '-' : '';
        dupAmount = `${sign}${(sampleTx.amount_cents / 100).toFixed(2)}`;
        dupDate = sampleTx.occurred_at.slice(0, 10);
      }
    } catch {
      // Fallback sample row values
    }

    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const sampleCsv = [
      'Date,Description,Reference,Amount',
      `${dupDate},"${dupTitle}",${dupRef},${dupAmount}`,
      `${yesterday},"AWS Cloud Infrastructure Hosting",INV-AWS-229,-1420.50`,
      `${today},"Northwind Retainer Advisory Settlement",WIRE-NW-881,12500.00`,
      `${today},"Unclassified ACH Clearing Item",ACH-MISC-44,-685.00`,
      `${today},"Bulk Vendor Hardware Settlement",WIRE-EQ-901,-28500.00`,
    ].join('\n');

    await submitCsvText(`sample-statement-${today}.csv`, sampleCsv);
  };

  const updateRow = async (
    rowId: number,
    patch: Partial<{ action: ReconAction; suggested_category: string }>
  ) => {
    if (!activeBatch || activeBatch.status !== 'preview') return;
    try {
      const res = await apiClient.patch<{ row: StagedRow; summary: ReconBatchSummary }>(
        `/reconciliation/batches/${activeBatch.id}/rows/${rowId}`,
        patch
      );
      setRows((prev) => prev.map((r) => (r.id === rowId ? res.row : r)));
      setSummary(res.summary);
    } catch (err) {
      pushToast({
        title: 'Failed to update row',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    }
  };

  const commitActiveBatch = async () => {
    if (!activeBatch || activeBatch.status !== 'preview') return;
    setCommitting(true);
    try {
      const res = await apiClient.post<BatchResponse>(
        `/reconciliation/batches/${activeBatch.id}/commit`,
        {}
      );
      setActiveBatch(res.batch);
      setRows(res.rows);
      setSummary(res.summary);
      window.dispatchEvent(new CustomEvent('aurelis:ledger-updated'));
      void loadSummary();
      pushToast({
        title: 'Reconciliation committed to ledger',
        description: `${res.batch.posted_count} entry(s) posted · ${res.batch.matched_duplicates} duplicate(s) skipped`,
      });
    } catch (err) {
      pushToast({
        title: 'Commit failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setCommitting(false);
    }
  };

  const discardActiveBatch = async () => {
    if (!activeBatch) return;
    if (activeBatch.status === 'preview') {
      try {
        await apiClient.delete(`/reconciliation/batches/${activeBatch.id}`);
        void loadSummary();
      } catch {
        // Ignore cleanup failure
      }
    }
    setActiveBatch(null);
    setRows([]);
    setSummary(null);
    setAlertSent(false);
  };

  const openHistoryBatch = async (batchId: number) => {
    try {
      const res = await apiClient.get<BatchResponse>(`/reconciliation/batches/${batchId}`);
      setActiveBatch(res.batch);
      setRows(res.rows);
      setSummary(res.summary);
      setRowFilter('all');
      setShowHistory(false);
      setAlertSent(false);
    } catch {
      pushToast({ title: 'Unable to load batch details', variant: 'error' });
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newRulePattern.trim().length < 2 || newRuleCategory.trim().length < 2) return;
    try {
      const res = await apiClient.post<{ rule: ReconRule }>('/reconciliation/rules', {
        pattern: newRulePattern.trim(),
        category: newRuleCategory.trim(),
        flow_type: newRuleFlow,
      });
      setRules((prev) => [res.rule, ...prev]);
      setNewRulePattern('');
      pushToast({ title: 'Categorization rule saved' });
    } catch (err) {
      pushToast({
        title: 'Could not save rule',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    }
  };

  const toggleRule = async (rule: ReconRule) => {
    try {
      const res = await apiClient.patch<{ rule: ReconRule }>(`/reconciliation/rules/${rule.id}`, {
        is_active: rule.is_active !== 1,
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? res.rule : r)));
    } catch {
      pushToast({ title: 'Could not toggle rule', variant: 'error' });
    }
  };

  const deleteRule = async (ruleId: number) => {
    try {
      await apiClient.delete(`/reconciliation/rules/${ruleId}`);
      setRules((prev) => prev.filter((r) => r.id !== ruleId));
    } catch {
      pushToast({ title: 'Could not delete rule', variant: 'error' });
    }
  };

  const sendExceptionAlertViaGmail = async () => {
    if (!activeBatch || !summary) return;
    const recipient = gmailSync?.googleUser?.email || user?.email;
    if (!gmailSync?.accessToken || !recipient) {
      pushToast({
        title: 'Connect Gmail to email exception alerts',
        description: 'Sign in with Google Workspace to send alerts directly from your account.',
      });
      return;
    }

    setSendingAlert(true);
    try {
      const excRows = rows.filter((r) => r.is_exception === 1);
      const lines = excRows.slice(0, 10).map(
        (r) =>
          `• ${r.occurred_at} | ${r.description} | ${r.flow_type === 'inflow' ? '+' : '-'}${formatCentsExact(
            r.amount_cents,
            currency
          )} — ${r.exception_reason || 'Needs review'}`
      );
      await sendGmailMessage(gmailSync.accessToken, {
        to: recipient,
        subject: `[Auvrenta] Bank Reconciliation Exceptions: ${activeBatch.filename}`,
        body: [
          `Bank reconciliation exception report for ${activeBatch.account_name || 'Ledger Account'}.`,
          `Statement: ${activeBatch.filename}`,
          `Total Rows: ${summary.total_rows}`,
          `Auto-Matched Duplicates: ${summary.duplicate_count}`,
          `Flagged Exceptions: ${summary.exception_count}`,
          '',
          lines.length > 0 ? 'Exceptions requiring review:' : 'All rows reconciled cleanly.',
          ...lines,
          '',
          'Open Analytics → Bank Statement Reconciliation in Auvrenta to resolve or override any entry.',
        ].join('\n'),
      });
      setAlertSent(true);
      pushToast({ title: 'Exception alert sent via Gmail', description: `Sent to ${recipient}` });
    } catch (err) {
      pushToast({
        title: 'Failed to send Gmail alert',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setSendingAlert(false);
    }
  };

  const filteredRows = useMemo(() => {
    if (rowFilter === 'post') return rows.filter((r) => r.action === 'post');
    if (rowFilter === 'duplicates') return rows.filter((r) => r.action === 'skip_duplicate');
    if (rowFilter === 'exceptions') return rows.filter((r) => r.is_exception === 1);
    if (rowFilter === 'skipped') return rows.filter((r) => r.action === 'skip');
    return rows;
  }, [rowFilter, rows]);

  const activeAccountCurrency =
    accounts.find((a) => a.id === (activeBatch?.account_id ?? selectedAccountId))?.currency || currency;

  return (
    <MotionCard
      index={3}
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6"
    >
      <div id="bank-reconciliation" data-testid="bank-reconciliation-panel" className="space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">
                Bank Statement CSV Import &amp; Reconciliation
              </h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                Auto-match ledger duplicates, apply categorization rules, review exceptions, and commit clean entries.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="recon-rules-toggle"
              onClick={() => {
                setShowRules((v) => !v);
                setShowHistory(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium border transition-colors ${
                showRules
                  ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                  : 'bg-[#F5F5F3] dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/70 dark:hover:bg-[#2A2A2A]'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              Rules ({rules.filter((r) => r.is_active === 1).length})
            </button>

            <button
              type="button"
              data-testid="recon-history-toggle"
              onClick={() => {
                setShowHistory((v) => !v);
                setShowRules(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium border transition-colors ${
                showHistory
                  ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                  : 'bg-[#F5F5F3] dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/70 dark:hover:bg-[#2A2A2A]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Batches ({batches.length})
            </button>
          </div>
        </div>

        {/* Collapsible Rule Manager */}
        {showRules && (
          <div
            data-testid="recon-rules-panel"
            className="rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">Auto-Categorization Rules</p>
              <button
                type="button"
                onClick={() => setShowRules(false)}
                className="text-[#636363] hover:text-[#171717] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleAddRule(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                data-testid="recon-rule-pattern"
                placeholder="Keyword (e.g. Datadog, Stripe)"
                value={newRulePattern}
                onChange={(e) => setNewRulePattern(e.target.value)}
                className="sm:col-span-4 rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                data-testid="recon-rule-category"
                list="recon-categories"
                placeholder="Category"
                value={newRuleCategory}
                onChange={(e) => setNewRuleCategory(e.target.value)}
                className="sm:col-span-4 rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs"
              />
              <AppSelect
                value={newRuleFlow}
                onChange={(e) => setNewRuleFlow(e.target.value as ReconRuleFlow)}
                className="sm:col-span-2 rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs"
              >
                <option value="any">Any flow</option>
                <option value="outflow">Outflow</option>
                <option value="inflow">Inflow</option>
              </AppSelect>
              <button
                type="submit"
                data-testid="recon-rule-add-btn"
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-3 py-1.5 text-xs font-medium hover:opacity-90"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>

            {rules.length === 0 ? (
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                No custom rules yet. Built-in merchant heuristics (Payroll, AWS, Lease, Advisory, Yield) and active Gmail vendor rules apply automatically.
              </p>
            ) : (
              <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030] rounded-lg border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919]">
                {rules.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => void toggleRule(r)}
                        className={`w-2 h-2 rounded-full shrink-0 ${r.is_active === 1 ? 'bg-[#186F50]' : 'bg-[#A3A3A3]'}`}
                        title={r.is_active === 1 ? 'Active rule (click to pause)' : 'Paused rule (click to enable)'}
                      />
                      <span className="font-mono-num font-semibold truncate">&ldquo;{r.pattern}&rdquo;</span>
                      <span className="text-[#636363] dark:text-[#A3A3A3]">→</span>
                      <span className="truncate">{r.category}</span>
                      <span className="text-[10px] text-[#636363] dark:text-[#A3A3A3]">({r.flow_type})</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                        {r.match_count ?? 0} hits
                      </span>
                      <button
                        type="button"
                        onClick={() => void deleteRule(r.id)}
                        className="text-[#636363] hover:text-[#B83232]"
                        aria-label={`Delete rule ${r.pattern}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Batch History */}
        {showHistory && (
          <div className="rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">Recent Statement Batches</p>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="text-[#636363] hover:text-[#171717] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {batches.length === 0 ? (
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">No bank statement batches uploaded yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F5F5F3]/60 dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3]">
                    <tr>
                      <th className="py-2 px-3 font-medium">Statement</th>
                      <th className="py-2 px-3 font-medium">Account</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium text-right">Posted / Dup / Exc</th>
                      <th className="py-2 px-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                    {batches.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2 px-3 font-medium truncate max-w-[200px]">{b.filename}</td>
                        <td className="py-2 px-3 text-[#636363] dark:text-[#A3A3A3]">{b.account_name}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-flex rounded-lg px-2 py-0.5 text-[10px] font-medium ${
                              b.status === 'completed'
                                ? 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A]'
                                : 'bg-[#8F610C]/15 text-[#8F610C] dark:bg-[#E6BD72]/15 dark:text-[#E6BD72]'
                            }`}
                          >
                            {b.status === 'completed' ? 'Completed' : 'Preview'}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono-num text-right">
                          {b.posted_count} / {b.matched_duplicates} / {b.exceptions_count}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => void openHistoryBatch(b.id)}
                            className="text-[#186F50] dark:text-[#54C99A] font-medium hover:underline"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Upload Dropzone when no batch is open */}
        {!activeBatch && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              void handleFileSelected(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-xl border border-dashed p-5 transition-colors flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
              dragActive
                ? 'border-[#186F50] bg-[#186F50]/5'
                : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/50 dark:bg-[#222222]/40'
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">Target Ledger Account:</span>
                <AppSelect
                  data-testid="recon-account-select"
                  value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(Number(e.target.value))}
                  className="rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatCents(a.balance_cents, a.currency)})
                    </option>
                  ))}
                </AppSelect>
              </div>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Drop a bank or corporate card <span className="font-mono-num">.csv</span> export (max 250 KB, up to 500 rows). Supports Date, Description, Reference, Amount, or Debit/Credit columns.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                data-testid="recon-file-input"
                onChange={(e) => void handleFileSelected(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Parsing...' : 'Upload CSV'}
              </button>
              <button
                type="button"
                disabled={uploading}
                data-testid="recon-load-sample-btn"
                onClick={() => void loadSampleStatement()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222] disabled:opacity-50"
              >
                Load Sample CSV
              </button>
            </div>
          </div>
        )}

        {/* Active Reconciliation Review & Drill-Down */}
        {activeBatch && summary && (
          <div className="space-y-4">
            {/* Batch Header Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{activeBatch.filename}</span>
                <span className="text-[#636363] dark:text-[#A3A3A3]">→</span>
                <span className="font-medium">{activeBatch.account_name}</span>
                <span
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold ${
                    activeBatch.status === 'completed'
                      ? 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A]'
                      : 'bg-[#8F610C]/15 text-[#8F610C] dark:bg-[#E6BD72]/15 dark:text-[#E6BD72]'
                  }`}
                >
                  {activeBatch.status === 'completed' ? 'Committed' : 'Staging Preview'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void discardActiveBatch()}
                className="inline-flex items-center gap-1 text-[#636363] hover:text-[#171717] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
                {activeBatch.status === 'preview' ? 'Discard' : 'Close'}
              </button>
            </div>

            {/* 4 Compact Summary KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-4">
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Statement Rows</p>
                <p className="text-xl font-semibold font-mono-num mt-1">{summary.total_rows}</p>
                <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  {summary.auto_categorized_count} auto-categorized
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-4">
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
                  {activeBatch.status === 'completed' ? 'Posted to Ledger' : 'Ready to Post'}
                </p>
                <p className="text-xl font-semibold font-mono-num text-[#186F50] dark:text-[#54C99A] mt-1">
                  {summary.to_post_count}
                </p>
                <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Net {summary.net_post_cents >= 0 ? '+' : ''}
                  {formatCents(summary.net_post_cents, activeAccountCurrency)}
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-4">
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Auto-Matched Duplicates</p>
                <p className="text-xl font-semibold font-mono-num mt-1">{summary.duplicate_count}</p>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  {activeBatch.status === 'completed' ? 'Excluded from ledger' : 'Skipped by default'}
                </p>
              </div>
              <div
                className={`rounded-xl border p-4 ${
                  summary.exception_count > 0
                    ? 'bg-[#8F610C]/10 dark:bg-[#E6BD72]/10 border-[#8F610C]/35 dark:border-[#E6BD72]/35'
                    : 'bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border-[#E6E6E3] dark:border-[#303030]'
                }`}
              >
                <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Flagged Exceptions</p>
                <p
                  className={`text-xl font-semibold font-mono-num mt-1 ${
                    summary.exception_count > 0 ? 'text-[#8F610C] dark:text-[#E6BD72]' : ''
                  }`}
                >
                  {summary.exception_count}
                </p>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  {summary.exception_count > 0 ? 'Review or send alert' : 'No exceptions'}
                </p>
              </div>
            </div>

            {/* Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1">
                {(
                  [
                    { id: 'all', label: `All (${rows.length})` },
                    { id: 'post', label: `To Post (${summary.to_post_count})` },
                    { id: 'duplicates', label: `Duplicates (${summary.duplicate_count})` },
                    { id: 'exceptions', label: `Exceptions (${summary.exception_count})` },
                    { id: 'skipped', label: `Skipped (${summary.skipped_count})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`recon-filter-${tab.id}`}
                    onClick={() => setRowFilter(tab.id)}
                    className={`rounded-[8px] px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      rowFilter === tab.id
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {summary.exception_count > 0 && (
                  <button
                    type="button"
                    disabled={sendingAlert || alertSent}
                    data-testid="recon-send-gmail-alert-btn"
                    onClick={() => {
                      if (!gmailSync?.accessToken) {
                        void gmailSync?.connectGoogle(true);
                        return;
                      }
                      void sendExceptionAlertViaGmail();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-60"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {alertSent
                      ? 'Alert Sent'
                      : sendingAlert
                        ? 'Sending...'
                        : gmailSync?.accessToken
                          ? 'Alert Exceptions via Gmail'
                          : 'Connect Gmail for Alerts'}
                  </button>
                )}

                {activeBatch.status === 'preview' && (
                  <button
                    type="button"
                    disabled={committing || summary.to_post_count === 0}
                    data-testid="recon-commit-btn"
                    onClick={() => void commitActiveBatch()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#186F50] text-white px-4 py-2 text-xs font-medium hover:bg-[#145C42] disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {committing ? 'Posting...' : `Commit ${summary.to_post_count} to Ledger`}
                  </button>
                )}
              </div>
            </div>

            {/* Drill-Down Rows Table */}
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F5F5F3]/80 dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] sticky top-0 z-10">
                    <tr className="border-b border-[#E6E6E3] dark:border-[#303030]">
                      <th className="py-2.5 px-3 font-medium">Date</th>
                      <th className="py-2.5 px-3 font-medium">Description &amp; Match Status</th>
                      <th className="py-2.5 px-3 font-medium">Category</th>
                      <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                      <th className="py-2.5 px-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                    {filteredRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[#636363] dark:text-[#A3A3A3]">
                          No statement rows match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredRows.map((row) => {
                        const isIn = row.flow_type === 'inflow';
                        const isLocked = activeBatch.status === 'completed';
                        return (
                          <tr
                            key={row.id}
                            data-testid={`recon-row-${row.row_index}`}
                            className={`transition-colors ${
                              row.action === 'skip_duplicate'
                                ? 'bg-[#F5F5F3]/40 dark:bg-[#222222]/30 opacity-80'
                                : row.is_exception === 1
                                  ? 'bg-[#8F610C]/8 dark:bg-[#E6BD72]/8'
                                  : 'hover:bg-[#F5F5F3]/50 dark:hover:bg-[#222222]/40'
                            }`}
                          >
                            <td className="py-2.5 px-3 font-mono-num whitespace-nowrap text-[#636363] dark:text-[#A3A3A3]">
                              {row.occurred_at}
                            </td>
                            <td className="py-2.5 px-3 min-w-[220px]">
                              <p className="font-medium text-[#171717] dark:text-[#F5F5F5]">
                                {row.description}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                                {row.reference_code && (
                                  <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                                    {row.reference_code}
                                  </span>
                                )}
                                {row.matched_ref_code && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-[#171717]/[0.07] dark:bg-white/10 px-1.5 py-0.5 font-mono-num">
                                    Match: {row.matched_ref_code} ({row.match_confidence}%)
                                  </span>
                                )}
                                {row.applied_rule_label && (
                                  <span className="inline-flex rounded-md bg-[#186F50]/12 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A] px-1.5 py-0.5 font-medium">
                                    {row.applied_rule_label}
                                  </span>
                                )}
                                {row.is_exception === 1 && (
                                  <span className="inline-flex items-center gap-1 text-[#8F610C] dark:text-[#E6BD72] font-medium">
                                    <AlertTriangle className="w-3 h-3" />
                                    {row.exception_reason || 'Needs review'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {isLocked ? (
                                <span className="text-[#636363] dark:text-[#A3A3A3]">
                                  {row.suggested_category}
                                </span>
                              ) : (
                                <input
                                  type="text"
                                  list="recon-categories"
                                  aria-label={`Category for ${row.description}`}
                                  defaultValue={row.suggested_category}
                                  onBlur={(e) => {
                                    const next = e.target.value.trim();
                                    if (next && next !== row.suggested_category) {
                                      void updateRow(row.id, { suggested_category: next });
                                    }
                                  }}
                                  className="w-36 rounded-md bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2 py-1 text-[11px]"
                                />
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono-num font-semibold text-right whitespace-nowrap ${
                                isIn
                                  ? 'text-[#186F50] dark:text-[#54C99A]'
                                  : 'text-[#B83232] dark:text-[#F07878]'
                              }`}
                            >
                              <span className="inline-flex items-center justify-end gap-0.5">
                                {isIn ? (
                                  <ArrowDownLeft className="w-3 h-3" />
                                ) : (
                                  <ArrowUpRight className="w-3 h-3" />
                                )}
                                {isIn ? '+' : '−'}
                                {formatCentsExact(row.amount_cents, activeAccountCurrency)}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {isLocked ? (
                                <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                                  {row.action === 'post'
                                    ? 'Posted'
                                    : row.action === 'skip_duplicate'
                                      ? 'Duplicate'
                                      : 'Skipped'}
                                </span>
                              ) : (
                                <AppSelect
                                  aria-label={`Action for ${row.description}`}
                                  value={row.action}
                                  onChange={(e) =>
                                    void updateRow(row.id, { action: e.target.value as ReconAction })
                                  }
                                  className="rounded-md bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2 py-1 text-[11px] font-medium"
                                >
                                  <option value="post">Post</option>
                                  <option value="skip_duplicate">Skip (Dup)</option>
                                  <option value="skip">Skip</option>
                                </AppSelect>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        <datalist id="recon-categories">
          {CATEGORY_SUGGESTIONS.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
    </MotionCard>
  );
}
