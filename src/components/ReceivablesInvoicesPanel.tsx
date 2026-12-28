import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  FilePlus2,
  Mail,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import type { Account, Client, ClientInvoice, InvoiceLineItem, InvoicesSummary } from '../types';
import { formatCentsExact } from '../utils/finance';
import { buildClientInvoiceEmail } from '../utils/gmpHelpers';
import type { CounterpartyRiskAssessment, ReceivablesRiskPortfolioSummary } from '../utils/receivablesRisk';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useGmailSyncOptional } from '../context/GmailSyncContext';
import { GoogleSignInButton } from './GoogleSignInButton';
import { FocusStage, MotionCard } from './MotionPrimitives';
import { SplitConfirmButton } from './OpticalGlass';
import { FieldLabel } from './FormPrimitives';
import { AppSelect } from './AppSelect';

interface ReceivablesInvoicesPanelProps {
  accounts: Account[];
  currency: string;
  initialClientId?: number | null;
  onLedgerUpdated: () => Promise<void>;
}

const EMPTY_SUMMARY: InvoicesSummary = {
  total_outstanding_cents: 0,
  overdue_cents: 0,
  draft_cents: 0,
  collected_cents: 0,
  open_count: 0,
  overdue_count: 0,
  total_count: 0,
};

const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'CHF'] as const;

interface DraftLineItem {
  description: string;
  quantity: string;
  unitPrice: string;
}

