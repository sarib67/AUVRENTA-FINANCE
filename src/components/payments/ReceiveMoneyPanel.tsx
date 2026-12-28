import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  History,
  Link2,
  Mail,
  MessageSquare,
  QrCode,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import { Link } from 'react-router';
import { apiClient, ApiError } from '../../api/client';
import type {
  Account,
  ClientInvoice,
  PaymentCollectionItem,
  PaymentProviderReadiness,
  PaymentRequestItem,
} from '../../types';
import { formatCentsExact, parseCurrencyToCents } from '../../utils/finance';
import {
  formatShortDateTime,
  generateIdempotencyKey,
  getPaymentStatusMeta,
  PAYMENT_CURRENCIES,
} from './paymentStatusUi';
import { useToast } from '../../context/ToastContext';
import { AppSelect } from '../AppSelect';

interface ReceiveMoneyPanelProps {
  accounts: Account[];
  defaultCurrency: string;
  onBalanceChanged: () => Promise<void>;
}

type ReceiveSubtab = 'create' | 'links' | 'history' | 'settings';

export function ReceiveMoneyPanel({ accounts, defaultCurrency, onBalanceChanged }: ReceiveMoneyPanelProps) {
  const { pushToast } = useToast();
  const [subtab, setSubtab] = useState<ReceiveSubtab>('create');
  const [requests, setRequests] = useState<PaymentRequestItem[]>([]);
  const [collections, setCollections] = useState<PaymentCollectionItem[]>([]);
  const [invoices, setInvoices] = useState<ClientInvoice[]>([]);
  const [readiness, setReadiness] = useState<PaymentProviderReadiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Filters for Links & Requests
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // QR Modal state
  const [qrTarget, setQrTarget] = useState<PaymentRequestItem | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Create form state
  const [linkType, setLinkType] = useState<'fixed' | 'custom_amount' | 'product'>('fixed');
  const [targetAccountId, setTargetAccountId] = useState<number>(accounts[0]?.id || 0);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
  const [payerName, setPayerName] = useState('');
  const [payerEmail, setPayerEmail] = useState('');
  const [amountInput, setAmountInput] = useState('2500.00');
  const [minAmountInput, setMinAmountInput] = useState('10.00');
  const [maxAmountInput, setMaxAmountInput] = useState('50000.00');
  const [productName, setProductName] = useState('');
  const [usageMode, setUsageMode] = useState<'one_time' | 'reusable_unlimited' | 'reusable_capped'>('one_time');
  const [maxUsesInput, setMaxUsesInput] = useState('10');
  const [allowPartial, setAllowPartial] = useState(false);
  const [currency, setCurrency] = useState<string>(defaultCurrency || 'USD');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [expiresAt, setExpiresAt] = useState(() => {
    const d = new Date(Date.now() + 7 * 86400_000);
    return d.toISOString().slice(0, 10);
  });

  useEffect(() => {
    if (!targetAccountId && accounts.length > 0) setTargetAccountId(accounts[0].id);
  }, [accounts, targetAccountId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, colRes, invRes, secRes] = await Promise.all([
        apiClient.get<{ payment_requests: PaymentRequestItem[] }>('/payment-requests'),
        apiClient.get<{ collections: PaymentCollectionItem[] }>('/payment-requests/collections'),
        apiClient.get<{ invoices: ClientInvoice[] }>('/invoices').catch(() => ({ invoices: [] as ClientInvoice[] })),
        apiClient
          .get<{ provider_readiness: PaymentProviderReadiness }>('/payments/security')
          .catch(() => null),
      ]);
      setRequests(reqRes.payment_requests || []);
      setCollections(colRes.collections || []);
      setInvoices((invRes.invoices || []).filter((i) => i.status !== 'paid' && i.status !== 'void'));
      if (secRes?.provider_readiness) setReadiness(secRes.provider_readiness);
    } catch {
      pushToast({ title: 'Could not load Receive & Links workspace', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const buildPublicCheckoutUrl = (req: PaymentRequestItem) =>
    `${window.location.origin}/pay/${encodeURIComponent(req.request_token)}`;

  useEffect(() => {
    if (!qrTarget) {
      setQrDataUrl('');
      return;
    }
    const url = buildPublicCheckoutUrl(qrTarget);
    QRCode.toDataURL(url, {
      width: 280,
      margin: 2,
      color: { dark: '#171717', light: '#FFFFFF' },
    })
      .then((dataUrl) => setQrDataUrl(dataUrl))
      .catch(() => setQrDataUrl(''));
  }, [qrTarget]);

  const handleInvoiceChange = (val: string) => {
    setSelectedInvoiceId(val);
    if (!val) return;
    const inv = invoices.find((i) => i.id === Number(val));
    if (!inv) return;
    setLinkType('fixed');
    setUsageMode('one_time');
    setPayerName(inv.client_name);
    setPayerEmail(inv.client_email);
    setAmountInput((inv.total_cents / 100).toFixed(2));
    setCurrency(inv.currency || currency);
    setDescription(`Invoice ${inv.invoice_number} settlement`);
    if (inv.target_account_id) setTargetAccountId(inv.target_account_id);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseCurrencyToCents(amountInput);
    if (amountCents <= 0) {
      pushToast({ title: 'Enter a valid positive amount', variant: 'error' });
      return;
    }
    if (linkType === 'product' && !productName.trim()) {
      pushToast({ title: 'Enter a product or service name', variant: 'error' });
      return;
    }
    const minCents = linkType === 'custom_amount' ? parseCurrencyToCents(minAmountInput) : null;
    const maxCents = linkType === 'custom_amount' ? parseCurrencyToCents(maxAmountInput) : null;
    if (linkType === 'custom_amount' && minCents && maxCents && minCents > maxCents) {
      pushToast({ title: 'Minimum amount cannot exceed maximum amount', variant: 'error' });
      return;
    }

    const maxUses =
      usageMode === 'one_time' ? 1 : usageMode === 'reusable_capped' ? Math.max(1, Number(maxUsesInput) || 1) : null;

    setSubmitting(true);
    try {
      const res = await apiClient.post<{ payment_request: PaymentRequestItem; idempotent_replay?: boolean }>(
        '/payment-requests',
        {
          target_account_id: targetAccountId || null,
          link_type: linkType,
          payer_name: payerName.trim(),
          payer_email: payerEmail.trim(),
          amount_cents: amountCents,
          min_amount_cents: minCents && minCents > 0 ? minCents : null,
          max_amount_cents: maxCents && maxCents > 0 ? maxCents : null,
          unit_price_cents: linkType === 'product' ? amountCents : null,
          product_name: linkType === 'product' ? productName.trim() : '',
          max_uses: maxUses,
          allow_partial: linkType === 'fixed' ? allowPartial : false,
          invoice_id: selectedInvoiceId ? Number(selectedInvoiceId) : null,
          currency,
          description: description.trim(),
          notes: notes.trim(),
          expires_at: `${expiresAt}T23:59:59Z`,
          idempotency_key: idempotencyKey,
        },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      pushToast({
        title: res.idempotent_replay ? 'Existing link returned (idempotent)' : 'Checkout link created',
        description: `${res.payment_request.reference_code} is live at /pay/${res.payment_request.request_token.slice(0, 12)}…`,
      });
      setPayerName('');
      setPayerEmail('');
      setDescription('');
      setProductName('');
      setNotes('');
      setSelectedInvoiceId('');
      setIdempotencyKey(generateIdempotencyKey());
      setSubtab('links');
      await loadAll();
    } catch (err) {
      pushToast({
        title: 'Unable to create checkout link',
        description: err instanceof ApiError ? err.detail : 'Please check your input.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const copyLink = async (req: PaymentRequestItem) => {
    const shareUrl = buildPublicCheckoutUrl(req);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(req.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === req.id ? null : prev)), 2000);
      pushToast({ title: 'Public checkout link copied' });
    } catch {
      pushToast({ title: 'Copy failed', description: shareUrl, variant: 'error' });
    }
  };

  const simulateReceipt = async (req: PaymentRequestItem) => {
    try {
      const res = await apiClient.post<{ payment_reference: string }>(`/payment-requests/${req.id}/simulate-receipt`);
      pushToast({
        title: 'Demo receipt settled',
        description: `${res.payment_reference} credited to receiving account.`,
      });
      await loadAll();
      await onBalanceChanged();
    } catch (err) {
      pushToast({
        title: 'Could not settle demo receipt',
        description: err instanceof ApiError ? err.detail : 'Try again.',
        variant: 'error',
      });
    }
  };

  const cancelRequest = async (id: number) => {
    try {
      await apiClient.post(`/payment-requests/${id}/cancel`);
      pushToast({ title: 'Payment link cancelled' });
      await loadAll();
    } catch (err) {
      pushToast({
        title: 'Could not cancel link',
        description: err instanceof ApiError ? err.detail : 'Try again.',
        variant: 'error',
      });
    }
  };

  const downloadQrPng = () => {
    if (!qrDataUrl || !qrTarget) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${qrTarget.reference_code}-checkout-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.reference_code.toLowerCase().includes(q) ||
        (r.payer_name || '').toLowerCase().includes(q) ||
        (r.product_name || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q)
      );
    });
  }, [requests, searchQuery, statusFilter]);

  const activeCount = requests.filter((r) => r.status === 'active' || r.status === 'partially_paid').length;

  return (
    <div className="space-y-5">
      {/* Sub-navigation for Payment Collection Centre */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Receive and Links sections"
          className="inline-flex flex-wrap items-center gap-1 rounded-2xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-1"
        >
          {(
            [
              { id: 'create', label: 'Create Link', icon: Link2 },
              { id: 'links', label: `Links & Requests (${requests.length})`, icon: QrCode },
              { id: 'history', label: `Collection History (${collections.length})`, icon: History },
              { id: 'settings', label: 'Collection Settings', icon: Settings2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subtab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubtab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717]'
                    : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <span className="text-xs text-[#636363] dark:text-[#A3A3A3] font-mono-num">
          {activeCount} active checkout {activeCount === 1 ? 'link' : 'links'}
        </span>
      </div>

      {subtab === 'create' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleCreate}
            className="lg:col-span-7 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A] flex items-center justify-center">
                <ArrowDownLeft className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-[-0.015em]">Create Shareable Checkout Link</h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                  Generates an unpredictable public checkout URL (/pay/…) and scannable QR code.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'fixed', label: 'Fixed Amount', sub: 'Locked total' },
                  { id: 'custom_amount', label: 'Custom Amount', sub: 'Min / Max bounds' },
                  { id: 'product', label: 'Product / Service', sub: 'Unit × Quantity' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setLinkType(m.id)}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    linkType === m.id
                      ? 'border-[#186F50] dark:border-[#54C99A] bg-[#186F50]/8 dark:bg-[#54C99A]/10'
                      : 'border-[#E6E6E3] dark:border-[#303030] hover:bg-[#FAF9F6] dark:hover:bg-[#222222]'
                  }`}
                >
                  <p className="text-xs font-semibold">{m.label}</p>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{m.sub}</p>
                </button>
              ))}
            </div>

            {invoices.length > 0 && (
              <label className="block text-xs font-medium space-y-1">
                <span>Link Open Client Invoice (optional)</span>
                <AppSelect
                  value={selectedInvoiceId}
                  onChange={(e) => handleInvoiceChange(e.target.value)}
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                >
                  <option value="">Standalone payment link (no invoice attached)</option>
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoice_number} · {inv.client_name} ({formatCentsExact(inv.total_cents, inv.currency)})
                    </option>
                  ))}
                </AppSelect>
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-medium space-y-1">
                <span>Receiving Account</span>
                <AppSelect
                  value={targetAccountId}
                  onChange={(e) => setTargetAccountId(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </AppSelect>
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>Currency</span>
                <AppSelect
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                >
                  {PAYMENT_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </AppSelect>
              </label>
            </div>

            {linkType === 'product' && (
              <label className="block text-xs font-medium space-y-1">
                <span>Product or Service Name</span>
                <input
                  type="text"
                  required
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="Enterprise Treasury Retainer Seat"
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                />
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-medium space-y-1">
                <span>
                  {linkType === 'product'
                    ? 'Unit Price'
                    : linkType === 'custom_amount'
                    ? 'Suggested / Default Amount'
                    : 'Requested Amount'}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>Expires On</span>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
                />
              </label>
            </div>

            {linkType === 'custom_amount' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-medium space-y-1">
                  <span>Minimum Amount ({currency})</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={minAmountInput}
                    onChange={(e) => setMinAmountInput(e.target.value)}
                    className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
                  />
                </label>
                <label className="block text-xs font-medium space-y-1">
                  <span>Maximum Amount ({currency})</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={maxAmountInput}
                    onChange={(e) => setMaxAmountInput(e.target.value)}
                    className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <label className="block text-xs font-medium space-y-1">
                <span>Link Usage Limit</span>
                <AppSelect
                  value={usageMode}
                  onChange={(e) => setUsageMode(e.target.value as typeof usageMode)}
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                >
                  <option value="one_time">One-Time Checkout (Max 1 use)</option>
                  <option value="reusable_unlimited">Reusable Link (Unlimited until expiry)</option>
                  <option value="reusable_capped">Reusable Link (Custom max uses)</option>
                </AppSelect>
              </label>
              {usageMode === 'reusable_capped' ? (
                <label className="block text-xs font-medium space-y-1">
                  <span>Maximum Successful Payments</span>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={maxUsesInput}
                    onChange={(e) => setMaxUsesInput(e.target.value)}
                    className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
                  />
                </label>
              ) : linkType === 'fixed' ? (
                <label className="flex items-center gap-2 text-xs font-medium pb-2">
                  <input
                    type="checkbox"
                    checked={allowPartial}
                    onChange={(e) => setAllowPartial(e.target.checked)}
                    className="rounded"
                  />
                  Allow partial customer payments
                </label>
              ) : (
                <div />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-medium space-y-1">
                <span>Payer Name (optional)</span>
                <input
                  type="text"
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                  placeholder="Acme Holdings"
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-medium space-y-1">
                <span>Payer Email (optional)</span>
                <input
                  type="email"
                  value={payerEmail}
                  onChange={(e) => setPayerEmail(e.target.value)}
                  placeholder="ap@acme.example"
                  className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                />
              </label>
            </div>

            <label className="block text-xs font-medium space-y-1">
              <span>Checkout Description</span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Retainer settlement — Q4"
                className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2.5 text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              <Link2 className="w-4 h-4" />
              {submitting ? 'Generating Checkout Link…' : 'Create Checkout Link'}
            </button>
          </form>

          <div className="lg:col-span-5 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
            <h3 className="text-sm font-semibold">Live Checkout Preview</h3>
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#FAF9F6] dark:bg-[#222222] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">AUVRENTA FINANCIAL</span>
                <span className="rounded-md px-2 py-0.5 text-[10px] font-medium bg-[#186F50]/12 text-[#186F50] dark:text-[#54C99A]">
                  {readiness?.operating_mode === 'live' ? 'Live Checkout' : 'Demo Sandbox'}
                </span>
              </div>
              <p className="text-xl font-semibold font-mono-num tabular-nums">
                {formatCentsExact(parseCurrencyToCents(amountInput) || 0, currency)}
              </p>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                {linkType === 'product' && productName ? productName : description || 'Customer checkout collection'}
              </p>
              <div className="pt-2 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                <span>Mode: {linkType.replace('_', ' ')}</span>
                <span>·</span>
                <span>{usageMode === 'one_time' ? 'Single-use link' : 'Multi-use link'}</span>
                {selectedInvoiceId && <span>· Invoice linked</span>}
              </div>
            </div>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#186F50] dark:text-[#54C99A] shrink-0 mt-0.5" />
              Server-side settlement validates exact amount, currency, expiration, and idempotency before crediting any balance.
            </p>
          </div>
        </div>
      )}

      {subtab === 'links' && (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Payment Requests &amp; Checkout Links</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Share /pay/… URLs, display QR codes, or open public checkout directly.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#636363]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ref, payer, product…"
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
              <AppSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-1.5 text-xs"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="partially_paid">Partially Paid</option>
                <option value="paid">Paid</option>
                <option value="expired">Expired</option>
                <option value="cancelled">Cancelled</option>
              </AppSelect>
            </div>
          </div>

          {loading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-16 rounded-xl bg-[#F5F5F3] dark:bg-[#222222]" />
              <div className="h-16 rounded-xl bg-[#F5F5F3] dark:bg-[#222222]" />
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] p-8 text-center text-sm text-[#636363] dark:text-[#A3A3A3]">
              No matching payment links found. Create a link to start collecting payments.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRequests.map((req) => {
                const meta = getPaymentStatusMeta(req.status);
                const checkoutPath = `/pay/${encodeURIComponent(req.request_token)}`;
                return (
                  <div
                    key={req.id}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold font-mono-num">{req.reference_code}</span>
                        <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium ${meta.className}`}>
                          <span aria-hidden="true">{meta.symbol}</span>
                          {meta.label}
                        </span>
                        <span className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] px-2 py-0.5 text-[10px] font-medium capitalize text-[#636363] dark:text-[#A3A3A3]">
                          {(req.link_type || 'fixed').replace('_', ' ')}
                        </span>
                        {req.invoice_number && (
                          <span className="rounded-lg bg-[#186F50]/10 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A] px-2 py-0.5 text-[10px] font-mono-num font-medium">
                            {req.invoice_number}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium truncate">
                        {req.product_name || req.payer_name || 'Open Customer Checkout'} ·{' '}
                        <span className="font-mono-num tabular-nums">{formatCentsExact(req.amount_cents, req.currency)}</span>
                        {(req.received_cents || 0) > 0 && (
                          <span className="ml-2 text-xs text-[#186F50] dark:text-[#54C99A] font-mono-num">
                            (Collected: {formatCentsExact(req.received_cents || 0, req.currency)})
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3] truncate">
                        {req.description || 'Checkout collection'} · Uses {req.uses_count ?? 0}
                        {req.max_uses != null ? `/${req.max_uses}` : ''} · Expires {formatShortDateTime(req.expires_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <a
                        href={checkoutPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Checkout
                      </a>
                      <button
                        type="button"
                        onClick={() => copyLink(req)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                      >
                        {copiedId === req.id ? <Check className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" /> : <Copy className="w-3.5 h-3.5" />}
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => setQrTarget(req)}
                        aria-label={`Show QR code for ${req.reference_code}`}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        QR
                      </button>
                      {(req.status === 'active' || req.status === 'partially_paid') && (
                        <>
                          <button
                            type="button"
                            onClick={() => simulateReceipt(req)}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#186F50] hover:bg-[#145C42] text-white dark:bg-[#54C99A] dark:text-[#171717] px-2.5 py-1.5 text-xs font-semibold"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Simulate Paid
                          </button>
                          <button
                            type="button"
                            onClick={() => cancelRequest(req.id)}
                            aria-label={`Cancel request ${req.reference_code}`}
                            className="inline-flex items-center rounded-xl border border-[#B83232]/35 dark:border-[#F07878]/35 text-[#B83232] dark:text-[#F07878] p-1.5 hover:bg-[#B83232]/10 dark:hover:bg-[#F07878]/10"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subtab === 'history' && (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold tracking-[-0.015em]">Customer Checkout Collection History</h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              Every verified sandbox or gateway checkout attempt linked to your collection links.
            </p>
          </div>
          {collections.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] p-8 text-center text-sm text-[#636363] dark:text-[#A3A3A3]">
              No customer checkout sessions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[#636363] dark:text-[#A3A3A3] border-b border-[#E6E6E3] dark:border-[#303030]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Payer</th>
                    <th className="py-2 pr-3 font-medium">Link / Receipt</th>
                    <th className="py-2 pr-3 font-medium">Method / Provider</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                  {collections.map((c) => {
                    const meta = getPaymentStatusMeta(c.status);
                    return (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-3 font-mono-num whitespace-nowrap text-[#636363] dark:text-[#A3A3A3]">
                          {formatShortDateTime(c.completed_at || c.created_at)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium">{c.payer_name}</p>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{c.payer_email}</p>
                        </td>
                        <td className="py-2.5 pr-3 font-mono-num">
                          <p className="font-medium">{c.reference_code}</p>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                            {c.receipt_number || c.provider_order_id}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="capitalize">{c.payment_method.replace('_', ' ')}</p>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] uppercase">{c.provider}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${meta.className}`}>
                            <span aria-hidden="true">{meta.symbol}</span>
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-mono-num tabular-nums font-semibold">
                          {formatCentsExact(c.amount_cents, c.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subtab === 'settings' && (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em]">Collection &amp; Settlement Configuration</h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                Checkout settlements only update balances after verified webhook HMAC checks or explicit Sandbox completion.
              </p>
            </div>
            <Link
              to="/payments?tab=security"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
              Open Security &amp; Limits
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-1">
              <p className="text-[#636363] dark:text-[#A3A3A3]">Checkout Operating Mode</p>
              <p className="font-semibold text-sm">
                {readiness?.operating_mode === 'live' ? 'Live Gateway Processing' : 'Demo Sandbox Mode'}
              </p>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                {readiness?.operating_mode === 'live'
                  ? 'Webhook signature and amount verification enforced.'
                  : 'Configure gateway secrets + PAYMENT_WEBHOOK_SECRET to enable live settlements.'}
              </p>
            </div>
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-1">
              <p className="text-[#636363] dark:text-[#A3A3A3]">Default Receiving Account</p>
              <p className="font-semibold text-sm">
                {accounts.find((a) => a.id === targetAccountId)?.name || accounts[0]?.name || 'Primary Operating'}
              </p>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Currency: {currency}</p>
            </div>
            <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-1">
              <p className="text-[#636363] dark:text-[#A3A3A3]">Webhook HMAC Verification</p>
              <p className="font-semibold text-sm">
                {readiness?.webhook_secret_configured ? 'Configured' : 'Not Configured'}
              </p>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Endpoint: /api/v1/webhooks/payments/:provider
              </p>
            </div>
          </div>
        </div>
      )}

      {/* QR & Share Modal */}
      {qrTarget && (
        <div
          className="fixed inset-0 z-[1100] bg-black/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
        >
          <div className="w-full max-w-md rounded-[20px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 id="qr-modal-title" className="text-base font-semibold">
                  Checkout QR &amp; Share
                </h3>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                  {qrTarget.reference_code} · {formatCentsExact(qrTarget.amount_cents, qrTarget.currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrTarget(null)}
                aria-label="Close QR modal"
                className="rounded-lg p-1.5 text-[#636363] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-[#E6E6E3] dark:border-[#303030] bg-white p-4 flex flex-col items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for ${qrTarget.reference_code}`}
                  className="w-56 h-56 object-contain"
                />
              ) : (
                <div className="w-56 h-56 bg-[#F5F5F3] animate-pulse rounded-xl" />
              )}
              <p className="mt-2 text-[11px] font-mono-num text-[#636363] break-all text-center">
                {buildPublicCheckoutUrl(qrTarget)}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={downloadQrPng}
                disabled={!qrDataUrl}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-3 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => copyLink(qrTarget)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy URL
              </button>
              <a
                href={`mailto:${encodeURIComponent(qrTarget.payer_email || '')}?subject=${encodeURIComponent(
                  `Payment Request ${qrTarget.reference_code}`
                )}&body=${encodeURIComponent(
                  `Please complete your payment of ${formatCentsExact(
                    qrTarget.amount_cents,
                    qrTarget.currency
                  )} at: ${buildPublicCheckoutUrl(qrTarget)}`
                )}`}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <Mail className="w-3.5 h-3.5" />
                Compose Email
              </a>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Payment request ${qrTarget.reference_code} (${formatCentsExact(
                    qrTarget.amount_cents,
                    qrTarget.currency
                  )}): ${buildPublicCheckoutUrl(qrTarget)}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                WhatsApp Share
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
