import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  Send,
  ArrowDownLeft,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  FileText,
  Info,
  Volume2,
  VolumeX,
  X,
  LayoutDashboard,
  List,
  CreditCard,
  Users,
  Repeat,
  RotateCcw,
  BarChart3,
  ShieldAlert,
  ShieldCheck,
  Search,
  Download,
} from 'lucide-react';
import { ReceivablesInvoicesPanel } from '../components/ReceivablesInvoicesPanel';
import { PaymentDetailDrawer } from '../components/payments/PaymentDetailDrawer';
import {
  escapeCsvCell,
  generateIdempotencyKey,
  getPaymentStatusMeta,
  PAYMENT_CURRENCIES,
  PAYMENT_RAIL_OPTIONS,
} from '../components/payments/paymentStatusUi';
import { apiClient, ApiError } from '../api/client';
import { wsService } from '../api/websocket';
import type { Beneficiary, Payment } from '../types';
import type { LayoutOutletContext } from '../layouts/DashboardLayout';
import {
  chunkReferenceCode,
  formatCentsExact,
  maskAccountNumber,
  parseCurrencyToCents,
} from '../utils/finance';
import {
  isPaymentSoundEnabled,
  playPaymentSound,
  setPaymentSoundEnabled,
  subscribePaymentSoundEnabled,
} from '../utils/paymentSound';
import {
  BACKDROP_ENTER_TRANSITION,
  BACKDROP_EXIT_TRANSITION,
  MODAL_ENTER_TRANSITION,
  MODAL_EXIT_TRANSITION,
} from '../utils/motionCurves';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { FocusStage, MotionCard, MotionSection } from '../components/MotionPrimitives';
import { PageHeader } from '../components/DesignPrimitives';
import { LiquidTabs } from '../components/OpticalGlass';
import { DisabledHint, FieldError, FieldLabel } from '../components/FormPrimitives';
import { StepProgress } from '../components/StepProgress';
import { AppSelect } from '../components/AppSelect';

const PaymentsOverviewPanel = lazy(() =>
  import('../components/payments/PaymentsOverviewPanel').then((m) => ({ default: m.PaymentsOverviewPanel }))
);
const ReceiveMoneyPanel = lazy(() =>
  import('../components/payments/ReceiveMoneyPanel').then((m) => ({ default: m.ReceiveMoneyPanel }))
);
const BeneficiariesPanel = lazy(() =>
  import('../components/payments/BeneficiariesPanel').then((m) => ({ default: m.BeneficiariesPanel }))
);
const PaymentMethodsPanel = lazy(() =>
  import('../components/payments/PaymentMethodsPanel').then((m) => ({ default: m.PaymentMethodsPanel }))
);
const ScheduledRecurringPanel = lazy(() =>
  import('../components/payments/ScheduledRecurringPanel').then((m) => ({ default: m.ScheduledRecurringPanel }))
);
const RefundsReversalsPanel = lazy(() =>
  import('../components/payments/RefundsReversalsPanel').then((m) => ({ default: m.RefundsReversalsPanel }))
);
const ApprovalsPanel = lazy(() =>
  import('../components/payments/ApprovalsPanel').then((m) => ({ default: m.ApprovalsPanel }))
);
const PaymentAnalyticsPanel = lazy(() =>
  import('../components/payments/PaymentAnalyticsPanel').then((m) => ({ default: m.PaymentAnalyticsPanel }))
);
const PaymentSecurityPanel = lazy(() =>
  import('../components/payments/PaymentSecurityPanel').then((m) => ({ default: m.PaymentSecurityPanel }))
);

type WorkspaceTab =
  | 'overview'
  | 'send'
  | 'receive'
  | 'transactions'
  | 'methods'
  | 'beneficiaries'
  | 'scheduled'
  | 'recurring'
  | 'invoices'
  | 'refunds'
  | 'analytics'
  | 'approvals'
  | 'security';

const WORKSPACE_TABS: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }>; testId?: string }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'send', label: 'Send Money', icon: Send, testId: 'payments-section-transfers' },
  { id: 'receive', label: 'Receive & Links', icon: ArrowDownLeft },
  { id: 'transactions', label: 'Transactions', icon: List },
  { id: 'methods', label: 'Methods', icon: CreditCard },
  { id: 'beneficiaries', label: 'Beneficiaries', icon: Users },
  { id: 'scheduled', label: 'Scheduled', icon: CalendarClock },
  { id: 'recurring', label: 'Recurring', icon: Repeat },
  { id: 'invoices', label: 'Invoices', icon: FileText, testId: 'payments-section-invoices' },
  { id: 'refunds', label: 'Refunds', icon: RotateCcw },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'approvals', label: 'Approvals', icon: ShieldAlert },
  { id: 'security', label: 'Security', icon: ShieldCheck },
];

