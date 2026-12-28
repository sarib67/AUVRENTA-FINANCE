import { createHash } from 'node:crypto';
import { db } from './db.ts';

export type ErrorLogSource = 'client' | 'server' | 'api';
export type ErrorLogSeverity = 'warning' | 'error' | 'fatal';

export function redactSensitiveText(raw: string, maxLen = 400): string {
  return String(raw || '')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, '[JWT_REDACTED]')
    .replace(/\b(?:AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{16,})\b/g, '[KEY_REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL_REDACTED]')
    .replace(/(password|secret|token|cookie|api_?key)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function computeErrorFingerprint(source: ErrorLogSource, message: string, route: string): string {
  const normalizedRoute = route.replace(/\/\d+(\/|$)/g, '/:id$1').slice(0, 120);
  const normalizedMsg = message.replace(/\d{3,}/g, '#').slice(0, 180);
  return createHash('sha256')
    .update(`${source}|${normalizedRoute}|${normalizedMsg}`, 'utf8')
    .digest('hex')
    .slice(0, 24);
}

export interface RecordErrorInput {
  userId?: number | null;
  source: ErrorLogSource;
  severity?: ErrorLogSeverity;
  message: string;
  context?: string;
  route?: string;
}

export function recordErrorLog(input: RecordErrorInput): { id: number; deduplicated: boolean } {
  const safeMessage = redactSensitiveText(input.message, 320) || 'Unexpected application error';
  const safeContext = redactSensitiveText(input.context || '', 480);
  const safeRoute = String(input.route || '/').replace(/[\r\n\t]/g, '').slice(0, 180) || '/';
  const severity: ErrorLogSeverity = input.severity ?? 'error';
  const userId = typeof input.userId === 'number' && Number.isSafeInteger(input.userId) ? input.userId : null;
  const fingerprint = computeErrorFingerprint(input.source, safeMessage, safeRoute);

  const existing = db
    .prepare(
      `SELECT id FROM error_logs
       WHERE fingerprint = ? AND status = 'open' AND (user_id IS ? OR user_id = ?)
       ORDER BY id DESC LIMIT 1`
    )
    .get(fingerprint, userId, userId) as { id: number } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE error_logs
       SET occurrence_count = occurrence_count + 1,
           severity = ?,
           context = CASE WHEN ? != '' THEN ? ELSE context END,
           last_seen_at = datetime('now')
       WHERE id = ?`
    ).run(severity, safeContext, safeContext, existing.id);
    return { id: existing.id, deduplicated: true };
  }

  const ins = db
    .prepare(
      `INSERT INTO error_logs (user_id, source, severity, fingerprint, message, context, route, occurrence_count, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'open')`
    )
    .run(userId, input.source, severity, fingerprint, safeMessage, safeContext, safeRoute);

  return { id: Number(ins.lastInsertRowid), deduplicated: false };
}

export function purgeStaleErrorLogs(): number {
  const res = db
    .prepare("DELETE FROM error_logs WHERE datetime(last_seen_at) < datetime('now', '-30 days')")
    .run();
  return Number(res.changes || 0);
}
