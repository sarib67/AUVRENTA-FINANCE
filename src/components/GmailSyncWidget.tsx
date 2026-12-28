import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowUpRight,
  CheckCircle2,
  FileText,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { Account, GmailSyncedDocument } from '../types';
import { useGmailSync } from '../context/GmailSyncContext';
import { formatCentsExact } from '../utils/finance';
import { GoogleSignInButton } from './GoogleSignInButton';
import { AppSelect } from './AppSelect';

interface GmailSyncWidgetProps {
  accounts: Account[];
  currency: string;
  span?: number;
}

type DocFilter = 'all' | 'invoice' | 'receipt' | 'pdf' | 'pending';

export function GmailSyncWidget({ accounts, currency, span = 12 }: GmailSyncWidgetProps) {
  const {
    googleUser,
    accessToken,
    needsAuth,
    isConnectingGoogle,
    syncedItems,
    loadingSynced,
    syncingEmails,
    lastSyncedAt,
    connectGoogle,
    syncFinancialEmails,
    updateSyncedDoc,
    postSyncedToLedger,
    deleteSyncedDoc,
    autoPostRules,
    createAutoPostRule,
    updateAutoPostRule,
    deleteAutoPostRule,
  } = useGmailSync();

  const [filter, setFilter] = useState<DocFilter>('all');
  const [selectedAccounts, setSelectedAccounts] = useState<Record<number, number>>({});
  const [postingId, setPostingId] = useState<number | null>(null);
  const [editingAmounts, setEditingAmounts] = useState<Record<number, string>>({});

  const [showRulesDrawer, setShowRulesDrawer] = useState(false);
  const [ruleVendor, setRuleVendor] = useState('');
  const [ruleAccountId, setRuleAccountId] = useState<number>(accounts[0]?.id ?? 0);
  const [ruleFlow, setRuleFlow] = useState<'outflow' | 'inflow'>('outflow');
  const [ruleCategory, setRuleCategory] = useState('Cloud & Infrastructure');
  const [ruleMaxCap, setRuleMaxCap] = useState('2500');
  const [savingRule, setSavingRule] = useState(false);

  const defaultAccountId = accounts[0]?.id ?? 0;

  useEffect(() => {
    if (defaultAccountId > 0 && ruleAccountId === 0) {
      setRuleAccountId(defaultAccountId);
    }
  }, [defaultAccountId, ruleAccountId]);

  useEffect(() => {
    if (defaultAccountId === 0) return;
    setSelectedAccounts((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const item of syncedItems) {
        if (!next[item.id]) {
          next[item.id] = defaultAccountId;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [syncedItems, defaultAccountId]);

  const filteredItems = useMemo(() => {
    return syncedItems.filter((item) => {
      if (filter === 'invoice') return item.document_kind === 'invoice';
      if (filter === 'receipt') return item.document_kind === 'receipt' || item.document_kind === 'confirmation';
      if (filter === 'pdf') return item.source_type === 'pdf';
      if (filter === 'pending') return item.imported_tx_id === null;
      return true;
    });
  }, [syncedItems, filter]);

  const pendingCount = useMemo(
    () => syncedItems.filter((item) => item.imported_tx_id === null).length,
    [syncedItems]
  );

  const handleImport = async (item: GmailSyncedDocument) => {
    const accountId = selectedAccounts[item.id] ?? defaultAccountId;
    if (!accountId) return;
    const rawOverride = editingAmounts[item.id];
    const overrideCents =
      rawOverride !== undefined && Number(rawOverride) > 0
        ? Math.round(Number(rawOverride) * 100)
        : undefined;

    setPostingId(item.id);
    try {
      await postSyncedToLedger(item.id, accountId, overrideCents ? { amount_cents: overrideCents } : undefined);
    } finally {
      setPostingId(null);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const acctId = ruleAccountId || defaultAccountId;
    if (!ruleVendor.trim() || !acctId) return;
    setSavingRule(true);
    try {
      const capNum = Number(ruleMaxCap);
      const maxCents = Number.isFinite(capNum) && capNum > 0 ? Math.round(capNum * 100) : 0;
      const created = await createAutoPostRule({
        vendor_pattern: ruleVendor.trim(),
        target_account_id: acctId,
        default_category: ruleCategory.trim() || (ruleFlow === 'inflow' ? 'Client Retainer' : 'Operating Expense'),
        flow_type: ruleFlow,
        max_amount_cents: maxCents,
        is_active: true,
      });
      if (created) {
        setRuleVendor('');
      }
    } finally {
      setSavingRule(false);
    }
  };

  const prefillRuleFromDoc = (item: GmailSyncedDocument) => {
    setRuleVendor(item.vendor);
    setRuleFlow(item.flow_type);
    setRuleCategory(item.category);
    setRuleAccountId(selectedAccounts[item.id] ?? defaultAccountId);
    const suggestedCap = item.amount_cents > 0 ? Math.ceil((item.amount_cents / 100) * 1.25 / 100) * 100 : 2500;
    setRuleMaxCap(String(suggestedCap));
    setShowRulesDrawer(true);
  };

  const activeRuleCount = autoPostRules.filter((r) => r.is_active === 1).length;

  return (
    <div
      data-testid="gmail-sync-widget"
      className="h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between gap-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
            <Mail className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
            <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">Gmail Treasury Sync</span>
            {googleUser?.email && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{googleUser.email}</span>
              </>
            )}
          </div>
          <h2 className="text-base font-semibold tracking-[-0.015em]">
            Financial Confirmations, Invoices &amp; PDF Statements
          </h2>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Automatically ingests invoices, receipts, and PDF attachments to sync your ledger and 12-month forecaster.
            {lastSyncedAt ? ` Last scanned ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {accessToken && !needsAuth ? (
            <button
              type="button"
              disabled={syncingEmails}
              data-testid="widget-sync-gmail-btn"
              onClick={() => void syncFinancialEmails()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingEmails ? 'animate-spin' : ''}`} />
              <span>{syncingEmails ? 'Scanning...' : 'Sync Gmail & PDFs'}</span>
            </button>
          ) : (
            <GoogleSignInButton
              disabled={isConnectingGoogle}
              onClick={() => void connectGoogle(true)}
              label={isConnectingGoogle ? 'Connecting...' : 'Sign in with Google'}
              testId="widget-google-signin-btn"
            />
          )}

          <button
            type="button"
            data-testid="toggle-autopost-rules-btn"
            aria-expanded={showRulesDrawer}
            onClick={() => setShowRulesDrawer((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              showRulesDrawer
                ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                : 'border-[#E6E6E3] dark:border-[#303030] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Auto-Post Rules ({activeRuleCount})</span>
          </button>

          <Link
            to="/mail"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            <span>Open Mail</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Auto-Post Rules Drawer */}
      {showRulesDrawer && (
        <div
          data-testid="gmail-autopost-rules-panel"
          className="rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/70 border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold">Trusted Recurring Vendor Auto-Post Rules</h3>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Matching emails synced from Gmail automatically post into your ledger when under the safety cap.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateRule} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-end">
            <label className="lg:col-span-3 space-y-1">
              <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Vendor / Subject Match</span>
              <input
                required
                data-testid="rule-vendor-input"
                value={ruleVendor}
                onChange={(e) => setRuleVendor(e.target.value)}
                placeholder="e.g. AWS, Stripe, Vercel"
                className="w-full rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs"
              />
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Category</span>
              <input
                value={ruleCategory}
                onChange={(e) => setRuleCategory(e.target.value)}
                placeholder="Cloud & Infrastructure"
                className="w-full rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs"
              />
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Flow</span>
              <AppSelect
                value={ruleFlow}
                onChange={(e) => setRuleFlow(e.target.value as 'outflow' | 'inflow')}
                className="w-full rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs"
              >
                <option value="outflow">Expense (Outflow)</option>
                <option value="inflow">Income (Inflow)</option>
              </AppSelect>
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Target Account</span>
              <AppSelect
                required
                value={ruleAccountId || defaultAccountId}
                onChange={(e) => setRuleAccountId(Number(e.target.value))}
                className="w-full rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs"
              >
                {accounts.length === 0 ? (
                  <option value={0}>Create account first</option>
                ) : (
                  accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))
                )}
              </AppSelect>
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Max Cap ({currency})</span>
              <input
                type="number"
                min={0}
                step="10"
                data-testid="rule-cap-input"
                value={ruleMaxCap}
                onChange={(e) => setRuleMaxCap(e.target.value)}
                placeholder="0 = no cap"
                className="w-full rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-mono-num"
              />
            </label>
            <button
              type="submit"
              data-testid="save-autopost-rule-btn"
              disabled={savingRule || accounts.length === 0 || !ruleVendor.trim()}
              className="lg:col-span-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-1.5 text-xs font-semibold disabled:opacity-45 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>

          {autoPostRules.length === 0 ? (
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] pt-1">
              No trusted vendor rules configured yet. Add one above or click &ldquo;Trust Vendor&rdquo; on any synced row below.
            </p>
          ) : (
            <ul className="divide-y divide-[#E6E6E3] dark:divide-[#303030] pt-1">
              {autoPostRules.map((rule) => (
                <li key={rule.id} data-testid={`autopost-rule-row-${rule.id}`} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">{rule.vendor_pattern}</span>
                    <span className="text-[#636363] dark:text-[#A3A3A3]">
                      {' '}
                      → {rule.account_name || `Account #${rule.target_account_id}`} · {rule.default_category} · {rule.flow_type}
                      {rule.max_amount_cents > 0 ? ` · cap ${formatCentsExact(rule.max_amount_cents, currency)}` : ' · no cap'}
                      {rule.auto_posted_count > 0 ? ` · ${rule.auto_posted_count} auto-posted` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.is_active === 1}
                      onClick={() => void updateAutoPostRule(rule.id, { is_active: rule.is_active !== 1 })}
                      className={`rounded-lg px-2.5 py-0.5 text-[11px] font-medium border transition-colors ${
                        rule.is_active === 1
                          ? 'bg-[#186F50]/10 text-[#186F50] border-[#186F50]/30 dark:text-[#54C99A]'
                          : 'text-[#636363] border-[#E6E6E3] dark:border-[#303030]'
                      }`}
                    >
                      {rule.is_active === 1 ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete rule for ${rule.vendor_pattern}`}
                      onClick={() => void deleteAutoPostRule(rule.id)}
                      className="p-1 rounded-lg text-[#636363] hover:text-[#B83232] dark:hover:text-[#F07878]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Filter Bar */}
      {syncedItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E6E3] dark:border-[#303030]">
          <div
            role="group"
            aria-label="Filter synced documents"
            className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030]"
          >
            {(
              [
                { id: 'all', label: `All (${syncedItems.length})` },
                { id: 'invoice', label: 'Invoices' },
                { id: 'receipt', label: 'Receipts' },
                { id: 'pdf', label: 'PDFs' },
                { id: 'pending', label: `Pending (${pendingCount})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num tabular-nums">
            {pendingCount} ready to import
          </span>
        </div>
      )}

      {/* Body */}
      {loadingSynced && syncedItems.length === 0 ? (
        <div className="space-y-2.5 py-4" aria-busy="true">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="h-12 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
          ))}
        </div>
      ) : syncedItems.length === 0 ? (
        <div className="min-h-[160px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6 py-6 gap-2.5">
          <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
            {accessToken ? 'No Gmail invoices or confirmations synced yet' : 'Connect Gmail to ingest invoices & receipts'}
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md">
            {accessToken
              ? 'Click "Sync Gmail & PDFs" above to extract vendor totals, PDF invoice attachments, and payment confirmations.'
              : 'Authorize read and send access with Google Workspace to auto-parse billing confirmations and attach PDF statements directly to your ledger.'}
          </p>
        </div>
      ) : filteredItems.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
          No synced records match the selected filter.
        </p>
      ) : (
        <ul className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
          {filteredItems.slice(0, span >= 8 ? 6 : 4).map((item) => {
            const isCredit = item.flow_type === 'inflow';
            const isPosted = item.imported_tx_id !== null;
            const amountValueMajor =
              editingAmounts[item.id] !== undefined
                ? editingAmounts[item.id]
                : item.amount_cents > 0
                  ? String((item.amount_cents / 100).toFixed(2))
                  : '';

            return (
              <li
                key={item.id}
                data-testid={`gmail-synced-row-${item.id}`}
                className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                    <span className="truncate">{item.title}</span>
                    {item.source_type === 'pdf' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]">
                        <FileText className="w-3 h-3" />
                        PDF
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] truncate">
                    {item.vendor} · {item.category} · {item.document_kind} · {item.occurred_at.slice(0, 10)}
                    {item.ai_parsed === 1 ? ' · AI parsed' : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {/* Amount display or inline override when 0 */}
                  {item.amount_cents > 0 && editingAmounts[item.id] === undefined ? (
                    <span
                      className={`text-sm font-mono-num tabular-nums font-semibold ${
                        isCredit ? 'text-[#186F50] dark:text-[#54C99A]' : 'text-[#171717] dark:text-[#F5F5F5]'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatCentsExact(item.amount_cents, item.currency || currency)}
                    </span>
                  ) : (
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="Amount"
                      value={amountValueMajor}
                      onChange={(e) =>
                        setEditingAmounts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      className="w-24 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2 py-1 text-xs font-mono-num tabular-nums"
                    />
                  )}

                  {isPosted ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#186F50] dark:text-[#54C99A] whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Posted to Ledger
                    </span>
                  ) : accounts.length === 0 ? (
                    <Link
                      to="/accounts"
                      className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-1 text-[11px] font-medium whitespace-nowrap hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                    >
                      Add Account First
                    </Link>
                  ) : (
                    <>
                      <label className="inline-flex items-center gap-1 text-[11px] text-[#636363] dark:text-[#A3A3A3] cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={item.include_in_forecast === 1}
                          onChange={(e) =>
                            void updateSyncedDoc(item.id, { include_in_forecast: e.target.checked })
                          }
                        />
                        <span>Forecast</span>
                      </label>

                      <AppSelect
                        aria-label={`Target account for ${item.title}`}
                        value={selectedAccounts[item.id] ?? defaultAccountId}
                        onChange={(e) =>
                          setSelectedAccounts((prev) => ({
                            ...prev,
                            [item.id]: Number(e.target.value),
                          }))
                        }
                        className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] font-medium max-w-[140px]"
                      >
                        {accounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                          </option>
                        ))}
                      </AppSelect>

                      <button
                        type="button"
                        data-testid={`trust-vendor-btn-${item.id}`}
                        onClick={() => prefillRuleFromDoc(item)}
                        className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] font-medium whitespace-nowrap hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                      >
                        Trust Vendor
                      </button>

                      <button
                        type="button"
                        disabled={
                          postingId === item.id ||
                          (item.amount_cents <= 0 && !(Number(editingAmounts[item.id]) > 0))
                        }
                        data-testid={`import-synced-btn-${item.id}`}
                        onClick={() => void handleImport(item)}
                        className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-40"
                      >
                        {postingId === item.id ? 'Posting...' : 'Import to Ledger'}
                      </button>

                      <button
                        type="button"
                        aria-label={`Remove ${item.title}`}
                        onClick={() => void deleteSyncedDoc(item.id)}
                        className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] hover:text-[#B83232] dark:hover:text-[#F07878] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
