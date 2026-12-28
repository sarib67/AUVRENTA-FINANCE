import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type PaymentLifecycleStatus =
  | 'initiated'
  | 'pending'
  | 'processing'
  | 'awaiting_approval'
  | 'scheduled'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'partially_refunded'
  | 'refunded'
  | 'reversed';

export const ALLOWED_PAYMENT_CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'SGD', 'AED', 'AUD', 'CAD'] as const;
export type SupportedPaymentCurrency = (typeof ALLOWED_PAYMENT_CURRENCIES)[number];

/**
 * Authoritative backend status transition matrix.
 * Prevents silent tampering of settled payments or resurrecting cancelled/failed records.
 */
const VALID_TRANSITIONS: Record<PaymentLifecycleStatus, ReadonlySet<PaymentLifecycleStatus>> = {
  initiated: new Set(['pending', 'processing', 'awaiting_approval', 'scheduled', 'completed', 'failed', 'cancelled']),
  pending: new Set(['processing', 'awaiting_approval', 'completed', 'failed', 'cancelled']),
  processing: new Set(['completed', 'failed', 'pending']),
  awaiting_approval: new Set(['scheduled', 'processing', 'completed', 'cancelled', 'failed']),
  scheduled: new Set(['awaiting_approval', 'processing', 'completed', 'paused', 'cancelled', 'failed']),
  paused: new Set(['scheduled', 'cancelled']),
  completed: new Set(['partially_refunded', 'refunded', 'reversed']),
  partially_refunded: new Set(['partially_refunded', 'refunded', 'reversed']),
  refunded: new Set([]),
  reversed: new Set([]),
  failed: new Set([]),
  cancelled: new Set([]),
};

export function canTransitionPaymentStatus(fromStatus: string, toStatus: string): boolean {
  const allowed = VALID_TRANSITIONS[fromStatus as PaymentLifecycleStatus];
  if (!allowed) return false;
  return allowed.has(toStatus as PaymentLifecycleStatus);
}

/**
 * Validates whether a requested refund/reversal amount fits strictly inside the
 * remaining refundable minor units of the original settled payment.
 */
export function validateRefundAmountCents(params: {
  originalAmountCents: number;
  alreadyRefundedCents: number;
  requestedRefundCents: number;
  paymentStatus: string;
}): { ok: true; remainingAfterCents: number; nextPaymentStatus: 'partially_refunded' | 'refunded' } | { ok: false; reason: string } {
  const { originalAmountCents, alreadyRefundedCents, requestedRefundCents, paymentStatus } = params;
  if (!Number.isInteger(originalAmountCents) || originalAmountCents <= 0) {
    return { ok: false, reason: 'Original payment amount is invalid.' };
  }
  if (!Number.isInteger(requestedRefundCents) || requestedRefundCents <= 0) {
    return { ok: false, reason: 'Refund amount must be a positive integer in minor units.' };
  }
  if (paymentStatus !== 'completed' && paymentStatus !== 'partially_refunded') {
    return { ok: false, reason: `Cannot refund a payment with status "${paymentStatus}".` };
  }
  const safeRefunded = Math.max(0, Math.round(alreadyRefundedCents));
  const remaining = originalAmountCents - safeRefunded;
  if (remaining <= 0) {
    return { ok: false, reason: 'This payment has already been fully refunded.' };
  }
  if (requestedRefundCents > remaining) {
    return { ok: false, reason: `Refund exceeds remaining refundable balance (${remaining} minor units).` };
  }
  const remainingAfterCents = remaining - requestedRefundCents;
  return {
    ok: true,
    remainingAfterCents,
    nextPaymentStatus: remainingAfterCents === 0 ? 'refunded' : 'partially_refunded',
  };
}

/**
 * Computes authoritative simulated payment processing fee in integer minor units.
 * Zero fee for internal transfers and demo receipts; modest transparent fee basis for external wire demo.
 */
export function computePaymentFeeCents(amountCents: number, paymentType: string, paymentMethod: string): number {
  if (!Number.isInteger(amountCents) || amountCents <= 0) return 0;
  if (paymentType === 'receive' || paymentType === 'internal_transfer') return 0;
  const method = (paymentMethod || '').toLowerCase();
  if (method.includes('upi') || method.includes('internal')) return 0;
  // Flat 0.25% capped at 2500 minor units (e.g., $25 / ₹25) for illustrative external rail fee transparency
  if (method.includes('wire') || method.includes('swift')) {
    return Math.min(2500, Math.max(0, Math.round(amountCents * 0.0025)));
  }
  return 0;
}

