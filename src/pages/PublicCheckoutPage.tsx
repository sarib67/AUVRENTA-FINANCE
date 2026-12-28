import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  CheckCircle2,
  Clock3,
  Copy,
  Check,
  Download,
  ExternalLink,
  Lock,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { PublicCheckoutData } from '../types';
import { formatCentsExact, parseCurrencyToCents } from '../utils/finance';
import { formatShortDateTime, generateIdempotencyKey } from '../components/payments/paymentStatusUi';

const METHOD_LABELS: Record<string, string> = {
  demo_card: 'Demo Card (Sandbox)',
  card: 'Credit / Debit Card',
  upi: 'UPI Instant Rail',
  netbanking: 'Corporate NetBanking',
  bank_transfer: 'Bank Wire / ACH Transfer',
};

export function PublicCheckoutPage() {
  const { token } = useParams<{ token: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const sessionParam = searchParams.get('session') || '';

  const [data, setData] = useState<PublicCheckoutData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [payerName, setPayerName] = useState('');
  const [payerEmail, setPayerEmail] = useState('');
  const [payerPhone, setPayerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('demo_card');
  const [quantity, setQuantity] = useState(1);
  const [customAmountInput, setCustomAmountInput] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());

  const [creatingSession, setCreatingSession] = useState(false);
  const [completingDemo, setCompletingDemo] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  const loadCheckout = useCallback(async () => {
    if (!token) {
      setErrorMsg('Payment link token is missing.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = sessionParam ? `?session=${encodeURIComponent(sessionParam)}` : '';
      const res = await fetch(`/api/v1/checkout/${encodeURIComponent(token)}${qs}`, {
        credentials: 'omit',
      });
      const body = await res.json();
      if (!res.ok) {
        setErrorMsg(body?.detail || 'This payment link is invalid or unavailable.');
        setData(null);
        return;
      }
      const typed = body as PublicCheckoutData;
      setData(typed);

      setPayerName((prev) => prev || typed.link.default_payer_name || '');
      setPayerEmail((prev) => prev || typed.link.default_payer_email || '');
      const methods = typed.provider_readiness.available_methods;
      if (methods.length > 0 && !methods.includes(paymentMethod)) {
        setPaymentMethod(methods[0]);
      }
      if (!customAmountInput) {
        const defaultAmt = typed.link.remaining_cents > 0 ? typed.link.remaining_cents : typed.link.amount_cents;
        setCustomAmountInput((defaultAmt / 100).toFixed(2));
      }
    } catch {
      setErrorMsg('Unable to connect to the checkout service. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [token, sessionParam, paymentMethod, customAmountInput]);

  useEffect(() => {
    void loadCheckout();
  }, [loadCheckout]);

  const link = data?.link;
  const session = data?.session;
  const isDemo = data?.provider_readiness.operating_mode !== 'live';

  const authoritativePreviewCents = useMemo(() => {
    if (!link) return 0;
    if (link.link_type === 'product') {
      const unit = link.unit_price_cents || link.amount_cents;
      return unit * Math.max(1, quantity);
    }
    if (link.link_type === 'custom_amount' || link.allow_partial) {
      return parseCurrencyToCents(customAmountInput);
    }
    return link.remaining_cents > 0 ? link.remaining_cents : link.amount_cents;
  }, [link, quantity, customAmountInput]);

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !link) return;
    setActionError(null);

    if (payerName.trim().length < 2) {
      setActionError('Please enter your full name or company name.');
      return;
    }
    if (!payerEmail.includes('@')) {
      setActionError('Please enter a valid email address for receipt confirmation.');
      return;
    }
    if (authoritativePreviewCents <= 0) {
      setActionError('Please enter a valid positive payment amount.');
      return;
    }

    setCreatingSession(true);
    try {
      const payload: Record<string, unknown> = {
        payer_name: payerName.trim(),
        payer_email: payerEmail.trim(),
        payer_phone: payerPhone.trim(),
        payment_method: paymentMethod,
      };
      if (link.link_type === 'product') {
        payload.quantity = quantity;
      } else if (link.link_type === 'custom_amount' || link.allow_partial) {
        payload.amount_cents = authoritativePreviewCents;
      }

      const res = await fetch(`/api/v1/checkout/${encodeURIComponent(token)}/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) {
        setActionError(body?.detail || 'Could not start checkout session.');
        if (body?.link_state && body.link_state !== 'active') {
          await loadCheckout();
        }
        return;
      }

      const createdToken = body?.session?.session_token as string | undefined;
      if (createdToken) {
        setSearchParams({ session: createdToken }, { replace: true });
      }
      setData((prev) => (prev ? { ...prev, session: body.session } : prev));
    } catch {
      setActionError('Network error while creating checkout session.');
    } finally {
      setCreatingSession(false);
    }
  };

  const handleDemoOutcome = async (outcome: 'completed' | 'pending' | 'failed' | 'cancelled') => {
    if (!token || !session) return;
    setActionError(null);
    setCompletingDemo(true);
    try {
      const res = await fetch(`/api/v1/checkout/${encodeURIComponent(token)}/complete-demo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_token: session.session_token,
          outcome,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setActionError(body?.detail || 'Could not update demo checkout state.');
        return;
      }
      setData((prev) => (prev ? { ...prev, session: body.session } : prev));
      if (outcome === 'completed') {
        await loadCheckout();
      }
    } catch {
      setActionError('Unable to reach checkout settlement service.');
    } finally {
      setCompletingDemo(false);
    }
  };

  const handleRetryFreshSession = () => {
    setIdempotencyKey(generateIdempotencyKey());
    setActionError(null);
    const next = new URLSearchParams(searchParams);
    next.delete('session');
    setSearchParams(next, { replace: true });
    setData((prev) => (prev ? { ...prev, session: null } : prev));
  };

  const downloadReceipt = () => {
    if (!link || !session) return;
    const lines = [
      'AUVRENTA FINANCIAL — PAYMENT RECEIPT',
      '====================================',
      `Receipt Number:   ${session.receipt_number || 'PENDING'}`,
      `Order Reference:  ${session.provider_order_id}`,
      `Link Reference:   ${link.reference_code}`,
      `Merchant:         ${link.business_name} (${link.business_email})`,
      `Payer:            ${session.payer_name} <${session.payer_email}>`,
      `Description:      ${link.product_name || link.description}`,
      `Amount Paid:      ${formatCentsExact(session.amount_cents, session.currency)}`,
      `Payment Method:   ${METHOD_LABELS[session.payment_method] || session.payment_method}`,
      `Provider Mode:    ${session.provider === 'demo_sandbox' ? 'Demo Sandbox (Simulated)' : session.provider.toUpperCase()}`,
      `Status:           ${session.status.toUpperCase()}`,
      `Completed At:     ${session.completed_at || new Date().toISOString()}`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.receipt_number || session.provider_order_id}-receipt.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const copyReceiptRef = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#111111] text-[#171717] dark:text-[#F5F5F5] flex flex-col">
      <header className="border-b border-[#E6E6E3] dark:border-[#262626] bg-white/80 dark:bg-[#161616]/90">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 min-h-16 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] flex items-center justify-center font-bold text-sm shrink-0">
              A
            </div>
            <div className="min-w-0">
              <span className="text-sm font-semibold tracking-tight block leading-tight truncate">
                {link?.business_name || 'AUVRENTA FINANCIAL'}
              </span>
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] block leading-snug">
                Verified Collection Checkout
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium border whitespace-nowrap ${
                isDemo
                  ? 'bg-[#8F610C]/12 text-[#8F610C] dark:bg-[#E6BD72]/15 dark:text-[#E6BD72] border-[#8F610C]/25 dark:border-[#E6BD72]/25'
                  : 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A] border-[#186F50]/25 dark:border-[#54C99A]/25'
              }`}
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span className="sm:hidden">{isDemo ? 'Sandbox' : 'Live'}</span>
              <span className="hidden sm:inline">{isDemo ? 'Demo Sandbox Checkout' : 'Live Provider Checkout'}</span>
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
            <div className="lg:col-span-5 h-72 rounded-[20px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030]" />
            <div className="lg:col-span-7 h-96 rounded-[20px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030]" />
          </div>
        ) : errorMsg || !link ? (
          <div className="max-w-lg mx-auto rounded-[20px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#B83232]/12 text-[#B83232] dark:text-[#F07878] flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-semibold">Payment Link Unavailable</h1>
            <p className="text-sm text-[#636363] dark:text-[#A3A3A3]">
              {errorMsg || 'This checkout URL is invalid or has been removed.'}
            </p>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
            >
              Return to AUVRENTA Sign In
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            {isDemo && (
              <div className="rounded-xl border border-[#8F610C]/35 dark:border-[#E6BD72]/35 bg-[#8F610C]/10 dark:bg-[#E6BD72]/10 px-4 py-3 flex items-start gap-2.5 text-xs">
                <Sparkles className="w-4 h-4 text-[#8F610C] dark:text-[#E6BD72] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    Sandbox Simulation Mode Active
                  </p>
                  <p className="text-[#636363] dark:text-[#A3A3A3]">
                    No real bank debit or card charge occurs. Sandbox settlements credit the workspace demo ledger and generate an auditable receipt.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left column: Merchant & Order Summary */}
              <section className="lg:col-span-5 rounded-[20px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5">
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-wider text-[#636363] dark:text-[#A3A3A3] font-medium">
                    Pay to {link.business_name}
                  </p>
                  <h1 className="text-2xl font-semibold tracking-tight font-mono-num tabular-nums">
                    {session
                      ? formatCentsExact(session.amount_cents, session.currency)
                      : link.link_type === 'custom_amount' && authoritativePreviewCents <= 0
                      ? `Open Amount (${link.currency})`
                      : formatCentsExact(authoritativePreviewCents || link.amount_cents, link.currency)}
                  </h1>
                  <p className="text-sm text-[#636363] dark:text-[#A3A3A3]">
                    {link.product_name || link.description}
                  </p>
                </div>

                <dl className="border-t border-[#E6E6E3] dark:border-[#303030] pt-4 space-y-2.5 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Reference</dt>
                    <dd className="font-mono-num font-medium">{link.reference_code}</dd>
                  </div>
                  {link.invoice_number && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#636363] dark:text-[#A3A3A3]">Linked Invoice</dt>
                      <dd className="font-mono-num font-medium text-[#186F50] dark:text-[#54C99A]">{link.invoice_number}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Link Type</dt>
                    <dd className="capitalize font-medium">{link.link_type.replace('_', ' ')}</dd>
                  </div>
                  {link.max_uses != null && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#636363] dark:text-[#A3A3A3]">Uses</dt>
                      <dd className="font-mono-num">{link.uses_count} / {link.max_uses}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Expires</dt>
                    <dd className="font-mono-num">{formatShortDateTime(link.expires_at)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#636363] dark:text-[#A3A3A3]">Merchant Contact</dt>
                    <dd className="truncate">{link.business_email}</dd>
                  </div>
                </dl>

                <div className="rounded-xl bg-[#FAF9F6] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 flex items-start gap-2.5 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                  <ShieldCheck className="w-4 h-4 text-[#186F50] dark:text-[#54C99A] shrink-0 mt-0.5" />
                  <span>
                    Payment terms are validated server-side against this link&apos;s cryptographic reference. Zero raw card credentials are stored on AUVRENTA servers.
                  </span>
                </div>
              </section>

              {/* Right column: Checkout State Machine */}
              <section className="lg:col-span-7 rounded-[20px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5">
                {session && session.status === 'completed' ? (
                  <div className="space-y-5">
                    <div className="flex items-start gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A] flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-6 h-6" />
                      </div>
                      <div className="space-y-1">
                        <h2 className="text-lg font-semibold">Payment Completed</h2>
                        <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                          Receipt <strong className="font-mono-num text-[#171717] dark:text-[#F5F5F5]">{session.receipt_number}</strong> recorded for{' '}
                          {session.payer_name} ({session.payer_email}).
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#FAF9F6] dark:bg-[#222222] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <p className="text-[#636363] dark:text-[#A3A3A3]">Receipt Number</p>
                        <p className="font-mono-num font-semibold mt-0.5 flex items-center gap-1.5">
                          {session.receipt_number}
                          <button
                            type="button"
                            onClick={() => copyReceiptRef(session.receipt_number)}
                            aria-label="Copy receipt number"
                            className="text-[#636363] hover:text-[#171717] dark:hover:text-[#F5F5F5]"
                          >
                            {copiedRef ? <Check className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </p>
                      </div>
                      <div>
                        <p className="text-[#636363] dark:text-[#A3A3A3]">Settled Amount</p>
                        <p className="font-mono-num font-semibold mt-0.5">
                          {formatCentsExact(session.amount_cents, session.currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#636363] dark:text-[#A3A3A3]">Order ID</p>
                        <p className="font-mono-num mt-0.5">{session.provider_order_id}</p>
                      </div>
                      <div>
                        <p className="text-[#636363] dark:text-[#A3A3A3]">Method</p>
                        <p className="mt-0.5">{METHOD_LABELS[session.payment_method] || session.payment_method}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={downloadReceipt}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2 text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print
                      </button>
                      {link.link_state === 'active' && (
                        <button
                          type="button"
                          onClick={handleRetryFreshSession}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                        >
                          Make Another Payment
                        </button>
                      )}
                    </div>
                  </div>
                ) : link.link_state !== 'active' && !session ? (
                  <div className="py-6 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#8E744B]/12 text-[#8E744B] dark:text-[#D5BE97] flex items-center justify-center mx-auto">
                      {link.link_state === 'already_completed' ? (
                        <CheckCircle2 className="w-6 h-6 text-[#186F50] dark:text-[#54C99A]" />
                      ) : link.link_state === 'expired' ? (
                        <Clock3 className="w-6 h-6 text-[#8F610C] dark:text-[#E6BD72]" />
                      ) : (
                        <XCircle className="w-6 h-6 text-[#B83232] dark:text-[#F07878]" />
                      )}
                    </div>
                    <h2 className="text-lg font-semibold capitalize">
                      {link.link_state === 'already_completed'
                        ? 'Payment Link Already Completed'
                        : link.link_state === 'expired'
                        ? 'Payment Link Expired'
                        : 'Payment Link Cancelled'}
                    </h2>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md mx-auto">
                      {link.link_state === 'already_completed'
                        ? 'This payment request has reached its collection limit and can no longer accept additional charges.'
                        : link.link_state === 'expired'
                        ? `This link expired on ${formatShortDateTime(link.expires_at)}. Request an updated link from ${link.business_name}.`
                        : `This link was cancelled by ${link.business_name}.`}
                    </p>
                  </div>
                ) : session && (session.status === 'failed' || session.status === 'cancelled') ? (
                  <div className="space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#B83232]/12 text-[#B83232] dark:text-[#F07878] flex items-center justify-center shrink-0">
                        <XCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-semibold capitalize">Checkout {session.status}</h2>
                        <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                          Order {session.provider_order_id} did not settle. No funds were captured.
                        </p>
                      </div>
                    </div>
                    {link.link_state === 'active' && (
                      <button
                        type="button"
                        onClick={handleRetryFreshSession}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2 text-xs font-semibold"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Try Payment Again
                      </button>
                    )}
                  </div>
                ) : session ? (
                  <div className="space-y-5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-semibold">
                          {session.status === 'pending' ? 'Payment Pending Verification' : 'Authorize Checkout Payment'}
                        </h2>
                        <p className="text-xs text-[#636363] dark:text-[#A3A3A3] font-mono-num">
                          Session {session.provider_order_id} · {METHOD_LABELS[session.payment_method] || session.payment_method}
                        </p>
                      </div>
                      <span className="rounded-lg px-2.5 py-1 text-[11px] font-medium bg-[#8F610C]/12 text-[#8F610C] dark:text-[#E6BD72] capitalize">
                        {session.status}
                      </span>
                    </div>

                    {actionError && (
                      <div className="rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 px-3.5 py-2.5 text-xs text-[#B83232] dark:text-[#F07878]">
                        {actionError}
                      </div>
                    )}

                    {isDemo ? (
                      <div className="space-y-4">
                        <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-2 text-xs">
                          <div className="flex justify-between">
                            <span className="text-[#636363] dark:text-[#A3A3A3]">Payer</span>
                            <span className="font-medium">{session.payer_name} ({session.payer_email})</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#636363] dark:text-[#A3A3A3]">Authoritative Amount</span>
                            <span className="font-mono-num font-semibold">
                              {formatCentsExact(session.amount_cents, session.currency)}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={completingDemo}
                          onClick={() => handleDemoOutcome('completed')}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#186F50] hover:bg-[#145C42] text-white dark:bg-[#54C99A] dark:text-[#171717] px-4 py-3 text-sm font-semibold disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {completingDemo
                            ? 'Settling Sandbox Payment…'
                            : `Pay ${formatCentsExact(session.amount_cents, session.currency)} (Demo Sandbox)`}
                        </button>

                        <div className="pt-2 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="text-[#636363] dark:text-[#A3A3A3]">Simulate alternate states:</span>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={completingDemo}
                              onClick={() => handleDemoOutcome('pending')}
                              className="rounded-lg border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                            >
                              Mark Pending
                            </button>
                            <button
                              type="button"
                              disabled={completingDemo}
                              onClick={() => handleDemoOutcome('failed')}
                              className="rounded-lg border border-[#B83232]/30 text-[#B83232] dark:text-[#F07878] px-2.5 py-1 hover:bg-[#B83232]/10"
                            >
                              Simulate Failed
                            </button>
                            <button
                              type="button"
                              disabled={completingDemo}
                              onClick={() => handleDemoOutcome('cancelled')}
                              className="rounded-lg border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#FAF9F6] dark:bg-[#222222] p-4 text-xs space-y-2">
                          <p className="font-semibold flex items-center gap-1.5">
                            <ExternalLink className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                            Live Provider Session Ready ({session.provider.toUpperCase()})
                          </p>
                          <p className="text-[#636363] dark:text-[#A3A3A3]">
                            Complete payment through the configured payment gateway for order{' '}
                            <strong className="font-mono-num">{session.provider_order_id}</strong>. Your ledger updates only after an HMAC-verified provider webhook confirms the exact amount and currency.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => loadCheckout()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2 text-xs font-semibold"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Refresh Verification Status
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleStartSession} className="space-y-4">
                    <div>
                      <h2 className="text-base font-semibold">Payer &amp; Payment Details</h2>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                        Enter your contact details to generate a verified checkout session.
                      </p>
                    </div>

                    {actionError && (
                      <div className="rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 px-3.5 py-2.5 text-xs text-[#B83232] dark:text-[#F07878]">
                        {actionError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-medium space-y-1">
                        <span>Full Name / Company</span>
                        <input
                          type="text"
                          required
                          value={payerName}
                          onChange={(e) => setPayerName(e.target.value)}
                          placeholder="Acme Procurement"
                          className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="block text-xs font-medium space-y-1">
                        <span>Receipt Email</span>
                        <input
                          type="email"
                          required
                          value={payerEmail}
                          onChange={(e) => setPayerEmail(e.target.value)}
                          placeholder="ap@acme.com"
                          className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-medium space-y-1">
                        <span>Phone (optional)</span>
                        <input
                          type="tel"
                          value={payerPhone}
                          onChange={(e) => setPayerPhone(e.target.value)}
                          placeholder="+1 555 019 4820"
                          className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="block text-xs font-medium space-y-1">
                        <span>Payment Method</span>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm"
                        >
                          {(data?.provider_readiness.available_methods || ['demo_card']).map((m) => (
                            <option key={m} value={m}>
                              {METHOD_LABELS[m] || m}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {link.link_type === 'product' && (
                      <label className="block text-xs font-medium space-y-1">
                        <span>
                          Quantity (Unit price: {formatCentsExact(link.unit_price_cents || link.amount_cents, link.currency)})
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={quantity}
                          onChange={(e) => setQuantity(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                          className="w-full sm:w-40 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
                        />
                      </label>
                    )}

                    {(link.link_type === 'custom_amount' || link.allow_partial) && (
                      <label className="block text-xs font-medium space-y-1">
                        <span>
                          Amount ({link.currency})
                          {link.min_amount_cents != null && ` · Min ${formatCentsExact(link.min_amount_cents, link.currency)}`}
                          {link.max_amount_cents != null && ` · Max ${formatCentsExact(link.max_amount_cents, link.currency)}`}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          value={customAmountInput}
                          onChange={(e) => setCustomAmountInput(e.target.value)}
                          className="w-full rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#222222] px-3 py-2 text-sm font-mono-num"
                        />
                      </label>
                    )}

                    <button
                      type="submit"
                      disabled={creatingSession}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-3 text-sm font-semibold hover:opacity-90 disabled:opacity-50"
                    >
                      <Lock className="w-4 h-4" />
                      {creatingSession
                        ? 'Preparing Checkout Session…'
                        : `Continue to Pay ${formatCentsExact(authoritativePreviewCents || link.amount_cents, link.currency)}`}
                    </button>
                  </form>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