const PAYMENT_MODES = [
  { id: 'send', label: 'Send Money', icon: Send },
  { id: 'receive', label: 'Receive Money', icon: ArrowDownLeft },
  { id: 'internal_transfer', label: 'Internal Transfer', icon: ArrowLeftRight },
  { id: 'scheduled', label: 'Scheduled / Recurring', icon: CalendarClock },
] as const;

const VALID_TABS = new Set<string>(WORKSPACE_TABS.map((t) => t.id));

function TabFallback() {
  return (
    <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 animate-pulse space-y-3">
      <div className="h-5 w-48 rounded bg-[#F5F5F3] dark:bg-[#222222]" />
      <div className="h-28 rounded-xl bg-[#F5F5F3] dark:bg-[#222222]" />
    </div>
  );
}

export function PaymentsPage() {
  const { accounts, refreshAccounts } = useOutletContext<LayoutOutletContext>();
  const { user } = useAuth();
  const { pushToast } = useToast();
  const currency = user?.currency_preference || 'USD';
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab') || 'overview';
  const activeTab: WorkspaceTab = VALID_TABS.has(rawTab) ? (rawTab as WorkspaceTab) : 'overview';
  const prefillClientId = searchParams.get('clientId') ? Number(searchParams.get('clientId')) : null;

  const setActiveTab = useCallback(
    (tab: WorkspaceTab) => {
      const next = new URLSearchParams(searchParams);
      if (tab === 'overview') next.delete('tab');
      else next.set('tab', tab);
      if (tab !== 'invoices') next.delete('clientId');
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const [payments, setPayments] = useState<Payment[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [refreshToken, setRefreshToken] = useState(0);
  const [inspectPaymentId, setInspectPaymentId] = useState<number | null>(null);
  const [refundPreselectId, setRefundPreselectId] = useState<number | null>(null);

  // Send Money form state
  const [mode, setMode] = useState<'send' | 'receive' | 'internal_transfer' | 'scheduled'>('send');
  const [fromAcctId, setFromAcctId] = useState<number>(0);
  const [toAcctId, setToAcctId] = useState<number>(0);
  const [selectedBeneficiaryId, setSelectedBeneficiaryId] = useState<number | null>(null);
  const [recipientName, setRecipientName] = useState('');
  const [recipientRef, setRecipientRef] = useState('');
  const [amountInput, setAmountInput] = useState('5000.00');
  const [paymentCurrency, setPaymentCurrency] = useState<string>(currency);
  const [paymentRail, setPaymentRail] = useState<string>(PAYMENT_RAIL_OPTIONS[0]);
  const [purpose, setPurpose] = useState('Vendor Settlement');
  const [frequency, setFrequency] = useState<'once' | 'daily' | 'weekly' | 'monthly' | 'quarterly'>('once');
  const [maxExecutions, setMaxExecutions] = useState<string>('');
  const [scheduledDate, setScheduledDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isPaymentSoundEnabled());
  const [recentSuccessLabel, setRecentSuccessLabel] = useState<string | null>(null);
  const [approvalThresholdCents, setApprovalThresholdCents] = useState<number>(5000000);

  // Transactions filter state
  const [txSearch, setTxSearch] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState('all');
  const [txTypeFilter, setTxTypeFilter] = useState('all');

  useEffect(() => subscribePaymentSoundEnabled(setSoundEnabled), []);

  useEffect(() => {
    if (!recentSuccessLabel) return;
    const timer = window.setTimeout(() => setRecentSuccessLabel(null), 3200);
    return () => window.clearTimeout(timer);
  }, [recentSuccessLabel]);

  useEffect(() => {
    if (accounts.length > 0 && fromAcctId === 0) {
      setFromAcctId(accounts[0].id);
      if (accounts.length > 1) setToAcctId(accounts[1].id);
    }
  }, [accounts, fromAcctId]);

  const loadPayments = useCallback(async () => {
    try {
      const data = await apiClient.get<{ payments: Payment[] }>('/payments');
      setPayments(data.payments || []);
      setRefreshToken((t) => t + 1);
    } catch {
      pushToast({ title: 'Unable to load payments', variant: 'error' });
    }
  }, [pushToast]);

  const loadAuxiliary = useCallback(async () => {
    try {
      const [benData, secData] = await Promise.all([
        apiClient.get<{ beneficiaries: Beneficiary[] }>('/beneficiaries'),
        apiClient.get<{ settings: { approval_threshold_cents: number; require_approval_above_threshold: boolean } }>('/payments/security'),
      ]);
      setBeneficiaries(benData.beneficiaries || []);
      if (secData?.settings) {
        setApprovalThresholdCents(
          secData.settings.require_approval_above_threshold ? secData.settings.approval_threshold_cents : Number.MAX_SAFE_INTEGER
        );
      }
    } catch {
      // non-fatal auxiliary fetch
    }
  }, []);

  useEffect(() => {
    void loadPayments();
    void loadAuxiliary();
    const u1 = wsService.subscribe('payment.created', loadPayments);
    const u2 = wsService.subscribe('payment.status_changed', loadPayments);
    const onLedgerUpdate = () => {
      void loadPayments();
    };
    window.addEventListener('aurelis:ledger-updated', onLedgerUpdate);
    return () => {
      u1();
      u2();
      window.removeEventListener('aurelis:ledger-updated', onLedgerUpdate);
    };
  }, [loadPayments, loadAuxiliary]);

  const handleMutated = useCallback(async () => {
    await Promise.all([loadPayments(), refreshAccounts()]);
  }, [loadPayments, refreshAccounts]);

  const sourceAcct = accounts.find((a) => a.id === Number(fromAcctId));
  const targetInternalAcct = accounts.find((a) => a.id === Number(toAcctId) && a.id !== Number(fromAcctId));
  const amountCents = parseCurrencyToCents(amountInput);
  const isInternal = mode === 'internal_transfer';
  const isDebitMode = mode === 'send' || mode === 'internal_transfer' || mode === 'scheduled';

  const estimatedFeeCents = useMemo(() => {
    if (amountCents <= 0 || mode === 'receive' || isInternal) return 0;
    const lower = paymentRail.toLowerCase();
    if (lower.includes('wire') || lower.includes('swift')) {
      return Math.min(2500, Math.round(amountCents * 0.0025));
    }
    return 0;
  }, [amountCents, mode, isInternal, paymentRail]);

  const willRequireApproval = mode !== 'receive' && amountCents >= approvalThresholdCents;

  const errors: Record<string, string> = {};
  if (!sourceAcct) {
    errors.fromAcct = 'Select a source ledger account to continue.';
  }
  if (isInternal && !targetInternalAcct) {
    errors.toAcct = 'Choose a different destination internal account.';
  }
  if (!isInternal) {
    if (!recipientName.trim()) {
      errors.recipientName = `Enter a ${mode === 'receive' ? 'sender' : 'recipient'} name (at least 2 characters).`;
    } else if (recipientName.trim().length < 2) {
      errors.recipientName = 'Name must be at least 2 characters.';
    }
    if (!recipientRef.trim()) {
      errors.recipientRef = 'Enter an IBAN, routing code, or ledger reference.';
    } else if (recipientRef.trim().length < 3) {
      errors.recipientRef = 'Reference must be at least 3 characters.';
    }
  }
  if (amountCents <= 0) {
    errors.amount = 'Enter a positive transfer amount greater than 0.00.';
  } else if (isDebitMode && !willRequireApproval && mode !== 'scheduled' && sourceAcct && amountCents + estimatedFeeCents > sourceAcct.balance_cents) {
    errors.amount = `Exceeds ${sourceAcct.name}'s available balance (${formatCentsExact(sourceAcct.balance_cents, currency)}) including fee.`;
  }
  if (!scheduledDate) {
    errors.scheduledDate = 'Select an execution date.';
  }

  const isFormValid = Object.keys(errors).length === 0;
  const firstDisabledReason =
    errors.fromAcct ||
    errors.toAcct ||
    errors.recipientName ||
    errors.recipientRef ||
    errors.amount ||
    errors.scheduledDate ||
    null;

  const applyBeneficiary = (ben: Beneficiary) => {
    setSelectedBeneficiaryId(ben.id);
    setRecipientName(ben.display_name);
    setRecipientRef(ben.masked_identifier);
    setPaymentCurrency(ben.currency || currency);
    setMode('send');
    setActiveTab('send');
  };

  const openReview = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({
      fromAcct: true,
      toAcct: true,
      recipientName: true,
      recipientRef: true,
      amount: true,
      scheduledDate: true,
    });
    if (!isFormValid) return;
    playPaymentSound('click_tick');
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    playPaymentSound('click_tick');
    setSubmitting(true);
    try {
      const targetAcct = targetInternalAcct;
      const parsedMax = maxExecutions.trim() ? Number(maxExecutions) : null;
      const payload = {
        from_account_id: Number(fromAcctId),
        to_account_id: isInternal && targetAcct ? targetAcct.id : null,
        beneficiary_id: !isInternal ? selectedBeneficiaryId : null,
        recipient_name: isInternal ? targetAcct?.name || 'Internal Account' : recipientName.trim(),
        recipient_reference: isInternal ? targetAcct?.account_number || 'INTERNAL' : recipientRef.trim(),
        payment_type: mode === 'scheduled' && frequency !== 'once' ? 'recurring' : mode,
        amount_cents: amountCents,
        currency: paymentCurrency,
        purpose: purpose.trim() || 'General Payment',
        payment_method: isInternal ? 'Internal Ledger' : paymentRail,
        frequency: mode === 'scheduled' ? frequency : 'once',
        scheduled_date: scheduledDate,
        max_executions: mode === 'scheduled' && frequency !== 'once' && parsedMax && parsedMax > 0 ? parsedMax : null,
        idempotency_key: idempotencyKey,
        notes: notes.trim(),
      };
      const res = await apiClient.post<{ payment: Payment; idempotent_replay?: boolean }>('/payments', payload);
      playPaymentSound('payment_success');
      const statusLabel = res.payment.status === 'awaiting_approval' ? 'Queued for approval' : res.payment.status === 'scheduled' ? 'Scheduled' : 'Processed';
      setRecentSuccessLabel(`${payload.recipient_name} · ${formatCentsExact(amountCents, paymentCurrency)} (${statusLabel})`);
      pushToast({
        title: res.idempotent_replay ? 'Duplicate request safely ignored' : `Demo payment ${statusLabel.toLowerCase()}`,
        description: `${res.payment.payment_reference || ''} · ${payload.recipient_name}`,
      });
      setConfirmOpen(false);
      setRecipientName('');
      setRecipientRef('');
      setSelectedBeneficiaryId(null);
      setNotes('');
      setMaxExecutions('');
      setTouched({});
      setIdempotencyKey(generateIdempotencyKey());
      await handleMutated();
    } catch (err) {
      playPaymentSound('error');
      pushToast({
        title: 'Payment failed',
        description: err instanceof ApiError ? err.detail : 'Unable to submit payment.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredPayments = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return payments.filter((p) => {
      if (txStatusFilter !== 'all' && p.status !== txStatusFilter) return false;
      if (txTypeFilter !== 'all' && p.payment_type !== txTypeFilter) return false;
      if (!q) return true;
      return (
        p.recipient_name.toLowerCase().includes(q) ||
        p.recipient_reference.toLowerCase().includes(q) ||
        (p.payment_reference || '').toLowerCase().includes(q) ||
        (p.purpose || '').toLowerCase().includes(q)
      );
    });
  }, [payments, txSearch, txStatusFilter, txTypeFilter]);

  const exportTransactionsCsv = () => {
    const lines = [
      ['Reference', 'Date', 'Recipient', 'Type', 'Rail', 'Status', 'Currency', 'Amount', 'Fee', 'Refunded'].map(escapeCsvCell).join(','),
      ...filteredPayments.map((p) =>
        [
          p.payment_reference || `PAY-${p.id}`,
          p.scheduled_date,
          p.recipient_name,
          p.payment_type,
          p.payment_method || 'Simulated Wire',
          p.status,
          p.currency || currency,
          (p.amount_cents / 100).toFixed(2),
          ((p.fee_cents || 0) / 100).toFixed(2),
          ((p.refunded_cents || 0) / 100).toFixed(2),
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auvrenta-payments-export.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <MotionSection>
        <PageHeader
          kicker="Treasury Rail Operations"
          title="Payments"
          subtitle="Executive payment operations, lifecycle tracking, approvals, refunds, and receivables in one auditable workspace."
          actions={
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setPaymentSoundEnabled(next);
                if (next) playPaymentSound('click_tick');
              }}
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? 'Mute payment sounds' : 'Enable payment sounds'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] btn-tactile"
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{soundEnabled ? 'Audio On' : 'Muted'}</span>
            </button>
          }
        />
      </MotionSection>

      {/* Honest Demo Mode Banner */}
      <div
        role="status"
        data-testid="payments-demo-banner"
        className="rounded-xl border border-[#8F610C]/35 bg-[#8F610C]/10 dark:border-[#E6BD72]/35 dark:bg-[#E6BD72]/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <span className="flex items-center gap-2 font-semibold text-[#8F610C] dark:text-[#E6BD72]">
          <Info className="w-4 h-4 shrink-0" />
          DEMO MODE — NO REAL MONEY IS MOVED.
        </span>
        <span className="text-[#636363] dark:text-[#A3A3A3]">
          Live providers (Razorpay / Stripe / Cashfree): <strong className="text-[#171717] dark:text-[#F5F5F5]">Not Configured</strong> · Ledger updates are simulated
        </span>
      </div>

      {recentSuccessLabel && (
        <div
          role="status"
          className="rounded-xl border border-[#186F50]/35 bg-[#186F50]/10 dark:border-[#54C99A]/35 dark:bg-[#54C99A]/10 px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-[#186F50] dark:text-[#54C99A]"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {recentSuccessLabel}
        </div>
      )}

      {/* Tabbed navigation (single horizontal scroll strip on mobile/tablet, balanced 7+6 equal-width grid on desktop) */}
      <nav aria-label="Payments workspace sections" className="overflow-x-auto xl:overflow-visible py-1 -mx-1 px-1">
        <div className="inline-flex xl:flex xl:flex-col gap-2 rounded-2xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-2 min-w-max xl:min-w-0 xl:w-full">
          {[WORKSPACE_TABS.slice(0, 7), WORKSPACE_TABS.slice(7)].map((row, rowIdx) => (
            <div
              key={rowIdx}
              className={`flex items-center gap-2 xl:grid ${rowIdx === 0 ? 'xl:grid-cols-7' : 'xl:grid-cols-6'}`}
            >
              {row.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={tab.testId || `payments-tab-${tab.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl min-h-[40px] px-3 py-2 text-xs font-medium whitespace-nowrap transition-all ${
                      active
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-[0_4px_12px_-3px_rgba(0,0,0,0.25)]'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </nav>

      {/* Active Tab Content */}
      <Suspense fallback={<TabFallback />}>
        {activeTab === 'overview' && (
          <PaymentsOverviewPanel
            defaultCurrency={currency}
            refreshToken={refreshToken}
            onInspectPayment={setInspectPaymentId}
            onNavigateTab={(t) => setActiveTab(t as WorkspaceTab)}
          />
        )}

        {activeTab === 'send' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <MotionCard className="xl:col-span-8 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5">
              <StepProgress
                steps={[
                  { id: 'details', label: 'Details', description: 'Account & counterparty' },
                  { id: 'review', label: 'Review', description: 'Fee & approval check' },
                  { id: 'confirm', label: 'Confirm', description: 'Idempotent ledger post' },
                ]}
                currentIndex={confirmOpen ? 1 : 0}
              />

              <LiquidTabs
                layoutId="payment-mode-tab"
                variant="grid"
                gridColsClass="grid-cols-2 lg:grid-cols-4"
                tabs={PAYMENT_MODES.map((m) => ({
                  id: m.id,
                  label: m.label,
                  icon: <m.icon className="w-4 h-4" />,
                }))}
                value={mode}
                onChange={(id) => {
                  setMode(id as typeof mode);
                  setTouched({});
                }}
              />

              <form onSubmit={openReview} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FieldLabel htmlFor="pay-from">Source Account</FieldLabel>
                    <AppSelect
                      id="pay-from"
                      value={fromAcctId}
                      onChange={(e) => setFromAcctId(Number(e.target.value))}
                      className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({formatCentsExact(a.balance_cents, currency)})
                        </option>
                      ))}
                    </AppSelect>
                    {touched.fromAcct && errors.fromAcct && <FieldError message={errors.fromAcct} />}
                  </div>

                  {isInternal ? (
                    <div>
                      <FieldLabel htmlFor="pay-to">Destination Internal Account</FieldLabel>
                      <AppSelect
                        id="pay-to"
                        value={toAcctId}
                        onChange={(e) => setToAcctId(Number(e.target.value))}
                        className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                      >
                        {accounts
                          .filter((a) => a.id !== Number(fromAcctId))
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({maskAccountNumber(a.account_number)})
                            </option>
                          ))}
                      </AppSelect>
                      {touched.toAcct && errors.toAcct && <FieldError message={errors.toAcct} />}
                    </div>
                  ) : (
                    <div>
                      <FieldLabel htmlFor="pay-ben">Saved Beneficiary (optional)</FieldLabel>
                      <AppSelect
                        id="pay-ben"
                        value={selectedBeneficiaryId ?? ''}
                        onChange={(e) => {
                          const id = Number(e.target.value);
                          if (!id) {
                            setSelectedBeneficiaryId(null);
                            return;
                          }
                          const ben = beneficiaries.find((b) => b.id === id);
                          if (ben) {
                            setSelectedBeneficiaryId(ben.id);
                            setRecipientName(ben.display_name);
                            setRecipientRef(ben.masked_identifier);
                            setPaymentCurrency(ben.currency || currency);
                          }
                        }}
                        className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                      >
                        <option value="">Manual entry</option>
                        {beneficiaries.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.display_name} ({b.masked_identifier})
                          </option>
                        ))}
                      </AppSelect>
                    </div>
                  )}
                </div>

                {!isInternal && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FieldLabel htmlFor="pay-recipient">{mode === 'receive' ? 'Sender Name' : 'Recipient Name'}</FieldLabel>
                      <input
                        id="pay-recipient"
                        type="text"
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        onBlur={() => setTouched((t) => ({ ...t, recipientName: true }))}
                        placeholder="Northstar Logistics LLC"
                        className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                      />
                      {touched.recipientName && errors.recipientName && <FieldError message={errors.recipientName} />}
                    </div>
                    <div>
                      <FieldLabel htmlFor="pay-ref">Recipient Reference / Masked ID</FieldLabel>
                      <input
                        id="pay-ref"
                        type="text"
                        value={recipientRef}
                        onChange={(e) => setRecipientRef(e.target.value)}
                        onBlur={() => setTouched((t) => ({ ...t, recipientRef: true }))}
                        placeholder="WIRE-US-88412"
                        className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm font-mono-num"
                      />
                      {touched.recipientRef && errors.recipientRef && <FieldError message={errors.recipientRef} />}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <FieldLabel htmlFor="pay-amount">Amount</FieldLabel>
                    <input
                      id="pay-amount"
                      type="text"
                      inputMode="decimal"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, amount: true }))}
                      className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm font-mono-num"
                    />
                    {touched.amount && errors.amount && <FieldError message={errors.amount} />}
                  </div>
                  <div>
                    <FieldLabel htmlFor="pay-currency">Currency</FieldLabel>
                    <AppSelect
                      id="pay-currency"
                      value={paymentCurrency}
                      onChange={(e) => setPaymentCurrency(e.target.value)}
                      className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                    >
                      {PAYMENT_CURRENCIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </AppSelect>
                  </div>
                  <div>
                    <FieldLabel htmlFor="pay-rail">Payment Rail</FieldLabel>
                    <AppSelect
                      id="pay-rail"
                      value={isInternal ? 'Internal Ledger' : paymentRail}
                      disabled={isInternal}
                      onChange={(e) => setPaymentRail(e.target.value)}
                      className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm disabled:opacity-60"
                    >
                      {PAYMENT_RAIL_OPTIONS.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </AppSelect>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <FieldLabel htmlFor="pay-purpose">Purpose</FieldLabel>
                    <input
                      id="pay-purpose"
                      type="text"
                      value={purpose}
                      onChange={(e) => setPurpose(e.target.value)}
                      className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="pay-date">{mode === 'scheduled' ? 'First Execution Date' : 'Execution Date'}</FieldLabel>
                    <input
                      id="pay-date"
                      type="date"
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm font-mono-num"
                    />
                  </div>
                  {mode === 'scheduled' ? (
                    <div>
                      <FieldLabel htmlFor="pay-freq">Frequency</FieldLabel>
                      <AppSelect
                        id="pay-freq"
                        value={frequency}
                        onChange={(e) => setFrequency(e.target.value as typeof frequency)}
                        className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                      >
                        <option value="once">One-time</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                        <option value="quarterly">Quarterly</option>
                      </AppSelect>
                    </div>
                  ) : (
                    <div>
                      <FieldLabel htmlFor="pay-notes">Notes (optional)</FieldLabel>
                      <input
                        id="pay-notes"
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="PO-9821"
                        className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                      />
                    </div>
                  )}
                </div>

                {mode === 'scheduled' && frequency !== 'once' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FieldLabel htmlFor="pay-max-exec">Max Cycles (optional)</FieldLabel>
                      <input
                        id="pay-max-exec"
                        type="number"
                        min={1}
                        max={120}
                        value={maxExecutions}
                        onChange={(e) => setMaxExecutions(e.target.value)}
                        placeholder="Leave blank for open-ended"
                        className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="pay-notes-sched">Notes (optional)</FieldLabel>
                      <input
                        id="pay-notes-sched"
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                )}

                <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#E6E6E3] dark:border-[#303030]">
                  <div className="text-xs text-[#636363] dark:text-[#A3A3A3] space-y-0.5">
                    <p className="font-mono-num">
                      Estimated fee: <strong>{formatCentsExact(estimatedFeeCents, paymentCurrency)}</strong> · Total:{' '}
                      <strong>{formatCentsExact(amountCents + estimatedFeeCents, paymentCurrency)}</strong>
                    </p>
                    {willRequireApproval && (
                      <p className="text-[#8F610C] dark:text-[#E6BD72] font-medium">
                        Meets approval threshold — payment will wait in Approvals before debit.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <button
                      type="submit"
                      disabled={!isFormValid}
                      className="rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-5 py-2.5 text-sm font-medium hover:opacity-90 disabled:opacity-45 whitespace-nowrap"
                    >
                      Review Demo Payment
                    </button>
                    {!isFormValid && firstDisabledReason && <DisabledHint reason={firstDisabledReason} />}
                  </div>
                </div>
              </form>
            </MotionCard>

            <div className="xl:col-span-4 space-y-4">
              <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3 text-xs">
                <h2 className="text-base font-semibold tracking-[-0.015em]">Safety &amp; Idempotency</h2>
                <p className="text-[#636363] dark:text-[#A3A3A3]">
                  Every submission carries a unique request key so accidental double-clicks never duplicate ledger debits.
                </p>
                <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3 font-mono-num text-[11px] break-all">
                  {idempotencyKey}
                </div>
                <p className="text-[#636363] dark:text-[#A3A3A3]">
                  Single-tx, daily limits, and approval thresholds are enforced server-side in integer minor units.
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'receive' && (
          <ReceiveMoneyPanel accounts={accounts} defaultCurrency={currency} onBalanceChanged={handleMutated} />
        )}

        {activeTab === 'transactions' && (
          <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative min-w-[200px] flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Search reference, recipient, purpose…"
                    className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] pl-9 pr-3 py-2 text-xs"
                  />
                </div>
                <AppSelect
                  value={txStatusFilter}
                  onChange={(e) => setTxStatusFilter(e.target.value)}
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-xs"
                >
                  <option value="all">All Statuses</option>
                  <option value="completed">Completed</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="awaiting_approval">Awaiting Approval</option>
                  <option value="paused">Paused</option>
                  <option value="partially_refunded">Partially Refunded</option>
                  <option value="refunded">Refunded</option>
                  <option value="cancelled">Cancelled</option>
                </AppSelect>
                <AppSelect
                  value={txTypeFilter}
                  onChange={(e) => setTxTypeFilter(e.target.value)}
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-xs"
                >
                  <option value="all">All Types</option>
                  <option value="send">Send</option>
                  <option value="receive">Receive</option>
                  <option value="internal_transfer">Internal Transfer</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="recurring">Recurring</option>
                </AppSelect>
              </div>
              <button
                type="button"
                onClick={exportTransactionsCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>

            {filteredPayments.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#636363] dark:text-[#A3A3A3]">
                No payments match the current filters.
              </div>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[#636363] dark:text-[#A3A3A3] border-b border-[#E6E6E3] dark:border-[#303030]">
                      <tr>
                        <th className="py-2.5 pr-3 font-medium">Reference</th>
                        <th className="py-2.5 pr-3 font-medium">Counterparty</th>
                        <th className="py-2.5 pr-3 font-medium">Type / Rail</th>
                        <th className="py-2.5 pr-3 font-medium">Date</th>
                        <th className="py-2.5 pr-3 font-medium">Status</th>
                        <th className="py-2.5 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                      {filteredPayments.map((p) => {
                        const meta = getPaymentStatusMeta(p.status);
                        return (
                          <tr
                            key={p.id}
                            onClick={() => setInspectPaymentId(p.id)}
                            className="cursor-pointer hover:bg-[#F5F5F3]/70 dark:hover:bg-[#222222] transition-colors"
                          >
                            <td className="py-3 pr-3 font-mono-num font-medium">
                              {chunkReferenceCode(p.payment_reference || `PAY-${p.id}`)}
                            </td>
                            <td className="py-3 pr-3">
                              <p className="font-medium">{p.recipient_name}</p>
                              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{p.purpose || p.recipient_reference}</p>
                            </td>
                            <td className="py-3 pr-3 capitalize">
                              {p.payment_type.replace(/_/g, ' ')}
                              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{p.payment_method || 'Simulated Wire'}</p>
                            </td>
                            <td className="py-3 pr-3 font-mono-num">{p.scheduled_date}</td>
                            <td className="py-3 pr-3">
                              <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium whitespace-nowrap ${meta.className}`}>
                                <span aria-hidden="true">{meta.symbol}</span>
                                {meta.label}
                              </span>
                            </td>
                            <td className="py-3 text-right font-mono-num tabular-nums font-semibold">
                              {p.payment_type === 'receive' ? '+' : ''}
                              {formatCentsExact(p.amount_cents, p.currency || currency)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile stacked cards */}
                <div className="md:hidden space-y-2.5">
                  {filteredPayments.map((p) => {
                    const meta = getPaymentStatusMeta(p.status);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setInspectPaymentId(p.id)}
                        className="w-full text-left rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold text-sm truncate">{p.recipient_name}</p>
                          <span className="font-mono-num tabular-nums font-semibold text-sm shrink-0">
                            {formatCentsExact(p.amount_cents, p.currency || currency)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                            {p.payment_reference || `PAY-${p.id}`} · {p.scheduled_date}
                          </span>
                          <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium ${meta.className}`}>
                            {meta.symbol} {meta.label}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'methods' && <PaymentMethodsPanel />}
        {activeTab === 'beneficiaries' && (
          <BeneficiariesPanel
            defaultCurrency={currency}
            onSelectForSend={applyBeneficiary}
            onChanged={() => void loadAuxiliary()}
          />
        )}
        {activeTab === 'scheduled' && (
          <ScheduledRecurringPanel
            mode="scheduled"
            payments={payments}
            defaultCurrency={currency}
            onMutated={handleMutated}
            onInspect={setInspectPaymentId}
          />
        )}
        {activeTab === 'recurring' && (
          <ScheduledRecurringPanel
            mode="recurring"
            payments={payments}
            defaultCurrency={currency}
            onMutated={handleMutated}
            onInspect={setInspectPaymentId}
          />
        )}
        {activeTab === 'invoices' && (
          <ReceivablesInvoicesPanel
            accounts={accounts}
            currency={currency}
            initialClientId={prefillClientId}
            onLedgerUpdated={handleMutated}
          />
        )}
        {activeTab === 'refunds' && (
          <RefundsReversalsPanel
            payments={payments}
            defaultCurrency={currency}
            preselectedPaymentId={refundPreselectId}
            onMutated={handleMutated}
          />
        )}
        {activeTab === 'analytics' && (
          <PaymentAnalyticsPanel defaultCurrency={currency} refreshToken={refreshToken} />
        )}
        {activeTab === 'approvals' && (
          <ApprovalsPanel defaultCurrency={currency} onMutated={handleMutated} />
        )}
        {activeTab === 'security' && <PaymentSecurityPanel defaultCurrency={currency} />}
      </Suspense>

      {/* Send Money Confirmation Modal */}
      <AnimatePresence>
        {confirmOpen && (
          <FocusStage>
            <motion.div
              key="confirm-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ enter: BACKDROP_ENTER_TRANSITION, exit: BACKDROP_EXIT_TRANSITION } as never}
              className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <motion.div
                key="confirm-dialog"
                role="dialog"
                aria-modal="true"
                aria-label="Confirm demo payment"
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ enter: MODAL_ENTER_TRANSITION, exit: MODAL_EXIT_TRANSITION } as never}
                className="w-full max-w-md rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl space-y-4"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs text-[#8F610C] dark:text-[#E6BD72] font-medium">
                      Demo Mode · No Real Money Moved
                    </p>
                    <h2 className="text-base font-semibold tracking-[-0.015em] mt-0.5">Confirm Payment</h2>
                  </div>
                  <button type="button" onClick={() => setConfirmOpen(false)} aria-label="Close confirmation" className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <dl className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Recipient</dt>
                    <dd className="font-medium">{isInternal ? targetInternalAcct?.name : recipientName}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Amount</dt>
                    <dd className="font-mono-num font-semibold">{formatCentsExact(amountCents, paymentCurrency)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Estimated Fee</dt>
                    <dd className="font-mono-num">{formatCentsExact(estimatedFeeCents, paymentCurrency)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-[#E6E6E3] dark:border-[#303030] pt-2">
                    <dt className="font-semibold">Total</dt>
                    <dd className="font-mono-num font-semibold">{formatCentsExact(amountCents + estimatedFeeCents, paymentCurrency)}</dd>
                  </div>
                </dl>

                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(false)}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirm}
                    className="rounded-xl bg-[#186F50] hover:bg-[#145C42] text-white dark:bg-[#54C99A] dark:text-[#171717] px-4 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {submitting ? 'Submitting…' : willRequireApproval ? 'Submit for Approval' : 'Confirm Demo Payment'}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </FocusStage>
        )}
      </AnimatePresence>

      {/* Slide-over Payment Inspection Drawer */}
      <PaymentDetailDrawer
        paymentId={inspectPaymentId}
        defaultCurrency={currency}
        onClose={() => setInspectPaymentId(null)}
        onMutated={handleMutated}
        onOpenRefund={(payment) => {
          setInspectPaymentId(null);
          setRefundPreselectId(payment.id);
          setActiveTab('refunds');
        }}
      />
    </div>
  );
}
