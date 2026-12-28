import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router';
import { motion, AnimatePresence } from 'motion/react';
import {
  Plus,
  Download,
  ArrowRightLeft,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  Copy,
  Check,
  X,
  Building2,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { wsService } from '../api/websocket';
import type { Account, AccountStatus, AccountType } from '../types';
import type { LayoutOutletContext } from '../layouts/DashboardLayout';
import { formatCentsExact, maskAccountNumber, parseCurrencyToCents } from '../utils/finance';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { CardGridSkeleton } from '../components/Skeletons';
import { MotionCard } from '../components/MotionPrimitives';
import { PageHeader } from '../components/DesignPrimitives';
import { LiquidTabs, SplitConfirmButton } from '../components/OpticalGlass';
import { FieldLabel, FieldError, DisabledHint } from '../components/FormPrimitives';
import { useCopyToClipboard } from '../hooks/usePerceivedPerf';
import { useScrollRestoration, useSessionState } from '../hooks/usePreservedListState';
import { AppSelect } from '../components/AppSelect';

const ACCOUNT_TYPES: Array<{ id: AccountType | 'all'; label: string }> = [
  { id: 'all', label: 'All Types' },
  { id: 'current', label: 'Current' },
  { id: 'savings', label: 'Savings' },
  { id: 'investment', label: 'Investment' },
  { id: 'fixed_deposit', label: 'Fixed Deposits' },
  { id: 'credit', label: 'Credit' },
];

export function AccountsPage() {
  const { refreshAccounts } = useOutletContext<LayoutOutletContext>();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [filterType, setFilterType] = useSessionState<string>('accounts.filter', 'all');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('current');
  const [balanceInput, setBalanceInput] = useState('50000.00');
  const [institution, setInstitution] = useState('Auvrenta Treasury Vault');
  const [status, setStatus] = useState<AccountStatus>('active');
  const [saving, setSaving] = useState(false);
  const [revealedNumbers, setRevealedNumbers] = useState<Record<number, boolean>>({});
  const navigate = useNavigate();
  const { user } = useAuth();
  const { pushToast } = useToast();
  const { copiedId, copy } = useCopyToClipboard();
  const currency = user?.currency_preference || 'USD';

  const load = useCallback(async () => {
    try {
      const data = await apiClient.get<{ accounts: Account[] }>('/accounts');
      setAccounts(data.accounts);
    } catch {
      pushToast({ title: 'Unable to load accounts', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useScrollRestoration('accounts', !loading);

  useEffect(() => {
    load();
    const unsub = wsService.subscribe('account.balance_updated', load);
    const onLedgerUpdate = () => {
      void load();
    };
    window.addEventListener('aurelis:ledger-updated', onLedgerUpdate);
    return () => {
      unsub();
      window.removeEventListener('aurelis:ledger-updated', onLedgerUpdate);
    };
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setAccountType('current');
    setBalanceInput('25000.00');
    setInstitution('Auvrenta Treasury Vault');
    setStatus('active');
    setModalOpen(true);
  };

  const openEdit = (acct: Account) => {
    setEditing(acct);
    setName(acct.name);
    setAccountType(acct.account_type);
    setBalanceInput((acct.balance_cents / 100).toFixed(2));
    setInstitution(acct.institution);
    setStatus(acct.status);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const balance_cents = parseCurrencyToCents(balanceInput);
      if (editing) {
        await apiClient.put(`/accounts/${editing.id}`, {
          name,
          account_type: accountType,
          balance_cents,
          institution,
          status,
        });
        pushToast({ title: 'Account updated', description: `${name} saved.` });
      } else {
        await apiClient.post('/accounts', {
          name,
          account_type: accountType,
          balance_cents,
          institution,
          status,
          currency,
        });
        pushToast({ title: 'Account created', description: `${name} provisioned.` });
      }
      setModalOpen(false);
      await load();
      await refreshAccounts();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.detail : 'Check inputs and try again.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (acct: Account) => {
    try {
      await apiClient.delete(`/accounts/${acct.id}`);
      pushToast({ title: 'Account removed', description: `${acct.name} deleted.` });
      await load();
      await refreshAccounts();
    } catch {
      pushToast({ title: 'Delete failed', variant: 'error' });
    }
  };

  const downloadStatement = async (acct: Account) => {
    try {
      const csv = await apiClient.get<string>(`/accounts/${acct.id}/statement`);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `statement-${acct.account_number}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ title: 'Statement downloaded', description: acct.name });
    } catch {
      pushToast({ title: 'Could not download statement', variant: 'error' });
    }
  };

  const visibleAccounts =
    filterType === 'all' ? accounts : accounts.filter((a) => a.account_type === filterType);

  const totalBalanceCents = accounts.reduce((acc, a) => acc + a.balance_cents, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Treasury Accounts"
        title="Accounts Management"
        subtitle={
          <>
            Consolidated net balances across {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}:{' '}
            <span className="font-mono-num font-semibold text-[#171717] dark:text-[#F5F5F5]">
              {formatCentsExact(totalBalanceCents, currency)}
            </span>
          </>
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate('/payments')}
              className="inline-flex items-center gap-2 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222] transition-colors btn-tactile"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>Transfer Funds</span>
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity btn-tactile"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Account</span>
            </button>
          </>
        }
      />

      {/* Category tabs */}
      <LiquidTabs
        layoutId="accounts-type-filter"
        size="sm"
        tabs={ACCOUNT_TYPES.map((t) => ({ id: t.id, label: t.label }))}
        value={filterType}
        onChange={setFilterType}
      />

      {loading ? (
        <CardGridSkeleton cards={3} />
      ) : visibleAccounts.length === 0 ? (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-10 text-center space-y-3">
          <p className="text-sm font-medium">
            {accounts.length === 0 ? 'No accounts provisioned yet.' : `No ${filterType.replace('_', ' ')} accounts found.`}
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md mx-auto">
            {accounts.length === 0
              ? 'Create a treasury, savings, or investment account to begin tracking liquid balances.'
              : 'Reset the category filter to view all accounts or add a new account in this category.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {filterType !== 'all' && (
              <button
                type="button"
                onClick={() => setFilterType('all')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
              >
                Show All Accounts
              </button>
            )}
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Account
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleAccounts.map((acct, idx) => (
            <MotionCard
              key={acct.id}
              index={idx}
              hoverLift
              className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3] capitalize">
                      {acct.account_type.replace('_', ' ')} · {acct.status}
                    </p>
                    <h2 className="text-base font-semibold tracking-[-0.015em] mt-0.5">{acct.name}</h2>
                  </div>
                  <Building2 className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] shrink-0" />
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                  <span>{maskAccountNumber(acct.account_number, Boolean(revealedNumbers[acct.id]))}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setRevealedNumbers((prev) => ({ ...prev, [acct.id]: !prev[acct.id] }))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] px-2 py-0.5 text-[10px] font-sans font-medium hover:text-[#171717] dark:hover:text-white"
                    aria-label={revealedNumbers[acct.id] ? 'Hide account number' : 'Show account number'}
                  >
                    {revealedNumbers[acct.id] ? <EyeOff className="w-2.5 h-2.5" /> : <Eye className="w-2.5 h-2.5" />}
                    <span>{revealedNumbers[acct.id] ? 'Hide' : 'Show'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copy(acct.account_number, `acct-${acct.id}`)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] px-2 py-0.5 text-[10px] font-sans font-medium hover:text-[#171717] dark:hover:text-white"
                    aria-label={`Copy account number for ${acct.name}`}
                  >
                    {copiedId === `acct-${acct.id}` ? (
                      <>
                        <Check className="w-2.5 h-2.5 text-[#186F50] dark:text-[#54C99A]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-2.5 h-2.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">{acct.institution}</p>

                <div className="mt-5">
                  <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">Available Balance</p>
                  <p
                    className={`text-2xl font-semibold font-mono-num tabular-nums mt-0.5 ${
                      acct.balance_cents < 0 ? 'text-[#B83232] dark:text-[#F07878]' : ''
                    }`}
                  >
                    {formatCentsExact(acct.balance_cents, user?.currency_preference || acct.currency)}
                  </p>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`/accounts/${acct.id}`)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium hover:underline underline-offset-4"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View details</span>
                </button>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => downloadStatement(acct)}
                    aria-label={`Download statement for ${acct.name}`}
                    title="Download CSV statement"
                    className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(acct)}
                    aria-label={`Edit ${acct.name}`}
                    title="Edit account"
                    className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <SplitConfirmButton
                    label="Remove"
                    confirmLabel="Confirm"
                    pendingLabel="Removing…"
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                    onConfirm={() => handleDelete(acct)}
                  />
                </div>
              </div>
            </MotionCard>
          ))}
        </div>
      )}

      {/* Create/Edit Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setModalOpen(false)}
              className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              role="dialog"
              aria-modal="true"
              aria-label={editing ? 'Edit account' : 'Create account'}
              className="relative z-10 w-full max-w-md rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold tracking-[-0.015em]">{editing ? 'Edit Account' : 'Create Account'}</h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close modal"
                  className="p-1 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form noValidate onSubmit={handleSave} className="space-y-4">
                <div>
                  <FieldLabel htmlFor="acct-name" required>
                    Account Name
                  </FieldLabel>
                  <input
                    id="acct-name"
                    required
                    aria-invalid={name.length > 0 && name.trim().length < 2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="European Treasury Reserve"
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                  <FieldError message={name.length > 0 && name.trim().length < 2 ? 'Enter an account name (at least 2 characters).' : null} />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="acct-type" required>
                      Account Category
                    </FieldLabel>
                    <AppSelect
                      id="acct-type"
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value as AccountType)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="current">Current</option>
                      <option value="savings">Savings</option>
                      <option value="investment">Investment</option>
                      <option value="fixed_deposit">Fixed Deposit</option>
                      <option value="credit">Credit</option>
                    </AppSelect>
                  </div>
                  <div>
                    <FieldLabel htmlFor="acct-status" required>
                      Status
                    </FieldLabel>
                    <AppSelect
                      id="acct-status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as AccountStatus)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="active">Active</option>
                      <option value="frozen">Frozen</option>
                      <option value="closed">Closed</option>
                    </AppSelect>
                  </div>
                </div>

                <div>
                  <FieldLabel htmlFor="acct-balance" required>
                    Balance ({currency})
                  </FieldLabel>
                  <input
                    id="acct-balance"
                    required
                    value={balanceInput}
                    onChange={(e) => setBalanceInput(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm font-mono-num"
                  />
                </div>

                <div>
                  <FieldLabel htmlFor="acct-inst" required>
                    Custody Institution
                  </FieldLabel>
                  <input
                    id="acct-inst"
                    required
                    aria-invalid={institution.length > 0 && institution.trim().length < 2}
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>

                {(() => {
                  const disabledReason =
                    name.trim().length < 2
                      ? 'Enter an account name (at least 2 characters) to continue.'
                      : institution.trim().length < 2
                        ? 'Enter a custody institution name.'
                        : !balanceInput.trim() || !Number.isFinite(Number(balanceInput.replace(/,/g, '')))
                          ? 'Enter a valid numeric balance.'
                          : null;
                  return (
                    <div className="pt-2 space-y-2">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setModalOpen(false)}
                          className="rounded-xl px-4 py-2 text-xs font-medium border border-[#E6E6E3] dark:border-[#303030]"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={saving || Boolean(disabledReason)}
                          className="rounded-xl px-5 py-2 text-xs font-semibold bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] disabled:opacity-45"
                        >
                          {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Account'}
                        </button>
                      </div>
                      <div className="flex justify-end">
                        <DisabledHint reason={!saving ? disabledReason : null} />
                      </div>
                    </div>
                  );
                })()}
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
