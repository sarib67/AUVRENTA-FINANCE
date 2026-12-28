import { apiClient } from '../api/client';

export type CookieConsentChoice = 'all' | 'essential' | 'custom';

export interface GranularPrivacyPreferences {
  essential: true;
  analytics: boolean;
  personalization: boolean;
  ai_assistant: boolean;
  updated_at?: string;
}

const CONSENT_STORAGE_KEY = 'aurelis_cookie_consent';
const PRIVACY_PREFS_STORAGE_KEY = 'aurelis_privacy_prefs';
const SESSION_STORAGE_KEY = 'aurelis_analytics_session_id';
const CONSENT_SUBJECT_KEY = 'aurelis_consent_subject_id';

export const DEFAULT_PRIVACY_PREFERENCES: GranularPrivacyPreferences = {
  essential: true,
  analytics: false,
  personalization: false,
  ai_assistant: false,
};

export function getOrCreateConsentSubjectId(): string {
  if (typeof window === 'undefined') return 'ssr-subject';
  let id = window.localStorage.getItem(CONSENT_SUBJECT_KEY);
  if (!id) {
    id = `subj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(CONSENT_SUBJECT_KEY, id);
  }
  return id;
}

export function getPrivacyPreferences(): GranularPrivacyPreferences {
  if (typeof window === 'undefined') return DEFAULT_PRIVACY_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PRIVACY_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GranularPrivacyPreferences>;
      return {
        essential: true,
        analytics: Boolean(parsed.analytics),
        personalization: Boolean(parsed.personalization),
        ai_assistant: Boolean(parsed.ai_assistant),
        updated_at: typeof parsed.updated_at === 'string' ? parsed.updated_at : undefined,
      };
    }
  } catch {
    // Ignore malformed localStorage value
  }
  const legacy = window.localStorage.getItem(CONSENT_STORAGE_KEY);
  if (legacy === 'all') {
    return { essential: true, analytics: true, personalization: true, ai_assistant: false };
  }
  return DEFAULT_PRIVACY_PREFERENCES;
}

export function getCookieConsent(): CookieConsentChoice | null {
  if (typeof window === 'undefined') return null;
  const val = window.localStorage.getItem(CONSENT_STORAGE_KEY);
  if (val === 'all' || val === 'essential' || val === 'custom') return val;
  return null;
}

export function hasAnalyticsConsent(): boolean {
  const choice = getCookieConsent();
  if (!choice) return false;
  return getPrivacyPreferences().analytics;
}

export function setCookieConsent(choice: 'all' | 'essential'): void {
  savePrivacyPreferences(
    {
      analytics: choice === 'all',
      personalization: choice === 'all',
      ai_assistant: false,
    },
    'banner',
    false
  );
}

export function savePrivacyPreferences(
  prefs: { analytics: boolean; personalization: boolean; ai_assistant?: boolean },
  method: 'banner' | 'settings' | 'assistant_opt_in' = 'banner',
  syncBackend = true
): GranularPrivacyPreferences {
  const normalized: GranularPrivacyPreferences = {
    essential: true,
    analytics: Boolean(prefs.analytics),
    personalization: Boolean(prefs.personalization),
    ai_assistant: Boolean(prefs.ai_assistant ?? getPrivacyPreferences().ai_assistant),
    updated_at: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    const legacyMode: CookieConsentChoice =
      normalized.analytics && normalized.personalization
        ? 'all'
        : !normalized.analytics && !normalized.personalization && !normalized.ai_assistant
          ? 'essential'
          : 'custom';
    window.localStorage.setItem(CONSENT_STORAGE_KEY, legacyMode);
    window.localStorage.setItem(PRIVACY_PREFS_STORAGE_KEY, JSON.stringify(normalized));
    if (!normalized.analytics) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent('aurelis:consent-changed', { detail: normalized }));
  }

  if (syncBackend) {
    void syncPrivacyPreferencesToBackend(normalized, method);
  }
  return normalized;
}

export async function syncPrivacyPreferencesToBackend(
  prefs: { analytics?: boolean; personalization?: boolean; ai_assistant?: boolean },
  method: 'banner' | 'settings' | 'assistant_opt_in' = 'banner'
): Promise<boolean> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = apiClient.getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch('/api/v1/privacy/consent', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        consent_subject: getOrCreateConsentSubjectId(),
        method,
        categories: prefs,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function clearCookieConsent(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(CONSENT_STORAGE_KEY);
  window.localStorage.removeItem(PRIVACY_PREFS_STORAGE_KEY);
  window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  window.dispatchEvent(new CustomEvent('aurelis:consent-changed', { detail: null }));
}

export function getOrCreateSessionId(): string {
  if (typeof window === 'undefined') return 'ssr-session';
  let id = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
  if (!id) {
    id = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, id);
  }
  return id;
}

async function sendTelemetryEvent(payload: {
  event_type: 'page_view' | 'cta_click' | 'performance';
  route: string;
  label?: string;
  duration_ms?: number | null;
}): Promise<void> {
  if (!hasAnalyticsConsent()) return;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = apiClient.getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    await fetch('/api/v1/analytics/events', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        session_id: getOrCreateSessionId(),
        event_type: payload.event_type,
        route: payload.route,
        label: payload.label ?? '',
        duration_ms: payload.duration_ms ?? null,
      }),
      keepalive: true,
    });
  } catch {
    // Telemetry must never break UX
  }
}

export function trackPageView(route: string): void {
  void sendTelemetryEvent({
    event_type: 'page_view',
    route,
    label: typeof document !== 'undefined' ? document.title : route,
  });
}

export function trackCtaClick(label: string, route?: string): void {
  const currentRoute =
    route ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  void sendTelemetryEvent({
    event_type: 'cta_click',
    route: currentRoute,
    label,
  });
}

export function recordPageLoadTiming(route: string): void {
  if (typeof window === 'undefined' || typeof performance === 'undefined') return;
  const entries = performance.getEntriesByType('navigation');
  const nav = entries[0] as PerformanceNavigationTiming | undefined;
  const loadMs =
    nav && nav.loadEventEnd > 0
      ? Math.round(nav.loadEventEnd - nav.startTime)
      : Math.round(performance.now());
  void sendTelemetryEvent({
    event_type: 'performance',
    route,
    label: 'navigation_timing',
    duration_ms: Math.max(1, Math.min(120000, loadMs)),
  });
}
