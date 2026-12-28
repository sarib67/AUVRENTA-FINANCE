import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Plus,
  ScanFace,
  Send,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import type { Account } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatCentsExact, parseCurrencyToCents } from '../utils/finance';
import { playPaymentSound } from '../utils/paymentSound';
import { AURELIS_EASE } from './MotionPrimitives';
import {
  BACKDROP_ENTER_TRANSITION,
  BACKDROP_EXIT_TRANSITION,
  MENU_ENTER_TRANSITION,
  MENU_EXIT_TRANSITION,
  MODAL_ENTER_TRANSITION,
  MODAL_EXIT_TRANSITION,
} from '../utils/motionCurves';
import { DisabledHint, FieldError, FieldLabel } from './FormPrimitives';
import { AppSelect } from './AppSelect';

export type QuickActionMode = 'income' | 'expense' | 'internal_transfer' | 'send';

interface FloatingQuickActionsProps {
  accounts: Account[];
  onRefreshAccounts: () => Promise<void>;
}

const QUICK_MENU_ITEMS: Array<{
  mode: QuickActionMode;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
}> = [
  {
    mode: 'income',
    label: 'Record Income',
    subtitle: 'Log deposit or client receipt',
    icon: ArrowDownLeft,
    accentClass: 'text-[#186F50] dark:text-[#54C99A]',
  },
  {
    mode: 'expense',
    label: 'Record Expense',
    subtitle: 'Log vendor or operating payout',
    icon: ArrowUpRight,
    accentClass: 'text-[#B83232] dark:text-[#F07878]',
  },
  {
    mode: 'internal_transfer',
    label: 'Quick Transfer',
    subtitle: 'Move funds between accounts',
    icon: ArrowLeftRight,
    accentClass: 'text-[#171717] dark:text-[#F5F5F5]',
  },
  {
    mode: 'send',
    label: 'Send Wire / Payment',
    subtitle: 'Fast external disbursement',
    icon: Send,
    accentClass: 'text-[#171717] dark:text-[#F5F5F5]',
  },
];

const QUICK_TX_PRESETS: Record<'income' | 'expense', Array<{ title: string; category: string; amount: string }>> = {
  income: [
    { title: 'Advisory Retainer Receipt', category: 'Advisory Revenue', amount: '12500.00' },
    { title: 'Treasury Yield Settlement', category: 'Interest & Yield', amount: '3400.00' },
  ],
  expense: [
    { title: 'Cloud & Core Infrastructure', category: 'Infrastructure', amount: '4200.00' },
    { title: 'Payroll & Benefits Clearing', category: 'Payroll', amount: '18500.00' },
  ],
};

