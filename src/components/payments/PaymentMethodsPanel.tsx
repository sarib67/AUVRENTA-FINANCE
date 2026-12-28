import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, ShieldCheck, Star, Trash2, Plus, AlertTriangle } from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import type { PaymentMethodItem, PaymentProviderReadiness } from '../../types';
import { getPaymentStatusMeta, looksLikeRawCardInput } from './paymentStatusUi';
import { useToast } from '../../context/ToastContext';
import { AppSelect } from '../AppSelect';

export function PaymentMethodsPanel({ onChanged }: { onChanged?: () => void }) {
  const { pushToast } = useToast();
  const [methods, setMethods] = useState<PaymentMethodItem[]>([]);
  const [readiness, setReadiness] = useState<PaymentProviderReadiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [methodType, setMethodType] = useState<'bank_account' | 'upi' | 'debit_card' | 'credit_card' | 'wallet'>('bank_account');
  const [label, setLabel] = useState('');
  const [providerName, setProviderName] = useState('');
  const [last4OrHandle, setLast4OrHandle] = useState('');
  const [brandOrRail, setBrandOrRail] = useState('');
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.get<{ payment_methods: PaymentMethodItem[]; provider_readiness: PaymentProviderReadiness }>('/payment-methods');
      setMethods(data.payment_methods || []);
      setReadiness(data.provider_readiness || null);
    } catch {
      pushToast({ title: 'Could not load payment methods', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (looksLikeRawCardInput(last4OrHandle)) {
      pushToast({
        title: 'Do not enter full card numbers',
        description: 'Only enter the last 4 digits, masked bank suffix, or UPI handle.',
        variant: 'error',
      });
      return;
    }
    setSaving(true);
    try {
      await apiClient.post('/payment-methods', {
        method_type: methodType,
        label: label.trim(),
        provider_name: providerName.trim(),
        last4_or_handle: last4OrHandle.trim(),
        brand_or_rail: brandOrRail.trim(),
        set_as_default: setAsDefault,
      });
      pushToast({ title: 'Masked payment method saved' });
      setLabel('');
      setProviderName('');
      setLast4OrHandle('');
      setBrandOrRail('');
      setSetAsDefault(false);
      setShowForm(false);
      await load();
      onChanged?.();
    } catch (err) {
      pushToast({
        title: 'Could not add payment method',
        description: err instanceof ApiError ? err.detail : 'Verify masked details and try again.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const makeDefault = async (id: number) => {
    try {
      await apiClient.post(`/payment-methods/${id}/set-default`);
      pushToast({ title: 'Default payment method updated' });
      await load();
      onChanged?.();
    } catch {
      pushToast({ title: 'Failed to update default method', variant: 'error' });
    }
  };

  const remove = async (id: number) => {
    try {
      await apiClient.delete(`/payment-methods/${id}`);
      pushToast({ title: 'Payment method removed' });
      await load();
      onChanged?.();
    } catch {
      pushToast({ title: 'Failed to remove method', variant: 'error' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#8F610C]/35 dark:border-[#E6BD72]/35 bg-[#8F610C]/10 dark:bg-[#E6BD72]/10 px-4 py-3 flex flex-wrap items-start gap-2.5 text-xs">
        <AlertTriangle className="w-4 h-4 text-[#8F610C] dark:text-[#E6BD72] shrink-0 mt-0.5" />
        <p className="text-[#636363] dark:text-[#A3A3A3]">
          <strong className="text-[#171717] dark:text-[#F5F5F5]">Masked / tokenized storage only:</strong> Auvrenta never collects or stores full card numbers (PAN), CVVs, or UPI PINs.
          Live provider tokenization is{' '}
          <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
            {readiness?.operating_mode === 'live' ? 'active' : 'not configured (demo mode)'}
          </span>
          .
        </p>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-[-0.015em]">Saved Payment Methods</h2>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Manage masked bank rails, UPI VPAs, wallets, and tokenized card references.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2 text-xs font-medium"
        >
          <Plus className="w-4 h-4" />
          {showForm ? 'Close' : 'Add Masked Method'}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleAdd}
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 grid grid-cols-1 md:grid-cols-3 gap-3"
        >
          <label className="text-xs font-medium space-y-1">
            <span>Method Type</span>
            <AppSelect value={methodType} onChange={(e) => setMethodType(e.target.value as typeof methodType)} className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm">
              <option value="bank_account">Bank Account</option>
              <option value="upi">UPI Handle</option>
              <option value="debit_card">Debit Card (last 4 only)</option>
              <option value="credit_card">Credit Card (last 4 only)</option>
              <option value="wallet">Digital Wallet</option>
            </AppSelect>
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Nickname / Label</span>
            <input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Corporate Treasury" className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Bank / Provider</span>
            <input required value={providerName} onChange={(e) => setProviderName(e.target.value)} placeholder="Chase / HDFC / Visa" className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Last 4 Digits or Masked Handle</span>
            <input required value={last4OrHandle} onChange={(e) => setLast4OrHandle(e.target.value)} placeholder="4242 or finance@okicici" className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num" />
          </label>
          <label className="text-xs font-medium space-y-1">
            <span>Rail / Network (optional)</span>
            <input value={brandOrRail} onChange={(e) => setBrandOrRail(e.target.value)} placeholder="ACH / NEFT / Mastercard" className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm" />
          </label>
          <label className="flex items-center gap-2 text-xs font-medium pt-5">
            <input type="checkbox" checked={setAsDefault} onChange={(e) => setSetAsDefault(e.target.checked)} className="rounded" />
            Set as default payment method
          </label>
          <div className="md:col-span-3 flex items-center justify-between pt-1">
            <span className="inline-flex items-center gap-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
              Server strictly rejects raw PAN/CVV fields.
            </span>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#186F50] hover:bg-[#145C42] text-white dark:bg-[#54C99A] dark:text-[#171717] px-4 py-2 text-xs font-semibold disabled:opacity-50">
              {saving ? 'Saving…' : 'Save Method'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
          <div className="h-28 rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222]" />
          <div className="h-28 rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222]" />
        </div>
      ) : methods.length === 0 ? (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-dashed border-[#E6E6E3] dark:border-[#303030] p-8 text-center text-sm text-[#636363] dark:text-[#A3A3A3]">
          No payment methods registered yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {methods.map((pm) => {
            const meta = getPaymentStatusMeta(pm.verification_status);
            return (
              <div key={pm.id} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] flex items-center justify-center">
                      <CreditCard className="w-4 h-4 text-[#171717] dark:text-[#F5F5F5]" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold flex items-center gap-1.5">
                        {pm.label}
                        {pm.is_default === 1 && (
                          <span className="text-[10px] font-medium rounded-lg bg-[#186F50]/15 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A] px-1.5 py-0.5">
                            Default
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                        {pm.provider_name} · {pm.method_type.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>
                  <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${meta.className}`}>
                    <span aria-hidden="true">{meta.symbol}</span>
                    {meta.label}
                  </span>
                </div>
                <p className="text-sm font-mono-num font-medium">{pm.masked_account}</p>
                <div className="flex items-center justify-between pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030] text-xs">
                  {pm.is_default === 0 ? (
                    <button type="button" onClick={() => makeDefault(pm.id)} className="inline-flex items-center gap-1 text-[#636363] dark:text-[#A3A3A3] hover:text-[#186F50] dark:hover:text-[#54C99A]">
                      <Star className="w-3.5 h-3.5" />
                      Set default
                    </button>
                  ) : (
                    <span className="text-[#186F50] dark:text-[#54C99A] font-medium">Primary rail</span>
                  )}
                  <button type="button" onClick={() => remove(pm.id)} aria-label={`Remove ${pm.label}`} className="text-[#636363] dark:text-[#A3A3A3] hover:text-[#B83232] dark:hover:text-[#F07878]">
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
