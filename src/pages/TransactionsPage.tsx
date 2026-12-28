import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { Plus, Search, Trash2, X, ChevronLeft, ChevronRight, Pencil, CheckCircle2 } from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { wsService } from '../api/websocket';
import type { Transaction, TransactionStatus, TransactionType } from '../types';
import type { LayoutOutletContext } from '../layouts/DashboardLayout';
import { chunkReferenceCode, formatCentsExact, parseCurrencyToCents } from '../utils/finance';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';
import { PageHeader, StatusBadge } from '../components/DesignPrimitives';
import { SplitConfirmButton } from '../components/OpticalGlass';
import { TableLedgerSkeleton } from '../components/Skeletons';
import { useDebounce } from '../hooks/usePerceivedPerf';
import { useScrollRestoration, useSessionState } from '../hooks/usePreservedListState';
import { normalizeSearchQuery, useRecentSearches } from '../utils/search';
import { DisabledHint, FieldError, FieldLabel } from '../components/FormPrimitives';
import { AppSelect } from '../components/AppSelect';

const STATUS_BADGE_TONE: Record<TransactionStatus, 'success' | 'warning' | 'neutral' | 'danger'> = {
  completed: 'success',
  pending: 'warning',
  processing: 'neutral',
  failed: 'danger',
};

