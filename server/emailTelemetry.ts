import crypto from 'node:crypto';
import { db } from './db.ts';
import { maskEmailAddress, normalizeEmail } from './auth.ts';
import { wsManager } from './ws.ts';

export type EmailDeliveryEventStatus =
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'deferred'
  | 'bounced'
  | 'failed'
  | 'retried';

export interface EmailDeliveryEventRow {
  id: number;
  event_id: string;
  user_id: number | null;
  recipient_masked: string;
  purpose: string;
  provider: string;
  provider_message_id: string;
  status: EmailDeliveryEventStatus;
  http_status: number | null;
  latency_ms: number | null;
  error_detail: string;
  retry_count: number;
  can_retry: boolean;
  parent_event_id: string;
  is_diagnostic: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmailPerformanceBucket {
  label: string;
  bucket_start: string;
  delivered: number;
  sent: number;
  bounced: number;
  failed: number;
  deferred: number;
  total: number;
  delivery_rate_pct: number;
  bounce_rate_pct: number;
}

export interface EmailPerformanceSummary {
  total: number;
  delivered: number;
  sent: number;
  bounced: number;
  failed: number;
  deferred: number;
  delivery_rate_pct: number;
  bounce_rate_pct: number;
  avg_latency_ms: number;
}

interface RawEventRow {
  id: number;
  event_id: string;
  user_id: number | null;
  recipient_masked: string;
  recipient_email: string;
  purpose: string;
  provider: string;
  provider_message_id: string;
  status: EmailDeliveryEventStatus;
  http_status: number | null;
  latency_ms: number | null;
  error_detail: string;
  retry_count: number;
  can_retry: number;
  parent_event_id: string;
  is_diagnostic: number;
  created_at: string;
  updated_at: string;
}

function toPublicEvent(row: RawEventRow): EmailDeliveryEventRow {
  return {
    id: row.id,
    event_id: row.event_id,
    user_id: row.user_id,
    recipient_masked: row.recipient_masked || maskEmailAddress(row.recipient_email || ''),
    purpose: row.purpose,
    provider: row.provider,
    provider_message_id: row.provider_message_id,
    status: row.status,
    http_status: row.http_status,
    latency_ms: row.latency_ms,
    error_detail: row.error_detail,
    retry_count: Number(row.retry_count || 0),
    can_retry: Boolean(row.can_retry),
    parent_event_id: row.parent_event_id,
    is_diagnostic: Boolean(row.is_diagnostic),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function parseSqliteUtcTimestamp(ts: string): number {
  if (!ts) return Date.now();
  const normalized = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function generateEmailEventId(): string {
  return `em_${crypto.randomBytes(10).toString('hex')}`;
}

export function recordEmailDeliveryEvent(params: {
  userId?: number | null;
  recipientEmail: string;
  purpose: string;
  provider: string;
  providerMessageId?: string;
  status: EmailDeliveryEventStatus;
  httpStatus?: number | null;
  latencyMs?: number | null;
  errorDetail?: string;
  canRetry?: boolean;
  parentEventId?: string;
  isDiagnostic?: boolean;
}): EmailDeliveryEventRow {
  const email = normalizeEmail(params.recipientEmail || '');
  const masked = email ? maskEmailAddress(email) : '';
  const eventId = generateEmailEventId();
  const safeError = (params.errorDetail || '').slice(0, 240);
  const safeMsgId = (params.providerMessageId || '').slice(0, 128);
  const safePurpose = (params.purpose || 'diagnostic_test').slice(0, 48);
  const safeProvider = (params.provider || 'unconfigured').slice(0, 32);

  const info = db
    .prepare(
      `INSERT INTO email_delivery_events (
        event_id, user_id, recipient_masked, recipient_email, purpose, provider,
        provider_message_id, status, http_status, latency_ms, error_detail,
        retry_count, can_retry, parent_event_id, is_diagnostic
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    )
    .run(
      eventId,
      params.userId ?? null,
      masked,
      email,
      safePurpose,
      safeProvider,
      safeMsgId,
      params.status,
      typeof params.httpStatus === 'number' ? params.httpStatus : null,
      typeof params.latencyMs === 'number' ? Math.max(0, Math.round(params.latencyMs)) : null,
      safeError,
      params.canRetry ? 1 : 0,
      params.parentEventId || '',
      params.isDiagnostic ? 1 : 0
    );

  const row = db
    .prepare('SELECT * FROM email_delivery_events WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as RawEventRow | undefined;
  if (!row) {
    throw new Error('Failed to load recorded email delivery event.');
  }

  const publicEvent = toPublicEvent(row);
  if (publicEvent.user_id) {
    wsManager.broadcastToUser(publicEvent.user_id, 'email.delivery_updated', publicEvent);
  }
  return publicEvent;
}

export function getRawEmailEventById(id: number): RawEventRow | null {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const row = db
    .prepare('SELECT * FROM email_delivery_events WHERE id = ?')
    .get(id) as RawEventRow | undefined;
  return row || null;
}

export function markEmailEventRetried(id: number): void {
  db.prepare(
    `UPDATE email_delivery_events
     SET retry_count = retry_count + 1,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(id);
}

export function applyWebhookEventUpdate(params: {
  providerMessageId: string;
  status: 'sent' | 'delivered' | 'deferred' | 'bounced' | 'failed';
  httpStatus?: number | null;
  errorDetail?: string;
}): EmailDeliveryEventRow | null {
  const msgId = (params.providerMessageId || '').trim();
  if (!msgId) return null;
  const existing = db
    .prepare(
      `SELECT * FROM email_delivery_events
       WHERE provider_message_id = ?
       ORDER BY id DESC
       LIMIT 1`
    )
    .get(msgId) as RawEventRow | undefined;
  if (!existing) return null;

  const canRetry =
    (params.status === 'bounced' || params.status === 'failed') &&
    (existing.is_diagnostic === 1 || existing.purpose === 'diagnostic_test');

  db.prepare(
    `UPDATE email_delivery_events
     SET status = ?,
         http_status = COALESCE(?, http_status),
         error_detail = CASE WHEN ? != '' THEN ? ELSE error_detail END,
         can_retry = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    params.status,
    typeof params.httpStatus === 'number' ? params.httpStatus : null,
    (params.errorDetail || '').slice(0, 240),
    (params.errorDetail || '').slice(0, 240),
    canRetry ? 1 : 0,
    existing.id
  );

  const updated = db
    .prepare('SELECT * FROM email_delivery_events WHERE id = ?')
    .get(existing.id) as unknown as RawEventRow | undefined;
  if (!updated) return null;
  const publicEvent = toPublicEvent(updated);
  if (publicEvent.user_id) {
    wsManager.broadcastToUser(publicEvent.user_id, 'email.delivery_updated', publicEvent);
  }
  return publicEvent;
}

export function verifyEmailWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string
): boolean {
  const cleanSecret = (secret || '').trim();
  const cleanSig = (signatureHeader || '').trim().replace(/^sha256=/i, '');
  if (!cleanSecret || !cleanSig) return false;
  if (!/^[0-9a-f]{64}$/i.test(cleanSig)) return false;

  const expected = crypto.createHmac('sha256', cleanSecret).update(rawBody, 'utf8').digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(cleanSig, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export function listEmailDeliveryTelemetry(opts: {
  window: '24h' | '7d';
  statusFilter?: string;
  limit?: number;
  nowMs?: number;
}): {
  window: '24h' | '7d';
  summary: EmailPerformanceSummary;
  series: EmailPerformanceBucket[];
  events: EmailDeliveryEventRow[];
} {
  const nowMs = opts.nowMs ?? Date.now();
  const is7d = opts.window === '7d';
  const bucketCount = is7d ? 7 : 24;
  const bucketSizeMs = is7d ? 86_400_000 : 3_600_000;
  const startMs = nowMs - bucketCount * bucketSizeMs;
  const sinceIso = new Date(startMs).toISOString().slice(0, 19).replace('T', ' ');

  const allWindowRows = db
    .prepare(
      `SELECT * FROM email_delivery_events
       WHERE created_at >= ?
       ORDER BY id DESC`
    )
    .all(sinceIso) as unknown as RawEventRow[];

  const buckets: EmailPerformanceBucket[] = [];
  for (let i = 0; i < bucketCount; i++) {
    const bStart = new Date(startMs + (i + 1) * bucketSizeMs);
    const label = is7d
      ? bStart.toISOString().slice(5, 10)
      : `${String(bStart.getUTCHours()).padStart(2, '0')}:00`;
    buckets.push({
      label,
      bucket_start: bStart.toISOString(),
      delivered: 0,
      sent: 0,
      bounced: 0,
      failed: 0,
      deferred: 0,
      total: 0,
      delivery_rate_pct: 0,
      bounce_rate_pct: 0,
    });
  }

  let total = 0;
  let delivered = 0;
  let sent = 0;
  let bounced = 0;
  let failed = 0;
  let deferred = 0;
  let latencySum = 0;
  let latencyCount = 0;

  for (const row of allWindowRows) {
    const rowMs = parseSqliteUtcTimestamp(row.created_at);
    const rawIdx = Math.floor((rowMs - startMs) / bucketSizeMs);
    const idx = Math.min(bucketCount - 1, Math.max(0, rawIdx));
    const b = buckets[idx];

    total += 1;
    b.total += 1;

    if (row.status === 'delivered') {
      delivered += 1;
      b.delivered += 1;
    } else if (row.status === 'sent' || row.status === 'queued' || row.status === 'retried') {
      sent += 1;
      b.sent += 1;
    } else if (row.status === 'bounced') {
      bounced += 1;
      b.bounced += 1;
    } else if (row.status === 'failed') {
      failed += 1;
      b.failed += 1;
    } else if (row.status === 'deferred') {
      deferred += 1;
      b.deferred += 1;
    }

    if (typeof row.latency_ms === 'number' && row.latency_ms > 0) {
      latencySum += row.latency_ms;
      latencyCount += 1;
    }
  }

  for (const b of buckets) {
    const positive = b.delivered + b.sent;
    b.delivery_rate_pct = b.total > 0 ? Number(((positive / b.total) * 100).toFixed(1)) : 0;
    b.bounce_rate_pct = b.total > 0 ? Number((((b.bounced + b.failed) / b.total) * 100).toFixed(1)) : 0;
  }

  const positiveTotal = delivered + sent;
  const summary: EmailPerformanceSummary = {
    total,
    delivered,
    sent,
    bounced,
    failed,
    deferred,
    delivery_rate_pct: total > 0 ? Number(((positiveTotal / total) * 100).toFixed(1)) : 0,
    bounce_rate_pct: total > 0 ? Number((((bounced + failed) / total) * 100).toFixed(1)) : 0,
    avg_latency_ms: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
  };

  const limit = Math.min(100, Math.max(5, opts.limit ?? 50));
  const filter = (opts.statusFilter || 'all').trim().toLowerCase();
  const validStatuses = new Set(['queued', 'sent', 'delivered', 'deferred', 'bounced', 'failed', 'retried']);
  const filteredRows =
    filter === 'all' || !validStatuses.has(filter)
      ? db
          .prepare('SELECT * FROM email_delivery_events ORDER BY id DESC LIMIT ?')
          .all(limit)
      : db
          .prepare('SELECT * FROM email_delivery_events WHERE status = ? ORDER BY id DESC LIMIT ?')
          .all(filter, limit);

  return {
    window: opts.window,
    summary,
    series: buckets,
    events: (filteredRows as unknown as RawEventRow[]).map(toPublicEvent),
  };
}
