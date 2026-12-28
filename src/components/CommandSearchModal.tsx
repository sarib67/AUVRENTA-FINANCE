import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router';
import { Search, ArrowRight, X, Wallet, ArrowLeftRight, Users, LayoutGrid } from 'lucide-react';
import { apiClient } from '../api/client';
import type { Account, Client, Transaction } from '../types';
import { formatCentsExact, maskAccountNumber } from '../utils/finance';
import { useDebounce } from '../hooks/usePerceivedPerf';
import { useAuth } from '../context/AuthContext';
import {
  BACKDROP_ENTER_TRANSITION,
  BACKDROP_EXIT_TRANSITION,
  MODAL_ENTER_TRANSITION,
  MODAL_EXIT_TRANSITION,
} from '../utils/motionCurves';

interface CommandSearchModalProps {
  open: boolean;
  onClose: () => void;
}

const QUICK_ROUTES = [
  { label: 'Financial Overview', path: '/', subtitle: 'Dashboard & KPIs' },
  { label: 'Accounts Management', path: '/accounts', subtitle: 'Balances & statements' },
  { label: 'Transaction Ledger', path: '/transactions', subtitle: 'Search, filter & export' },
  { label: 'Payments & Transfers', path: '/payments', subtitle: 'Send, receive & schedule' },
  { label: 'Investment Portfolio', path: '/investments', subtitle: 'Asset allocation & returns' },
  { label: 'Client Directory', path: '/clients', subtitle: 'Managed assets & accounts' },
  { label: 'Analytics & Reports', path: '/analytics', subtitle: 'Revenue, P&L & CSV/PDF' },
  { label: 'Planning Workspace', path: '/workspace', subtitle: 'Kanban board' },
  { label: 'Automation Rules', path: '/automations', subtitle: 'Alerts & scheduled reports' },
  { label: 'Financial Network Map', path: '/network', subtitle: 'Global offices & branches' },
  { label: 'AI Financial Assistant', path: '/assistant', subtitle: 'Natural-language ledger insights' },
  { label: 'Settings & Profile', path: '/settings', subtitle: 'Appearance & security' },
];

export function CommandSearchModal({ open, onClose }: CommandSearchModalProps) {
  const { user } = useAuth();
  const currencyPref = user?.currency_preference || 'USD';
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 120);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const controller = new AbortController();
    Promise.all([
      apiClient.get<{ accounts: Account[] }>('/accounts').catch(() => ({ accounts: [] })),
      apiClient.get<{ transactions: Transaction[] }>('/transactions?limit=20').catch(() => ({ transactions: [] })),
      apiClient.get<{ clients: Client[] }>('/clients').catch(() => ({ clients: [] })),
    ]).then(([a, t, c]) => {
      if (controller.signal.aborted) return;
      setAccounts(a.accounts);
      setTransactions(t.transactions);
      setClients(c.clients);
    });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) onClose();
      } else if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const q = debouncedQuery.trim().toLowerCase();
  const matchedRoutes = QUICK_ROUTES.filter(
    (r) => !q || r.label.toLowerCase().includes(q) || r.subtitle.toLowerCase().includes(q)
  ).slice(0, 5);
  const matchedAccounts = accounts.filter(
    (a) => !q || a.name.toLowerCase().includes(q) || a.account_number.toLowerCase().includes(q)
  ).slice(0, 3);
  const matchedTxs = transactions.filter(
    (t) => !q || t.title.toLowerCase().includes(q) || t.reference_code.toLowerCase().includes(q)
  ).slice(0, 4);
  const matchedClients = clients.filter(
    (c) => !q || c.name.toLowerCase().includes(q) || c.company.toLowerCase().includes(q)
  ).slice(0, 3);

  const hasAnyResults =
    matchedRoutes.length + matchedAccounts.length + matchedTxs.length + matchedClients.length > 0;

  const go = (path: string) => {
    navigate(path);
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: BACKDROP_ENTER_TRANSITION }}
            exit={{ opacity: 0, transition: BACKDROP_EXIT_TRANSITION }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: MODAL_ENTER_TRANSITION }}
            exit={{ opacity: 0, y: -8, scale: 0.96, transition: MODAL_EXIT_TRANSITION }}
            role="dialog"
            aria-modal="true"
            aria-label="Global financial search"
            className="relative z-10 w-full max-w-xl rounded-[18px] optical-glass-elevated overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#E6E6E3] dark:border-[#303030]">
              <Search className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] shrink-0" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages, accounts, transactions, or clients..."
                aria-label="Search query"
                className="w-full bg-transparent text-sm text-[#171717] dark:text-[#F5F5F5] placeholder:text-[#636363] dark:placeholder:text-[#A3A3A3] focus:outline-none"
              />
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-[#E9E9E5] dark:bg-[#222222] text-[10px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                Esc
              </kbd>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close search"
                className="p-1 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
              {!hasAnyResults && (
                <div className="py-8 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                  No matching pages, accounts, transactions, or clients for &ldquo;{debouncedQuery}&rdquo;.
                </div>
              )}

              {matchedRoutes.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Navigation
                  </p>
                  <div className="space-y-0.5">
                    {matchedRoutes.map((r) => (
                      <button
                        key={r.path}
                        type="button"
                        onClick={() => go(r.path)}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                      >
                        <span className="flex items-center gap-2.5 text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                          <LayoutGrid className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
                          {r.label}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
                          {r.subtitle}
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedAccounts.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Accounts
                  </p>
                  <div className="space-y-0.5">
                    {matchedAccounts.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => go(`/accounts/${a.id}`)}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                      >
                        <span className="flex items-center gap-2.5 text-sm text-[#171717] dark:text-[#F5F5F5]">
                          <Wallet className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
                          <span>{a.name}</span>
                          <span className="text-xs text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                            {maskAccountNumber(a.account_number)}
                          </span>
                        </span>
                        <span className="text-xs font-mono-num font-medium text-[#171717] dark:text-[#F5F5F5]">
                          {formatCentsExact(a.balance_cents, a.currency || currencyPref)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedTxs.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Recent Transactions
                  </p>
                  <div className="space-y-0.5">
                    {matchedTxs.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => go('/transactions')}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                      >
                        <span className="flex items-center gap-2.5 text-sm text-[#171717] dark:text-[#F5F5F5] truncate">
                          <ArrowLeftRight className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] shrink-0" />
                          <span className="truncate">{t.title}</span>
                        </span>
                        <span className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3] shrink-0 ml-2">
                          {formatCentsExact(t.amount_cents, currencyPref)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedClients.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Clients
                  </p>
                  <div className="space-y-0.5">
                    {matchedClients.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => go('/clients')}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                      >
                        <span className="flex items-center gap-2.5 text-sm text-[#171717] dark:text-[#F5F5F5]">
                          <Users className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
                          <span>{c.name}</span>
                          <span className="text-xs text-[#636363] dark:text-[#A3A3A3]">{c.company}</span>
                        </span>
                        <span className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                          {formatCentsExact(c.managed_assets_cents, currencyPref)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