/**
 * Generates an unpredictable payment reference or shareable request link token.
 * Never exposes internal auto-increment database IDs as public link credentials.
 */
export function generatePaymentReference(prefix = 'PAY'): string {
  const randomPart = randomBytes(5).toString('hex').toUpperCase();
  return `${prefix}-${randomPart}`;
}

export function generatePaymentRequestToken(): string {
  return `req_${randomBytes(18).toString('base64url')}`;
}

/**
 * Masks bank accounts, UPI VPAs, and card identifiers safely for display & persistence.
 */
export function maskPaymentIdentifier(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '••••';
  if (trimmed.includes('@')) {
    const [local, domain] = trimmed.split('@');
    const safeLocal = local.length <= 2 ? `${local[0] || '*'}•` : `${local.slice(0, 2)}••••`;
    return `${safeLocal}@${domain || 'upi'}`;
  }
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length <= 4) return `•••• ${compact}`;
  return `•••• ${compact.slice(-4)}`;
}

/**
 * Detects strings that look like raw payment card PANs (13-19 digits, optionally spaced/dashed)
 * so the backend strictly refuses storing raw card numbers anywhere.
 */
export function looksLikeRawCardNumber(value: string): boolean {
  if (!value) return false;
  const digits = value.replace(/[\s-]/g, '');
  return /^\d{13,19}$/.test(digits);
}

/**
 * Verifies an HMAC-SHA256 webhook signature header with constant-time comparison
 * and optional timestamp freshness check to prevent replay attacks.
 */
export function verifyWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | undefined;
  secret: string;
  timestampHeader?: string | undefined;
  maxAgeSeconds?: number;
  nowMs?: number;
}): { ok: true } | { ok: false; reason: string } {
  const { rawBody, signatureHeader, secret, timestampHeader, maxAgeSeconds = 300, nowMs = Date.now() } = params;
  if (!secret || !secret.trim()) {
    return { ok: false, reason: 'Webhook signing secret is not configured.' };
  }
  if (!signatureHeader || !signatureHeader.trim()) {
    return { ok: false, reason: 'Missing webhook signature header.' };
  }

  let signedPayload = rawBody;
  if (timestampHeader) {
    const tsSeconds = Number(timestampHeader);
    if (!Number.isFinite(tsSeconds)) {
      return { ok: false, reason: 'Invalid webhook timestamp header.' };
    }
    const ageSeconds = Math.abs(nowMs / 1000 - tsSeconds);
    if (ageSeconds > maxAgeSeconds) {
      return { ok: false, reason: 'Webhook timestamp outside permitted replay window.' };
    }
    signedPayload = `${timestampHeader}.${rawBody}`;
  }

  const normalizedHeader = signatureHeader.trim().replace(/^sha256=/i, '');
  if (!/^[0-9a-f]{64}$/i.test(normalizedHeader)) {
    return { ok: false, reason: 'Malformed webhook signature format.' };
  }

  const expectedHex = createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  const providedBuf = Buffer.from(normalizedHeader, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, reason: 'Webhook signature verification failed.' };
  }

  return { ok: true };
}

/**
 * Checks whether a payment requires manual approval based on user security settings.
 */
export function requiresPaymentApproval(params: {
  paymentType: string;
  amountCents: number;
  approvalThresholdCents: number;
  requireApprovalAboveThreshold: boolean;
}): boolean {
  const { paymentType, amountCents, approvalThresholdCents, requireApprovalAboveThreshold } = params;
  if (!requireApprovalAboveThreshold) return false;
  if (paymentType === 'receive') return false;
  if (approvalThresholdCents <= 0) return false;
  return amountCents >= approvalThresholdCents;
}

/**
 * Computes next execution date string (YYYY-MM-DD) for recurring payments strictly in UTC.
 */
