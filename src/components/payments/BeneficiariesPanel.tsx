import React, { useCallback, useEffect, useState } from 'react';
import { Star, Plus, Trash2, Search, Send, ShieldCheck } from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import type { Beneficiary } from '../../types';
import { formatCentsExact, parseCurrencyToCents } from '../../utils/finance';
import { getPaymentStatusMeta, looksLikeRawCardInput, PAYMENT_CURRENCIES } from './paymentStatusUi';
import { useToast } from '../../context/ToastContext';
import { AppSelect } from '../AppSelect';

interface BeneficiariesPanelProps {
  defaultCurrency: string;
  onSelectForSend: (ben: Beneficiary) => void;
  onChanged?: () => void;
}

export function BeneficiariesPanel({ defaultCurrency, onSelectForSend, onChanged }: BeneficiariesPanelProps) {
  const { pushToast } = useToast();
  const [items, setItems] = useState<Beneficiary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [benType, setBenType] = useState<'vendor' | 'individual' | 'enterprise' | 'internal'>('vendor');
  const [bankOrProvider, setBankOrProvider] = useState('');
  const [accountIdentifier, setAccountIdentifier] = useState('');
  const [routingOrIfsc, setRoutingOrIfsc] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency || 'USD');
  const [limitInput, setLimitInput] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const data = await apiClient.get<{ beneficiaries: Beneficiary[] }>(`/beneficiaries${q}`);
      setItems(data.beneficiaries || []);
    } catch {
      pushToast({ title: 'Could not load beneficiaries', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (looksLikeRawCardInput(accountIdentifier)) {
      pushToast({
        title: 'Raw card numbers are blocked',
        description: 'Enter a bank account suffix, IBAN, routing code, or UPI VPA instead.',
        variant: 'error',
      });
      return;
    }
    setSaving(true);
    try {
      const limitCents = limitInput.trim() ? parseCurrencyToCents(limitInput) : null;
      await apiClient.post('/beneficiaries', {
        display_name: displayName.trim(),
        beneficiary_type: benType,
        bank_or_provider: bankOrProvider.trim() || 'Bank Rail',
        account_identifier: accountIdentifier.trim(),
        routing_or_ifsc: routingOrIfsc.trim(),
        currency,
        transfer_limit_cents: limitCents && limitCents > 0 ? limitCents : null,
        notes: notes.trim(),
      });
      pushToast({ title: 'Beneficiary saved', description: 'Account identifier masked automatically.' });
      setDisplayName('');
      setBankOrProvider('');
      setAccountIdentifier('');
      setRoutingOrIfsc('');
      setLimitInput('');
      setNotes('');
      setShowForm(false);
      await load();
      onChanged?.();
    } catch (err) {
      pushToast({
        title: 'Failed to add beneficiary',
        description: err instanceof ApiError ? err.detail : 'Check details and try again.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleFav = async (ben: Beneficiary) => {
    try {
      await apiClient.patch(`/beneficiaries/${ben.id}`, { is_favourite: ben.is_favourite === 0 });
      await load();
      onChanged?.();
    } catch {
      pushToast({ title: 'Could not update favourite', variant: 'error' });
    }
  };

  const remove = async (id: number) => {
    try {
      await apiClient.delete(`/beneficiaries/${id}`);
      pushToast({ title: 'Beneficiary removed' });
      await load();
      onChanged?.();
    } catch {
      pushToast({ title: 'Could not delete beneficiary', variant: 'error' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-[#636363] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search beneficiaries by name or bank…"
            className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2 text-xs font-medium"
        >
          <Plus className="w-4 h-4" />
          {showForm ? 'Close Form' : 'Add Beneficiary'}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleAdd}
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 grid grid-cols-1 md:grid-cols-3 gap-3"
        >
          <label className="text-xs font-medium space-y-1">
            <span>Display Name</span>
            <input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Type</span>
            <AppSelect value={benType} onChange={(e) => setBenType(e.target.value as typeof benType)} className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm">
              <option value="vendor">Vendor</option>
              <option value="enterprise">Enterprise</option>
              <option value="individual">Individual</option>
              <option value="internal">Internal</option>
            </AppSelect>
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Bank / Provider</span>
            <input value={bankOrProvider} onChange={(e) => setBankOrProvider(e.target.value)} placeholder="HDFC / Chase / UPI" className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Account Suffix / VPA (masked on save)</span>
            <input required value={accountIdentifier} onChange={(e) => setAccountIdentifier(e.target.value)} placeholder="ACCT-8821 or pay@upi" className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num" />
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Routing / IFSC (optional)</span>
            <input value={routingOrIfsc} onChange={(e) => setRoutingOrIfsc(e.target.value)} className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num" />
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Currency</span>
            <AppSelect value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm">
              {PAYMENT_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </AppSelect>
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Transfer Limit (optional)</span>
            <input value={limitInput} onChange={(e) => setLimitInput(e.target.value)} placeholder="25000.00" className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num" />
          </label>
          <label className="text-xs font-medium space-y-1 md:col-span-2">
            <span>Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Preferred vendor settlement details" className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm" />
          </label>
          <div className="md:col-span-3 flex items-center justify-between pt-1">
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
              Identifiers are masked before saving; raw card numbers are blocked.
            </p>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#186F50] hover:bg-[#145C42] text-white dark:bg-[#54C99A] dark:text-[#171717] px-4 py-2 text-xs font-semibold disabled:opacity-50">
              {saving ? 'Saving…' : 'Save Beneficiary'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
          <div className="h-32 rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222]" />
          <div className="h-32 rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222]" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-dashed border-[#E6E6E3] dark:border-[#303030] p-8 text-center text-sm text-[#636363] dark:text-[#A3A3A3]">
          No saved beneficiaries yet. Add vendors or contacts for faster one-click Send Money prefill.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((ben) => {
            const meta = getPaymentStatusMeta(ben.verification_status);
            return (
              <div
                key={ben.id}
                className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{ben.display_name}</p>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3] capitalize">
                        {ben.beneficiary_type} · {ben.bank_or_provider}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFav(ben)}
                      aria-label={ben.is_favourite ? 'Remove from favourites' : 'Mark as favourite'}
                      className="p-1 text-[#636363] dark:text-[#A3A3A3] hover:text-[#8F610C] dark:hover:text-[#E6BD72]"
                    >
                      <Star className={`w-4 h-4 ${ben.is_favourite ? 'fill-[#8F610C] text-[#8F610C] dark:fill-[#E6BD72] dark:text-[#E6BD72]' : ''}`} />
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3]">{ben.masked_identifier}</span>
                    <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${meta.className}`}>
                      <span aria-hidden="true">{meta.symbol}</span>
                      {meta.label}
                    </span>
                  </div>
                  {ben.transfer_limit_cents ? (
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num tabular-nums">
                      Limit: {formatCentsExact(ben.transfer_limit_cents, ben.currency)}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030]">
                  <button
                    type="button"
                    onClick={() => onSelectForSend(ben)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-3 py-2 text-xs font-medium"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Pay
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(ben.id)}
                    aria-label={`Delete ${ben.display_name}`}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-2 text-[#636363] dark:text-[#A3A3A3] hover:text-[#B83232] dark:hover:text-[#F07878] hover:border-[#B83232]/40 dark:hover:border-[#F07878]/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