function defaultDueDate(daysAhead = 30): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function ReceivablesInvoicesPanel({
  accounts,
  currency,
  initialClientId,
  onLedgerUpdated,
}: ReceivablesInvoicesPanelProps) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const gmailSync = useGmailSyncOptional();

  const [invoices, setInvoices] = useState<ClientInvoice[]>([]);
  const [summary, setSummary] = useState<InvoicesSummary>(EMPTY_SUMMARY);
  const [clients, setClients] = useState<Client[]>([]);
  const [riskSummary, setRiskSummary] = useState<ReceivablesRiskPortfolioSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'sent' | 'overdue' | 'paid'>('all');

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ClientInvoice | null>(null);
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invCurrency, setInvCurrency] = useState<string>(
    SUPPORTED_CURRENCIES.includes(currency as (typeof SUPPORTED_CURRENCIES)[number]) ? currency : 'USD'
  );
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => defaultDueDate(30));
  const [targetAccountId, setTargetAccountId] = useState<number>(accounts[0]?.id ?? 0);
  const [taxRatePct, setTaxRatePct] = useState('0');
  const [notes, setNotes] = useState('');
  const [lineItems, setLineItems] = useState<DraftLineItem[]>([
    { description: 'Advisory & Treasury Services', quantity: '1', unitPrice: '2500.00' },
  ]);
  const [saving, setSaving] = useState(false);

  // Send via Gmail confirmation modal state
  const [sendTarget, setSendTarget] = useState<ClientInvoice | null>(null);
  const [sendTo, setSendTo] = useState('');
  const [sendSubject, setSendSubject] = useState('');
  const [sendBody, setSendBody] = useState('');
  const [sendingGmail, setSendingGmail] = useState(false);

  // Mark paid modal state
  const [payTarget, setPayTarget] = useState<ClientInvoice | null>(null);
  const [payAccountId, setPayAccountId] = useState<number>(0);
  const [payMethod, setPayMethod] = useState('Wire Transfer');
  const [markingPaid, setMarkingPaid] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [invRes, clientRes, riskRes] = await Promise.all([
        apiClient.get<{ invoices: ClientInvoice[]; summary: InvoicesSummary }>('/invoices'),
        apiClient.get<{ clients: Client[] }>('/clients').catch(() => ({ clients: [] })),
        apiClient.get<ReceivablesRiskPortfolioSummary>('/analytics/credit-risk').catch(() => null),
      ]);
      setInvoices(invRes.invoices ?? []);
      setSummary(invRes.summary ?? EMPTY_SUMMARY);
      setClients(clientRes.clients ?? []);
      setRiskSummary(riskRes);
    } catch {
      pushToast({ title: 'Unable to load invoices', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (accounts.length > 0 && targetAccountId === 0) {
      setTargetAccountId(accounts[0].id);
    }
  }, [accounts, targetAccountId]);

  const openCreate = useCallback(
    (prefillClient?: Client | null) => {
      setEditing(null);
      setSelectedClientId(prefillClient ? String(prefillClient.id) : '');
      setClientName(prefillClient ? prefillClient.company || prefillClient.name : '');
      setClientEmail(prefillClient?.email || '');
      setInvoiceNumber('');
      setInvCurrency(
        SUPPORTED_CURRENCIES.includes(currency as (typeof SUPPORTED_CURRENCIES)[number]) ? currency : 'USD'
      );
      setIssueDate(new Date().toISOString().slice(0, 10));
      setDueDate(defaultDueDate(30));
      setTargetAccountId(accounts[0]?.id ?? 0);
      setTaxRatePct('0');
      setNotes('');
      setLineItems([{ description: 'Advisory & Treasury Services', quantity: '1', unitPrice: '2500.00' }]);
      setEditorOpen(true);
    },
    [accounts, currency]
  );

  // Auto-open invoice composer when arriving from /clients?clientId=...
  useEffect(() => {
    if (!initialClientId || clients.length === 0) return;
    const match = clients.find((c) => c.id === initialClientId);
    if (match) {
      openCreate(match);
    }
  }, [initialClientId, clients, openCreate]);

  const openEdit = (inv: ClientInvoice) => {
    setEditing(inv);
    setSelectedClientId(inv.client_id ? String(inv.client_id) : '');
    setClientName(inv.client_name);
    setClientEmail(inv.client_email);
    setInvoiceNumber(inv.invoice_number);
    setInvCurrency(inv.currency || 'USD');
    setIssueDate(inv.issue_date);
    setDueDate(inv.due_date);
    setTargetAccountId(inv.target_account_id ?? accounts[0]?.id ?? 0);
    setTaxRatePct(String((inv.tax_rate_bps || 0) / 100));
    setNotes(inv.notes || '');
    const items = inv.line_items ?? [];
    setLineItems(
      items.length > 0
        ? items.map((it) => ({
            description: it.description,
            quantity: String(it.quantity),
            unitPrice: (it.unit_price_cents / 100).toFixed(2),
          }))
        : [{ description: 'Services', quantity: '1', unitPrice: '0.00' }]
    );
    setEditorOpen(true);
  };

  const handleSelectClient = (clientIdStr: string) => {
    setSelectedClientId(clientIdStr);
    const match = clients.find((c) => String(c.id) === clientIdStr);
    if (match) {
      setClientName(match.company || match.name);
      setClientEmail(match.email);
    }
  };

  const parsedLineItems: InvoiceLineItem[] = useMemo(() => {
    return lineItems
      .map((item) => {
        const qty = Number(item.quantity);
        const unit = Number(item.unitPrice);
        return {
          description: item.description.trim(),
          quantity: Number.isFinite(qty) && qty > 0 ? qty : 0,
          unit_price_cents: Number.isFinite(unit) && unit > 0 ? Math.round(unit * 100) : 0,
        };
      })
      .filter((it) => it.description.length > 0 && it.quantity > 0 && it.unit_price_cents > 0);
  }, [lineItems]);

  const taxRateBps = useMemo(() => {
    const pct = Number(taxRatePct);
    if (!Number.isFinite(pct) || pct < 0) return 0;
    return Math.min(5000, Math.round(pct * 100));
  }, [taxRatePct]);

  const previewTotals = useMemo(() => {
    const subtotal = parsedLineItems.reduce(
      (sum, it) => sum + Math.round(it.quantity * it.unit_price_cents),
      0
    );
    const tax = Math.round((subtotal * taxRateBps) / 10000);
    return { subtotal, tax, total: subtotal + tax };
  }, [parsedLineItems, taxRateBps]);

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim() || !clientEmail.trim() || parsedLineItems.length === 0) {
      pushToast({
        title: 'Incomplete invoice',
        description: 'Enter client name, valid email, and at least one line item with positive price.',
        variant: 'error',
      });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        client_id: selectedClientId ? Number(selectedClientId) : null,
        target_account_id: targetAccountId > 0 ? targetAccountId : null,
        ...(editing ? {} : invoiceNumber.trim() ? { invoice_number: invoiceNumber.trim() } : {}),
        client_name: clientName.trim(),
        client_email: clientEmail.trim(),
        currency: invCurrency,
        issue_date: issueDate,
        due_date: dueDate,
        line_items: parsedLineItems,
        tax_rate_bps: taxRateBps,
        notes: notes.trim(),
      };
      if (editing) {
        await apiClient.put(`/invoices/${editing.id}`, payload);
        pushToast({ title: 'Invoice updated', description: editing.invoice_number, variant: 'success' });
      } else {
        const res = await apiClient.post<{ invoice: ClientInvoice }>('/invoices', payload);
        pushToast({
          title: 'Invoice draft created',
          description: `${res.invoice.invoice_number} · ${formatCentsExact(res.invoice.total_cents, res.invoice.currency)}`,
          variant: 'success',
        });
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Could not save invoice',
        description: err instanceof ApiError ? err.detail : 'Check invoice details.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const openSendGmailModal = (inv: ClientInvoice) => {
    const emailDraft = buildClientInvoiceEmail({
      recipientEmail: inv.client_email,
      clientName: inv.client_name,
      workspaceName: user?.company_name || user?.full_name || 'Auvrenta',
      invoiceNumber: inv.invoice_number,
      currency: inv.currency || currency,
      issueDate: inv.issue_date,
      dueDate: inv.due_date,
      subtotalCents: inv.subtotal_cents,
      taxRateBps: inv.tax_rate_bps,
      taxCents: inv.tax_cents,
      totalCents: inv.total_cents,
      lineItems: inv.line_items ?? [],
      notes: inv.notes,
    });
    setSendTarget(inv);
    setSendTo(emailDraft.to);
    setSendSubject(emailDraft.subject);
    setSendBody(emailDraft.body);
  };

  const handleConfirmSendGmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendTarget || !gmailSync) return;
    setSendingGmail(true);
    try {
      const sent = await gmailSync.sendInvoiceEmail({
        to: sendTo.trim(),
        subject: sendSubject.trim(),
        body: sendBody.trim(),
      });
      if (!sent.ok) return;
      await apiClient.post(`/invoices/${sendTarget.id}/mark-sent`, {
        gmail_message_id: sent.gmailMessageId || '',
      });
      pushToast({
        title: 'Invoice dispatched via Gmail',
        description: `${sendTarget.invoice_number} sent to ${sendTo.trim()}.`,
        variant: 'success',
      });
      setSendTarget(null);
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Status update failed',
        description: err instanceof ApiError ? err.detail : 'Email sent, but status update failed.',
        variant: 'error',
      });
    } finally {
      setSendingGmail(false);
    }
  };

  const openMarkPaidModal = (inv: ClientInvoice) => {
    setPayTarget(inv);
    setPayAccountId(inv.target_account_id ?? accounts[0]?.id ?? 0);
    setPayMethod('Wire Transfer');
  };

  const handleConfirmMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget || !payAccountId) return;
    setMarkingPaid(true);
    try {
      await apiClient.post(`/invoices/${payTarget.id}/mark-paid`, {
        account_id: payAccountId,
        payment_method: payMethod,
      });
      pushToast({
        title: 'Invoice marked paid & posted',
        description: `${payTarget.invoice_number} deposited into your selected account.`,
        variant: 'success',
      });
      setPayTarget(null);
      window.dispatchEvent(new Event('aurelis:ledger-updated'));
      await loadData();
      await onLedgerUpdated();
    } catch (err) {
      pushToast({
        title: 'Could not settle invoice',
        description: err instanceof ApiError ? err.detail : 'Try again with an active account.',
        variant: 'error',
      });
    } finally {
      setMarkingPaid(false);
    }
  };

  const handleDelete = async (inv: ClientInvoice) => {
    try {
      await apiClient.delete(`/invoices/${inv.id}`);
      pushToast({ title: 'Invoice deleted', description: inv.invoice_number, variant: 'info' });
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Delete failed',
        description: err instanceof ApiError ? err.detail : 'Could not delete invoice.',
        variant: 'error',
      });
    }
  };

  const filteredInvoices = useMemo(() => {
    if (statusFilter === 'all') return invoices;
    return invoices.filter((inv) => (inv.effective_status || inv.status) === statusFilter);
  }, [invoices, statusFilter]);

  const statusTextColor = (st: string) => {
    if (st === 'paid') return 'text-[#186F50] dark:text-[#54C99A]';
    if (st === 'overdue') return 'text-[#B83232] dark:text-[#F07878]';
    if (st === 'sent') return 'text-[#8E744B] dark:text-[#D5BE97]';
    return 'text-[#636363] dark:text-[#A3A3A3]';
  };

  const riskTierTextColor = (tier: string) => {
    if (tier === 'low') return 'text-[#186F50] dark:text-[#54C99A]';
    if (tier === 'moderate') return 'text-[#636363] dark:text-[#A3A3A3]';
    if (tier === 'elevated') return 'text-[#8F610C] dark:text-[#E6BD72]';
    return 'text-[#B83232] dark:text-[#F07878]';
  };

  const riskLookup = useMemo(() => {
    const byId = new Map<number, CounterpartyRiskAssessment>();
    const byEmail = new Map<string, CounterpartyRiskAssessment>();
    for (const cp of riskSummary?.counterparties ?? []) {
      if (cp.client_id) byId.set(cp.client_id, cp);
      if (cp.client_email) byEmail.set(cp.client_email.trim().toLowerCase(), cp);
    }
    return { byId, byEmail };
  }, [riskSummary]);

  const findInvoiceRisk = (inv: ClientInvoice): CounterpartyRiskAssessment | undefined => {
    return (
      (inv.client_id ? riskLookup.byId.get(inv.client_id) : undefined) ||
      riskLookup.byEmail.get((inv.client_email || '').trim().toLowerCase())
    );
  };

  const modalCounterpartyRisk: CounterpartyRiskAssessment | undefined = useMemo(() => {
    const idNum = selectedClientId ? Number(selectedClientId) : 0;
    if (idNum > 0 && riskLookup.byId.has(idNum)) return riskLookup.byId.get(idNum);
    const emailKey = clientEmail.trim().toLowerCase();
    if (emailKey && riskLookup.byEmail.has(emailKey)) return riskLookup.byEmail.get(emailKey);
    return undefined;
  }, [selectedClientId, clientEmail, riskLookup]);

  return (
    <div data-testid="receivables-invoices-panel" className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MotionCard index={0} className="rounded-[18px] bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-5">
          <p className="text-xs text-[#A3A3A3]">Open Receivables</p>
          <p data-testid="ar-outstanding-total" className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
            {formatCentsExact(summary.total_outstanding_cents, currency)}
          </p>
          <p className="text-[11px] text-[#A3A3A3] mt-1 font-mono-num tabular-nums">
            {summary.open_count} open {summary.open_count === 1 ? 'invoice' : 'invoices'}
          </p>
        </MotionCard>

        <MotionCard index={1} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Overdue Balance</p>
          <p
            data-testid="ar-overdue-total"
            className={`text-2xl font-semibold font-mono-num tabular-nums mt-2 ${
              summary.overdue_cents > 0 ? 'text-[#B83232] dark:text-[#F07878]' : ''
            }`}
          >
            {formatCentsExact(summary.overdue_cents, currency)}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-1 font-mono-num">
            {summary.overdue_count} past due
          </p>
        </MotionCard>

        <MotionCard index={2} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Draft Invoices</p>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
            {formatCentsExact(summary.draft_cents, currency)}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-1">Awaiting dispatch</p>
        </MotionCard>

        <MotionCard index={3} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Collected to Ledger</p>
          <p data-testid="ar-collected-total" className="text-2xl font-semibold font-mono-num tabular-nums mt-2 text-[#186F50] dark:text-[#54C99A]">
            {formatCentsExact(summary.collected_cents, currency)}
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-1">Posted as income</p>
        </MotionCard>
      </div>

      {/* Automated Counterparty Credit Risk Summary */}
      {riskSummary && riskSummary.counterparty_count > 0 && (
        <div
          data-testid="ar-credit-risk-strip"
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
              {riskSummary.portfolio_tier === 'high' || riskSummary.portfolio_tier === 'elevated' ? (
                <ShieldAlert className={`w-4 h-4 ${riskTierTextColor(riskSummary.portfolio_tier)}`} />
              ) : (
                <ShieldCheck className={`w-4 h-4 ${riskTierTextColor(riskSummary.portfolio_tier)}`} />
              )}
            </span>
            <div>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Portfolio Credit Score</p>
              <p className="font-semibold font-mono-num tabular-nums text-sm mt-0.5">
                {riskSummary.weighted_avg_score} <span className="text-[11px] font-normal text-[#636363] dark:text-[#A3A3A3]">/ 850</span>{' '}
                <span className={`text-[11px] font-medium capitalize ${riskTierTextColor(riskSummary.portfolio_tier)}`}>
                  · {riskSummary.portfolio_tier} Risk
                </span>
              </p>
            </div>
          </div>

          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Elevated / High-Risk AR</p>
            <p
              className={`font-semibold font-mono-num tabular-nums text-sm mt-0.5 ${
                riskSummary.high_risk_exposure_cents > 0 ? 'text-[#B83232] dark:text-[#F07878]' : ''
              }`}
            >
              {formatCentsExact(riskSummary.high_risk_exposure_cents, currency)}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              Across {riskSummary.counterparty_count}{' '}
              {riskSummary.counterparty_count === 1 ? 'counterparty' : 'counterparties'}
            </p>
          </div>

          <div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Top Concentration</p>
            <p className="font-semibold text-sm mt-0.5 truncate">
              {riskSummary.top_concentration_name
                ? `${riskSummary.top_concentration_name} (${riskSummary.top_concentration_pct}%)`
                : 'No open concentration'}
            </p>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              Largest share of open receivables
            </p>
          </div>
        </div>
      )}

      {/* Controls Bar */}
      <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter invoices by status"
          className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
        >
          {(['all', 'draft', 'sent', 'overdue', 'paid'] as const).map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded-[8px] text-xs font-semibold capitalize whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                    : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                {st}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/analytics#aging-report"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>View AR/AP Aging</span>
          </Link>
          <button
            type="button"
            data-testid="create-invoice-btn"
            onClick={() => openCreate(null)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>New Invoice</span>
          </button>
        </div>
      </div>

      {/* Invoices Table */}
      <MotionCard index={4} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-2.5">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-12 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
            ))}
          </div>
        ) : filteredInvoices.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <p className="text-sm font-semibold">
              {statusFilter === 'all' ? 'No client invoices created yet' : `No ${statusFilter} invoices`}
            </p>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md mx-auto">
              Create an invoice with line items, review the formatted email before sending via Gmail, and post settled payments directly into your Auvrenta ledger.
            </p>
            {statusFilter === 'all' && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => openCreate(null)}
                  className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold"
                >
                  Create First Invoice
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]">
                  <th className="py-3.5 px-5 font-medium">Invoice</th>
                  <th className="py-3.5 px-4 font-medium">Client</th>
                  <th className="py-3.5 px-4 font-medium">Credit Risk</th>
                  <th className="py-3.5 px-4 font-medium">Issue / Due</th>
                  <th className="py-3.5 px-4 font-medium">Status</th>
                  <th className="py-3.5 px-4 font-medium text-right">Total</th>
                  <th className="py-3.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                {filteredInvoices.map((inv) => {
                  const eff = inv.effective_status || inv.status;
                  const isPaid = eff === 'paid';
                  const risk = findInvoiceRisk(inv);
                  return (
                    <tr key={inv.id} data-testid={`invoice-row-${inv.id}`} className="hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/50">
                      <td className="py-3.5 px-5">
                        <p className="font-mono-num font-semibold">{inv.invoice_number}</p>
                        {inv.target_account_name && (
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{inv.target_account_name}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-[#171717] dark:text-[#F5F5F5]">{inv.client_name}</p>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{inv.client_email}</p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {risk ? (
                          <div>
                            <span className={`font-mono-num tabular-nums font-semibold ${riskTierTextColor(risk.risk_tier)}`}>
                              {risk.credit_score}
                            </span>
                            <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-1.5">
                              {risk.risk_label}
                            </span>
                            <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3]">
                              Rec. {risk.recommended_terms}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Unscored</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                        {inv.issue_date} → {inv.due_date}
                      </td>
                      <td className="py-3.5 px-4 capitalize font-semibold whitespace-nowrap">
                        <span className={statusTextColor(eff)}>{eff}</span>
                        {inv.sent_at && eff !== 'draft' && (
                          <span className="text-[11px] font-normal text-[#636363] dark:text-[#A3A3A3] block">
                            Sent {inv.sent_at.slice(0, 10)}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num tabular-nums font-semibold whitespace-nowrap">
                        {formatCentsExact(inv.total_cents, inv.currency || currency)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {isPaid ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Settled
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                data-testid={`send-invoice-gmail-${inv.id}`}
                                onClick={() => openSendGmailModal(inv)}
                                className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] whitespace-nowrap"
                              >
                                <Mail className="w-3 h-3" />
                                <span>{inv.sent_at ? 'Resend Gmail' : 'Send Gmail'}</span>
                              </button>

                              <button
                                type="button"
                                data-testid={`mark-paid-invoice-${inv.id}`}
                                onClick={() => openMarkPaidModal(inv)}
                                className="inline-flex items-center gap-1 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Mark Paid</span>
                              </button>

                              <button
                                type="button"
                                aria-label={`Edit ${inv.invoice_number}`}
                                onClick={() => openEdit(inv)}
                                className="p-1.5 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>

                              <SplitConfirmButton
                                label="Delete"
                                confirmLabel="Confirm"
                                pendingLabel="…"
                                icon={<Trash2 className="w-3.5 h-3.5" />}
                                onConfirm={() => handleDelete(inv)}
                              />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </MotionCard>

      {/* Create / Edit Invoice Modal */}
      <AnimatePresence>
        {editorOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !saving && setEditorOpen(false)}
              className="fixed inset-0 bg-black/45"
            />
            <FocusStage active className="relative z-10 w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl">
              <form onSubmit={handleSaveInvoice} className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[#E6E6E3] dark:border-[#303030]">
                  <h2 className="text-base font-semibold tracking-[-0.015em]">{editing ? `Edit ${editing.invoice_number}` : 'Create Client Invoice'}</h2>
                  <button
                    type="button"
                    onClick={() => setEditorOpen(false)}
                    aria-label="Close invoice composer"
                    className="w-8 h-8 rounded-lg inline-flex items-center justify-center hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    <X className="w-4 h-4 text-[#636363]" />
                  </button>
                </div>

                {clients.length > 0 && (
                  <div>
                    <FieldLabel htmlFor="inv-client-picker" optional>
                      Pick Existing Client
                    </FieldLabel>
                    <AppSelect
                      id="inv-client-picker"
                      value={selectedClientId}
                      onChange={(e) => handleSelectClient(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                    >
                      <option value="">Manual entry</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.company || c.name} — {c.email}
                        </option>
                      ))}
                    </AppSelect>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="inv-client-name" required>
                      Client / Company Name
                    </FieldLabel>
                    <input
                      id="inv-client-name"
                      required
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder="Meridian Holdings Ltd."
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="inv-client-email" required>
                      Billing Email
                    </FieldLabel>
                    <input
                      id="inv-client-email"
                      type="email"
                      required
                      value={clientEmail}
                      onChange={(e) => setClientEmail(e.target.value)}
                      placeholder="ap@meridian.example"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                {modalCounterpartyRisk && (
                  <div
                    data-testid="invoice-modal-risk-check"
                    className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#171717] dark:text-[#F5F5F5] inline-flex items-center gap-1.5">
                        {modalCounterpartyRisk.risk_tier === 'high' || modalCounterpartyRisk.risk_tier === 'elevated' ? (
                          <ShieldAlert className={`w-3.5 h-3.5 ${riskTierTextColor(modalCounterpartyRisk.risk_tier)}`} />
                        ) : (
                          <ShieldCheck className={`w-3.5 h-3.5 ${riskTierTextColor(modalCounterpartyRisk.risk_tier)}`} />
                        )}
                        Counterparty Underwriting
                      </span>
                      <span className={`font-mono-num font-semibold ${riskTierTextColor(modalCounterpartyRisk.risk_tier)}`}>
                        {modalCounterpartyRisk.credit_score} / 850 · {modalCounterpartyRisk.risk_label}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      <span>Recommended Terms: <strong className="text-[#171717] dark:text-[#F5F5F5]">{modalCounterpartyRisk.recommended_terms}</strong></span>
                      <span>
                        Suggested Limit:{' '}
                        <strong className="font-mono-num text-[#171717] dark:text-[#F5F5F5]">
                          {formatCentsExact(modalCounterpartyRisk.recommended_credit_limit_cents, currency)}
                        </strong>
                      </span>
                    </div>
                    {modalCounterpartyRisk.risk_factors[0] && (
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        {modalCounterpartyRisk.risk_factors[0]}
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <FieldLabel htmlFor="inv-number" optional>
                      Invoice #
                    </FieldLabel>
                    <input
                      id="inv-number"
                      disabled={Boolean(editing)}
                      value={invoiceNumber}
                      onChange={(e) => setInvoiceNumber(e.target.value)}
                      placeholder="Auto"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="inv-currency" required>
                      Currency
                    </FieldLabel>
                    <AppSelect
                      id="inv-currency"
                      value={invCurrency}
                      onChange={(e) => setInvCurrency(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                    >
                      {SUPPORTED_CURRENCIES.map((cur) => (
                        <option key={cur} value={cur}>
                          {cur}
                        </option>
                      ))}
                    </AppSelect>
                  </div>
                  <div>
                    <FieldLabel htmlFor="inv-issue" required>
                      Issue Date
                    </FieldLabel>
                    <input
                      id="inv-issue"
                      type="date"
                      required
                      value={issueDate}
                      onChange={(e) => setIssueDate(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="inv-due" required>
                      Due Date
                    </FieldLabel>
                    <input
                      id="inv-due"
                      type="date"
                      required
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-2 text-xs"
                    />
                  </div>
                </div>

                {/* Line Items */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Line Items</span>
                    <button
                      type="button"
                      onClick={() =>
                        setLineItems((prev) => [...prev, { description: '', quantity: '1', unitPrice: '0.00' }])
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#186F50] dark:text-[#54C99A] hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add item
                    </button>
                  </div>
                  <div className="space-y-2">
                    {lineItems.map((item, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          required
                          placeholder="Service or deliverable description"
                          value={item.description}
                          onChange={(e) =>
                            setLineItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row))
                            )
                          }
                          className="col-span-6 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                        />
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          placeholder="Qty"
                          value={item.quantity}
                          onChange={(e) =>
                            setLineItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row))
                            )
                          }
                          className="col-span-2 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-2 text-xs font-mono-num"
                        />
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          placeholder="Unit Price"
                          value={item.unitPrice}
                          onChange={(e) =>
                            setLineItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, unitPrice: e.target.value } : row))
                            )
                          }
                          className="col-span-3 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-2 text-xs font-mono-num"
                        />
                        <button
                          type="button"
                          disabled={lineItems.length <= 1}
                          onClick={() => setLineItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove line item"
                          className="col-span-1 inline-flex items-center justify-center p-1.5 text-[#636363] hover:text-[#B83232] disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="inv-account" optional>
                      Default Deposit Account
                    </FieldLabel>
                    <AppSelect
                      id="inv-account"
                      value={targetAccountId}
                      onChange={(e) => setTargetAccountId(Number(e.target.value))}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                    >
                      <option value={0}>Select on payment</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </AppSelect>
                  </div>
                  <div>
                    <FieldLabel htmlFor="inv-tax" optional>
                      Tax Rate (%)
                    </FieldLabel>
                    <input
                      id="inv-tax"
                      type="number"
                      min="0"
                      max="50"
                      step="0.25"
                      value={taxRatePct}
                      onChange={(e) => setTaxRatePct(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num"
                    />
                  </div>
                </div>

                <div>
                  <FieldLabel htmlFor="inv-notes" optional>
                    Payment Instructions / Notes
                  </FieldLabel>
                  <textarea
                    id="inv-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ACH / Wire routing details or remittance reference..."
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs resize-none"
                  />
                </div>

                {/* Live Authoritative Total Preview */}
                <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#636363] dark:text-[#A3A3A3]">Subtotal</span>
                    <span className="font-mono-num tabular-nums">{formatCentsExact(previewTotals.subtotal, invCurrency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#636363] dark:text-[#A3A3A3]">Tax ({(taxRateBps / 100).toFixed(2)}%)</span>
                    <span className="font-mono-num tabular-nums">{formatCentsExact(previewTotals.tax, invCurrency)}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-[#E6E6E3] dark:border-[#303030] font-semibold text-sm">
                    <span>Total Due</span>
                    <span className="font-mono-num tabular-nums">{formatCentsExact(previewTotals.total, invCurrency)}</span>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setEditorOpen(false)}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="save-invoice-btn"
                    disabled={saving || parsedLineItems.length === 0}
                    className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : editing ? 'Save Changes' : 'Save Draft Invoice'}
                  </button>
                </div>
              </form>
            </FocusStage>
          </div>
        )}
      </AnimatePresence>

      {/* Mandatory Confirmation Modal before Sending Invoice via Gmail */}
      <AnimatePresence>
        {sendTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !sendingGmail && setSendTarget(null)}
              className="fixed inset-0 bg-black/45"
            />
            <FocusStage active className="relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl">
              <form onSubmit={handleConfirmSendGmail} className="space-y-4">
                <div className="flex items-start justify-between pb-3 border-b border-[#E6E6E3] dark:border-[#303030]">
                  <div>
                    <h2 className="text-base font-semibold tracking-[-0.015em]">Confirm Invoice Email via Gmail</h2>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                      Review recipient, invoice amount, and message before dispatching from your Google account.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSendTarget(null)}
                    aria-label="Close send invoice dialog"
                    className="w-8 h-8 rounded-lg inline-flex items-center justify-center hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    <X className="w-4 h-4 text-[#636363]" />
                  </button>
                </div>

                <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="font-mono-num">{sendTarget.invoice_number}</strong> · Due {sendTarget.due_date}
                  </span>
                  <span className="font-mono-num tabular-nums font-semibold">
                    {formatCentsExact(sendTarget.total_cents, sendTarget.currency || currency)}
                  </span>
                </div>

                {!gmailSync?.accessToken ? (
                  <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] p-5 text-center space-y-3">
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                      Connect your Google Workspace account to send {sendTarget.invoice_number} directly through Gmail.
                    </p>
                    {gmailSync && (
                      <div className="inline-flex">
                        <GoogleSignInButton
                          disabled={gmailSync.isConnectingGoogle}
                          onClick={() => void gmailSync.connectGoogle(false)}
                          label={gmailSync.isConnectingGoogle ? 'Connecting...' : 'Sign in with Google'}
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div>
                      <FieldLabel htmlFor="send-inv-to" required>
                        Recipient Email
                      </FieldLabel>
                      <input
                        id="send-inv-to"
                        type="email"
                        required
                        value={sendTo}
                        onChange={(e) => setSendTo(e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="send-inv-subject" required>
                        Subject
                      </FieldLabel>
                      <input
                        id="send-inv-subject"
                        required
                        value={sendSubject}
                        onChange={(e) => setSendSubject(e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="send-inv-body" required>
                        Email Message
                      </FieldLabel>
                      <textarea
                        id="send-inv-body"
                        rows={8}
                        required
                        value={sendBody}
                        onChange={(e) => setSendBody(e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num"
                      />
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={sendingGmail}
                    onClick={() => setSendTarget(null)}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  {gmailSync?.accessToken && (
                    <button
                      type="submit"
                      data-testid="confirm-send-invoice-gmail-btn"
                      disabled={sendingGmail}
                      className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2 text-xs font-semibold disabled:opacity-50"
                    >
                      {sendingGmail ? 'Sending via Gmail...' : 'Confirm & Send via Gmail'}
                    </button>
                  )}
                </div>
              </form>
            </FocusStage>
          </div>
        )}
      </AnimatePresence>

      {/* Mark Paid & Post Income to Ledger Modal */}
      <AnimatePresence>
        {payTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !markingPaid && setPayTarget(null)}
              className="fixed inset-0 bg-black/45"
            />
            <FocusStage active className="relative z-10 w-full max-w-md rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl">
              <form onSubmit={handleConfirmMarkPaid} className="space-y-4">
                <div className="flex items-start justify-between pb-3 border-b border-[#E6E6E3] dark:border-[#303030]">
                  <div>
                    <h2 className="text-base font-semibold tracking-[-0.015em]">Record Invoice Payment</h2>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                      Atomically posts an income transaction and updates your selected ledger balance.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPayTarget(null)}
                    aria-label="Close mark paid dialog"
                    className="w-8 h-8 rounded-lg inline-flex items-center justify-center hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    <X className="w-4 h-4 text-[#636363]" />
                  </button>
                </div>

                <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5 text-xs flex justify-between items-center">
                  <div>
                    <p className="font-semibold font-mono-num">{payTarget.invoice_number}</p>
                    <p className="text-[#636363] dark:text-[#A3A3A3]">{payTarget.client_name}</p>
                  </div>
                  <span className="text-base font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A]">
                    +{formatCentsExact(payTarget.total_cents, payTarget.currency || currency)}
                  </span>
                </div>

                {accounts.length === 0 ? (
                  <p className="text-xs text-[#B83232] dark:text-[#F07878]">
                    Create a ledger account before posting this payment.
                  </p>
                ) : (
                  <>
                    <div>
                      <FieldLabel htmlFor="pay-inv-acct" required>
                        Deposit Account
                      </FieldLabel>
                      <AppSelect
                        id="pay-inv-acct"
                        required
                        value={payAccountId}
                        onChange={(e) => setPayAccountId(Number(e.target.value))}
                        className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({formatCentsExact(a.balance_cents, currency)})
                          </option>
                        ))}
                      </AppSelect>
                    </div>
                    <div>
                      <FieldLabel htmlFor="pay-inv-method" required>
                        Settlement Method
                      </FieldLabel>
                      <AppSelect
                        id="pay-inv-method"
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                      >
                        <option value="Wire Transfer">Wire Transfer</option>
                        <option value="ACH Credit">ACH Credit</option>
                        <option value="SWIFT Settlement">SWIFT Settlement</option>
                        <option value="Card Settlement">Card Settlement</option>
                      </AppSelect>
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={markingPaid}
                    onClick={() => setPayTarget(null)}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="confirm-mark-paid-btn"
                    disabled={markingPaid || accounts.length === 0 || !payAccountId}
                    className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {markingPaid ? 'Posting...' : 'Confirm & Post to Ledger'}
                  </button>
                </div>
              </form>
            </FocusStage>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
