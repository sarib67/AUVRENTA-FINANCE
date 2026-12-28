import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { FileText, Plus, Search, Pencil, Trash2, X } from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import type { Client } from '../types';
import { chunkReferenceCode, formatCentsExact, parseCurrencyToCents } from '../utils/finance';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';
import { PageHeader } from '../components/DesignPrimitives';
import { LiquidTabs, SplitConfirmButton } from '../components/OpticalGlass';
import { TableLedgerSkeleton } from '../components/Skeletons';
import { useDebounce } from '../hooks/usePerceivedPerf';
import { useScrollRestoration, useSessionState } from '../hooks/usePreservedListState';
import { normalizeSearchQuery } from '../utils/search';
import { DisabledHint, FieldLabel } from '../components/FormPrimitives';
import { AppSelect } from '../components/AppSelect';

export function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [metrics, setMetrics] = useState({ total_clients: 0, active_clients: 0, new_clients: 0, high_value_clients: 0 });
  const [search, setSearch] = useSessionState<string>('clients.search', '');
  const [statusFilter, setStatusFilter] = useSessionState<string>('clients.status', 'all');
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [accountType, setAccountType] = useState('Corporate Treasury');
  const [aumInput, setAumInput] = useState('2500000.00');
  const [status, setStatus] = useState<Client['status']>('active');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  const { pushToast } = useToast();
  const debouncedSearch = useDebounce(search, 160);
  const normalizedSearch = normalizeSearchQuery(debouncedSearch);
  const currency = user?.currency_preference || 'USD';

  useScrollRestoration('clients', !loading || clients.length > 0);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (normalizedSearch) qs.set('search', normalizedSearch);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await apiClient.get<{
        clients: Client[];
        metrics: { total_clients: number; active_clients: number; new_clients: number; high_value_clients: number };
      }>(`/clients?${qs.toString()}`);
      setClients(res.clients);
      setMetrics(res.metrics);
    } catch {
      pushToast({ title: 'Unable to load clients', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [normalizedSearch, statusFilter, pushToast]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setEmail('');
    setCompany('');
    setAccountType('Corporate Treasury');
    setAumInput('1500000.00');
    setStatus('active');
    setModalOpen(true);
  };

  const openEdit = (c: Client) => {
    setEditing(c);
    setName(c.name);
    setEmail(c.email);
    setCompany(c.company);
    setAccountType(c.account_type);
    setAumInput((c.managed_assets_cents / 100).toFixed(2));
    setStatus(c.status);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        email,
        company,
        account_type: accountType,
        managed_assets_cents: parseCurrencyToCents(aumInput),
        status,
      };
      if (editing) {
        await apiClient.put(`/clients/${editing.id}`, payload);
        pushToast({ title: 'Client updated', description: name });
      } else {
        await apiClient.post('/clients', payload);
        pushToast({ title: 'Demonstration client added', description: `${name} · ${company}` });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.detail : 'Check client details.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (c: Client) => {
    try {
      await apiClient.delete(`/clients/${c.id}`);
      if (selectedClient?.id === c.id) setSelectedClient(null);
      pushToast({ title: 'Client removed', description: c.name });
      await load();
    } catch {
      pushToast({ title: 'Delete failed', variant: 'error' });
    }
  };

  if (loading && clients.length === 0) {
    return <TableLedgerSkeleton rows={5} />;
  }

  return (
    <div className="space-y-6">
      <MotionSection>
        <PageHeader
          kicker="Mandate Directory"
          title="Client Management"
          subtitle="Client mandates, managed assets and account activity"
          actions={
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity btn-tactile"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Client</span>
            </button>
          }
        />
      </MotionSection>

      {/* 4 Client Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MotionCard index={0} hoverLift className="relative overflow-hidden rounded-[18px] bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-5">
          <div className="aurelis-accent-hairline" aria-hidden="true" />
          <p className="text-xs font-medium text-[#A3A3A3]">Total Clients</p>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">{metrics.total_clients}</p>
        </MotionCard>
        <MotionCard index={1} hoverLift className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Active Clients</p>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">{metrics.active_clients}</p>
        </MotionCard>
        <MotionCard index={2} hoverLift className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">New / Onboarding</p>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">{metrics.new_clients}</p>
        </MotionCard>
        <MotionCard index={3} hoverLift className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5">
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">High-Value ($3M+)</p>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">{metrics.high_value_clients}</p>
        </MotionCard>
      </div>

      {/* Search & Filter */}
      <MotionSection delay={0.1} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client name, company, email, or ID..."
            aria-label="Search clients"
            className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-9 pr-9 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear client search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg inline-flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <LiquidTabs
          layoutId="clients-status-tabs"
          size="sm"
          tabs={['all', 'vip', 'active', 'onboarding', 'inactive'].map((st) => ({
            id: st,
            label: st === 'all' ? 'All' : st.charAt(0).toUpperCase() + st.slice(1),
          }))}
          value={statusFilter}
          onChange={setStatusFilter}
        />
      </MotionSection>

      {/* Client Table */}
      <MotionCard index={4} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]">
                <th className="py-3.5 px-5 font-medium">Client</th>
                <th className="py-3.5 px-4 font-medium">Client ID</th>
                <th className="py-3.5 px-4 font-medium">Email</th>
                <th className="py-3.5 px-4 font-medium">Account Type</th>
                <th className="py-3.5 px-4 font-medium text-right">Managed Assets</th>
                <th className="py-3.5 px-4 font-medium">Last Activity</th>
                <th className="py-3.5 px-4 font-medium">Status</th>
                <th className="py-3.5 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-6 text-center">
                    <div className="max-w-md mx-auto space-y-2">
                      <p className="text-sm font-semibold">
                        {normalizedSearch || statusFilter !== 'all'
                          ? 'No clients match your current filters'
                          : 'No clients added yet'}
                      </p>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                        {normalizedSearch || statusFilter !== 'all'
                          ? 'Clear your search query or switch status filter to inspect all mandates.'
                          : 'Add a client mandate to start tracking managed assets.'}
                      </p>
                      <div className="pt-2 flex items-center justify-center gap-2">
                        {(normalizedSearch || statusFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearch('');
                              setStatusFilter('all');
                            }}
                            className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
                          >
                            Clear filters
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={openCreate}
                          className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium"
                        >
                          Add Client
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
              clients.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => setSelectedClient(c)}
                  className="cursor-pointer hover:bg-[#F5F5F3]/70 dark:hover:bg-[#222222]/60 transition-colors"
                >
                  <td className="py-3.5 px-5">
                    <p className="font-semibold text-[#171717] dark:text-[#F5F5F5]">{c.name}</p>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{c.company}</p>
                  </td>
                  <td className="py-3.5 px-4 font-mono-num text-[#636363] dark:text-[#A3A3A3]">{chunkReferenceCode(c.client_code)}</td>
                  <td className="py-3.5 px-4 text-[#636363] dark:text-[#A3A3A3]">{c.email}</td>
                  <td className="py-3.5 px-4">{c.account_type}</td>
                  <td className="py-3.5 px-4 text-right font-mono-num font-semibold">
                    {formatCentsExact(c.managed_assets_cents, currency)}
                  </td>
                  <td className="py-3.5 px-4 font-mono-num text-[#636363] dark:text-[#A3A3A3]">{c.last_activity_at.slice(0, 10)}</td>
                  <td className="py-3.5 px-4 capitalize font-medium">{c.status}</td>
                  <td className="py-3.5 px-5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        to={`/payments?tab=invoices&clientId=${c.id}`}
                        aria-label={`Invoice ${c.name}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222] whitespace-nowrap"
                      >
                        <FileText className="w-3 h-3" />
                        <span>Invoice</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        aria-label={`Edit ${c.name}`}
                        className="p-1.5 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <SplitConfirmButton
                        label="Delete"
                        confirmLabel="Confirm"
                        pendingLabel="…"
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                        onConfirm={() => handleDelete(c)}
                      />
                    </div>
                  </td>
                </tr>
              ))
              )}
            </tbody>
          </table>
        </div>
      </MotionCard>

      {/* Client Profile Drawer */}
      <AnimatePresence>
        {selectedClient && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedClient(null)}
              className="fixed inset-0 bg-black/40"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              aria-label="Client financial profile"
              className="relative z-10 w-full max-w-md bg-white dark:bg-[#191919] border-l border-[#E6E6E3] dark:border-[#303030] p-6 overflow-y-auto"
            >
              <div className="flex items-start justify-between pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
                <div>
                  <p className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">{chunkReferenceCode(selectedClient.client_code)} · Client Profile</p>
                  <h2 className="text-xl font-semibold mt-1">{selectedClient.name}</h2>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">{selectedClient.company}</p>
                </div>
                <button type="button" onClick={() => setSelectedClient(null)} aria-label="Close client profile" className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]">
                  <X className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
                </button>
              </div>

              <div className="py-5 border-b border-[#E6E6E3] dark:border-[#303030]">
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Total Managed Assets</p>
                <p className="text-3xl font-semibold font-mono-num mt-1">
                  {formatCentsExact(selectedClient.managed_assets_cents, currency)}
                </p>
                <p className="text-xs text-[#186F50] dark:text-[#54C99A] mt-1">
                  Mandate: {selectedClient.account_type}
                </p>
              </div>

              <div className="py-5 space-y-3 text-xs">
                <h3 className="font-semibold text-sm">Linked Mandate Summary</h3>
                <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[#636363] dark:text-[#A3A3A3]">Primary Custody Account</span>
                    <span className="font-mono-num">65% Allocation</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#636363] dark:text-[#A3A3A3]">Liquidity &amp; Fixed Income</span>
                    <span className="font-mono-num">35% Allocation</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#636363] dark:text-[#A3A3A3]">Contact Email</span>
                    <span>{selectedClient.email}</span>
                  </div>
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Add/Edit Client Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setModalOpen(false)}
              className="fixed inset-0 bg-black/45"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              role="dialog"
              aria-modal="true"
              aria-label={editing ? 'Edit client' : 'Add client'}
              className="relative z-10 w-full max-w-md rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold tracking-[-0.015em]">{editing ? 'Edit Client' : 'Add Demonstration Client'}</h2>
                <button type="button" onClick={() => setModalOpen(false)} aria-label="Close" className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]">
                  <X className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
                </button>
              </div>
              <form noValidate onSubmit={handleSave} className="space-y-4">
                <div>
                  <FieldLabel htmlFor="cl-name" required>
                    Full Name
                  </FieldLabel>
                  <input
                    id="cl-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="cl-company" required>
                    Company / Organization
                  </FieldLabel>
                  <input
                    id="cl-company"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="cl-email" required>
                    Email
                  </FieldLabel>
                  <input
                    id="cl-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="cl-type" required>
                      Account Type
                    </FieldLabel>
                    <input
                      id="cl-type"
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="cl-status" required>
                      Status
                    </FieldLabel>
                    <AppSelect
                      id="cl-status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as Client['status'])}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                    >
                      <option value="active">Active</option>
                      <option value="vip">VIP</option>
                      <option value="onboarding">Onboarding</option>
                      <option value="inactive">Inactive</option>
                    </AppSelect>
                  </div>
                </div>
                <div>
                  <FieldLabel htmlFor="cl-aum" required>
                    Managed Assets ({currency})
                  </FieldLabel>
                  <input
                    id="cl-aum"
                    value={aumInput}
                    onChange={(e) => setAumInput(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm font-mono-num"
                  />
                </div>
                <div className="pt-2 space-y-2">
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="rounded-xl px-4 py-2 text-xs border border-[#E6E6E3] dark:border-[#303030]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving || !name.trim() || !company.trim() || !email.trim()}
                      className="rounded-xl px-5 py-2 text-xs font-medium bg-[#171717] text-white dark:bg-white dark:text-[#171717] disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : 'Save Client'}
                    </button>
                  </div>
                  {(!name.trim() || !company.trim() || !email.trim()) && (
                    <DisabledHint
                      reason="Complete Full Name, Company, and Email above to save this client."
                      className="justify-end w-full"
                    />
                  )}
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
