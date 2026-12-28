import { apiClient } from '../api/client';
import { isChunkLoadError } from './chunkRecovery';

type ClientErrorSeverity = 'warning' | 'error' | 'fatal';

export interface ClientErrorReport {
  source?: 'client' | 'api';
  severity?: ClientErrorSeverity;
  message: string;
  context?: string;
  route?: string;
}

const recentSentMap = new Map<string, number>();
const THROTTLE_WINDOW_MS = 15_000;
const MAX_REPORTS_PER_MINUTE = 10;
let windowStart = Date.now();
let reportsInWindow = 0;

function shouldSkipMessage(message: string): boolean {
  const lower = message.toLowerCase();
  if (!lower.trim()) return true;
  if (lower.includes('resizeobserver loop')) return true;
  if (lower.includes('script error.')) return true;
  if (lower.includes('websocket') && lower.includes('hmr')) return true;
  if (lower.includes('aborterror')) return true;
  return false;
}

export function reportClientError(report: ClientErrorReport): void {
  if (typeof window === 'undefined') return;
  const rawMessage = String(report.message || '').trim().slice(0, 320);
  if (shouldSkipMessage(rawMessage)) return;

  const now = Date.now();
  if (now - windowStart > 60_000) {
    windowStart = now;
    reportsInWindow = 0;
  }
  if (reportsInWindow >= MAX_REPORTS_PER_MINUTE) return;

  const route = (report.route || window.location.pathname || '/').slice(0, 180);
  const dedupeKey = `${report.source || 'client'}|${route}|${rawMessage}`;
  const lastSent = recentSentMap.get(dedupeKey);
  if (lastSent && now - lastSent < THROTTLE_WINDOW_MS) return;

  recentSentMap.set(dedupeKey, now);
  reportsInWindow += 1;

  if (recentSentMap.size > 60) {
    const oldestKey = recentSentMap.keys().next().value;
    if (oldestKey) recentSentMap.delete(oldestKey);
  }

  const token = apiClient.getToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  void fetch('/api/v1/errors/report', {
    method: 'POST',
    headers,
    keepalive: true,
    body: JSON.stringify({
      source: report.source || 'client',
      severity: report.severity || 'error',
      message: rawMessage,
      context: String(report.context || '').slice(0, 480),
      route,
    }),
  }).catch(() => {
    // Never throw from error telemetry itself
  });
}

let handlersRegistered = false;

export function registerGlobalErrorTracking(): void {
  if (typeof window === 'undefined' || handlersRegistered) return;
  handlersRegistered = true;

  window.addEventListener('error', (event) => {
    const err = event.error as Error | undefined;
    if (err && isChunkLoadError(err)) return;
    const message = err?.message || event.message || 'Unhandled browser error';
    if (isChunkLoadError(message)) return;
    const contextParts = [event.filename ? `${event.filename}` : '', event.lineno ? `line ${event.lineno}` : ''].filter(Boolean);
    reportClientError({
      source: 'client',
      severity: 'error',
      message,
      context: contextParts.join(': '),
      route: window.location.pathname,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    if (isChunkLoadError(reason)) return;
    const message =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    reportClientError({
      source: 'client',
      severity: 'error',
      message,
      context: reason instanceof Error ? reason.name : 'PromiseRejection',
      route: window.location.pathname,
    });
  });
}