export function computeNextRecurringDate(currentDateIso: string, frequency: string): string {
  const parsed = Date.parse(`${currentDateIso.slice(0, 10)}T00:00:00Z`);
  const d = Number.isFinite(parsed) ? new Date(parsed) : new Date();
  switch (frequency) {
    case 'daily':
      d.setUTCDate(d.getUTCDate() + 1);
      break;
    case 'weekly':
      d.setUTCDate(d.getUTCDate() + 7);
      break;
    case 'quarterly':
      d.setUTCMonth(d.getUTCMonth() + 3);
      break;
    case 'monthly':
    default:
      d.setUTCMonth(d.getUTCMonth() + 1);
      break;
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Computes a deterministic SHA-256 payload hash binding a payment approval
 * to the exact source/destination account, payment type, amount, currency,
 * recipient, and rail parameters. Any tampering invalidates the approval.
 */
export function computePaymentApprovalPayloadHash(params: {
  fromAccountId: number;
  toAccountId: number | null;
  paymentType: string;
  amountCents: number;
  currency: string;
  recipientName: string;
  recipientReference: string;
  paymentMethod: string;
}): string {
  const canonical = JSON.stringify({
    from_account_id: Number(params.fromAccountId),
    to_account_id: params.toAccountId != null ? Number(params.toAccountId) : null,
    payment_type: String(params.paymentType || '').trim(),
    amount_cents: Number(params.amountCents),
    currency: String(params.currency || 'USD').trim().toUpperCase(),
    recipient_name: String(params.recipientName || '').trim(),
    recipient_reference: String(params.recipientReference || '').trim(),
    payment_method: String(params.paymentMethod || '').trim(),
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export type PaymentLinkType = 'fixed' | 'custom_amount' | 'product';
export type PublicCheckoutLinkState =
  | 'active'
  | 'expired'
  | 'cancelled'
  | 'already_completed';

/**
 * Authoritatively resolves the public availability state of a payment link/request
 * on the backend before displaying checkout or issuing a session.
 */
export function getPublicCheckoutLinkState(params: {
  status: string;
  linkType: string;
  expiresAt: string;
  usesCount: number;
  maxUses: number | null;
  allowPartial: boolean;
  amountCents: number;
  receivedCents: number;
  nowMs?: number;
}): PublicCheckoutLinkState {
  const {
    status,
    linkType,
    expiresAt,
    usesCount,
    maxUses,
    allowPartial,
    amountCents,
    receivedCents,
    nowMs = Date.now(),
  } = params;

  if (status === 'cancelled') return 'cancelled';
  if (maxUses != null && maxUses > 0 && usesCount >= maxUses) return 'already_completed';
  if (linkType !== 'custom_amount' && status === 'paid' && (!allowPartial || receivedCents >= amountCents)) {
    return 'already_completed';
  }
  if (status === 'expired') return 'expired';

  if (expiresAt) {
    const normalizedIso = expiresAt.length === 10 ? `${expiresAt}T23:59:59Z` : expiresAt;
    const expMs = Date.parse(normalizedIso);
    if (Number.isFinite(expMs) && nowMs > expMs) {
      return 'expired';
    }
  }
  return 'active';
}

/**
 * Authoritatively derives checkout session amount & quantity strictly from the
 * persisted payment_request rules — never trusting client price overrides.
 */
export function validateCheckoutRequestSubmission(params: {
  linkType: string;
  requestAmountCents: number;
  receivedCents: number;
  minAmountCents: number | null;
  maxAmountCents: number | null;
  unitPriceCents: number | null;
  allowPartial: boolean;
  requestedAmountCents?: number | null;
  requestedQuantity?: number | null;
}): { ok: true; amountCents: number; quantity: number } | { ok: false; reason: string } {
  const {
    linkType,
    requestAmountCents,
    receivedCents,
    minAmountCents,
    maxAmountCents,
    unitPriceCents,
    allowPartial,
    requestedAmountCents,
    requestedQuantity,
  } = params;

  if (linkType === 'product') {
    const qty = requestedQuantity == null ? 1 : Math.trunc(requestedQuantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
      return { ok: false, reason: 'Quantity must be between 1 and 100.' };
    }
    const unitPrice = unitPriceCents && unitPriceCents > 0 ? unitPriceCents : requestAmountCents;
    if (!Number.isInteger(unitPrice) || unitPrice <= 0) {
      return { ok: false, reason: 'Product unit price is invalid.' };
    }
    const total = unitPrice * qty;
    if (requestedAmountCents != null && requestedAmountCents !== total) {
      return { ok: false, reason: 'Submitted amount does not match authoritative product price and quantity.' };
    }
    return { ok: true, amountCents: total, quantity: qty };
  }

  if (linkType === 'custom_amount') {
    const amt = requestedAmountCents ?? requestAmountCents;
    if (!Number.isInteger(amt) || amt <= 0) {
      return { ok: false, reason: 'Enter a valid positive payment amount in minor units.' };
    }
    const floor = minAmountCents != null && minAmountCents > 0 ? minAmountCents : 100;
    const cap = maxAmountCents != null && maxAmountCents > 0 ? maxAmountCents : 100_000_000_000;
    if (amt < floor) {
      return { ok: false, reason: `Amount is below minimum allowed (${floor} minor units).` };
    }
    if (amt > cap) {
      return { ok: false, reason: `Amount exceeds maximum allowed (${cap} minor units).` };
    }
    return { ok: true, amountCents: amt, quantity: 1 };
  }

  // Fixed-amount request (optionally partial within remaining balance)
  const remaining = Math.max(0, requestAmountCents - Math.max(0, receivedCents));
  if (remaining <= 0) {
    return { ok: false, reason: 'This payment request has no remaining balance due.' };
  }
  if (!allowPartial) {
    if (requestedAmountCents != null && requestedAmountCents !== remaining) {
      return { ok: false, reason: 'Fixed payment links cannot accept modified amounts.' };
    }
    return { ok: true, amountCents: remaining, quantity: 1 };
  }

  const partialAmt = requestedAmountCents ?? remaining;
  if (!Number.isInteger(partialAmt) || partialAmt <= 0) {
    return { ok: false, reason: 'Partial payment must be greater than zero.' };
  }
  if (partialAmt > remaining) {
    return { ok: false, reason: `Partial payment exceeds remaining balance (${remaining} minor units).` };
  }
  const minPartial = minAmountCents != null && minAmountCents > 0 ? Math.min(minAmountCents, remaining) : 100;
  if (partialAmt < minPartial) {
    return { ok: false, reason: `Minimum partial payment is ${minPartial} minor units.` };
  }
  return { ok: true, amountCents: partialAmt, quantity: 1 };
}

export type PaymentRiskLevel = 'low' | 'medium' | 'high' | 'critical';

/**
 * Pure risk scoring engine for outgoing payments & disbursements.
 * Flags anomalies cleanly with transparent human-readable explanations.
 */
export function evaluatePaymentRisk(params: {
  paymentType: string;
  amountCents: number;
  singleTxLimitCents: number;
  dailyLimitCents: number;
  spentTodayCents: number;
  approvalThresholdCents: number;
  beneficiaryVerificationStatus?: string | null;
  recentAttemptsCount?: number;
  recentFailedCount?: number;
}): {
  score: number;
  level: PaymentRiskLevel;
  reasons: string[];
  requiresHold: boolean;
} {
  const {
    paymentType,
    amountCents,
    singleTxLimitCents,
    dailyLimitCents,
    spentTodayCents,
    approvalThresholdCents,
    beneficiaryVerificationStatus,
    recentAttemptsCount = 0,
    recentFailedCount = 0,
  } = params;

  if (paymentType === 'receive') {
    return { score: 0, level: 'low', reasons: [], requiresHold: false };
  }

  let score = 0;
  const reasons: string[] = [];

  if (beneficiaryVerificationStatus === 'flagged') {
    score += 75;
    reasons.push('Beneficiary is currently marked as flagged.');
  } else if (beneficiaryVerificationStatus === 'pending') {
    score += 20;
    reasons.push('Beneficiary verification is still pending.');
  }

  if (singleTxLimitCents > 0 && amountCents >= Math.round(singleTxLimitCents * 0.75)) {
    score += 30;
    reasons.push('Amount uses at least 75% of the single-transaction security limit.');
  } else if (approvalThresholdCents > 0 && amountCents >= approvalThresholdCents) {
    score += 25;
    reasons.push('Amount meets or exceeds the configured approval threshold.');
  }

  if (dailyLimitCents > 0 && spentTodayCents + amountCents >= Math.round(dailyLimitCents * 0.8)) {
    score += 25;
    reasons.push('Cumulative daily outgoing spend reaches at least 80% of daily limit.');
  }

  if (recentAttemptsCount >= 3) {
    score += 25;
    reasons.push(`Rapid submission burst detected (${recentAttemptsCount} recent attempts).`);
  }

  if (recentFailedCount >= 2) {
    score += 25;
    reasons.push(`Repeated recent payment failures detected (${recentFailedCount} in 24h).`);
  }

  const clampedScore = Math.min(100, score);
  const level: PaymentRiskLevel =
    clampedScore >= 75 ? 'critical' : clampedScore >= 50 ? 'high' : clampedScore >= 25 ? 'medium' : 'low';

  return {
    score: clampedScore,
    level,
    reasons,
    requiresHold: level === 'high' || level === 'critical',
  };
}
