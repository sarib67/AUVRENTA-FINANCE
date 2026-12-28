import { createHash, randomBytes } from 'node:crypto';
import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { normalizeAppRole, requireAuth, requirePermission, type AuthenticatedRequest } from '../auth.ts';
import { getClientIp, logSecurityEvent } from '../otpService.ts';
import { createRateLimiter } from '../middleware/security.ts';
import { wsManager } from '../ws.ts';
import { emitAutomationEvent } from '../automationsEngine.ts';
import { formatCentsExact } from '../../src/utils/finance.ts';
import {
  ALLOWED_PAYMENT_CURRENCIES,
  canTransitionPaymentStatus,
  computeNextRecurringDate,
  computePaymentApprovalPayloadHash,
  generatePaymentReference,
  generatePaymentRequestToken,
  getPublicCheckoutLinkState,
  looksLikeRawCardNumber,
  maskPaymentIdentifier,
  validateCheckoutRequestSubmission,
  validateRefundAmountCents,
  verifyWebhookSignature,
} from '../paymentLifecycle.ts';

export interface PaymentRouteHelpers {
  createUserNotification: (
    userId: number,
    title: string,
    message: string,
    type?: string,
    opts?: { severity?: 'info' | 'success' | 'warning' | 'critical'; actionUrl?: string; isPinned?: boolean }
  ) => void;
  parsePositiveIntId: (raw: string | undefined) => number | null;
}