export function FloatingQuickActions({ accounts, onRefreshAccounts }: FloatingQuickActionsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<QuickActionMode>('income');

  const [fromAcctId, setFromAcctId] = useState<number>(0);
  const [toAcctId, setToAcctId] = useState<number>(0);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Advisory Revenue');
  const [method, setMethod] = useState('SWIFT Wire');
  const [recipientName, setRecipientName] = useState('');
  const [recipientRef, setRecipientRef] = useState('');
  const [amountInput, setAmountInput] = useState('2500.00');
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [biometricStep, setBiometricStep] = useState<'form' | 'verify' | 'scanning' | 'verified'>('form');
  const [biometricMethod, setBiometricMethod] = useState<'face_id' | 'touch_id' | 'passkey'>('face_id');

  const menuContainerRef = useRef<HTMLDivElement>(null);
  const scanTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { pushToast } = useToast();
  const currency = user?.currency_preference || 'USD';

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'active'),
    [accounts]
  );

  // Sync default account IDs cleanly when accounts load or change
  useEffect(() => {
    if (activeAccounts.length === 0) {
      setFromAcctId(0);
      setToAcctId(0);
      return;
    }
    if (!activeAccounts.some((a) => a.id === fromAcctId)) {
      setFromAcctId(activeAccounts[0].id);
    }
    if (activeAccounts.length > 1) {
      const alt = activeAccounts.find((a) => a.id !== fromAcctId) ?? activeAccounts[1];
      if (!activeAccounts.some((a) => a.id === toAcctId) || toAcctId === fromAcctId) {
        setToAcctId(alt.id);
      }
    } else {
      setToAcctId(0);
    }
  }, [activeAccounts, fromAcctId, toAcctId]);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!menuOpen && !modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setModalOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (menuOpen && menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [menuOpen, modalOpen]);

  // Clean up biometric timers on unmount
  useEffect(() => {
    return () => {
      if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  // Allow any page (e.g. Dashboard header) to open Quick Transfer directly
  useEffect(() => {
    const onOpenTransfer = () => {
      setMenuOpen(false);
      setTitle('');
      setAmountInput('2500.00');
      setTouched(false);
      setNotes('');
      setBiometricStep('form');
      setMode('internal_transfer');
      setModalOpen(true);
    };
    window.addEventListener('aurelis:open-quick-transfer', onOpenTransfer);
    return () => window.removeEventListener('aurelis:open-quick-transfer', onOpenTransfer);
  }, []);

  const applyModeDefaults = (nextMode: QuickActionMode) => {
    setMode(nextMode);
    setTouched(false);
    setBiometricStep('form');
    setNotes('');
    if (nextMode === 'income') {
      setCategory('Advisory Revenue');
      setMethod('SWIFT Wire');
    } else if (nextMode === 'expense') {
      setCategory('Operations');
      setMethod('Corporate Card');
    } else if (nextMode === 'send') {
      setRecipientName('');
      setRecipientRef('');
    }
  };

  const openActionModal = (selectedMode: QuickActionMode) => {
    setMenuOpen(false);
    setTitle('');
    setAmountInput('2500.00');
    setBiometricStep('form');
    applyModeDefaults(selectedMode);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    setBiometricStep('form');
    setSubmitting(false);
    setModalOpen(false);
  };

  const amountCents = parseCurrencyToCents(amountInput);
  const sourceAccount = activeAccounts.find((a) => a.id === Number(fromAcctId));
  const destAccount = activeAccounts.find((a) => a.id === Number(toAcctId) && a.id !== Number(fromAcctId));

  const isTransactionMode = mode === 'income' || mode === 'expense';
  const isTransferMode = mode === 'internal_transfer';
  const isSendMode = mode === 'send';

  const validationErrors: Record<string, string> = {};
  if (!sourceAccount) {
    validationErrors.account = 'Create an active account first.';
  }
  if (amountCents <= 0) {
    validationErrors.amount = 'Enter a positive amount.';
  } else if ((mode === 'expense' || isTransferMode || isSendMode) && sourceAccount && amountCents > sourceAccount.balance_cents) {
    validationErrors.amount = `Exceeds ${sourceAccount.name} balance (${formatCentsExact(sourceAccount.balance_cents, currency)}).`;
  }

  if (isTransactionMode) {
    if (title.trim().length < 2) validationErrors.title = 'Enter a description (at least 2 characters).';
    if (category.trim().length < 2) validationErrors.category = 'Enter a category.';
  } else if (isTransferMode) {
    if (activeAccounts.length < 2) {
      validationErrors.toAccount = 'Add a second active account for internal transfers.';
    } else if (!destAccount) {
      validationErrors.toAccount = 'Select a different destination account.';
    }
  } else if (isSendMode) {
    if (recipientName.trim().length < 2) validationErrors.recipientName = 'Enter recipient name.';
    if (recipientRef.trim().length < 3) validationErrors.recipientRef = 'Enter IBAN or routing reference.';
  }

  const canSubmit = Object.keys(validationErrors).length === 0 && !submitting;

  const executeInternalTransfer = async () => {
    if (!sourceAccount || !destAccount || amountCents <= 0) return;
    setSubmitting(true);
    try {
      await apiClient.post('/payments', {
        from_account_id: sourceAccount.id,
        to_account_id: destAccount.id,
        recipient_name: destAccount.name,
        recipient_reference: destAccount.account_number || `ACCT-${destAccount.id}`,
        payment_type: 'internal_transfer',
        amount_cents: amountCents,
        frequency: 'once',
        scheduled_date: new Date().toISOString().slice(0, 10),
        notes: notes.trim() || `Quick treasury transfer (${biometricMethod.replace('_', ' ')} simulated verification)`,
      });
      await onRefreshAccounts();
      window.dispatchEvent(new CustomEvent('aurelis:ledger-updated'));
      playPaymentSound('payment_success');
      setBiometricStep('verified');
      pushToast({
        title: 'Treasury transfer completed',
        description: `${formatCentsExact(amountCents, currency)} moved from ${sourceAccount.name} to ${destAccount.name}`,
      });
      closeTimerRef.current = window.setTimeout(() => {
        closeModal();
      }, 950);
    } catch (err) {
      playPaymentSound('error');
      setBiometricStep('verify');
      pushToast({
        title: 'Transfer failed',
        description: err instanceof ApiError ? err.detail : 'Unable to execute internal transfer.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricVerify = () => {
    if (biometricStep !== 'verify' || submitting) return;
    playPaymentSound('click_tick');
    setBiometricStep('scanning');
    scanTimerRef.current = window.setTimeout(() => {
      void executeInternalTransfer();
    }, 850);
  };

  const applyAllocationPercent = (pct: number) => {
    if (!sourceAccount || sourceAccount.balance_cents <= 0) return;
    const targetCents = pct === 100 ? sourceAccount.balance_cents : Math.floor((sourceAccount.balance_cents * pct) / 100);
    setAmountInput((targetCents / 100).toFixed(2));
  };

  const handleSwapAccounts = () => {
    if (!sourceAccount || !destAccount) return;
    const nextFrom = destAccount.id;
    const nextTo = sourceAccount.id;
    setFromAcctId(nextFrom);
    setToAcctId(nextTo);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!canSubmit || !sourceAccount) return;

    // Require simulated biometric confirmation step before internal treasury transfers
    if (isTransferMode && destAccount) {
      playPaymentSound('click_tick');
      setBiometricStep('verify');
      return;
    }

    if (isSendMode) {
      playPaymentSound('click_tick');
    }

    setSubmitting(true);
    try {
      if (isTransactionMode) {
        await apiClient.post('/transactions', {
          account_id: sourceAccount.id,
          title: title.trim(),
          category: category.trim(),
          amount_cents: amountCents,
          type: mode,
          payment_method: method.trim() || 'Wire Transfer',
          status: 'completed',
          description: notes.trim(),
          occurred_at: new Date().toISOString(),
        });
        pushToast({
          title: mode === 'income' ? 'Income recorded' : 'Expense recorded',
          description: `${title.trim()} · ${formatCentsExact(amountCents, currency)} on ${sourceAccount.name}`,
        });
      } else if (isSendMode) {
        await apiClient.post('/payments', {
          from_account_id: sourceAccount.id,
          to_account_id: null,
          recipient_name: recipientName.trim(),
          recipient_reference: recipientRef.trim(),
          payment_type: 'send',
          amount_cents: amountCents,
          frequency: 'once',
          scheduled_date: new Date().toISOString().slice(0, 10),
          notes: notes.trim() || 'Fast wire disbursement',
        });
        playPaymentSound('payment_success');
        pushToast({
          title: 'Payment dispatched',
          description: `${formatCentsExact(amountCents, currency)} sent to ${recipientName.trim()}`,
        });
      }

      await onRefreshAccounts();
      window.dispatchEvent(new CustomEvent('aurelis:ledger-updated'));
      closeModal();
    } catch (err) {
      if (isSendMode) {
        playPaymentSound('error');
      }
      pushToast({
        title: 'Quick action failed',
        description: err instanceof ApiError ? err.detail : 'Unable to execute transaction.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {/* Floating Quick Actions Menu Anchor */}
      <div
        ref={menuContainerRef}
        className="fixed bottom-[88px] right-4 lg:bottom-6 lg:right-6 z-40 flex flex-col items-end gap-2.5"
      >
        <AnimatePresence>
          {menuOpen && (
            <motion.div
              role="menu"
              data-testid="quick-actions-menu"
              aria-label="Fast financial transactions and transfers"
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: MENU_ENTER_TRANSITION }}
              exit={{ opacity: 0, y: 8, scale: 0.95, transition: MENU_EXIT_TRANSITION }}
              className="w-72 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-2xl p-2 space-y-1"
            >
              <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-[#E6E6E3] dark:border-[#303030] mb-1">
                <span className="text-[11px] font-semibold text-[#636363] dark:text-[#A3A3A3]">
                  Fast Ledger Actions
                </span>
                <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                  {activeAccounts.length} {activeAccounts.length === 1 ? 'acct' : 'accts'}
                </span>
              </div>
              {QUICK_MENU_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    role="menuitem"
                    data-testid={`quick-action-${item.mode}`}
                    onClick={() => openActionModal(item.mode)}
                    className="w-full text-left flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                  >
                    <span className="w-8 h-8 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
                      <Icon className={`w-4 h-4 ${item.accentClass}`} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] whitespace-nowrap">
                        {item.label}
                      </span>
                      <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                        {item.subtitle}
                      </span>
                    </span>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="button"
          data-testid="quick-actions-fab"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label={menuOpen ? 'Close quick actions menu' : 'Open quick actions menu'}
          onClick={() => setMenuOpen((v) => !v)}
          className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border border-[#303030] dark:border-[#E6E6E3] shadow-lg hover:opacity-90 transition-all btn-tactile whitespace-nowrap shrink-0 cursor-pointer"
        >
          {menuOpen ? <X className="w-4 h-4" /> : <Zap className="w-4 h-4 text-[#54C99A] dark:text-[#186F50]" />}
          <span className="text-xs font-semibold hidden sm:inline">Quick Actions</span>
          <Plus className={`w-3.5 h-3.5 sm:hidden transition-transform ${menuOpen ? 'rotate-45' : ''}`} />
        </button>
      </div>

      {/* Fast Transaction & Transfer Modal */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: BACKDROP_ENTER_TRANSITION }}
            exit={{ opacity: 0, transition: BACKDROP_EXIT_TRANSITION }}
            onClick={(e) => {
              if (e.target === e.currentTarget && !submitting) closeModal();
            }}
            className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="quick-action-modal-title"
              data-testid="quick-action-modal"
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: MODAL_ENTER_TRANSITION }}
              exit={{ opacity: 0, scale: 0.95, y: 8, transition: MODAL_EXIT_TRANSITION }}
              className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="quick-action-modal-title" className="text-base font-semibold tracking-[-0.015em]">
                    {isTransferMode && biometricStep !== 'form'
                      ? 'Biometric Transfer Verification'
                      : isTransferMode
                        ? 'Quick Treasury Transfer'
                        : 'Quick Financial Action'}
                  </h2>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                    {isTransferMode && biometricStep !== 'form'
                      ? 'Simulated biometric confirmation for internal ledger verification.'
                      : 'Execute fast ledger entries and instant account transfers.'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close quick action modal"
                  onClick={closeModal}
                  className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Action Mode Switcher */}
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030]">
                {(
                  [
                    { id: 'income', label: 'Income' },
                    { id: 'expense', label: 'Expense' },
                    { id: 'internal_transfer', label: 'Transfer' },
                    { id: 'send', label: 'Send' },
                  ] as const
                ).map((tab) => {
                  const active = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => applyModeDefaults(tab.id)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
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

              {activeAccounts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] p-5 text-center space-y-3">
                  <Building2 className="w-6 h-6 mx-auto text-[#636363] dark:text-[#A3A3A3]" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium">No active ledger accounts yet</p>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                      Create an account before recording transactions or executing transfers.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      closeModal();
                      navigate('/accounts');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium"
                  >
                    <span>Go to Accounts</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : isTransferMode && biometricStep !== 'form' && sourceAccount && destAccount ? (
                <div className="space-y-4" data-testid="biometric-confirm-panel">
                  <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs text-[#636363] dark:text-[#A3A3A3]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#171717] dark:text-[#F5F5F5]">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                        Internal Allocation Summary
                      </span>
                      <span className="font-mono-num text-[11px]">Instant Settlement</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">From</div>
                        <div className="text-sm font-semibold truncate">{sourceAccount.name}</div>
                        <div className="text-[11px] font-mono-num tabular-nums text-[#B83232] dark:text-[#F07878]">
                          → {formatCentsExact(Math.max(0, sourceAccount.balance_cents - amountCents), currency)}
                        </div>
                      </div>
                      <ArrowLeftRight className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] shrink-0" />
                      <div className="min-w-0 text-right">
                        <div className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">To</div>
                        <div className="text-sm font-semibold truncate">{destAccount.name}</div>
                        <div className="text-[11px] font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A]">
                          → {formatCentsExact(destAccount.balance_cents + amountCents, currency)}
                        </div>
                      </div>
                    </div>
                    <div className="pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030] flex items-baseline justify-between">
                      <span className="text-xs text-[#636363] dark:text-[#A3A3A3]">Transfer Amount</span>
                      <span className="text-lg font-semibold font-mono-num tabular-nums">
                        {formatCentsExact(amountCents, currency)}
                      </span>
                    </div>
                  </div>

                  {/* Simulated Biometric Method Switcher */}
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030]">
                    {(
                      [
                        { id: 'face_id', label: 'Face ID', icon: ScanFace },
                        { id: 'touch_id', label: 'Touch ID', icon: Fingerprint },
                        { id: 'passkey', label: 'Passkey', icon: KeyRound },
                      ] as const
                    ).map((m) => {
                      const MIcon = m.icon;
                      const active = biometricMethod === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={biometricStep !== 'verify'}
                          data-testid={`biometric-method-${m.id}`}
                          onClick={() => setBiometricMethod(m.id)}
                          className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                            active
                              ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                              : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                          }`}
                        >
                          <MIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Scanner Ring */}
                  <div className="flex flex-col items-center justify-center py-4 gap-3">
                    <button
                      type="button"
                      data-testid="biometric-authenticate-btn"
                      onClick={handleBiometricVerify}
                      disabled={biometricStep !== 'verify'}
                      className={`relative w-20 h-20 rounded-full flex items-center justify-center border-2 transition-all ${
                        biometricStep === 'verified'
                          ? 'border-[#186F50] dark:border-[#54C99A] bg-[#186F50]/10 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]'
                          : biometricStep === 'scanning'
                            ? 'border-[#171717] dark:border-[#F5F5F5] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5]'
                            : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] hover:border-[#171717] dark:hover:border-[#F5F5F5]'
                      }`}
                    >
                      {biometricStep === 'scanning' && (
                        <motion.span
                          className="absolute inset-[-6px] rounded-full border-2 border-[#186F50] dark:border-[#54C99A]"
                          initial={{ scale: 0.92, opacity: 0.9 }}
                          animate={{ scale: 1.15, opacity: 0 }}
                          transition={{ repeat: Infinity, duration: 0.9, ease: 'easeOut' }}
                        />
                      )}
                      {biometricStep === 'verified' && (
                        <motion.span
                          className="absolute inset-[-6px] rounded-full border-2 border-[#186F50] dark:border-[#54C99A]"
                          initial={{ scale: 0.9, opacity: 0.95 }}
                          animate={{ scale: 1.38, opacity: 0 }}
                          transition={{ duration: 0.42, ease: AURELIS_EASE }}
                        />
                      )}
                      {biometricStep === 'verified' ? (
                        <motion.span
                          initial={{ scale: 0.55, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                          className="inline-flex items-center justify-center"
                        >
                          <CheckCircle2 className="w-9 h-9" />
                        </motion.span>
                      ) : biometricMethod === 'face_id' ? (
                        <ScanFace className="w-8 h-8" />
                      ) : biometricMethod === 'touch_id' ? (
                        <Fingerprint className="w-8 h-8" />
                      ) : (
                        <KeyRound className="w-8 h-8" />
                      )}
                    </button>
                    <div className="text-center space-y-0.5">
                      <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        {biometricStep === 'verified'
                          ? 'Allocation Verified & Executed'
                          : biometricStep === 'scanning'
                            ? `Verifying ${biometricMethod === 'face_id' ? 'Face ID' : biometricMethod === 'touch_id' ? 'Touch ID' : 'Passkey'}...`
                            : 'Tap to Authenticate & Execute Transfer'}
                      </p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Simulation only — no hardware biometric credentials are read or stored.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#E6E6E3] dark:border-[#303030]">
                    <button
                      type="button"
                      disabled={biometricStep !== 'verify'}
                      onClick={() => setBiometricStep('form')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium disabled:opacity-50"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Edit Allocation</span>
                    </button>
                    <button
                      type="button"
                      disabled={biometricStep !== 'verify'}
                      onClick={handleBiometricVerify}
                      className="rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                    >
                      {biometricStep === 'verified'
                        ? 'Confirmed'
                        : biometricStep === 'scanning'
                          ? 'Verifying...'
                          : 'Authenticate & Transfer'}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3.5">
                  {isTransactionMode && (
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_TX_PRESETS[mode].map((p) => (
                        <button
                          key={p.title}
                          type="button"
                          onClick={() => {
                            setTitle(p.title);
                            setCategory(p.category);
                            setAmountInput(p.amount);
                          }}
                          className="rounded-full bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1 text-[11px] hover:border-[#171717]/40 transition-colors"
                        >
                          {p.title}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Source Account */}
                  <div>
                    <FieldLabel htmlFor="qa-from-account" required>
                      {isTransferMode || isSendMode ? 'From Account' : 'Ledger Account'}
                    </FieldLabel>
                    <AppSelect
                      id="qa-from-account"
                      value={fromAcctId}
                      onChange={(e) => setFromAcctId(Number(e.target.value))}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      {activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({formatCentsExact(a.balance_cents, currency)})
                        </option>
                      ))}
                    </AppSelect>
                  </div>

                  {/* Destination Account for Transfers */}
                  {isTransferMode && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <FieldLabel htmlFor="qa-to-account" required className="mb-0">
                          Destination Account
                        </FieldLabel>
                        {activeAccounts.length >= 2 && destAccount && (
                          <button
                            type="button"
                            onClick={handleSwapAccounts}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                          >
                            <ArrowLeftRight className="w-3 h-3" />
                            <span>Swap</span>
                          </button>
                        )}
                      </div>
                      {activeAccounts.length < 2 ? (
                        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <span className="text-[#636363] dark:text-[#A3A3A3]">
                            Add a second active account to enable transfers.
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              closeModal();
                              navigate('/accounts');
                            }}
                            className="font-medium underline shrink-0"
                          >
                            Add Account
                          </button>
                        </div>
                      ) : (
                        <AppSelect
                          id="qa-to-account"
                          value={toAcctId}
                          onChange={(e) => setToAcctId(Number(e.target.value))}
                          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                        >
                          {activeAccounts
                            .filter((a) => a.id !== Number(fromAcctId))
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name} ({formatCentsExact(a.balance_cents, currency)})
                              </option>
                            ))}
                        </AppSelect>
                      )}
                      {touched && <FieldError message={validationErrors.toAccount} />}
                    </div>
                  )}

                  {/* Transaction Title & Category OR Send Recipient */}
                  {isTransactionMode && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <FieldLabel htmlFor="qa-title" required>
                          Description
                        </FieldLabel>
                        <input
                          id="qa-title"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder={mode === 'income' ? 'e.g. Q4 Advisory Fee' : 'e.g. AWS Treasury Billing'}
                          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                        />
                        {touched && <FieldError message={validationErrors.title} />}
                      </div>
                      <div>
                        <FieldLabel htmlFor="qa-category" required>
                          Category
                        </FieldLabel>
                        <input
                          id="qa-category"
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          placeholder="Operations"
                          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                        />
                        {touched && <FieldError message={validationErrors.category} />}
                      </div>
                    </div>
                  )}

                  {isSendMode && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <FieldLabel htmlFor="qa-recipient-name" required>
                          Recipient Name
                        </FieldLabel>
                        <input
                          id="qa-recipient-name"
                          value={recipientName}
                          onChange={(e) => setRecipientName(e.target.value)}
                          placeholder="e.g. Apex Custody Partners"
                          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                        />
                        {touched && <FieldError message={validationErrors.recipientName} />}
                      </div>
                      <div>
                        <FieldLabel htmlFor="qa-recipient-ref" required>
                          IBAN / Routing Reference
                        </FieldLabel>
                        <input
                          id="qa-recipient-ref"
                          value={recipientRef}
                          onChange={(e) => setRecipientRef(e.target.value)}
                          placeholder="e.g. US89AUVRENTA0042"
                          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                        />
                        {touched && <FieldError message={validationErrors.recipientRef} />}
                      </div>
                    </div>
                  )}

                  {/* Amount & Payment Method / Notes */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <FieldLabel htmlFor="qa-amount" required>
                        Amount ({currency})
                      </FieldLabel>
                      <input
                        id="qa-amount"
                        type="text"
                        inputMode="decimal"
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        placeholder="2500.00"
                        className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num tabular-nums"
                      />
                      {(touched || amountCents > 0) && <FieldError message={validationErrors.amount} />}
                    </div>

                    {isTransactionMode ? (
                      <div>
                        <FieldLabel htmlFor="qa-method" optional>
                          Rail / Method
                        </FieldLabel>
                        <AppSelect
                          id="qa-method"
                          value={method}
                          onChange={(e) => setMethod(e.target.value)}
                          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                        >
                          <option value="SWIFT Wire">SWIFT Wire</option>
                          <option value="ACH Transfer">ACH Transfer</option>
                          <option value="Corporate Card">Corporate Card</option>
                          <option value="Internal Ledger">Internal Ledger</option>
                        </AppSelect>
                      </div>
                    ) : (
                      <div>
                        <FieldLabel htmlFor="qa-notes" optional>
                          Memo / Note
                        </FieldLabel>
                        <input
                          id="qa-notes"
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Optional settlement note"
                          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                        />
                      </div>
                    )}
                  </div>

                  {/* Allocation % presets & post-transfer preview for internal transfers */}
                  {isTransferMode && sourceAccount && sourceAccount.balance_cents > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mr-1">Allocate:</span>
                        {[10, 25, 50, 75, 100].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            data-testid={`quick-transfer-pct-${pct}`}
                            onClick={() => applyAllocationPercent(pct)}
                            className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] font-mono-num font-medium hover:border-[#171717]/40 dark:hover:border-[#F5F5F5]/40 transition-colors"
                          >
                            {pct === 100 ? 'Max' : `${pct}%`}
                          </button>
                        ))}
                      </div>
                      {destAccount && amountCents > 0 && amountCents <= sourceAccount.balance_cents && (
                        <div
                          data-testid="quick-transfer-preview"
                          className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 grid grid-cols-2 gap-3 text-[11px]"
                        >
                          <div>
                            <div className="text-[#636363] dark:text-[#A3A3A3] truncate">{sourceAccount.name}</div>
                            <div className="font-mono-num tabular-nums font-medium text-[#171717] dark:text-[#F5F5F5] mt-0.5">
                              {formatCentsExact(sourceAccount.balance_cents - amountCents, currency)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[#636363] dark:text-[#A3A3A3] truncate">{destAccount.name}</div>
                            <div className="font-mono-num tabular-nums font-medium text-[#186F50] dark:text-[#54C99A] mt-0.5">
                              {formatCentsExact(destAccount.balance_cents + amountCents, currency)}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-2 space-y-2">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={closeModal}
                        className="rounded-full border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={!canSubmit}
                        data-testid="quick-action-submit"
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                      >
                        {isTransferMode && <Fingerprint className="w-3.5 h-3.5" />}
                        <span>
                          {submitting
                            ? 'Executing...'
                            : isTransferMode
                              ? 'Biometric Confirm'
                              : isSendMode
                                ? 'Send Payment'
                                : mode === 'income'
                                  ? 'Post Income'
                                  : 'Post Expense'}
                        </span>
                      </button>
                    </div>
                    <DisabledHint
                      reason={Object.values(validationErrors)[0] ?? null}
                      className="justify-end w-full"
                    />
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