export function TransactionsPage() {
  const { accounts, refreshAccounts } = useOutletContext<LayoutOutletContext>();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useSessionState<number>('tx.page', 1);
  const [search, setSearch] = useSessionState<string>('tx.search', '');
  const [typeFilter, setTypeFilter] = useSessionState<string>('tx.type', 'all');
  const [statusFilter, setStatusFilter] = useSessionState<string>('tx.status', 'all');
  const [sort, setSort] = useSessionState<string>('tx.sort', 'date_desc');
  const [loading, setLoading] = useState(true);

  const [drawerTx, setDrawerTx] = useState<Transaction | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [formAccountId, setFormAccountId] = useState<number>(0);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState('Advisory Revenue');
  const [formAmount, setFormAmount] = useState('2500.00');
  const [formType, setFormType] = useState<TransactionType>('income');
  const [formMethod, setFormMethod] = useState('SWIFT Wire');
  const [formStatus, setFormStatus] = useState<TransactionStatus>('completed');
  const [formDesc, setFormDesc] = useState('');
  const [formTouched, setFormTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const { user } = useAuth();
  const { pushToast } = useToast();
  const debouncedSearch = useDebounce(search, 160);
  const normalizedSearch = normalizeSearchQuery(debouncedSearch);
  const { recent: recentSearches, recordSearch, clearRecent } = useRecentSearches('transactions');
  const currency = user?.currency_preference || 'USD';

  useScrollRestoration('transactions', !loading || transactions.length > 0);

  useEffect(() => {
    if (accounts.length > 0 && !accounts.some((a) => a.id === Number(formAccountId))) {
      setFormAccountId(accounts[0].id);
    }
  }, [accounts, formAccountId]);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '10',
        sort,
      });
      if (normalizedSearch) qs.set('search', normalizedSearch);
      if (typeFilter !== 'all') qs.set('type', typeFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);

      const res = await apiClient.get<{
        transactions: Transaction[];
        pagination: { total: number; page: number; pages: number };
      }>(`/transactions?${qs.toString()}`);

      setTransactions(res.transactions);
      setTotal(res.pagination.total);
      setPages(res.pagination.pages);
      if (normalizedSearch.length >= 2) {
        recordSearch(normalizedSearch);
      }
    } catch {
      pushToast({ title: 'Failed to load transactions', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, sort, normalizedSearch, typeFilter, statusFilter, pushToast, recordSearch]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    const u1 = wsService.subscribe('transaction.created', loadTransactions);
    const u2 = wsService.subscribe('transaction.updated', loadTransactions);
    const onLedgerUpdate = () => {
      void loadTransactions();
    };
    window.addEventListener('aurelis:ledger-updated', onLedgerUpdate);
    return () => {
      u1();
      u2();
      window.removeEventListener('aurelis:ledger-updated', onLedgerUpdate);
    };
  }, [loadTransactions]);

  const openCreate = () => {
    setEditingTx(null);
    setFormAccountId(accounts[0]?.id || 0);
    setFormTitle('');
    setFormCategory('Advisory Revenue');
    setFormAmount('12500.00');
    setFormType('income');
    setFormMethod('Wire Transfer');
    setFormStatus('completed');
    setFormDesc('');
    setFormTouched(false);
    setModalOpen(true);
  };

  const openEdit = (tx: Transaction) => {
    setEditingTx(tx);
    setFormAccountId(tx.account_id);
    setFormTitle(tx.title);
    setFormCategory(tx.category);
    setFormAmount((tx.amount_cents / 100).toFixed(2));
    setFormType(tx.type);
    setFormMethod(tx.payment_method);
    setFormStatus(tx.status);
    setFormDesc(tx.description);
    setFormTouched(false);
    setModalOpen(true);
  };

  const parsedAmountCents = parseCurrencyToCents(formAmount);
  const titleError = formTouched && formTitle.trim().length < 2 ? 'Enter a descriptive transaction title (at least 2 characters).' : '';
  const amountError = formTouched && parsedAmountCents <= 0 ? 'Enter a valid positive transaction amount greater than 0.' : '';
  const hasSelectedAccount = Number(formAccountId) > 0 && accounts.some((a) => a.id === Number(formAccountId));
  const formInvalid =
    !hasSelectedAccount || formTitle.trim().length < 2 || parsedAmountCents <= 0 || !formCategory.trim() || !formMethod.trim();
  const disabledReason = !hasSelectedAccount
    ? 'Create an account first before recording a transaction.'
    : !formTitle.trim()
      ? 'Enter a transaction title to continue.'
      : parsedAmountCents <= 0
        ? 'Enter a valid positive amount.'
        : !formCategory.trim() || !formMethod.trim()
          ? 'Specify both category and payment method.'
          : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormTouched(true);
    if (formInvalid) return;

    setSaving(true);
    try {
      const payload = {
        account_id: Number(formAccountId),
        title: formTitle.trim(),
        category: formCategory.trim(),
        amount_cents: parsedAmountCents,
        type: formType,
        payment_method: formMethod.trim(),
        status: formStatus,
        description: formDesc.trim(),
      };
      if (editingTx) {
        await apiClient.put(`/transactions/${editingTx.id}`, payload);
        pushToast({ title: 'Transaction updated', description: formTitle });
      } else {
        await apiClient.post('/transactions', payload);
        pushToast({ title: 'Transaction created', description: `${formTitle} · ${formatCentsExact(parsedAmountCents, currency)}` });
      }
      setModalOpen(false);
      await loadTransactions();
      await refreshAccounts();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.detail : 'Unable to save transaction.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tx: Transaction) => {
    try {
      await apiClient.delete(`/transactions/${tx.id}`);
      if (drawerTx?.id === tx.id) setDrawerTx(null);
      pushToast({ title: 'Transaction deleted', description: tx.reference_code });
      await loadTransactions();
      await refreshAccounts();
    } catch {
      pushToast({ title: 'Delete failed', variant: 'error' });
    }
  };

  if (loading && transactions.length === 0) {
    return <TableLedgerSkeleton rows={6} />;
  }

  return (
    <div className="space-y-6">
      <MotionSection>
        <PageHeader
          kicker="Atomic Ledger"
          title="Transaction Management"
          subtitle={`${total} ledger entries · Real-time atomic balance updates`}
          actions={
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity btn-tactile"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Transaction</span>
            </button>
          }
        />
      </MotionSection>

      {/* Filters & Search */}
      <MotionSection delay={0.05} className="aurelis-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by title, reference ID, or category..."
              aria-label="Search transactions"
              className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-9 pr-10 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setPage(1);
                }}
                aria-label="Clear search query"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg inline-flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              aria-label="Filter by type"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
            >
              <option value="all">All Types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
              <option value="deposit">Deposit</option>
              <option value="withdrawal">Withdrawal</option>
              <option value="transfer">Transfer</option>
              <option value="investment">Investment</option>
            </AppSelect>

            <AppSelect
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="processing">Processing</option>
              <option value="failed">Failed</option>
            </AppSelect>

            <AppSelect
              aria-label="Sort transactions"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
            >
              <option value="date_desc">Newest First</option>
              <option value="date_asc">Oldest First</option>
              <option value="amount_desc">Highest Amount</option>
              <option value="amount_asc">Lowest Amount</option>
            </AppSelect>
          </div>
        </div>

        {recentSearches.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[#636363] dark:text-[#A3A3A3]">Recent searches:</span>
            {recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => {
                  setSearch(term);
                  setPage(1);
                }}
                className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 hover:border-[#171717] dark:hover:border-white/40 transition-colors"
              >
                {term}
              </button>
            ))}
            <button
              type="button"
              onClick={clearRecent}
              className="text-[#636363] dark:text-[#A3A3A3] hover:underline ml-1"
            >
              Clear recent
            </button>
          </div>
        )}
      </MotionSection>

      {/* Table */}
      <MotionCard index={1} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]">
                <th className="py-3.5 px-5 font-medium">Reference</th>
                <th className="py-3.5 px-4 font-medium">Description</th>
                <th className="py-3.5 px-4 font-medium">Account</th>
                <th className="py-3.5 px-4 font-medium">Category</th>
                <th className="py-3.5 px-4 font-medium">Date</th>
                <th className="py-3.5 px-4 font-medium">Status</th>
                <th className="py-3.5 px-4 font-medium text-right">Amount</th>
                <th className="py-3.5 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={8} className="py-4 px-5">
                      <div className="h-4 bg-[#F5F5F3] dark:bg-[#222222] rounded" />
                    </td>
                  </tr>
                ))
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-6 text-center">
                    <div className="max-w-md mx-auto space-y-2">
                      <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        {normalizedSearch || typeFilter !== 'all' || statusFilter !== 'all'
                          ? 'No transactions match your current filters'
                          : 'Your transactions will appear here once you add or import them.'}
                      </p>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                        {normalizedSearch || typeFilter !== 'all' || statusFilter !== 'all'
                          ? 'Adjust your keyword search, type, or status filter to inspect all ledger entries.'
                          : 'Record an entry or initiate a simulated payment to populate this ledger.'}
                      </p>
                      <div className="pt-2 flex items-center justify-center gap-2">
                        {(normalizedSearch || typeFilter !== 'all' || statusFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearch('');
                              setTypeFilter('all');
                              setStatusFilter('all');
                              setPage(1);
                            }}
                            className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                          >
                            Clear filters
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={openCreate}
                          className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold"
                        >
                          New Transaction
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const isCredit = tx.type === 'income' || tx.type === 'deposit';
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setDrawerTx(tx)}
                      className="cursor-pointer hover:bg-[#F5F5F3]/70 dark:hover:bg-[#222222]/60 transition-colors"
                    >
                      <td className="py-3.5 px-5 font-mono-num text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                        {chunkReferenceCode(tx.reference_code)}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#171717] dark:text-[#F5F5F5] max-w-[260px] truncate">
                        {tx.title}
                      </td>
                      <td className="py-3.5 px-4 text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">{tx.account_name}</td>
                      <td className="py-3.5 px-4 text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">{tx.category}</td>
                      <td className="py-3.5 px-4 font-mono-num text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                        {tx.occurred_at.slice(0, 10)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusBadge tone={STATUS_BADGE_TONE[tx.status]}>
                          <span className="capitalize">{tx.status}</span>
                        </StatusBadge>
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono-num font-semibold whitespace-nowrap ${
                          isCredit ? 'text-[#186F50] dark:text-[#54C99A]' : ''
                        }`}
                      >
                        {isCredit ? '+' : '-'}
                        {formatCentsExact(tx.amount_cents, currency)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(tx)}
                            aria-label={`Edit ${tx.title}`}
                            title={`Edit ${tx.title}`}
                            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <SplitConfirmButton
                            label="Delete"
                            confirmLabel="Confirm"
                            pendingLabel="…"
                            icon={<Trash2 className="w-3.5 h-3.5" />}
                            onConfirm={() => handleDelete(tx)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3.5 border-t border-[#E6E6E3] dark:border-[#303030] flex items-center justify-between text-xs text-[#636363] dark:text-[#A3A3A3]">
          <span>
            Page {page} of {pages} ({total} total)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              title="Previous page"
              className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl border border-[#E6E6E3] dark:border-[#303030] disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => setPage((p) => Math.min(pages, p + 1))}
              aria-label="Next page"
              title="Next page"
              className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl border border-[#E6E6E3] dark:border-[#303030] disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </MotionCard>

      {/* Transaction Detail Drawer */}
      <AnimatePresence>
        {drawerTx && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerTx(null)}
              className="fixed inset-0 bg-black/40"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              aria-label="Transaction details"
              className="relative z-10 w-full max-w-md bg-white dark:bg-[#191919] border-l border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between overflow-y-auto"
            >
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
                  <div>
                    <p className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">{chunkReferenceCode(drawerTx.reference_code)}</p>
                    <h2 className="text-base font-semibold tracking-[-0.015em] mt-0.5">{drawerTx.title}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawerTx(null)}
                    aria-label="Close drawer"
                    className="p-1.5 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="py-6 border-b border-[#E6E6E3] dark:border-[#303030]">
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Settlement Amount</p>
                  <p className="text-3xl font-semibold font-mono-num mt-1">
                    {formatCentsExact(drawerTx.amount_cents, currency)}
                  </p>
                </div>

                <dl className="py-5 space-y-3.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Account</dt>
                    <dd className="font-medium">{drawerTx.account_name}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Type</dt>
                    <dd className="capitalize font-medium">{drawerTx.type}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Category</dt>
                    <dd className="font-medium">{drawerTx.category}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Payment Method</dt>
                    <dd className="font-medium">{drawerTx.payment_method}</dd>
                  </div>
                  <div className="flex justify-between items-center">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Status</dt>
                    <dd>
                      <StatusBadge tone={STATUS_BADGE_TONE[drawerTx.status]}>
                        <span className="capitalize">{drawerTx.status}</span>
                      </StatusBadge>
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Occurred At</dt>
                    <dd className="font-mono-num">{drawerTx.occurred_at.slice(0, 10)}</dd>
                  </div>
                  <div className="pt-2 border-t border-[#E6E6E3] dark:border-[#303030]">
                    <dt className="text-[#636363] dark:text-[#A3A3A3] mb-1">Notes</dt>
                    <dd className="leading-relaxed text-[#171717] dark:text-[#F5F5F5]">
                      {drawerTx.description || 'No description provided.'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="pt-4 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = drawerTx;
                    setDrawerTx(null);
                    openEdit(target);
                  }}
                  className="flex-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] py-2 px-4 text-xs font-medium btn-tactile"
                >
                  Edit Entry
                </button>
                <SplitConfirmButton
                  label="Delete Entry"
                  confirmLabel="Confirm Delete"
                  pendingLabel="Deleting…"
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                  onConfirm={() => handleDelete(drawerTx)}
                />
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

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
              aria-label={editingTx ? 'Edit transaction' : 'New transaction'}
              className="relative z-10 w-full max-w-lg rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold tracking-[-0.015em]">{editingTx ? 'Edit Transaction' : 'Record Transaction'}</h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close modal"
                  className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form noValidate onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="tx-account" required>
                      Account
                    </FieldLabel>
                    {accounts.length === 0 ? (
                      <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
                        No accounts found. Create an account in Accounts first.
                      </div>
                    ) : (
                    <AppSelect
                      id="tx-account"
                      value={formAccountId}
                      onChange={(e) => setFormAccountId(Number(e.target.value))}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </AppSelect>
                    )}
                  </div>
                  <div>
                    <FieldLabel htmlFor="tx-type" required>
                      Type
                    </FieldLabel>
                    <AppSelect
                      id="tx-type"
                      value={formType}
                      onChange={(e) => setFormType(e.target.value as TransactionType)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="income">Income</option>
                      <option value="expense">Expense</option>
                      <option value="deposit">Deposit</option>
                      <option value="withdrawal">Withdrawal</option>
                      <option value="transfer">Transfer</option>
                      <option value="investment">Investment</option>
                    </AppSelect>
                  </div>
                </div>

                <div>
                  <FieldLabel htmlFor="tx-title" required>
                    Title
                  </FieldLabel>
                  <input
                    id="tx-title"
                    value={formTitle}
                    aria-invalid={Boolean(titleError)}
                    onChange={(e) => {
                      setFormTitle(e.target.value);
                      if (!formTouched) setFormTouched(true);
                    }}
                    placeholder="Enterprise Advisory Settlement"
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                  <FieldError message={titleError} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="tx-amount" required>
                      Amount ({currency})
                    </FieldLabel>
                    <input
                      id="tx-amount"
                      value={formAmount}
                      aria-invalid={Boolean(amountError)}
                      onChange={(e) => {
                        setFormAmount(e.target.value);
                        if (!formTouched) setFormTouched(true);
                      }}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm font-mono-num"
                    />
                    <FieldError message={amountError} />
                  </div>
                  <div>
                    <FieldLabel htmlFor="tx-category" required>
                      Category
                    </FieldLabel>
                    <input
                      id="tx-category"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="tx-method" required>
                      Payment Method
                    </FieldLabel>
                    <input
                      id="tx-method"
                      value={formMethod}
                      onChange={(e) => setFormMethod(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="tx-status" required>
                      Status
                    </FieldLabel>
                    <AppSelect
                      id="tx-status"
                      value={formStatus}
                      onChange={(e) => setFormStatus(e.target.value as TransactionStatus)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="completed">Completed</option>
                      <option value="pending">Pending</option>
                      <option value="processing">Processing</option>
                      <option value="failed">Failed</option>
                    </AppSelect>
                  </div>
                </div>

                <div>
                  <FieldLabel htmlFor="tx-desc" optional>
                    Description
                  </FieldLabel>
                  <textarea
                    id="tx-desc"
                    rows={2}
                    value={formDesc}
                    onChange={(e) => setFormDesc(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[#636363] dark:text-[#A3A3A3]">Simulated Ledger Fee &amp; Tax</span>
                    <span className="font-mono-num">{formatCentsExact(0, currency)} · None</span>
                  </div>
                  <div className="flex items-center justify-between font-semibold">
                    <span>Net Account Adjustment</span>
                    <span className="font-mono-num inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                      {parsedAmountCents > 0
                        ? `${formType === 'income' || formType === 'deposit' ? '+' : '-'}${formatCentsExact(parsedAmountCents, currency)}`
                        : 'Pending valid amount'}
                    </span>
                  </div>
                </div>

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
                      disabled={saving || formInvalid}
                      className="rounded-xl px-5 py-2 text-xs font-semibold bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : editingTx ? 'Update Entry' : 'Save Transaction'}
                    </button>
                  </div>
                  <DisabledHint reason={disabledReason} className="justify-end w-full" />
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