export function recordPaymentStatusHistory(params: {
  paymentId: number;
  userId: number;
  fromStatus: string;
  toStatus: string;
  actorName: string;
  reason?: string;
}): void {
  db.prepare(
    `INSERT INTO payment_status_history (payment_id, user_id, from_status, to_status, actor_name, reason)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    params.paymentId,
    params.userId,
    params.fromStatus,
    params.toStatus,
    params.actorName.slice(0, 120),
    (params.reason || '').slice(0, 300)
  );
}

export function recordPaymentAuditLog(params: {
  userId: number;
  entityType: string;
  entityId: string | number;
  action: string;
  summary: string;
  actorName?: string;
  actorRole?: string;
  ipAddress?: string;
  previousState?: string;
  newState?: string;
  approvalReference?: string;
  providerReference?: string;
  outcome?: 'success' | 'blocked' | 'failed';
  metadata?: Record<string, unknown>;
}): void {
  // Never store raw card numbers, CVVs, passwords, or secrets in audit metadata
  const safeMeta: Record<string, unknown> = {};
  if (params.metadata) {
    for (const [k, v] of Object.entries(params.metadata)) {
      const lower = k.toLowerCase();
      if (
        lower.includes('card') ||
        lower.includes('cvv') ||
        lower.includes('cvc') ||
        lower.includes('pan') ||
        lower.includes('secret') ||
        lower.includes('password') ||
        lower.includes('token') ||
        lower.includes('otp')
      ) {
        continue;
      }
      safeMeta[k] = v;
    }
  }
  db.prepare(
    `INSERT INTO payment_audit_logs (
       user_id, entity_type, entity_id, action, summary,
       actor_name, actor_role, ip_address, previous_state, new_state,
       approval_reference, provider_reference, outcome, metadata_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId,
    params.entityType.slice(0, 60),
    String(params.entityId).slice(0, 60),
    params.action.slice(0, 80),
    params.summary.slice(0, 400),
    (params.actorName || 'System').slice(0, 120),
    (params.actorRole || '').slice(0, 60),
    (params.ipAddress || '').slice(0, 64),
    (params.previousState || '').slice(0, 60),
    (params.newState || '').slice(0, 60),
    (params.approvalReference || '').slice(0, 80),
    (params.providerReference || '').slice(0, 120),
    params.outcome || 'success',
    JSON.stringify(safeMeta)
  );
}

export function recordPaymentSecurityIncident(params: {
  userId?: number | null;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  detail: string;
  relatedEntityType?: string;
  relatedEntityId?: string | number;
  ipAddress?: string;
  evidence?: Record<string, unknown>;
}): string {
  const incidentRef = generatePaymentReference('INC');
  const safeEvidence: Record<string, unknown> = {};
  if (params.evidence) {
    for (const [k, v] of Object.entries(params.evidence)) {
      const lower = k.toLowerCase();
      if (lower.includes('secret') || lower.includes('password') || lower.includes('token') || lower.includes('cvv') || lower.includes('pan')) {
        continue;
      }
      safeEvidence[k] = v;
    }
  }
  db.prepare(
    `INSERT INTO payment_security_incidents (
       user_id, incident_reference, category, severity, status, title, detail,
       related_entity_type, related_entity_id, ip_address, evidence_json
     ) VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId ?? null,
    incidentRef,
    params.category.slice(0, 80),
    params.severity,
    params.title.slice(0, 160),
    params.detail.slice(0, 600),
    (params.relatedEntityType || '').slice(0, 60),
    params.relatedEntityId != null ? String(params.relatedEntityId).slice(0, 80) : '',
    (params.ipAddress || '').slice(0, 64),
    JSON.stringify(safeEvidence)
  );
  return incidentRef;
}

export interface PaymentSecuritySettingsRow {
  user_id: number;
  single_tx_limit_cents: number;
  daily_limit_cents: number;
  approval_threshold_cents: number;
  require_approval_above_threshold: number;
  block_duplicate_window_seconds: number;
  updated_at: string;
}

export function getOrCreatePaymentSecuritySettings(userId: number): PaymentSecuritySettingsRow {
  let row = db
    .prepare('SELECT * FROM payment_security_settings WHERE user_id = ?')
    .get(userId) as PaymentSecuritySettingsRow | undefined;
  if (!row) {
    db.prepare('INSERT OR IGNORE INTO payment_security_settings (user_id) VALUES (?)').run(userId);
    row = db
      .prepare('SELECT * FROM payment_security_settings WHERE user_id = ?')
      .get(userId) as unknown as PaymentSecuritySettingsRow;
  }
  return row;
}

function getProviderReadiness() {
  const razorpayConfigured = Boolean(
    process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim()
  );
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  const cashfreeConfigured = Boolean(
    process.env.CASHFREE_APP_ID?.trim() && process.env.CASHFREE_SECRET_KEY?.trim()
  );
  const webhookSecretConfigured = Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim());
  const mode = process.env.PAYMENT_PROVIDER_MODE === 'live' && (razorpayConfigured || stripeConfigured || cashfreeConfigured)
    ? 'live'
    : 'demo';

  return {
    operating_mode: mode as 'demo' | 'live',
    webhook_secret_configured: webhookSecretConfigured,
    providers: [
      {
        id: 'razorpay',
        name: 'Razorpay',
        region: 'India (INR / UPI / Cards / NEFT)',
        status: razorpayConfigured ? 'configured' : 'not_configured',
        env_keys: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'PAYMENT_WEBHOOK_SECRET'],
      },
      {
        id: 'stripe',
        name: 'Stripe',
        region: 'Global (USD / EUR / GBP / Cards)',
        status: stripeConfigured ? 'configured' : 'not_configured',
        env_keys: ['STRIPE_SECRET_KEY', 'PAYMENT_WEBHOOK_SECRET'],
      },
      {
        id: 'cashfree',
        name: 'Cashfree Payments',
        region: 'India (Payouts / UPI / Links)',
        status: cashfreeConfigured ? 'configured' : 'not_configured',
        env_keys: ['CASHFREE_APP_ID', 'CASHFREE_SECRET_KEY', 'PAYMENT_WEBHOOK_SECRET'],
      },
    ],
  };
}

const securitySettingsSchema = z.object({
  single_tx_limit_cents: z.number().int().min(10000).max(100000000000).optional(),
  daily_limit_cents: z.number().int().min(10000).max(500000000000).optional(),
  approval_threshold_cents: z.number().int().min(100).max(100000000000).optional(),
  require_approval_above_threshold: z.boolean().optional(),
  block_duplicate_window_seconds: z.number().int().min(0).max(3600).optional(),
});

const beneficiaryCreateSchema = z.object({
  display_name: z.string().trim().min(2).max(120),
  beneficiary_type: z.enum(['individual', 'vendor', 'enterprise', 'internal']).default('vendor'),
  bank_or_provider: z.string().trim().min(2).max(100).default('Bank Rail'),
  account_identifier: z.string().trim().min(3).max(100),
  routing_or_ifsc: z.string().trim().max(40).default(''),
  currency: z.enum(ALLOWED_PAYMENT_CURRENCIES).default('USD'),
  is_favourite: z.boolean().default(false),
  transfer_limit_cents: z.number().int().positive().max(100000000000).nullable().optional(),
  notes: z.string().trim().max(300).default(''),
});

const beneficiaryUpdateSchema = z.object({
  display_name: z.string().trim().min(2).max(120).optional(),
  bank_or_provider: z.string().trim().min(2).max(100).optional(),
  routing_or_ifsc: z.string().trim().max(40).optional(),
  is_favourite: z.boolean().optional(),
  verification_status: z.enum(['pending', 'verified', 'flagged']).optional(),
  transfer_limit_cents: z.number().int().positive().max(100000000000).nullable().optional(),
  notes: z.string().trim().max(300).optional(),
});

const paymentMethodCreateSchema = z
  .object({
    method_type: z.enum(['bank_account', 'upi', 'debit_card', 'credit_card', 'wallet']),
    label: z.string().trim().min(2).max(80),
    provider_name: z.string().trim().min(2).max(80),
    last4_or_handle: z.string().trim().min(2).max(80),
    brand_or_rail: z.string().trim().max(40).default(''),
    set_as_default: z.boolean().default(false),
  })
  .strict(); // Strictly rejects unexpected fields like raw card_number, pan, cvv, cvc!

const paymentRequestCreateSchema = z.object({
  target_account_id: z.number().int().positive().nullable().optional(),
  payer_name: z.string().trim().max(120).default(''),
  payer_email: z.string().trim().email().max(160).or(z.literal('')).default(''),
  amount_cents: z.number().int().positive().max(100000000000),
  currency: z.enum(ALLOWED_PAYMENT_CURRENCIES).default('USD'),
  description: z.string().trim().max(300).default(''),
  expires_at: z.string().min(8).max(40),
  due_date: z.string().max(40).optional(),
  notes: z.string().trim().max(300).optional(),
  link_type: z.enum(['fixed', 'custom_amount', 'product']).default('fixed'),
  min_amount_cents: z.number().int().positive().max(100000000000).nullable().optional(),
  max_amount_cents: z.number().int().positive().max(100000000000).nullable().optional(),
  max_uses: z.number().int().min(1).max(10000).nullable().optional(),
  allow_partial: z.boolean().default(false),
  product_name: z.string().trim().max(120).optional(),
  unit_price_cents: z.number().int().positive().max(100000000000).nullable().optional(),
  invoice_id: z.number().int().positive().nullable().optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

const refundCreateSchema = z.object({
  payment_id: z.number().int().positive(),
  kind: z.enum(['refund', 'reversal']).default('refund'),
  amount_cents: z.number().int().positive().max(100000000000),
  reason: z.string().trim().min(4).max(300),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

const approvalDecisionSchema = z.object({
  reason: z.string().trim().max(300).default(''),
});

const cancelReasonSchema = z.object({
  reason: z.string().trim().max(300).default('Cancelled by authorized user'),
});

const incidentUpdateSchema = z.object({
  status: z.enum(['open', 'investigating', 'escalated', 'resolved']).optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  investigation_notes: z.string().trim().max(800).optional(),
});

const checkoutSessionCreateSchema = z.object({
  payer_name: z.string().trim().min(2, 'Enter your full or company name').max(120),
  payer_email: z.string().trim().email('Enter a valid email for receipt delivery').max(160),
  payer_phone: z.string().trim().max(40).default(''),
  amount_cents: z.number().int().positive().max(100000000000).optional(),
  quantity: z.number().int().min(1).max(100).optional(),
  payment_method: z.enum(['demo_card', 'upi', 'card', 'netbanking', 'bank_transfer']).default('demo_card'),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

const demoCheckoutCompleteSchema = z.object({
  session_token: z.string().trim().min(8).max(120),
  outcome: z.enum(['completed', 'pending', 'failed', 'cancelled']).default('completed'),
});

export function registerPaymentRoutes(apiRouter: Router, helpers: PaymentRouteHelpers): void {
  const { createUserNotification, parsePositiveIntId } = helpers;

  // ---------------------------------------------------------------------------
  // 1. PAYMENTS OVERVIEW & ANALYTICS (must precede /payments/:id)
  // ---------------------------------------------------------------------------
  apiRouter.get('/payments/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const range = typeof req.query.range === 'string' ? req.query.range : 'monthly';

    const payments = db
      .prepare(
        `SELECT p.*, fa.name as from_account_name, ta.name as to_account_name
         FROM payments p
         JOIN accounts fa ON fa.id = p.from_account_id
         LEFT JOIN accounts ta ON ta.id = p.to_account_id
         WHERE p.user_id = ?
         ORDER BY p.created_at DESC, p.id DESC`
      )
      .all(userId) as Array<{
      id: number;
      payment_reference: string;
      recipient_name: string;
      payment_type: string;
      payment_method: string;
      amount_cents: number;
      refunded_cents: number;
      currency: string;
      status: string;
      scheduled_date: string;
      created_at: string;
      is_simulated: number;
    }>;

    const refunds = db
      .prepare('SELECT amount_cents, status, created_at FROM payment_refunds WHERE user_id = ?')
      .all(userId) as Array<{ amount_cents: number; status: string; created_at: string }>;

    const pendingApprovals = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM payment_approvals WHERE user_id = ? AND status = 'pending'")
        .get(userId) as { cnt: number }
    ).cnt;

    const nowMs = Date.now();
    const cur30Start = nowMs - 30 * 86400_000;
    const prev30Start = nowMs - 60 * 86400_000;

    let totalSentCents = 0;
    let totalReceivedCents = 0;
    let successfulCount = 0;
    let pendingCount = 0;
    let failedCount = 0;
    let monthlyVolumeCents = 0;
    let prevMonthlyVolumeCents = 0;
    let curSentCents = 0;
    let prevSentCents = 0;

    const statusCounts: Record<string, number> = {
      completed: 0,
      scheduled: 0,
      awaiting_approval: 0,
      pending: 0,
      processing: 0,
      paused: 0,
      failed: 0,
      cancelled: 0,
      partially_refunded: 0,
      refunded: 0,
      reversed: 0,
    };
    const methodVolume: Record<string, number> = {};

    for (const p of payments) {
      statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
      const mKey = p.payment_method || 'Simulated Wire';
      if (p.status === 'completed' || p.status === 'partially_refunded' || p.status === 'refunded') {
        methodVolume[mKey] = (methodVolume[mKey] || 0) + p.amount_cents;
      }

      const ts = Date.parse(p.created_at.includes('T') ? p.created_at : `${p.created_at.replace(' ', 'T')}Z`);
      const isCur30 = Number.isFinite(ts) && ts >= cur30Start;
      const isPrev30 = Number.isFinite(ts) && ts >= prev30Start && ts < cur30Start;

      const isSettled = p.status === 'completed' || p.status === 'partially_refunded';
      if (p.payment_type === 'receive' && isSettled) {
        totalReceivedCents += p.amount_cents;
        successfulCount += 1;
      } else if (isSettled) {
        totalSentCents += p.amount_cents;
        successfulCount += 1;
        if (isCur30) curSentCents += p.amount_cents;
        if (isPrev30) prevSentCents += p.amount_cents;
      } else if (p.status === 'pending' || p.status === 'processing' || p.status === 'awaiting_approval' || p.status === 'scheduled') {
        pendingCount += 1;
      } else if (p.status === 'failed') {
        failedCount += 1;
      }

      if (isCur30 && p.status !== 'cancelled' && p.status !== 'failed') {
        monthlyVolumeCents += p.amount_cents;
      } else if (isPrev30 && p.status !== 'cancelled' && p.status !== 'failed') {
        prevMonthlyVolumeCents += p.amount_cents;
      }
    }

    const totalRefundsCents = refunds
      .filter((r) => r.status === 'completed')
      .reduce((acc, r) => acc + r.amount_cents, 0);

    const avgTransactionCents =
      successfulCount > 0 ? Math.round((totalSentCents + totalReceivedCents) / successfulCount) : 0;

    // Build volume buckets
    const bucketMap = new Map<string, { label: string; sent_cents: number; received_cents: number }>();
    const bucketCount = range === 'daily' ? 7 : range === 'weekly' ? 8 : range === 'yearly' ? 3 : 6;
    const now = new Date();
    for (let i = bucketCount - 1; i >= 0; i--) {
      let key = '';
      let label = '';
      if (range === 'daily') {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
        key = d.toISOString().slice(0, 10);
        label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      } else if (range === 'weekly') {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i * 7));
        key = d.toISOString().slice(0, 10);
        label = `W${bucketCount - i}`;
      } else if (range === 'yearly') {
        const y = now.getUTCFullYear() - i;
        key = String(y);
        label = String(y);
      } else {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        key = d.toISOString().slice(0, 7);
        label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
      }
      bucketMap.set(key, { label, sent_cents: 0, received_cents: 0 });
    }

    for (const p of payments) {
      if (p.status === 'cancelled' || p.status === 'failed') continue;
      const iso = (p.scheduled_date || p.created_at).slice(0, 10);
      let key = iso.slice(0, 7);
      if (range === 'daily') key = iso;
      else if (range === 'yearly') key = iso.slice(0, 4);
      else if (range === 'weekly') {
        const targetMs = Date.parse(`${iso}T00:00:00Z`);
        const diffDays = Math.floor((nowMs - targetMs) / 86400_000);
        const wIdx = Math.floor(diffDays / 7);
        const keys = Array.from(bucketMap.keys());
        key = wIdx >= 0 && wIdx < keys.length ? keys[keys.length - 1 - wIdx] : '';
      }
      const bucket = bucketMap.get(key);
      if (bucket) {
        if (p.payment_type === 'receive') bucket.received_cents += p.amount_cents;
        else bucket.sent_cents += p.amount_cents;
      }
    }

    const upcoming = payments
      .filter((p) => p.status === 'scheduled' || p.status === 'awaiting_approval' || p.status === 'paused')
      .slice(0, 6);

    const recentTimeline = db
      .prepare('SELECT id, entity_type, entity_id, action, summary, created_at FROM payment_audit_logs WHERE user_id = ? ORDER BY id DESC LIMIT 12')
      .all(userId);

    const readiness = getProviderReadiness();

    const pctDelta = (cur: number, prev: number) =>
      prev <= 0 ? (cur > 0 ? 100 : 0) : Math.round(((cur - prev) / prev) * 1000) / 10;

    res.json({
      operating_mode: readiness.operating_mode,
      pending_approvals_count: pendingApprovals,
      kpis: {
        total_sent_cents: totalSentCents,
        sent_delta_pct: pctDelta(curSentCents, prevSentCents),
        total_received_cents: totalReceivedCents,
        successful_count: successfulCount,
        pending_count: pendingCount,
        failed_count: failedCount,
        total_refunds_cents: totalRefundsCents,
        avg_transaction_cents: avgTransactionCents,
        monthly_volume_cents: monthlyVolumeCents,
        monthly_volume_delta_pct: pctDelta(monthlyVolumeCents, prevMonthlyVolumeCents),
      },
      volume_series: Array.from(bucketMap.values()),
      status_distribution: Object.entries(statusCounts)
        .filter(([, count]) => count > 0)
        .map(([status, count]) => ({ status, count })),
      method_distribution: Object.entries(methodVolume)
        .map(([method, volume_cents]) => ({ method, volume_cents }))
        .sort((a, b) => b.volume_cents - a.volume_cents),
      recent_payments: payments.slice(0, 8),
      upcoming_payments: upcoming,
      activity_timeline: recentTimeline,
    });
  });

  apiRouter.get('/payments/analytics', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const statusFilter = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : '';
    const typeFilter = typeof req.query.type === 'string' && req.query.type !== 'all' ? req.query.type : '';
    const methodFilter = typeof req.query.method === 'string' && req.query.method !== 'all' ? req.query.method : '';

    const clauses: string[] = ['user_id = ?'];
    const params: Array<string | number> = [userId];
    if (statusFilter) {
      clauses.push('status = ?');
      params.push(statusFilter);
    }
    if (typeFilter) {
      clauses.push('payment_type = ?');
      params.push(typeFilter);
    }
    if (methodFilter) {
      clauses.push('payment_method = ?');
      params.push(methodFilter);
    }

    const rows = db
      .prepare(`SELECT * FROM payments WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC`)
      .all(...params) as Array<{
      id: number;
      recipient_name: string;
      payment_type: string;
      payment_method: string;
      amount_cents: number;
      refunded_cents: number;
      status: string;
      created_at: string;
      scheduled_date: string;
    }>;

    const totalVolumeCents = rows.reduce((s, r) => s + r.amount_cents, 0);
    const incomingCents = rows.filter((r) => r.payment_type === 'receive').reduce((s, r) => s + r.amount_cents, 0);
    const outgoingCents = totalVolumeCents - incomingCents;
    const completedCount = rows.filter((r) => r.status === 'completed' || r.status === 'partially_refunded').length;
    const failedCount = rows.filter((r) => r.status === 'failed').length;
    const refundedCount = rows.filter((r) => r.status === 'refunded' || r.status === 'partially_refunded' || r.status === 'reversed').length;

    const byRecipient = new Map<string, { name: string; count: number; total_cents: number }>();
    const byMethod = new Map<string, { method: string; count: number; total_cents: number }>();
    const byMonth = new Map<string, { month: string; volume_cents: number; count: number }>();

    for (const r of rows) {
      const rec = byRecipient.get(r.recipient_name) || { name: r.recipient_name, count: 0, total_cents: 0 };
      rec.count += 1;
      rec.total_cents += r.amount_cents;
      byRecipient.set(r.recipient_name, rec);

      const m = r.payment_method || 'Simulated Wire';
      const met = byMethod.get(m) || { method: m, count: 0, total_cents: 0 };
      met.count += 1;
      met.total_cents += r.amount_cents;
      byMethod.set(m, met);

      const mk = (r.scheduled_date || r.created_at).slice(0, 7);
      const mb = byMonth.get(mk) || { month: mk, volume_cents: 0, count: 0 };
      mb.volume_cents += r.amount_cents;
      mb.count += 1;
      byMonth.set(mk, mb);
    }

    res.json({
      operating_mode: getProviderReadiness().operating_mode,
      summary: {
        total_count: rows.length,
        total_volume_cents: totalVolumeCents,
        incoming_cents: incomingCents,
        outgoing_cents: outgoingCents,
        avg_value_cents: rows.length ? Math.round(totalVolumeCents / rows.length) : 0,
        success_rate_pct: rows.length ? Math.round((completedCount / rows.length) * 1000) / 10 : 0,
        failure_rate_pct: rows.length ? Math.round((failedCount / rows.length) * 1000) / 10 : 0,
        refund_rate_pct: rows.length ? Math.round((refundedCount / rows.length) * 1000) / 10 : 0,
      },
      top_beneficiaries: Array.from(byRecipient.values())
        .sort((a, b) => b.total_cents - a.total_cents)
        .slice(0, 8),
      method_breakdown: Array.from(byMethod.values()).sort((a, b) => b.total_cents - a.total_cents),
      monthly_trend: Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month)),
      failed_payments: rows.filter((r) => r.status === 'failed').slice(0, 10),
    });
  });

  // ---------------------------------------------------------------------------
  // 2. PAYMENT SECURITY CENTER, INCIDENTS & AUDIT SETTINGS
  // ---------------------------------------------------------------------------
  apiRouter.get('/payments/security', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const settings = getOrCreatePaymentSecuritySettings(userId);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const actionFilter = typeof req.query.action === 'string' && req.query.action !== 'all' ? req.query.action.trim() : '';
    const outcomeFilter = typeof req.query.outcome === 'string' && req.query.outcome !== 'all' ? req.query.outcome.trim() : '';

    const auditClauses: string[] = ['user_id = ?'];
    const auditParams: Array<string | number> = [userId];
    if (actionFilter) {
      auditClauses.push('action = ?');
      auditParams.push(actionFilter);
    }
    if (outcomeFilter) {
      auditClauses.push('outcome = ?');
      auditParams.push(outcomeFilter);
    }
    if (q) {
      const like = `%${q}%`;
      auditClauses.push(
        '(LOWER(summary) LIKE ? OR LOWER(entity_id) LIKE ? OR LOWER(actor_name) LIKE ? OR LOWER(action) LIKE ? OR LOWER(approval_reference) LIKE ? OR LOWER(provider_reference) LIKE ?)'
      );
      auditParams.push(like, like, like, like, like, like);
    }

    const auditLogs = db
      .prepare(
        `SELECT id, entity_type, entity_id, action, summary, actor_name, actor_role, ip_address,
                previous_state, new_state, approval_reference, provider_reference, outcome,
                metadata_json, created_at
         FROM payment_audit_logs
         WHERE ${auditClauses.join(' AND ')}
         ORDER BY id DESC LIMIT 80`
      )
      .all(...auditParams);
    const authEvents = db
      .prepare('SELECT id, event_type, detail, ip_address, created_at FROM security_events WHERE user_id = ? ORDER BY id DESC LIMIT 15')
      .all(userId);
    const incidents = db
      .prepare('SELECT * FROM payment_security_incidents WHERE user_id = ? OR user_id IS NULL ORDER BY CASE WHEN status = \'open\' THEN 0 WHEN status = \'escalated\' THEN 1 ELSE 2 END, id DESC LIMIT 40')
      .all(userId);
    const pendingApprovalsCount = (
      db.prepare("SELECT COUNT(*) as cnt FROM payment_approvals WHERE user_id = ? AND status = 'pending'").get(userId) as { cnt: number }
    ).cnt;
    const methodCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM payment_methods WHERE user_id = ?').get(userId) as { cnt: number }
    ).cnt;

    res.json({
      settings: {
        ...settings,
        require_approval_above_threshold: settings.require_approval_above_threshold === 1,
      },
      provider_readiness: getProviderReadiness(),
      pending_approvals_count: pendingApprovalsCount,
      active_payment_methods_count: methodCount,
      audit_logs: auditLogs,
      recent_auth_events: authEvents,
      incidents,
    });
  });

  apiRouter.put('/payments/security/settings', requireAuth, requirePermission('payments:security'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = securitySettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid security settings.' });
      return;
    }

    const userId = req.user!.id;
    const current = getOrCreatePaymentSecuritySettings(userId);
    const nextSingle = parsed.data.single_tx_limit_cents ?? current.single_tx_limit_cents;
    const nextDaily = parsed.data.daily_limit_cents ?? current.daily_limit_cents;
    if (nextSingle > nextDaily) {
      res.status(422).json({ detail: 'Single-transaction limit cannot exceed daily payment limit.' });
      return;
    }

    const nextThreshold = parsed.data.approval_threshold_cents ?? current.approval_threshold_cents;
    const nextRequireApproval =
      parsed.data.require_approval_above_threshold !== undefined
        ? parsed.data.require_approval_above_threshold
          ? 1
          : 0
        : current.require_approval_above_threshold;
    const nextDupWindow = parsed.data.block_duplicate_window_seconds ?? current.block_duplicate_window_seconds;

    db.prepare(
      `UPDATE payment_security_settings
       SET single_tx_limit_cents = ?, daily_limit_cents = ?, approval_threshold_cents = ?,
           require_approval_above_threshold = ?, block_duplicate_window_seconds = ?, updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(nextSingle, nextDaily, nextThreshold, nextRequireApproval, nextDupWindow, userId);

    recordPaymentAuditLog({
      userId,
      entityType: 'security_settings',
      entityId: userId,
      action: 'security_settings.updated',
      summary: 'Updated payment limits and approval policy thresholds',
      actorName: req.user!.full_name || req.user!.email,
      actorRole: normalizeAppRole(req.user!.role),
      ipAddress: getClientIp(req),
      outcome: 'success',
      metadata: {
        single_tx_limit_cents: nextSingle,
        daily_limit_cents: nextDaily,
        approval_threshold_cents: nextThreshold,
        require_approval_above_threshold: nextRequireApproval === 1,
        block_duplicate_window_seconds: nextDupWindow,
      },
    });

    const updated = getOrCreatePaymentSecuritySettings(userId);
    res.json({
      settings: {
        ...updated,
        require_approval_above_threshold: updated.require_approval_above_threshold === 1,
      },
    });
  });

  apiRouter.post('/payments/security/incidents/:id/update', requireAuth, requirePermission('payments:security'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid incident identifier.' });
      return;
    }
    const existing = db
      .prepare('SELECT * FROM payment_security_incidents WHERE id = ? AND (user_id = ? OR user_id IS NULL)')
      .get(id, req.user!.id) as {
      id: number;
      incident_reference: string;
      status: string;
      severity: string;
      investigation_notes: string;
    } | undefined;
    if (!existing) {
      res.status(404).json({ detail: 'Security incident not found.' });
      return;
    }

    const parsed = incidentUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid incident update.' });
      return;
    }

    const nextStatus = parsed.data.status ?? existing.status;
    const nextSeverity = parsed.data.severity ?? existing.severity;
    const nextNotes = parsed.data.investigation_notes ?? existing.investigation_notes;
    const resolvedBy = nextStatus === 'resolved' ? req.user!.full_name || req.user!.email : '';
    const resolvedAt = nextStatus === 'resolved' ? new Date().toISOString() : null;

    db.prepare(
      `UPDATE payment_security_incidents
       SET status = ?, severity = ?, investigation_notes = ?,
           resolved_by = CASE WHEN ? != '' THEN ? ELSE resolved_by END,
           resolved_at = COALESCE(?, resolved_at),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextStatus, nextSeverity, nextNotes, resolvedBy, resolvedBy, resolvedAt, id);

    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'security_incident',
      entityId: existing.incident_reference,
      action: `incident.${nextStatus}`,
      summary: `Updated incident ${existing.incident_reference} to ${nextStatus} (${nextSeverity})`,
      actorName: req.user!.full_name || req.user!.email,
      actorRole: normalizeAppRole(req.user!.role),
      ipAddress: getClientIp(req),
      previousState: existing.status,
      newState: nextStatus,
      outcome: 'success',
    });

    const updated = db.prepare('SELECT * FROM payment_security_incidents WHERE id = ?').get(id);
    res.json({ incident: updated });
  });

  // ---------------------------------------------------------------------------
  // 3. PAYMENT DETAIL, CANCEL, PAUSE, RESUME
  // ---------------------------------------------------------------------------
  apiRouter.get('/payments/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid payment identifier.' });
      return;
    }
    const payment = db
      .prepare(
        `SELECT p.*, fa.name as from_account_name, ta.name as to_account_name
         FROM payments p
         JOIN accounts fa ON fa.id = p.from_account_id
         LEFT JOIN accounts ta ON ta.id = p.to_account_id
         WHERE p.id = ? AND p.user_id = ?`
      )
      .get(id, req.user!.id);

    if (!payment) {
      res.status(404).json({ detail: 'Payment not found.' });
      return;
    }

    const history = db
      .prepare('SELECT id, from_status, to_status, actor_name, reason, created_at FROM payment_status_history WHERE payment_id = ? AND user_id = ? ORDER BY id ASC')
      .all(id, req.user!.id);

    const refunds = db
      .prepare('SELECT * FROM payment_refunds WHERE payment_id = ? AND user_id = ? ORDER BY id DESC')
      .all(id, req.user!.id);

    const approval = db
      .prepare('SELECT * FROM payment_approvals WHERE payment_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1')
      .get(id, req.user!.id) ?? null;

    res.json({ payment, status_history: history, refunds, approval });
  });

  apiRouter.post('/payments/:id/cancel', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid payment identifier.' });
      return;
    }
    const parsed = cancelReasonSchema.safeParse(req.body ?? {});
    const reason = parsed.success ? parsed.data.reason : 'Cancelled by authorized user';

    const payment = db
      .prepare('SELECT * FROM payments WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as { id: number; status: string; recipient_name: string; payment_reference: string } | undefined;

    if (!payment) {
      res.status(404).json({ detail: 'Payment not found.' });
      return;
    }
    if (!canTransitionPaymentStatus(payment.status, 'cancelled')) {
      res.status(400).json({ detail: `Cannot cancel payment in status "${payment.status}". Use Refunds & Reversals for settled payments.` });
      return;
    }

    db.exec('BEGIN');
    try {
      db.prepare("UPDATE payments SET status = 'cancelled', updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(id, req.user!.id);
      db.prepare("UPDATE payment_approvals SET status = 'rejected', reviewer_name = ?, decision_reason = ?, reviewed_at = datetime('now') WHERE payment_id = ? AND user_id = ? AND status = 'pending'").run(
        req.user!.full_name,
        reason,
        id,
        req.user!.id
      );
      recordPaymentStatusHistory({
        paymentId: id,
        userId: req.user!.id,
        fromStatus: payment.status,
        toStatus: 'cancelled',
        actorName: req.user!.full_name,
        reason,
      });
      recordPaymentAuditLog({
        userId: req.user!.id,
        entityType: 'payment',
        entityId: payment.payment_reference || id,
        action: 'payment.cancelled',
        summary: `Cancelled payment to ${payment.recipient_name}: ${reason}`,
        actorName: req.user!.full_name || req.user!.email,
        actorRole: normalizeAppRole(req.user!.role),
        ipAddress: getClientIp(req),
        previousState: payment.status,
        newState: 'cancelled',
        outcome: 'success',
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
    wsManager.broadcastToUser(req.user!.id, 'payment.status_changed', updated);
    res.json({ payment: updated });
  });

  apiRouter.post('/payments/:id/pause', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid payment identifier.' });
      return;
    }
    const payment = db
      .prepare('SELECT id, status, payment_reference, recipient_name, payment_type FROM payments WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as { id: number; status: string; payment_reference: string; recipient_name: string; payment_type: string } | undefined;
    if (!payment) {
      res.status(404).json({ detail: 'Payment not found.' });
      return;
    }
    if (!canTransitionPaymentStatus(payment.status, 'paused')) {
      res.status(400).json({ detail: `Only scheduled payments can be paused (current status: "${payment.status}").` });
      return;
    }

    db.prepare("UPDATE payments SET status = 'paused', updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(id, req.user!.id);
    recordPaymentStatusHistory({
      paymentId: id,
      userId: req.user!.id,
      fromStatus: payment.status,
      toStatus: 'paused',
      actorName: req.user!.full_name,
      reason: 'Schedule paused by user',
    });
    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'payment',
      entityId: payment.payment_reference || id,
      action: 'payment.paused',
      summary: `Paused ${payment.payment_type} payment to ${payment.recipient_name}`,
      actorName: req.user!.full_name || req.user!.email,
      actorRole: normalizeAppRole(req.user!.role),
      ipAddress: getClientIp(req),
      previousState: payment.status,
      newState: 'paused',
      outcome: 'success',
    });
    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
    wsManager.broadcastToUser(req.user!.id, 'payment.status_changed', updated);
    res.json({ payment: updated });
  });

  apiRouter.post('/payments/:id/resume', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid payment identifier.' });
      return;
    }
    const payment = db
      .prepare('SELECT id, status, payment_reference, recipient_name, frequency, scheduled_date FROM payments WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as { id: number; status: string; payment_reference: string; recipient_name: string; frequency: string; scheduled_date: string } | undefined;
    if (!payment) {
      res.status(404).json({ detail: 'Payment not found.' });
      return;
    }
    if (!canTransitionPaymentStatus(payment.status, 'scheduled')) {
      res.status(400).json({ detail: `Only paused payments can be resumed (current status: "${payment.status}").` });
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const nextDate = payment.scheduled_date < todayIso ? computeNextRecurringDate(todayIso, payment.frequency) : payment.scheduled_date;

    db.prepare("UPDATE payments SET status = 'scheduled', scheduled_date = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
      nextDate,
      id,
      req.user!.id
    );
    recordPaymentStatusHistory({
      paymentId: id,
      userId: req.user!.id,
      fromStatus: payment.status,
      toStatus: 'scheduled',
      actorName: req.user!.full_name,
      reason: `Schedule resumed (next date: ${nextDate})`,
    });
    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'payment',
      entityId: payment.payment_reference || id,
      action: 'payment.resumed',
      summary: `Resumed scheduled payment to ${payment.recipient_name}`,
      actorName: req.user!.full_name || req.user!.email,
      actorRole: normalizeAppRole(req.user!.role),
      ipAddress: getClientIp(req),
      previousState: payment.status,
      newState: 'scheduled',
      outcome: 'success',
    });
    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
    wsManager.broadcastToUser(req.user!.id, 'payment.status_changed', updated);
    res.json({ payment: updated });
  });

  // ---------------------------------------------------------------------------
  // 4. BENEFICIARIES
  // ---------------------------------------------------------------------------
  apiRouter.get('/beneficiaries', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const rows = db
      .prepare(
        `SELECT b.*,
          (SELECT COUNT(*) FROM payments p WHERE p.user_id = b.user_id AND (p.beneficiary_id = b.id OR LOWER(p.recipient_name) = LOWER(b.display_name))) as payment_count
         FROM beneficiaries b
         WHERE b.user_id = ?
         ORDER BY b.is_favourite DESC, b.display_name ASC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const filtered = q
      ? rows.filter((b) =>
          String(b.display_name || '').toLowerCase().includes(q) ||
          String(b.bank_or_provider || '').toLowerCase().includes(q) ||
          String(b.masked_identifier || '').toLowerCase().includes(q)
        )
      : rows;
    res.json({ beneficiaries: filtered });
  });

  apiRouter.post('/beneficiaries', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = beneficiaryCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid beneficiary details.' });
      return;
    }
    if (looksLikeRawCardNumber(parsed.data.account_identifier)) {
      res.status(422).json({ detail: 'Raw card numbers cannot be stored as beneficiary identifiers.' });
      return;
    }

    const masked = maskPaymentIdentifier(parsed.data.account_identifier);
    const result = db
      .prepare(
        `INSERT INTO beneficiaries (user_id, display_name, beneficiary_type, bank_or_provider, masked_identifier, routing_or_ifsc, currency, verification_status, is_favourite, transfer_limit_cents, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
      )
      .run(
        req.user!.id,
        parsed.data.display_name,
        parsed.data.beneficiary_type,
        parsed.data.bank_or_provider,
        masked,
        parsed.data.routing_or_ifsc,
        parsed.data.currency,
        parsed.data.is_favourite ? 1 : 0,
        parsed.data.transfer_limit_cents ?? null,
        parsed.data.notes
      );

    const newId = Number(result.lastInsertRowid);
    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'beneficiary',
      entityId: newId,
      action: 'created',
      summary: `Added beneficiary ${parsed.data.display_name} (${masked})`,
    });
    const row = db.prepare('SELECT * FROM beneficiaries WHERE id = ?').get(newId);
    res.status(201).json({ beneficiary: row });
  });

  apiRouter.patch('/beneficiaries/:id', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid beneficiary ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT * FROM beneficiaries WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ detail: 'Beneficiary not found.' });
      return;
    }

    const parsed = beneficiaryUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid beneficiary update.' });
      return;
    }

    db.prepare(
      `UPDATE beneficiaries
       SET display_name = ?, bank_or_provider = ?, routing_or_ifsc = ?, is_favourite = ?,
           verification_status = ?, transfer_limit_cents = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(
      parsed.data.display_name ?? String(existing.display_name),
      parsed.data.bank_or_provider ?? String(existing.bank_or_provider),
      parsed.data.routing_or_ifsc ?? String(existing.routing_or_ifsc),
      parsed.data.is_favourite !== undefined ? (parsed.data.is_favourite ? 1 : 0) : Number(existing.is_favourite),
      parsed.data.verification_status ?? String(existing.verification_status),
      parsed.data.transfer_limit_cents !== undefined ? parsed.data.transfer_limit_cents : (existing.transfer_limit_cents as number | null),
      parsed.data.notes ?? String(existing.notes),
      id,
      req.user!.id
    );

    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'beneficiary',
      entityId: id,
      action: 'updated',
      summary: `Updated beneficiary ${parsed.data.display_name ?? String(existing.display_name)}`,
    });
    const updated = db.prepare('SELECT * FROM beneficiaries WHERE id = ?').get(id);
    res.json({ beneficiary: updated });
  });

  apiRouter.delete('/beneficiaries/:id', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid beneficiary ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT id, display_name FROM beneficiaries WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as { id: number; display_name: string } | undefined;
    if (!existing) {
      res.status(404).json({ detail: 'Beneficiary not found.' });
      return;
    }
    db.prepare('DELETE FROM beneficiaries WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'beneficiary',
      entityId: id,
      action: 'deleted',
      summary: `Removed beneficiary ${existing.display_name}`,
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 5. PAYMENT METHODS (Masked / Token-Reference Only — Zero PAN/CVV Storage)
  // ---------------------------------------------------------------------------
  apiRouter.get('/payment-methods', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, method_type, label, provider_name, masked_account, brand_or_rail,
                verification_status, is_default, is_simulated, last_used_at, created_at, updated_at
         FROM payment_methods
         WHERE user_id = ?
         ORDER BY is_default DESC, id DESC`
      )
      .all(req.user!.id);
    res.json({
      payment_methods: rows,
      provider_readiness: getProviderReadiness(),
    });
  });

  apiRouter.post('/payment-methods', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = paymentMethodCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        detail: parsed.error.issues[0]?.message || 'Invalid payment method payload. Raw card numbers and CVVs are never accepted.',
      });
      return;
    }
    if (looksLikeRawCardNumber(parsed.data.last4_or_handle)) {
      res.status(422).json({
        detail: 'Enter only the last 4 digits or masked handle — never submit a full card number.',
      });
      return;
    }

    const masked = maskPaymentIdentifier(parsed.data.last4_or_handle);
    const tokenRef = `tok_demo_${generatePaymentRequestToken().slice(4, 18)}`;

    let newId = 0;
    db.exec('BEGIN');
    try {
      const existingCount = (
        db.prepare('SELECT COUNT(*) as cnt FROM payment_methods WHERE user_id = ?').get(req.user!.id) as { cnt: number }
      ).cnt;
      const shouldBeDefault = parsed.data.set_as_default || existingCount === 0;
      if (shouldBeDefault) {
        db.prepare('UPDATE payment_methods SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
      }
      const inserted = db
        .prepare(
          `INSERT INTO payment_methods (user_id, method_type, label, provider_name, masked_account, brand_or_rail, token_reference, verification_status, is_default, is_simulated)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'demo_only', ?, 1)`
        )
        .run(
          req.user!.id,
          parsed.data.method_type,
          parsed.data.label,
          parsed.data.provider_name,
          masked,
          parsed.data.brand_or_rail,
          tokenRef,
          shouldBeDefault ? 1 : 0
        );
      newId = Number(inserted.lastInsertRowid);
      recordPaymentAuditLog({
        userId: req.user!.id,
        entityType: 'payment_method',
        entityId: newId,
        action: 'added',
        summary: `Added demo payment method ${parsed.data.label} (${masked})`,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const row = db
      .prepare(
        `SELECT id, method_type, label, provider_name, masked_account, brand_or_rail,
                verification_status, is_default, is_simulated, last_used_at, created_at, updated_at
         FROM payment_methods WHERE id = ?`
      )
      .get(newId);
    res.status(201).json({ payment_method: row });
  });

  apiRouter.post('/payment-methods/:id/set-default', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid payment method ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT id, label FROM payment_methods WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as { id: number; label: string } | undefined;
    if (!existing) {
      res.status(404).json({ detail: 'Payment method not found.' });
      return;
    }
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE payment_methods SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
      db.prepare("UPDATE payment_methods SET is_default = 1, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(id, req.user!.id);
      recordPaymentAuditLog({
        userId: req.user!.id,
        entityType: 'payment_method',
        entityId: id,
        action: 'set_default',
        summary: `Set ${existing.label} as default payment method`,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    res.json({ ok: true });
  });

  apiRouter.delete('/payment-methods/:id', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid payment method ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT id, label FROM payment_methods WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as { id: number; label: string } | undefined;
    if (!existing) {
      res.status(404).json({ detail: 'Payment method not found.' });
      return;
    }
    db.prepare('DELETE FROM payment_methods WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'payment_method',
      entityId: id,
      action: 'deleted',
      summary: `Removed payment method ${existing.label}`,
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 6. RECEIVE MONEY — PAYMENT REQUESTS, LINKS, COLLECTIONS & PUBLIC CHECKOUT
  // ---------------------------------------------------------------------------
  const expiredLinkProbeCounts = new Map<string, { count: number; firstAt: number }>();

  function settleCheckoutSession(params: {
    sessionId: number;
    provider: string;
    providerPaymentId: string;
    paidAmountCents: number;
    paidCurrency: string;
    ipAddress?: string;
  }):
    | {
        ok: true;
        alreadySettled: boolean;
        receipt_number: string;
        payment_reference: string;
        payment_id: number;
        user_id: number;
        account_id: number;
      }
    | { ok: false; statusCode: number; code: string; reason: string } {
    const session = db
      .prepare('SELECT * FROM payment_checkout_sessions WHERE id = ?')
      .get(params.sessionId) as
      | {
          id: number;
          user_id: number;
          payment_request_id: number;
          session_token: string;
          provider: string;
          provider_order_id: string;
          payer_name: string;
          payer_email: string;
          amount_cents: number;
          currency: string;
          quantity: number;
          status: string;
          payment_method: string;
          receipt_number: string;
          payment_id: number | null;
        }
      | undefined;

    if (!session) {
      return { ok: false, statusCode: 404, code: 'SESSION_NOT_FOUND', reason: 'Checkout session not found.' };
    }
    if (session.status === 'completed' && session.payment_id) {
      const existingPay = db.prepare('SELECT payment_reference, from_account_id FROM payments WHERE id = ?').get(session.payment_id) as
        | { payment_reference: string; from_account_id: number }
        | undefined;
      return {
        ok: true,
        alreadySettled: true,
        receipt_number: session.receipt_number,
        payment_reference: existingPay?.payment_reference || '',
        payment_id: session.payment_id,
        user_id: session.user_id,
        account_id: existingPay?.from_account_id || 0,
      };
    }

    if (
      params.paidAmountCents !== session.amount_cents ||
      params.paidCurrency.trim().toUpperCase() !== session.currency.trim().toUpperCase()
    ) {
      db.prepare("UPDATE payment_checkout_sessions SET status = 'failed', updated_at = datetime('now') WHERE id = ?").run(session.id);
      const incRef = recordPaymentSecurityIncident({
        userId: session.user_id,
        category: 'webhook_amount_currency_mismatch',
        severity: 'critical',
        title: 'Provider settlement mismatch blocked',
        detail: `Expected ${session.amount_cents} ${session.currency}, received ${params.paidAmountCents} ${params.paidCurrency} for session ${session.provider_order_id || session.session_token}.`,
        relatedEntityType: 'checkout_session',
        relatedEntityId: session.provider_order_id || session.id,
        ipAddress: params.ipAddress,
        evidence: {
          expected_amount_cents: session.amount_cents,
          received_amount_cents: params.paidAmountCents,
          expected_currency: session.currency,
          received_currency: params.paidCurrency,
          provider: params.provider,
        },
      });
      recordPaymentAuditLog({
        userId: session.user_id,
        entityType: 'checkout_session',
        entityId: session.provider_order_id || session.id,
        action: 'checkout.settlement_blocked',
        summary: `Blocked settlement due to amount/currency mismatch (${incRef})`,
        actorName: params.provider,
        actorRole: 'provider',
        ipAddress: params.ipAddress,
        previousState: session.status,
        newState: 'failed',
        providerReference: params.providerPaymentId,
        outcome: 'blocked',
      });
      return {
        ok: false,
        statusCode: 422,
        code: 'AMOUNT_OR_CURRENCY_MISMATCH',
        reason: 'Provider settlement amount or currency did not match the authoritative checkout session.',
      };
    }

    const reqRow = db
      .prepare('SELECT * FROM payment_requests WHERE id = ? AND user_id = ?')
      .get(session.payment_request_id, session.user_id) as
      | {
          id: number;
          user_id: number;
          target_account_id: number | null;
          reference_code: string;
          link_type: string;
          amount_cents: number;
          received_cents: number;
          currency: string;
          description: string;
          product_name: string;
          allow_partial: number;
          max_uses: number | null;
          uses_count: number;
          invoice_id: number | null;
          status: string;
          expires_at: string;
        }
      | undefined;

    if (!reqRow) {
      return { ok: false, statusCode: 404, code: 'LINK_NOT_FOUND', reason: 'Associated payment request not found.' };
    }

    const linkState = getPublicCheckoutLinkState({
      status: reqRow.status,
      linkType: reqRow.link_type,
      expiresAt: reqRow.expires_at,
      usesCount: reqRow.uses_count,
      maxUses: reqRow.max_uses,
      allowPartial: reqRow.allow_partial === 1,
      amountCents: reqRow.amount_cents,
      receivedCents: reqRow.received_cents,
    });
    if (linkState !== 'active') {
      return {
        ok: false,
        statusCode: 409,
        code: 'LINK_NOT_ACTIVE',
        reason: `Payment link is ${linkState.replace(/_/g, ' ')} and cannot settle additional payments.`,
      };
    }

    const targetAcct = reqRow.target_account_id
      ? (db.prepare('SELECT id, name, status FROM accounts WHERE id = ? AND user_id = ?').get(reqRow.target_account_id, session.user_id) as
          | { id: number; name: string; status: string }
          | undefined)
      : (db.prepare("SELECT id, name, status FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id ASC LIMIT 1").get(session.user_id) as
          | { id: number; name: string; status: string }
          | undefined);
    if (!targetAcct || targetAcct.status !== 'active') {
      return { ok: false, statusCode: 400, code: 'ACCOUNT_UNAVAILABLE', reason: 'Receiving account is unavailable.' };
    }

    const payRef = generatePaymentReference('RCV');
    const receiptNo = generatePaymentReference('RCPT');
    const isSimulated = params.provider === 'demo_sandbox' ? 1 : 0;
    const nextReceived = reqRow.received_cents + session.amount_cents;
    const nextUses = reqRow.uses_count + 1;
    let nextRequestStatus = reqRow.status;
    if (reqRow.max_uses != null && reqRow.max_uses > 0 && nextUses >= reqRow.max_uses) {
      nextRequestStatus = 'paid';
    } else if (reqRow.link_type === 'fixed' && nextReceived >= reqRow.amount_cents) {
      nextRequestStatus = 'paid';
    } else if (reqRow.link_type === 'fixed' && reqRow.allow_partial === 1 && nextReceived > 0 && nextReceived < reqRow.amount_cents) {
      nextRequestStatus = 'partially_paid';
    }

    let paymentId = 0;
    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE payment_requests
         SET received_cents = ?, uses_count = ?, status = ?, updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`
      ).run(nextReceived, nextUses, nextRequestStatus, reqRow.id, session.user_id);

      db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        session.amount_cents,
        targetAcct.id,
        session.user_id
      );

      const payInsert = db
        .prepare(
          `INSERT INTO payments (
             user_id, from_account_id, recipient_name, recipient_reference, payment_type,
             amount_cents, currency, purpose, payment_method, frequency, scheduled_date,
             status, notes, is_simulated, payment_reference, provider, provider_reference, completed_executions
           ) VALUES (?, ?, ?, ?, 'receive', ?, ?, ?, ?, 'once', ?, 'completed', ?, ?, ?, ?, ?, 1)`
        )
        .run(
          session.user_id,
          targetAcct.id,
          session.payer_name || 'Customer',
          reqRow.reference_code,
          session.amount_cents,
          session.currency,
          reqRow.product_name ? `Checkout: ${reqRow.product_name}` : 'Checkout Link Collection',
          session.payment_method || 'Checkout Link',
          new Date().toISOString().slice(0, 10),
          reqRow.description || `Settled via ${reqRow.reference_code}`,
          isSimulated,
          payRef,
          params.provider,
          params.providerPaymentId
        );
      paymentId = Number(payInsert.lastInsertRowid);

      const txInsert = db
        .prepare(
          `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
           VALUES (?, ?, ?, ?, 'Incoming Collection', ?, 'deposit', ?, 'completed', ?, ?)`
        )
        .run(
          session.user_id,
          targetAcct.id,
          payRef,
          `${isSimulated ? 'Sandbox Collection' : 'Verified Collection'}: ${session.payer_name || reqRow.reference_code}`,
          session.amount_cents,
          session.payment_method || 'Checkout Link',
          `${isSimulated ? 'DEMO SANDBOX' : params.provider.toUpperCase()} — ${receiptNo} (${reqRow.reference_code})`,
          new Date().toISOString()
        );
      const txId = Number(txInsert.lastInsertRowid);

      if (reqRow.invoice_id) {
        const inv = db
          .prepare('SELECT id, total_cents, status FROM client_invoices WHERE id = ? AND user_id = ?')
          .get(reqRow.invoice_id, session.user_id) as { id: number; total_cents: number; status: string } | undefined;
        if (inv && inv.status !== 'paid' && inv.status !== 'void' && (nextReceived >= inv.total_cents || session.amount_cents >= inv.total_cents)) {
          db.prepare("UPDATE client_invoices SET status = 'paid', paid_at = datetime('now'), paid_tx_id = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
            txId,
            inv.id,
            session.user_id
          );
        }
      }

      db.prepare(
        `UPDATE payment_checkout_sessions
         SET status = 'completed', provider = ?, provider_payment_id = ?, receipt_number = ?,
             payment_id = ?, completed_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ?`
      ).run(params.provider, params.providerPaymentId, receiptNo, paymentId, session.id);

      recordPaymentStatusHistory({
        paymentId,
        userId: session.user_id,
        fromStatus: 'initiated',
        toStatus: 'completed',
        actorName: session.payer_name || 'Customer',
        reason: `Settled via ${params.provider} (${receiptNo})`,
      });

      recordPaymentAuditLog({
        userId: session.user_id,
        entityType: 'checkout_session',
        entityId: receiptNo,
        action: 'checkout.completed',
        summary: `Collected ${formatCentsExact(session.amount_cents, session.currency)} for ${reqRow.reference_code}`,
        actorName: session.payer_name || 'Customer',
        actorRole: 'payer',
        ipAddress: params.ipAddress,
        previousState: session.status,
        newState: 'completed',
        providerReference: params.providerPaymentId,
        outcome: 'success',
        metadata: {
          payment_request_ref: reqRow.reference_code,
          payment_reference: payRef,
          amount_cents: session.amount_cents,
          currency: session.currency,
          is_simulated: Boolean(isSimulated),
        },
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updatedAcct = db.prepare('SELECT * FROM accounts WHERE id = ?').get(targetAcct.id);
    wsManager.broadcastToUser(session.user_id, 'account.balance_updated', updatedAcct);
    wsManager.broadcastToUser(session.user_id, 'payment.created', { reference: payRef });
    try {
      emitAutomationEvent({
        userId: session.user_id,
        eventName: 'payment.created',
        payload: { payment_id: paymentId, status: 'completed', amount_cents: session.amount_cents, source: 'checkout' },
        idempotencyKey: `chk-settled:${session.user_id}:${session.id}`,
      });
    } catch {
      // Non-fatal automation event hook
    }
    createUserNotification(
      session.user_id,
      isSimulated ? 'Demo Checkout Payment Collected' : 'Payment Collected',
      `${reqRow.reference_code} · ${formatCentsExact(session.amount_cents, session.currency)} (${receiptNo})`,
      'payment',
      { severity: 'success', actionUrl: '/payments?tab=receive' }
    );

    return {
      ok: true,
      alreadySettled: false,
      receipt_number: receiptNo,
      payment_reference: payRef,
      payment_id: paymentId,
      user_id: session.user_id,
      account_id: targetAcct.id,
    };
  }

  apiRouter.get('/payment-requests', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    db.prepare("UPDATE payment_requests SET status = 'expired', updated_at = datetime('now') WHERE user_id = ? AND status = 'active' AND expires_at < ?").run(
      req.user!.id,
      todayIso
    );
    const rows = db
      .prepare(
        `SELECT r.*, a.name as target_account_name, inv.invoice_number
         FROM payment_requests r
         LEFT JOIN accounts a ON a.id = r.target_account_id
         LEFT JOIN client_invoices inv ON inv.id = r.invoice_id
         WHERE r.user_id = ?
         ORDER BY r.created_at DESC, r.id DESC`
      )
      .all(req.user!.id);
    res.json({ payment_requests: rows });
  });

  apiRouter.get('/payment-requests/collections', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT s.*, r.reference_code, r.description, r.link_type, r.product_name, p.payment_reference
         FROM payment_checkout_sessions s
         JOIN payment_requests r ON r.id = s.payment_request_id
         LEFT JOIN payments p ON p.id = s.payment_id
         WHERE s.user_id = ?
         ORDER BY s.created_at DESC, s.id DESC
         LIMIT 100`
      )
      .all(req.user!.id);
    res.json({ collections: rows });
  });

  apiRouter.post('/payment-requests', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = paymentRequestCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid payment request details.' });
      return;
    }

    const headerIdemp = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : '';
    const idempotencyKey = (headerIdemp || parsed.data.idempotency_key || '').slice(0, 120) || null;
    if (idempotencyKey) {
      const existingByKey = db
        .prepare('SELECT * FROM payment_requests WHERE user_id = ? AND idempotency_key = ?')
        .get(req.user!.id, idempotencyKey);
      if (existingByKey) {
        res.status(200).json({ payment_request: existingByKey, idempotent_replay: true });
        return;
      }
    }

    if (parsed.data.target_account_id) {
      const acct = db
        .prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?')
        .get(parsed.data.target_account_id, req.user!.id);
      if (!acct) {
        res.status(404).json({ detail: 'Target account not found.' });
        return;
      }
    }

    if (parsed.data.invoice_id) {
      const inv = db
        .prepare('SELECT id FROM client_invoices WHERE id = ? AND user_id = ?')
        .get(parsed.data.invoice_id, req.user!.id);
      if (!inv) {
        res.status(404).json({ detail: 'Linked invoice not found.' });
        return;
      }
    }

    if (
      parsed.data.min_amount_cents != null &&
      parsed.data.max_amount_cents != null &&
      parsed.data.min_amount_cents > parsed.data.max_amount_cents
    ) {
      res.status(422).json({ detail: 'Minimum amount cannot exceed maximum amount.' });
      return;
    }
    if (parsed.data.link_type === 'product' && !(parsed.data.product_name || '').trim()) {
      res.status(422).json({ detail: 'Product or service name is required for product payment links.' });
      return;
    }

    const token = generatePaymentRequestToken();
    const refCode = generatePaymentReference('LNK');
    const unitPriceCents =
      parsed.data.link_type === 'product'
        ? parsed.data.unit_price_cents || parsed.data.amount_cents
        : parsed.data.unit_price_cents ?? null;
    const effectiveAmountCents = parsed.data.link_type === 'product' ? unitPriceCents || parsed.data.amount_cents : parsed.data.amount_cents;

    const inserted = db
      .prepare(
        `INSERT INTO payment_requests (
           user_id, target_account_id, request_token, reference_code, payer_name, payer_email,
           amount_cents, currency, description, expires_at, due_date, notes,
           link_type, min_amount_cents, max_amount_cents, max_uses, allow_partial,
           product_name, unit_price_cents, invoice_id, idempotency_key, status, is_simulated
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1)`
      )
      .run(
        req.user!.id,
        parsed.data.target_account_id ?? null,
        token,
        refCode,
        parsed.data.payer_name,
        parsed.data.payer_email,
        effectiveAmountCents,
        parsed.data.currency,
        parsed.data.description,
        parsed.data.expires_at.slice(0, 10),
        (parsed.data.due_date || '').slice(0, 10),
        parsed.data.notes || '',
        parsed.data.link_type,
        parsed.data.min_amount_cents ?? null,
        parsed.data.max_amount_cents ?? null,
        parsed.data.max_uses ?? null,
        parsed.data.allow_partial ? 1 : 0,
        parsed.data.product_name || '',
        unitPriceCents,
        parsed.data.invoice_id ?? null,
        idempotencyKey
      );
    const newId = Number(inserted.lastInsertRowid);
    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'payment_request',
      entityId: refCode,
      action: 'payment_request.created',
      summary: `Created ${parsed.data.link_type} payment link ${refCode} (${formatCentsExact(effectiveAmountCents, parsed.data.currency)})`,
      actorName: req.user!.full_name || req.user!.email,
      actorRole: normalizeAppRole(req.user!.role),
      ipAddress: getClientIp(req),
      newState: 'active',
      outcome: 'success',
      metadata: { link_type: parsed.data.link_type, max_uses: parsed.data.max_uses ?? null },
    });
    const row = db
      .prepare(
        `SELECT r.*, a.name as target_account_name, inv.invoice_number
         FROM payment_requests r
         LEFT JOIN accounts a ON a.id = r.target_account_id
         LEFT JOIN client_invoices inv ON inv.id = r.invoice_id
         WHERE r.id = ?`
      )
      .get(newId);
    res.status(201).json({ payment_request: row });
  });

  apiRouter.post('/payment-requests/:id/cancel', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid request ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT id, status, reference_code FROM payment_requests WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as { id: number; status: string; reference_code: string } | undefined;
    if (!existing) {
      res.status(404).json({ detail: 'Payment request not found.' });
      return;
    }
    if (existing.status === 'paid' || existing.status === 'cancelled') {
      res.status(400).json({ detail: `Cannot cancel payment request in status "${existing.status}".` });
      return;
    }
    db.prepare("UPDATE payment_requests SET status = 'cancelled', updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(id, req.user!.id);
    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'payment_request',
      entityId: existing.reference_code,
      action: 'payment_request.cancelled',
      summary: `Cancelled payment request ${existing.reference_code}`,
      actorName: req.user!.full_name || req.user!.email,
      actorRole: normalizeAppRole(req.user!.role),
      ipAddress: getClientIp(req),
      previousState: existing.status,
      newState: 'cancelled',
      outcome: 'success',
    });
    res.json({ ok: true });
  });

  apiRouter.post('/payment-requests/:id/simulate-receipt', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid request ID.' });
      return;
    }
    const reqRow = db
      .prepare('SELECT * FROM payment_requests WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as
      | {
          id: number;
          target_account_id: number | null;
          reference_code: string;
          payer_name: string;
          amount_cents: number;
          received_cents: number;
          currency: string;
          description: string;
          invoice_id: number | null;
          status: string;
        }
      | undefined;
    if (!reqRow) {
      res.status(404).json({ detail: 'Payment request not found.' });
      return;
    }
    if (reqRow.status !== 'active' && reqRow.status !== 'partially_paid') {
      res.status(400).json({ detail: `Request is "${reqRow.status}" and cannot accept receipts.` });
      return;
    }

    const fallbackAcct = reqRow.target_account_id
      ? (db.prepare('SELECT id, name, status FROM accounts WHERE id = ? AND user_id = ?').get(reqRow.target_account_id, req.user!.id) as { id: number; name: string; status: string } | undefined)
      : (db.prepare("SELECT id, name, status FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id ASC LIMIT 1").get(req.user!.id) as { id: number; name: string; status: string } | undefined);

    if (!fallbackAcct || fallbackAcct.status !== 'active') {
      res.status(400).json({ detail: 'No active receiving account available.' });
      return;
    }

    const remaining = Math.max(0, reqRow.amount_cents - reqRow.received_cents);
    const payRef = generatePaymentReference('RCV');

    db.exec('BEGIN');
    try {
      db.prepare("UPDATE payment_requests SET received_cents = amount_cents, uses_count = uses_count + 1, status = 'paid', updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        id,
        req.user!.id
      );
      db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(remaining, fallbackAcct.id, req.user!.id);
      const payInsert = db
        .prepare(
          `INSERT INTO payments (user_id, from_account_id, recipient_name, recipient_reference, payment_type, amount_cents, currency, purpose, payment_method, frequency, scheduled_date, status, notes, is_simulated, payment_reference, provider, completed_executions)
           VALUES (?, ?, ?, ?, 'receive', ?, ?, 'Payment Request Settlement (Demo)', 'Simulated Link', 'once', ?, 'completed', ?, 1, ?, 'demo_ledger', 1)`
        )
        .run(
          req.user!.id,
          fallbackAcct.id,
          reqRow.payer_name || 'External Payer (Demo)',
          reqRow.reference_code,
          remaining,
          reqRow.currency,
          new Date().toISOString().slice(0, 10),
          reqRow.description || `Simulated settlement for ${reqRow.reference_code}`,
          payRef
        );
      const paymentId = Number(payInsert.lastInsertRowid);
      const txInsert = db.prepare(
        `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
         VALUES (?, ?, ?, ?, 'Incoming Settlement', ?, 'deposit', 'Simulated Link', 'completed', ?, ?)`
      ).run(
        req.user!.id,
        fallbackAcct.id,
        payRef,
        `Demo Receipt: ${reqRow.payer_name || reqRow.reference_code}`,
        remaining,
        'DEMO MODE — simulated payment request settlement',
        new Date().toISOString()
      );
      if (reqRow.invoice_id) {
        db.prepare("UPDATE client_invoices SET status = 'paid', paid_at = datetime('now'), paid_tx_id = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
          Number(txInsert.lastInsertRowid),
          reqRow.invoice_id,
          req.user!.id
        );
      }
      recordPaymentStatusHistory({
        paymentId,
        userId: req.user!.id,
        fromStatus: 'initiated',
        toStatus: 'completed',
        actorName: req.user!.full_name,
        reason: `Demo receipt recorded for request ${reqRow.reference_code}`,
      });
      recordPaymentAuditLog({
        userId: req.user!.id,
        entityType: 'payment_request',
        entityId: reqRow.reference_code,
        action: 'payment_request.simulated_receipt',
        summary: `Recorded simulated receipt of ${formatCentsExact(remaining, reqRow.currency)}`,
        actorName: req.user!.full_name || req.user!.email,
        actorRole: normalizeAppRole(req.user!.role),
        ipAddress: getClientIp(req),
        previousState: reqRow.status,
        newState: 'paid',
        outcome: 'success',
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updatedAcct = db.prepare('SELECT * FROM accounts WHERE id = ?').get(fallbackAcct.id);
    wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAcct);
    wsManager.broadcastToUser(req.user!.id, 'payment.created', { reference: payRef });
    createUserNotification(
      req.user!.id,
      'Demo Payment Request Paid',
      `${reqRow.reference_code} · ${formatCentsExact(remaining, reqRow.currency)}`,
      'payment',
      { severity: 'success', actionUrl: '/payments?tab=receive' }
    );
    res.json({ ok: true, payment_reference: payRef });
  });

  // Public customer checkout endpoints (unauthenticated by design; strict token + rate limits + minimal projection)
  const checkoutRateLimiter = createRateLimiter({ windowMs: 60_000, max: 35, keyPrefix: 'public_checkout' });

  apiRouter.get('/checkout/:token', checkoutRateLimiter, (req: Request, res: Response) => {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 10) {
      res.status(404).json({ detail: 'Payment link not found.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT r.*, u.company_name, u.company_email, u.company_phone, inv.invoice_number
         FROM payment_requests r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN client_invoices inv ON inv.id = r.invoice_id
         WHERE r.request_token = ?`
      )
      .get(token) as
      | {
          id: number;
          user_id: number;
          request_token: string;
          reference_code: string;
          payer_name: string;
          payer_email: string;
          amount_cents: number;
          received_cents: number;
          currency: string;
          description: string;
          expires_at: string;
          due_date: string;
          status: string;
          link_type: string;
          min_amount_cents: number | null;
          max_amount_cents: number | null;
          max_uses: number | null;
          uses_count: number;
          allow_partial: number;
          product_name: string;
          unit_price_cents: number | null;
          company_name: string;
          company_email: string;
          company_phone: string;
          invoice_number: string | null;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ detail: 'This payment link is invalid or no longer available.' });
      return;
    }

    const linkState = getPublicCheckoutLinkState({
      status: row.status,
      linkType: row.link_type,
      expiresAt: row.expires_at,
      usesCount: row.uses_count,
      maxUses: row.max_uses,
      allowPartial: row.allow_partial === 1,
      amountCents: row.amount_cents,
      receivedCents: row.received_cents,
    });

    if (linkState === 'expired' && row.status === 'active') {
      db.prepare("UPDATE payment_requests SET status = 'expired', updated_at = datetime('now') WHERE id = ?").run(row.id);
    }

    const sessionTokenQuery = typeof req.query.session === 'string' ? req.query.session.trim() : '';
    let session: Record<string, unknown> | null = null;
    if (sessionTokenQuery) {
      session =
        (db
          .prepare(
            `SELECT session_token, provider, provider_order_id, provider_payment_id,
                    payer_name, payer_email, amount_cents, currency, quantity,
                    status, payment_method, receipt_number, expires_at, completed_at
             FROM payment_checkout_sessions
             WHERE payment_request_id = ? AND session_token = ?`
          )
          .get(row.id, sessionTokenQuery) as Record<string, unknown> | undefined) ?? null;
    }

    const readiness = getProviderReadiness();
    const remainingCents = Math.max(0, row.amount_cents - row.received_cents);

    res.json({
      link: {
        request_token: row.request_token,
        reference_code: row.reference_code,
        business_name: row.company_name || 'AUVRENTA FINANCIAL',
        business_email: row.company_email || 'treasury@auvrenta.com',
        business_phone: row.company_phone || '',
        link_type: row.link_type,
        product_name: row.product_name,
        description: row.description || (row.product_name ? `Purchase: ${row.product_name}` : 'Payment Collection Request'),
        amount_cents: row.amount_cents,
        remaining_cents: remainingCents,
        min_amount_cents: row.min_amount_cents,
        max_amount_cents: row.max_amount_cents,
        unit_price_cents: row.unit_price_cents,
        currency: row.currency,
        allow_partial: row.allow_partial === 1,
        max_uses: row.max_uses,
        uses_count: row.uses_count,
        expires_at: row.expires_at,
        due_date: row.due_date,
        invoice_number: row.invoice_number,
        default_payer_name: row.payer_name,
        default_payer_email: row.payer_email,
        link_state: linkState,
      },
      session,
      provider_readiness: {
        operating_mode: readiness.operating_mode,
        available_methods:
          readiness.operating_mode === 'live'
            ? ['card', 'upi', 'netbanking', 'bank_transfer']
            : ['demo_card', 'upi', 'netbanking', 'bank_transfer'],
      },
    });
  });

  apiRouter.post('/checkout/:token/sessions', checkoutRateLimiter, (req: Request, res: Response) => {
    const token = String(req.params.token || '').trim();
    const reqRow = db
      .prepare('SELECT * FROM payment_requests WHERE request_token = ?')
      .get(token) as
      | {
          id: number;
          user_id: number;
          reference_code: string;
          link_type: string;
          amount_cents: number;
          received_cents: number;
          min_amount_cents: number | null;
          max_amount_cents: number | null;
          unit_price_cents: number | null;
          currency: string;
          expires_at: string;
          max_uses: number | null;
          uses_count: number;
          allow_partial: number;
          status: string;
        }
      | undefined;

    if (!reqRow) {
      res.status(404).json({ detail: 'Payment link not found.' });
      return;
    }

    const linkState = getPublicCheckoutLinkState({
      status: reqRow.status,
      linkType: reqRow.link_type,
      expiresAt: reqRow.expires_at,
      usesCount: reqRow.uses_count,
      maxUses: reqRow.max_uses,
      allowPartial: reqRow.allow_partial === 1,
      amountCents: reqRow.amount_cents,
      receivedCents: reqRow.received_cents,
    });

    if (linkState !== 'active') {
      const ip = getClientIp(req);
      const probeKey = `${ip}:${token}`;
      const nowMs = Date.now();
      const prev = expiredLinkProbeCounts.get(probeKey);
      const nextCount = prev && nowMs - prev.firstAt < 300_000 ? prev.count + 1 : 1;
      expiredLinkProbeCounts.set(probeKey, { count: nextCount, firstAt: prev?.firstAt ?? nowMs });
      if (nextCount === 4) {
        recordPaymentSecurityIncident({
          userId: reqRow.user_id,
          category: 'repeated_expired_link_attempts',
          severity: 'medium',
          title: `Repeated attempts on ${linkState} payment link`,
          detail: `Detected ${nextCount} checkout attempts against ${reqRow.reference_code} (${linkState}) from ${ip}.`,
          relatedEntityType: 'payment_request',
          relatedEntityId: reqRow.reference_code,
          ipAddress: ip,
        });
      }
      res.status(409).json({
        code: `LINK_${linkState.toUpperCase()}`,
        link_state: linkState,
        detail: `This payment link is ${linkState.replace(/_/g, ' ')}.`,
      });
      return;
    }

    const parsed = checkoutSessionCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid checkout details.' });
      return;
    }

    const headerIdemp = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : '';
    const idempotencyKey = (headerIdemp || parsed.data.idempotency_key || '').slice(0, 120) || null;
    if (idempotencyKey) {
      const existingSess = db
        .prepare(
          `SELECT session_token, provider, provider_order_id, payer_name, payer_email,
                  amount_cents, currency, quantity, status, payment_method, receipt_number, expires_at
           FROM payment_checkout_sessions
           WHERE payment_request_id = ? AND idempotency_key = ?`
        )
        .get(reqRow.id, idempotencyKey);
      if (existingSess) {
        res.status(200).json({ session: existingSess, idempotent_replay: true });
        return;
      }
    }

    const amountCheck = validateCheckoutRequestSubmission({
      linkType: reqRow.link_type,
      requestAmountCents: reqRow.amount_cents,
      receivedCents: reqRow.received_cents,
      minAmountCents: reqRow.min_amount_cents,
      maxAmountCents: reqRow.max_amount_cents,
      unitPriceCents: reqRow.unit_price_cents,
      allowPartial: reqRow.allow_partial === 1,
      requestedAmountCents: parsed.data.amount_cents ?? null,
      requestedQuantity: parsed.data.quantity ?? null,
    });
    if (!amountCheck.ok) {
      res.status(422).json({ detail: amountCheck.reason });
      return;
    }

    const readiness = getProviderReadiness();
    const provider = readiness.operating_mode === 'live' ? 'stripe' : 'demo_sandbox';
    const sessionToken = `chk_${randomBytes(18).toString('base64url')}`;
    const orderId = `ord_${randomBytes(8).toString('hex')}`;
    const sessionExpiresAt = new Date(Date.now() + 30 * 60_000).toISOString();

    db.prepare(
      `INSERT INTO payment_checkout_sessions (
         user_id, payment_request_id, session_token, provider, provider_order_id,
         payer_name, payer_email, payer_phone, amount_cents, currency, quantity,
         status, payment_method, idempotency_key, expires_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
    ).run(
      reqRow.user_id,
      reqRow.id,
      sessionToken,
      provider,
      orderId,
      parsed.data.payer_name,
      parsed.data.payer_email,
      parsed.data.payer_phone,
      amountCheck.amountCents,
      reqRow.currency,
      amountCheck.quantity,
      parsed.data.payment_method,
      idempotencyKey,
      sessionExpiresAt
    );

    recordPaymentAuditLog({
      userId: reqRow.user_id,
      entityType: 'checkout_session',
      entityId: orderId,
      action: 'checkout_session.created',
      summary: `Created ${provider} checkout session (${orderId}) for ${formatCentsExact(amountCheck.amountCents, reqRow.currency)}`,
      actorName: parsed.data.payer_name,
      actorRole: 'payer',
      ipAddress: getClientIp(req),
      newState: 'active',
      outcome: 'success',
      metadata: { reference_code: reqRow.reference_code, payment_method: parsed.data.payment_method },
    });

    const created = db
      .prepare(
        `SELECT session_token, provider, provider_order_id, payer_name, payer_email,
                amount_cents, currency, quantity, status, payment_method, receipt_number, expires_at
         FROM payment_checkout_sessions WHERE session_token = ?`
      )
      .get(sessionToken);
    res.status(201).json({ session: created });
  });

  apiRouter.post('/checkout/:token/complete-demo', checkoutRateLimiter, (req: Request, res: Response) => {
    const readiness = getProviderReadiness();
    if (readiness.operating_mode === 'live') {
      res.status(403).json({
        code: 'LIVE_MODE_REQUIRES_WEBHOOK',
        detail: 'Demo checkout completion is disabled in Live mode. Settlement requires a verified provider webhook.',
      });
      return;
    }

    const token = String(req.params.token || '').trim();
    const parsed = demoCheckoutCompleteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid checkout completion payload.' });
      return;
    }

    const session = db
      .prepare(
        `SELECT s.*
         FROM payment_checkout_sessions s
         JOIN payment_requests r ON r.id = s.payment_request_id
         WHERE r.request_token = ? AND s.session_token = ?`
      )
      .get(token, parsed.data.session_token) as
      | {
          id: number;
          user_id: number;
          amount_cents: number;
          currency: string;
          status: string;
          provider_order_id: string;
          payer_name: string;
        }
      | undefined;

    if (!session) {
      res.status(404).json({ detail: 'Checkout session not found.' });
      return;
    }

    if (parsed.data.outcome !== 'completed') {
      if (session.status === 'completed') {
        res.status(409).json({ detail: 'Completed sessions cannot be overwritten.' });
        return;
      }
      db.prepare("UPDATE payment_checkout_sessions SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
        parsed.data.outcome,
        session.id
      );
      recordPaymentAuditLog({
        userId: session.user_id,
        entityType: 'checkout_session',
        entityId: session.provider_order_id,
        action: `checkout.${parsed.data.outcome}`,
        summary: `Demo checkout marked as ${parsed.data.outcome} by customer (${session.payer_name})`,
        actorName: session.payer_name,
        actorRole: 'payer',
        ipAddress: getClientIp(req),
        previousState: session.status,
        newState: parsed.data.outcome,
        outcome: parsed.data.outcome === 'failed' ? 'failed' : 'success',
      });
      const updated = db
        .prepare(
          `SELECT session_token, provider, provider_order_id, payer_name, payer_email,
                  amount_cents, currency, quantity, status, payment_method, receipt_number, expires_at, completed_at
           FROM payment_checkout_sessions WHERE id = ?`
        )
        .get(session.id);
      res.json({ session: updated, settled: false });
      return;
    }

    const result = settleCheckoutSession({
      sessionId: session.id,
      provider: 'demo_sandbox',
      providerPaymentId: `pay_demo_${randomBytes(6).toString('hex')}`,
      paidAmountCents: session.amount_cents,
      paidCurrency: session.currency,
      ipAddress: getClientIp(req),
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ code: result.code, detail: result.reason });
      return;
    }

    const updated = db
      .prepare(
        `SELECT session_token, provider, provider_order_id, provider_payment_id, payer_name, payer_email,
                amount_cents, currency, quantity, status, payment_method, receipt_number, expires_at, completed_at
         FROM payment_checkout_sessions WHERE id = ?`
      )
      .get(session.id);
    res.json({ session: updated, settled: true, receipt_number: result.receipt_number, payment_reference: result.payment_reference });
  });

  // ---------------------------------------------------------------------------
  // 7. REFUNDS & REVERSALS (Immutable Original Amount, Remaining Cap & Idempotency)
  // ---------------------------------------------------------------------------
  apiRouter.get('/refunds', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT r.*, p.payment_reference, p.recipient_name, p.amount_cents as original_amount_cents, p.status as payment_status
         FROM payment_refunds r
         JOIN payments p ON p.id = r.payment_id
         WHERE r.user_id = ?
         ORDER BY r.created_at DESC, r.id DESC`
      )
      .all(req.user!.id);
    res.json({ refunds: rows });
  });

  apiRouter.post('/refunds', requireAuth, requirePermission('payments:refund'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = refundCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid refund payload.' });
      return;
    }

    const headerIdemp = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : '';
    const idempotencyKey = (headerIdemp || parsed.data.idempotency_key || '').slice(0, 120) || null;
    if (idempotencyKey) {
      const existingRefund = db
        .prepare('SELECT * FROM payment_refunds WHERE user_id = ? AND idempotency_key = ?')
        .get(req.user!.id, idempotencyKey) as { payment_id: number } | undefined;
      if (existingRefund) {
        const payRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(existingRefund.payment_id);
        res.status(200).json({ refund: existingRefund, payment: payRow, idempotent_replay: true });
        return;
      }
    }

    const { payment_id, kind, amount_cents, reason } = parsed.data;
    const payment = db
      .prepare('SELECT * FROM payments WHERE id = ? AND user_id = ?')
      .get(payment_id, req.user!.id) as
      | {
          id: number;
          from_account_id: number;
          to_account_id: number | null;
          payment_reference: string;
          recipient_name: string;
          payment_type: string;
          amount_cents: number;
          refunded_cents: number;
          currency: string;
          status: string;
        }
      | undefined;
    if (!payment) {
      res.status(404).json({ detail: 'Original payment not found.' });
      return;
    }

    const check = validateRefundAmountCents({
      originalAmountCents: payment.amount_cents,
      alreadyRefundedCents: payment.refunded_cents || 0,
      requestedRefundCents: amount_cents,
      paymentStatus: payment.status,
    });
    if (!check.ok) {
      res.status(400).json({ detail: check.reason });
      return;
    }

    const nextPaymentStatus = kind === 'reversal' && amount_cents === payment.amount_cents ? 'reversed' : check.nextPaymentStatus;
    const nextRefundedTotal = (payment.refunded_cents || 0) + amount_cents;
    const refundRef = generatePaymentReference(kind === 'reversal' ? 'REV' : 'RFD');

    let refundId = 0;
    db.exec('BEGIN');
    try {
      const inserted = db
        .prepare(
          `INSERT INTO payment_refunds (user_id, payment_id, refund_reference, kind, amount_cents, currency, reason, idempotency_key, status, is_simulated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', 1)`
        )
        .run(req.user!.id, payment.id, refundRef, kind, amount_cents, payment.currency || 'USD', reason, idempotencyKey);
      refundId = Number(inserted.lastInsertRowid);

      // Update ONLY refunded_cents and status — NEVER overwrite original amount_cents
      db.prepare("UPDATE payments SET refunded_cents = ?, status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        nextRefundedTotal,
        nextPaymentStatus,
        payment.id,
        req.user!.id
      );

      // Adjust ledger account balance as a separate offsetting entry (demo mode)
      if (payment.payment_type === 'receive') {
        db.prepare("UPDATE accounts SET balance_cents = balance_cents - ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
          amount_cents,
          payment.from_account_id,
          req.user!.id
        );
      } else {
        db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
          amount_cents,
          payment.from_account_id,
          req.user!.id
        );
        if (payment.payment_type === 'internal_transfer' && payment.to_account_id) {
          db.prepare("UPDATE accounts SET balance_cents = balance_cents - ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
            amount_cents,
            payment.to_account_id,
            req.user!.id
          );
        }
      }

      db.prepare(
        `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Simulated Ledger', 'completed', ?, ?)`
      ).run(
        req.user!.id,
        payment.from_account_id,
        refundRef,
        `${kind === 'reversal' ? 'Reversal' : 'Refund'}: ${payment.recipient_name}`,
        kind === 'reversal' ? 'Payment Reversal' : 'Refund',
        amount_cents,
        payment.payment_type === 'receive' ? 'expense' : 'deposit',
        `DEMO MODE — ${kind} against ${payment.payment_reference}: ${reason}`,
        new Date().toISOString()
      );

      recordPaymentStatusHistory({
        paymentId: payment.id,
        userId: req.user!.id,
        fromStatus: payment.status,
        toStatus: nextPaymentStatus,
        actorName: req.user!.full_name,
        reason: `${kind} ${refundRef}: ${reason}`,
      });
      recordPaymentAuditLog({
        userId: req.user!.id,
        entityType: kind,
        entityId: refundRef,
        action: `${kind}.completed`,
        summary: `Simulated ${kind} of ${formatCentsExact(amount_cents, payment.currency)} on ${payment.payment_reference}`,
        actorName: req.user!.full_name || req.user!.email,
        actorRole: normalizeAppRole(req.user!.role),
        ipAddress: getClientIp(req),
        previousState: payment.status,
        newState: nextPaymentStatus,
        outcome: 'success',
        metadata: { payment_reference: payment.payment_reference, amount_cents },
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
    const updatedAcct = db.prepare('SELECT * FROM accounts WHERE id = ?').get(payment.from_account_id);
    const refundRow = db.prepare('SELECT * FROM payment_refunds WHERE id = ?').get(refundId);
    wsManager.broadcastToUser(req.user!.id, 'payment.status_changed', updatedPayment);
    wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAcct);
    createUserNotification(
      req.user!.id,
      `Simulated ${kind === 'reversal' ? 'Reversal' : 'Refund'} Processed`,
      `${refundRef} · ${formatCentsExact(amount_cents, payment.currency)}`,
      'payment',
      { severity: 'info', actionUrl: '/payments?tab=refunds' }
    );
    res.status(201).json({ refund: refundRow, payment: updatedPayment });
  });

  // ---------------------------------------------------------------------------
  // 8. PAYMENT APPROVALS (Payload-Hash Bound + Expiry Enforced)
  // ---------------------------------------------------------------------------
  apiRouter.get('/payment-approvals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT a.*, p.payment_reference, p.payment_type, p.status as payment_status, p.scheduled_date
         FROM payment_approvals a
         JOIN payments p ON p.id = a.payment_id
         WHERE a.user_id = ?
         ORDER BY CASE WHEN a.status = 'pending' THEN 0 ELSE 1 END, a.created_at DESC`
      )
      .all(req.user!.id);
    res.json({ approvals: rows });
  });

  apiRouter.post('/payment-approvals/:id/approve', requireAuth, requirePermission('payments:approve'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid approval ID.' });
      return;
    }
    const parsed = approvalDecisionSchema.safeParse(req.body ?? {});
    const reason = parsed.success && parsed.data.reason ? parsed.data.reason : 'Approved in Payments workspace';

    const approval = db
      .prepare('SELECT * FROM payment_approvals WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as
      | {
          id: number;
          payment_id: number;
          status: string;
          approval_reference: string;
          payload_hash: string;
          expires_at: string | null;
        }
      | undefined;
    if (!approval) {
      res.status(404).json({ detail: 'Approval request not found.' });
      return;
    }
    if (approval.status !== 'pending') {
      res.status(400).json({ detail: `Approval request is already "${approval.status}".` });
      return;
    }

    if (approval.expires_at && Date.now() > Date.parse(approval.expires_at)) {
      db.prepare("UPDATE payment_approvals SET status = 'rejected', reviewer_name = 'System', decision_reason = 'Approval expired before decision', reviewed_at = datetime('now') WHERE id = ?").run(
        id
      );
      db.prepare("UPDATE payments SET status = 'cancelled', approval_status = 'rejected', updated_at = datetime('now') WHERE id = ?").run(approval.payment_id);
      res.status(409).json({ detail: 'Approval request expired and linked payment was cancelled. Submit a fresh payment.' });
      return;
    }

    const payment = db
      .prepare('SELECT * FROM payments WHERE id = ? AND user_id = ?')
      .get(approval.payment_id, req.user!.id) as
      | {
          id: number;
          from_account_id: number;
          to_account_id: number | null;
          payment_type: string;
          payment_reference: string;
          recipient_name: string;
          recipient_reference: string;
          payment_method: string;
          amount_cents: number;
          fee_cents: number | null;
          currency: string;
          status: string;
        }
      | undefined;
    if (!payment || payment.status !== 'awaiting_approval') {
      res.status(400).json({ detail: 'Linked payment is no longer awaiting approval.' });
      return;
    }

    if (approval.payload_hash) {
      const currentHash = computePaymentApprovalPayloadHash({
        fromAccountId: payment.from_account_id,
        toAccountId: payment.to_account_id,
        paymentType: payment.payment_type,
        amountCents: payment.amount_cents,
        currency: payment.currency || 'USD',
        recipientName: payment.recipient_name,
        recipientReference: payment.recipient_reference,
        paymentMethod: payment.payment_method || 'Simulated Wire',
      });
      if (currentHash !== approval.payload_hash) {
        const incRef = recordPaymentSecurityIncident({
          userId: req.user!.id,
          category: 'approval_payload_tampered',
          severity: 'high',
          title: 'Payment approval blocked — parameter hash mismatch',
          detail: `Approval ${approval.approval_reference} payload hash no longer matches payment ${payment.payment_reference}. Execution blocked.`,
          relatedEntityType: 'payment_approval',
          relatedEntityId: approval.approval_reference,
          ipAddress: getClientIp(req),
        });
        recordPaymentAuditLog({
          userId: req.user!.id,
          entityType: 'approval',
          entityId: approval.approval_reference,
          action: 'approval.hash_mismatch_blocked',
          summary: `Blocked execution of ${payment.payment_reference}: parameters altered after approval request (${incRef})`,
          actorName: req.user!.full_name || req.user!.email,
          actorRole: normalizeAppRole(req.user!.role),
          ipAddress: getClientIp(req),
          approvalReference: approval.approval_reference,
          outcome: 'blocked',
        });
        res.status(409).json({
          code: 'APPROVAL_PAYLOAD_MISMATCH',
          detail: 'Payment parameters changed after approval request was created. Submit a fresh approval.',
        });
        return;
      }
    }

    const isScheduledType = payment.payment_type === 'scheduled' || payment.payment_type === 'recurring';
    const nextStatus = isScheduledType ? 'scheduled' : 'completed';
    const feeCents = Math.max(0, Number(payment.fee_cents || 0));
    const totalDebitCents = payment.payment_type === 'receive' ? 0 : payment.amount_cents + feeCents;

    if (nextStatus === 'completed') {
      const fromAcct = db
        .prepare('SELECT balance_cents, status FROM accounts WHERE id = ? AND user_id = ?')
        .get(payment.from_account_id, req.user!.id) as { balance_cents: number; status: string } | undefined;
      if (!fromAcct || fromAcct.status !== 'active') {
        res.status(400).json({ detail: 'Source account is unavailable or inactive.' });
        return;
      }
      if (payment.payment_type !== 'receive' && fromAcct.balance_cents < totalDebitCents) {
        res.status(400).json({ detail: 'Insufficient source account balance to execute approved payment.' });
        return;
      }
    }

    db.exec('BEGIN');
    try {
      db.prepare("UPDATE payment_approvals SET status = 'approved', reviewer_name = ?, decision_reason = ?, reviewed_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        req.user!.full_name,
        reason,
        id,
        req.user!.id
      );
      db.prepare("UPDATE payments SET status = ?, approval_status = 'approved', completed_executions = CASE WHEN ? = 'completed' THEN 1 ELSE completed_executions END, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        nextStatus,
        nextStatus,
        payment.id,
        req.user!.id
      );

      if (nextStatus === 'completed') {
        db.prepare("UPDATE accounts SET balance_cents = balance_cents - ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
          totalDebitCents,
          payment.from_account_id,
          req.user!.id
        );
        if (payment.payment_type === 'internal_transfer' && payment.to_account_id) {
          db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
            payment.amount_cents,
            payment.to_account_id,
            req.user!.id
          );
        }
        db.prepare(
          `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
           VALUES (?, ?, ?, ?, 'Approved Disbursement', ?, ?, ?, 'completed', ?, ?)`
        ).run(
          req.user!.id,
          payment.from_account_id,
          payment.payment_reference,
          `Approved Payment: ${payment.recipient_name}`,
          payment.amount_cents,
          payment.payment_type === 'internal_transfer' ? 'transfer' : 'expense',
          payment.payment_method || 'Simulated Wire',
          `DEMO MODE — approved via ${approval.approval_reference}`,
          new Date().toISOString()
        );
      }

      recordPaymentStatusHistory({
        paymentId: payment.id,
        userId: req.user!.id,
        fromStatus: 'awaiting_approval',
        toStatus: nextStatus,
        actorName: req.user!.full_name,
        reason: `Approved (${approval.approval_reference}): ${reason}`,
      });
      recordPaymentAuditLog({
        userId: req.user!.id,
        entityType: 'approval',
        entityId: approval.approval_reference,
        action: 'approval.approved',
        summary: `Approved ${payment.payment_reference} to ${payment.recipient_name}`,
        actorName: req.user!.full_name || req.user!.email,
        actorRole: normalizeAppRole(req.user!.role),
        ipAddress: getClientIp(req),
        previousState: 'awaiting_approval',
        newState: nextStatus,
        approvalReference: approval.approval_reference,
        outcome: 'success',
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
    const updatedAcct = db.prepare('SELECT * FROM accounts WHERE id = ?').get(payment.from_account_id);
    wsManager.broadcastToUser(req.user!.id, 'payment.status_changed', updatedPayment);
    wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAcct);
    res.json({ ok: true, payment: updatedPayment });
  });

  apiRouter.post('/payment-approvals/:id/reject', requireAuth, requirePermission('payments:approve'), (req: AuthenticatedRequest, res: Response) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ detail: 'Invalid approval ID.' });
      return;
    }
    const parsed = approvalDecisionSchema.safeParse(req.body ?? {});
    const reason = parsed.success && parsed.data.reason ? parsed.data.reason : 'Rejected during review';

    const approval = db
      .prepare('SELECT * FROM payment_approvals WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as { id: number; payment_id: number; status: string; approval_reference: string } | undefined;
    if (!approval) {
      res.status(404).json({ detail: 'Approval request not found.' });
      return;
    }
    if (approval.status !== 'pending') {
      res.status(400).json({ detail: `Approval request is already "${approval.status}".` });
      return;
    }

    db.exec('BEGIN');
    try {
      db.prepare("UPDATE payment_approvals SET status = 'rejected', reviewer_name = ?, decision_reason = ?, reviewed_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        req.user!.full_name,
        reason,
        id,
        req.user!.id
      );
      db.prepare("UPDATE payments SET status = 'cancelled', approval_status = 'rejected', updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        approval.payment_id,
        req.user!.id
      );
      recordPaymentStatusHistory({
        paymentId: approval.payment_id,
        userId: req.user!.id,
        fromStatus: 'awaiting_approval',
        toStatus: 'cancelled',
        actorName: req.user!.full_name,
        reason: `Rejected (${approval.approval_reference}): ${reason}`,
      });
      recordPaymentAuditLog({
        userId: req.user!.id,
        entityType: 'approval',
        entityId: approval.approval_reference,
        action: 'approval.rejected',
        summary: `Rejected approval ${approval.approval_reference}: ${reason}`,
        actorName: req.user!.full_name || req.user!.email,
        actorRole: normalizeAppRole(req.user!.role),
        ipAddress: getClientIp(req),
        previousState: 'awaiting_approval',
        newState: 'cancelled',
        approvalReference: approval.approval_reference,
        outcome: 'success',
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(approval.payment_id);
    wsManager.broadcastToUser(req.user!.id, 'payment.status_changed', updatedPayment);
    res.json({ ok: true, payment: updatedPayment });
  });

  // ---------------------------------------------------------------------------
  // 9. PROVIDER WEBHOOK RECEIVER (HMAC-SHA256 Verified, Replay-Protected, Settled)
  // ---------------------------------------------------------------------------
  const webhookRateLimiter = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'webhook' });
  apiRouter.post('/webhooks/payments/:provider', webhookRateLimiter, (req: Request, res: Response) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!['razorpay', 'stripe', 'cashfree'].includes(provider)) {
      res.status(404).json({ detail: 'Unsupported payment provider.' });
      return;
    }

    const secret = process.env.PAYMENT_WEBHOOK_SECRET?.trim() || '';
    if (!secret) {
      res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        detail: 'Payment provider webhook secret is not configured. Add PAYMENT_WEBHOOK_SECRET in Settings > Secrets to enable live webhooks.',
      });
      return;
    }

    const rawBody =
      typeof (req as Request & { rawBody?: string }).rawBody === 'string'
        ? (req as Request & { rawBody?: string }).rawBody!
        : JSON.stringify(req.body ?? {});
    const sigHeader =
      (req.headers['x-webhook-signature'] as string | undefined) ||
      (req.headers['x-razorpay-signature'] as string | undefined) ||
      (req.headers['stripe-signature'] as string | undefined);
    const tsHeader = req.headers['x-webhook-timestamp'] as string | undefined;

    const verify = verifyWebhookSignature({
      rawBody,
      signatureHeader: sigHeader,
      secret,
      timestampHeader: tsHeader,
    });
    if (!verify.ok) {
      const ip = getClientIp(req);
      logSecurityEvent({
        eventType: 'webhook_signature_rejected',
        detail: `Rejected ${provider} webhook: ${verify.reason || 'invalid signature'}.`,
        ipAddress: ip,
      });
      recordPaymentSecurityIncident({
        userId: null,
        category: 'invalid_webhook_signature',
        severity: 'high',
        title: `Rejected unverified ${provider} webhook`,
        detail: verify.reason || 'Webhook HMAC signature verification failed.',
        relatedEntityType: 'webhook',
        relatedEntityId: provider,
        ipAddress: ip,
      });
      res.status(401).json({ code: 'INVALID_SIGNATURE', detail: verify.reason });
      return;
    }

    const eventId = String(req.body?.event_id || req.body?.id || '').trim();
    const eventType = String(req.body?.event_type || req.body?.event || req.body?.type || 'unknown').trim();
    if (!eventId) {
      res.status(422).json({ detail: 'Webhook event_id is required.' });
      return;
    }

    const payloadHash = createHash('sha256').update(rawBody, 'utf8').digest('hex');
    const existing = db
      .prepare('SELECT id FROM payment_webhook_events WHERE provider = ? AND event_id = ?')
      .get(provider, eventId);
    if (existing) {
      res.json({ ok: true, idempotent_replay: true });
      return;
    }

    const sessionToken = String(req.body?.session_token || req.body?.data?.session_token || '').trim();
    const providerOrderId = String(req.body?.provider_order_id || req.body?.order_id || req.body?.data?.order_id || '').trim();
    const providerPaymentId = String(req.body?.provider_payment_id || req.body?.payment_id || eventId).trim();
    const webhookStatus = String(req.body?.status || '').toLowerCase();
    const isSuccessEvent =
      ['payment.captured', 'checkout.session.completed', 'payment_intent.succeeded', 'order.paid'].includes(eventType.toLowerCase()) ||
      ['captured', 'paid', 'succeeded', 'completed'].includes(webhookStatus);
    const isFailureEvent =
      ['payment.failed', 'payment_intent.payment_failed', 'checkout.session.expired'].includes(eventType.toLowerCase()) ||
      webhookStatus === 'failed';

    let matchedSession:
      | { id: number; user_id: number; amount_cents: number; currency: string; status: string }
      | undefined;

    if (sessionToken) {
      matchedSession = db
        .prepare('SELECT id, user_id, amount_cents, currency, status FROM payment_checkout_sessions WHERE session_token = ?')
        .get(sessionToken) as typeof matchedSession;
    } else if (providerOrderId) {
      matchedSession = db
        .prepare('SELECT id, user_id, amount_cents, currency, status FROM payment_checkout_sessions WHERE provider_order_id = ?')
        .get(providerOrderId) as typeof matchedSession;
    }

    if (matchedSession && isSuccessEvent) {
      const paidAmountCents = Number(req.body?.amount_cents ?? req.body?.data?.amount_cents);
      const paidCurrency = String(req.body?.currency || req.body?.data?.currency || '');
      if (!Number.isInteger(paidAmountCents) || !paidCurrency) {
        res.status(422).json({ detail: 'Webhook settlement requires authoritative integer amount_cents and currency.' });
        return;
      }

      const settled = settleCheckoutSession({
        sessionId: matchedSession.id,
        provider,
        providerPaymentId,
        paidAmountCents,
        paidCurrency,
        ipAddress: getClientIp(req),
      });
      if (!settled.ok) {
        db.prepare(
          'INSERT INTO payment_webhook_events (provider, event_id, event_type, payload_hash, status) VALUES (?, ?, ?, ?, ?)'
        ).run(provider, eventId, eventType, payloadHash, 'rejected_mismatch');
        res.status(settled.statusCode).json({ code: settled.code, detail: settled.reason });
        return;
      }

      db.prepare(
        'INSERT INTO payment_webhook_events (provider, event_id, event_type, payload_hash, status) VALUES (?, ?, ?, ?, ?)'
      ).run(provider, eventId, eventType, payloadHash, 'processed');

      res.json({
        ok: true,
        idempotent_replay: false,
        settled: true,
        receipt_number: settled.receipt_number,
        payment_reference: settled.payment_reference,
      });
      return;
    }

    if (matchedSession && isFailureEvent && matchedSession.status !== 'completed') {
      db.prepare("UPDATE payment_checkout_sessions SET status = 'failed', provider_payment_id = ?, updated_at = datetime('now') WHERE id = ?").run(
        providerPaymentId,
        matchedSession.id
      );
      recordPaymentAuditLog({
        userId: matchedSession.user_id,
        entityType: 'checkout_session',
        entityId: providerOrderId || matchedSession.id,
        action: 'webhook.payment_failed',
        summary: `Provider ${provider} reported payment failure for checkout session`,
        actorName: provider,
        actorRole: 'provider',
        ipAddress: getClientIp(req),
        previousState: matchedSession.status,
        newState: 'failed',
        providerReference: providerPaymentId,
        outcome: 'failed',
      });
    }

    db.prepare(
      'INSERT INTO payment_webhook_events (provider, event_id, event_type, payload_hash, status) VALUES (?, ?, ?, ?, ?)'
    ).run(provider, eventId, eventType, payloadHash, 'processed');

    res.json({ ok: true, idempotent_replay: false, settled: false });
  });
}
