import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { apiClient, ApiError } from '../api/client';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import {
  fetchGmailAttachmentBase64,
  GmailApiError,
  listFinancialGmailMessages,
  sendGmailMessage,
} from '../lib/gmail';
import type { ForecastAlertSettings, GmailAutoPostRule, GmailSyncedDocument } from '../types';

let firebaseModPromise: Promise<typeof import('../lib/firebase')> | null = null;
function loadFirebaseModule() {
  if (!firebaseModPromise) {
    firebaseModPromise = import('../lib/firebase');
  }
  return firebaseModPromise;
}

const DEFAULT_ALERT_SETTINGS: ForecastAlertSettings = {
  safety_threshold_cents: 0,
  alert_recipient_email: '',
  auto_alert_armed: 0,
  last_alert_fingerprint: '',
  last_alert_sent_at: '',
};

interface GmailSyncContextValue {
  googleUser: FirebaseUser | null;
  accessToken: string | null;
  isCheckingAuth: boolean;
  needsAuth: boolean;
  isConnectingGoogle: boolean;
  authNotice: string | null;
  syncedItems: GmailSyncedDocument[];
  loadingSynced: boolean;
  syncingEmails: boolean;
  lastSyncedAt: string | null;
  alertSettings: ForecastAlertSettings;
  loadingAlertSettings: boolean;
  sendingAlert: boolean;
  connectGoogle: (autoSync?: boolean) => Promise<void>;
  disconnectGoogle: () => Promise<void>;
  refreshSyncedItems: () => Promise<void>;
  syncFinancialEmails: (tokenOverride?: string) => Promise<void>;
  updateSyncedDoc: (
    id: number,
    patch: Partial<{
      category: string;
      flow_type: 'inflow' | 'outflow';
      document_kind: 'invoice' | 'receipt' | 'confirmation';
      amount_cents: number;
      include_in_forecast: boolean;
    }>
  ) => Promise<void>;
  postSyncedToLedger: (
    id: number,
    accountId: number,
    overrides?: { title?: string; category?: string; amount_cents?: number; flow_type?: 'inflow' | 'outflow' }
  ) => Promise<boolean>;
  deleteSyncedDoc: (id: number) => Promise<void>;
  updateAlertSettings: (
    patch: Partial<{
      safety_threshold_cents: number;
      alert_recipient_email: string;
      auto_alert_armed: boolean;
    }>
  ) => Promise<void>;
  sendThresholdAlertEmail: (params: {
    to: string;
    subject: string;
    body: string;
    fingerprint: string;
  }) => Promise<boolean>;
  sendInvoiceEmail: (params: {
    to: string;
    subject: string;
    body: string;
  }) => Promise<{ ok: boolean; gmailMessageId?: string }>;
  autoPostRules: GmailAutoPostRule[];
  loadingAutoPostRules: boolean;
  refreshAutoPostRules: () => Promise<void>;
  createAutoPostRule: (payload: {
    vendor_pattern: string;
    target_account_id: number;
    default_category?: string;
    flow_type: 'inflow' | 'outflow';
    max_amount_cents: number;
    is_active?: boolean;
  }) => Promise<GmailAutoPostRule | null>;
  updateAutoPostRule: (
    id: number,
    patch: Partial<{
      vendor_pattern: string;
      target_account_id: number;
      default_category: string;
      flow_type: 'inflow' | 'outflow';
      max_amount_cents: number;
      is_active: boolean;
    }>
  ) => Promise<void>;
  deleteAutoPostRule: (id: number) => Promise<void>;
}

const GmailSyncContext = createContext<GmailSyncContextValue | undefined>(undefined);

const MAX_PDF_ATTACHMENT_BYTES = 2_400_000;

export function GmailSyncProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [syncedItems, setSyncedItems] = useState<GmailSyncedDocument[]>([]);
  const [loadingSynced, setLoadingSynced] = useState(false);
  const [syncingEmails, setSyncingEmails] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [alertSettings, setAlertSettings] = useState<ForecastAlertSettings>(DEFAULT_ALERT_SETTINGS);
  const [loadingAlertSettings, setLoadingAlertSettings] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);

  const [autoPostRules, setAutoPostRules] = useState<GmailAutoPostRule[]>([]);
  const [loadingAutoPostRules, setLoadingAutoPostRules] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    // Defer Firebase SDK load to idle time after initial shell paint so it never blocks first render
    const loadAuth = () => {
      void loadFirebaseModule()
        .then((fb) => {
          if (!active) return;
          const existingToken = fb.getGmailAccessToken();
          if (existingToken) setAccessToken(existingToken);
          unsubscribe = fb.initGoogleAuth(
            (fbUser, token) => {
              if (!active) return;
              setGoogleUser(fbUser);
              setAccessToken(token);
              setNeedsAuth(false);
              setIsCheckingAuth(false);
              setAuthNotice(null);
            },
            () => {
              if (!active) return;
              setGoogleUser(null);
              setAccessToken(null);
              setNeedsAuth(true);
              setIsCheckingAuth(false);
            }
          );
        })
        .catch(() => {
          if (active) setIsCheckingAuth(false);
        });
    };

    const idleId =
      typeof window !== 'undefined' && 'requestIdleCallback' in window
        ? (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(loadAuth, { timeout: 1500 })
        : null;
    const timerId = idleId === null ? window.setTimeout(loadAuth, 350) : null;

    return () => {
      active = false;
      if (idleId !== null && 'cancelIdleCallback' in window) {
        (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(idleId);
      }
      if (timerId !== null) window.clearTimeout(timerId);
      unsubscribe?.();
    };
  }, []);

  const refreshSyncedItems = useCallback(async () => {
    if (!user) return;
    setLoadingSynced(true);
    try {
      const res = await apiClient.get<{ items: GmailSyncedDocument[] }>('/gmail/synced');
      setSyncedItems(res.items ?? []);
    } catch {
      // Keep quiet on passive load
    } finally {
      setLoadingSynced(false);
    }
  }, [user]);

  const refreshAlertSettings = useCallback(async () => {
    if (!user) return;
    setLoadingAlertSettings(true);
    try {
      const res = await apiClient.get<{ settings: ForecastAlertSettings }>('/analytics/cashflow-forecast/preferences');
      if (res.settings) {
        setAlertSettings(res.settings);
      }
    } catch {
      // Default zeroed settings apply
    } finally {
      setLoadingAlertSettings(false);
    }
  }, [user]);

  const refreshAutoPostRules = useCallback(async () => {
    if (!user) return;
    setLoadingAutoPostRules(true);
    try {
      const res = await apiClient.get<{ rules: GmailAutoPostRule[] }>('/gmail/auto-post-rules');
      setAutoPostRules(res.rules ?? []);
    } catch {
      // Passive load
    } finally {
      setLoadingAutoPostRules(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void refreshSyncedItems();
      void refreshAlertSettings();
      void refreshAutoPostRules();
    } else {
      setSyncedItems([]);
      setAlertSettings(DEFAULT_ALERT_SETTINGS);
      setAutoPostRules([]);
    }
  }, [user, refreshSyncedItems, refreshAlertSettings, refreshAutoPostRules]);

  const handleAuthExpired = useCallback(() => {
    void loadFirebaseModule().then((fb) => fb.clearGmailAccessToken()).catch(() => {});
    setAccessToken(null);
    setNeedsAuth(true);
    setAuthNotice('Google Gmail session expired or lacked permissions. Please sign in with Google again.');
  }, []);

  const syncFinancialEmails = useCallback(
    async (tokenOverride?: string) => {
      const activeToken = tokenOverride ?? accessToken;
      if (!activeToken || syncingEmails || !user) return;

      setSyncingEmails(true);
      try {
        const messages = await listFinancialGmailMessages(activeToken, 12);
        if (messages.length === 0) {
          setLastSyncedAt(new Date().toISOString());
          pushToast({
            title: 'Gmail inbox scanned',
            description: 'No new financial invoices, receipts, or PDF statements matched.',
            variant: 'info',
          });
          return;
        }

        // Fetch primary PDF attachments safely for up to 6 messages
        let pdfFetchCount = 0;
        const payloadItems = await Promise.all(
          messages.map(async (msg) => {
            const primaryPdf = msg.attachments.find((att) => att.isPdf);
            let pdfBase64 = '';
            if (primaryPdf && primaryPdf.size <= MAX_PDF_ATTACHMENT_BYTES && pdfFetchCount < 6) {
              pdfFetchCount += 1;
              try {
                pdfBase64 = await fetchGmailAttachmentBase64(activeToken, msg.id, primaryPdf.attachmentId);
              } catch {
                pdfBase64 = '';
              }
            }
            return {
              gmail_message_id: msg.id,
              thread_id: msg.threadId,
              from: msg.from,
              subject: msg.subject,
              date: msg.date,
              snippet: msg.snippet,
              body_text: msg.bodyText,
              attachment_id: primaryPdf?.attachmentId || '',
              attachment_filename: primaryPdf?.filename || '',
              pdf_base64: pdfBase64,
            };
          })
        );

        const res = await apiClient.post<{
          items: GmailSyncedDocument[];
          parse_mode: 'gemini' | 'deterministic';
          gemini_used_count: number;
          gemini_error: string | null;
          auto_posted_count?: number;
        }>('/gmail/parse-documents', { items: payloadItems });

        const syncedList = res.items ?? [];
        setSyncedItems(syncedList);
        setLastSyncedAt(new Date().toISOString());
        window.dispatchEvent(new Event('aurelis:gmail-synced'));

        const autoCount = Number(res.auto_posted_count || 0);
        if (autoCount > 0) {
          void refreshAutoPostRules();
          window.dispatchEvent(new Event('aurelis:ledger-updated'));
        }

        pushToast({
          title: 'Gmail financial sync complete',
          description: `${syncedList.length} record${syncedList.length === 1 ? '' : 's'} synced${
            res.gemini_used_count > 0 ? ` · ${res.gemini_used_count} AI-parsed` : ''
          }${autoCount > 0 ? ` · ${autoCount} auto-posted by rule` : ''}.`,
          variant: 'success',
        });

        if (res.gemini_error) {
          pushToast({
            title: 'AI PDF parser fallback',
            description: `${res.gemini_error}. Deterministic invoice parsing was applied.`,
            variant: 'info',
          });
        }
      } catch (err) {
        if (err instanceof GmailApiError && (err.status === 401 || err.status === 403)) {
          handleAuthExpired();
          pushToast({
            title: 'Gmail authorization required',
            description: 'Please reconnect your Google account to resume invoice & PDF syncing.',
            variant: 'error',
          });
        } else {
          const msg = err instanceof ApiError ? err.detail : err instanceof Error ? err.message : 'Unable to sync Gmail';
          pushToast({ title: 'Gmail sync failed', description: msg, variant: 'error' });
        }
      } finally {
        setSyncingEmails(false);
      }
    },
    [accessToken, syncingEmails, user, pushToast, handleAuthExpired, refreshAutoPostRules]
  );

  const connectGoogle = useCallback(
    async (autoSync = true) => {
      if (isConnectingGoogle) return;
      setIsConnectingGoogle(true);
      setAuthNotice(null);
      try {
        const fb = await loadFirebaseModule();
        const { user: fbUser, accessToken: token } = await fb.googleSignIn();
        setGoogleUser(fbUser);
        setAccessToken(token);
        setNeedsAuth(false);
        void fb.syncUserPrivateProfile(fbUser, { gmailConnected: true }).catch(() => {});

        if (fbUser.email && !alertSettings.alert_recipient_email) {
          try {
            const prefRes = await apiClient.put<{ settings: ForecastAlertSettings }>(
              '/analytics/cashflow-forecast/preferences',
              { alert_recipient_email: fbUser.email }
            );
            setAlertSettings(prefRes.settings);
          } catch {
            // Optional recipient convenience
          }
        }

        pushToast({
          title: 'Google Workspace connected',
          description: `Connected as ${fbUser.email || 'Google account'}.`,
          variant: 'success',
        });

        if (autoSync) {
          await syncFinancialEmails(token);
        }
      } catch (err) {
        const code = String((err as { code?: string })?.code || '');
        const rawMsg = err instanceof Error ? err.message : '';
        if (code !== 'auth/popup-closed-by-user') {
          const isAccessDenied =
            code.includes('access-denied') ||
            rawMsg.toLowerCase().includes('access_denied') ||
            rawMsg.toLowerCase().includes('verification') ||
            rawMsg.includes('403');
          const friendlyMsg = isAccessDenied
            ? 'Google blocked sign-in (Error 403: access_denied) because this app\'s Google OAuth consent screen is in Testing mode. Add your Gmail address under Google Cloud Console → APIs & Services → OAuth consent screen → Test users, or sign in with an already-approved tester account.'
            : rawMsg || 'Google Workspace sign-in was cancelled.';
          setAuthNotice(friendlyMsg);
          pushToast({
            title: isAccessDenied ? 'Google account not approved yet' : 'Google sign-in failed',
            description: isAccessDenied
              ? 'Add your email to Test Users in Google Cloud Console or switch to an approved Google account.'
              : friendlyMsg,
            variant: 'error',
          });
        }
      } finally {
        setIsConnectingGoogle(false);
      }
    },
    [isConnectingGoogle, alertSettings.alert_recipient_email, pushToast, syncFinancialEmails]
  );

  const disconnectGoogle = useCallback(async () => {
    try {
      const fb = await loadFirebaseModule();
      await fb.googleLogout();
    } catch {
      void loadFirebaseModule().then((fb) => fb.clearGmailAccessToken()).catch(() => {});
    }
    setGoogleUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setAuthNotice('Disconnected Google Workspace.');
    pushToast({ title: 'Google Workspace disconnected', variant: 'info' });
  }, [pushToast]);

  const updateSyncedDoc = useCallback(
    async (
      id: number,
      patch: Partial<{
        category: string;
        flow_type: 'inflow' | 'outflow';
        document_kind: 'invoice' | 'receipt' | 'confirmation';
        amount_cents: number;
        include_in_forecast: boolean;
      }>
    ) => {
      try {
        const res = await apiClient.patch<{ item: GmailSyncedDocument }>(`/gmail/synced/${id}`, patch);
        setSyncedItems((prev) => prev.map((item) => (item.id === id ? res.item : item)));
      } catch (err) {
        const msg = err instanceof ApiError ? err.detail : 'Could not update synced document';
        pushToast({ title: 'Update failed', description: msg, variant: 'error' });
      }
    },
    [pushToast]
  );

  const postSyncedToLedger = useCallback(
    async (
      id: number,
      accountId: number,
      overrides?: { title?: string; category?: string; amount_cents?: number; flow_type?: 'inflow' | 'outflow' }
    ): Promise<boolean> => {
      try {
        const res = await apiClient.post<{ synced_item: GmailSyncedDocument }>(`/gmail/synced/${id}/post-ledger`, {
          account_id: accountId,
          ...overrides,
        });
        setSyncedItems((prev) => prev.map((item) => (item.id === id ? res.synced_item : item)));
        window.dispatchEvent(new Event('aurelis:ledger-updated'));
        pushToast({
          title: 'Imported to Auvrenta ledger',
          description: `"${res.synced_item.title}" posted and reconciled into your selected account.`,
          variant: 'success',
        });
        return true;
      } catch (err) {
        const msg = err instanceof ApiError ? err.detail : 'Could not post synced item to ledger';
        pushToast({ title: 'Import failed', description: msg, variant: 'error' });
        return false;
      }
    },
    [pushToast]
  );

  const deleteSyncedDoc = useCallback(
    async (id: number) => {
      try {
        await apiClient.delete(`/gmail/synced/${id}`);
        setSyncedItems((prev) => prev.filter((item) => item.id !== id));
      } catch (err) {
        const msg = err instanceof ApiError ? err.detail : 'Could not remove synced document';
        pushToast({ title: 'Remove failed', description: msg, variant: 'error' });
      }
    },
    [pushToast]
  );

  const updateAlertSettings = useCallback(
    async (
      patch: Partial<{
        safety_threshold_cents: number;
        alert_recipient_email: string;
        auto_alert_armed: boolean;
      }>
    ) => {
      try {
        const res = await apiClient.put<{ settings: ForecastAlertSettings }>(
          '/analytics/cashflow-forecast/preferences',
          patch
        );
        setAlertSettings(res.settings);
      } catch (err) {
        const msg = err instanceof ApiError ? err.detail : 'Could not save forecast alert settings';
        pushToast({ title: 'Save failed', description: msg, variant: 'error' });
      }
    },
    [pushToast]
  );

  const sendThresholdAlertEmail = useCallback(
    async (params: { to: string; subject: string; body: string; fingerprint: string }): Promise<boolean> => {
      if (!accessToken) {
        pushToast({
          title: 'Google sign-in required',
          description: 'Sign in with Google Workspace to send reserve threshold alerts via Gmail.',
          variant: 'error',
        });
        return false;
      }
      setSendingAlert(true);
      try {
        await sendGmailMessage(accessToken, {
          to: params.to,
          subject: params.subject,
          body: params.body,
        });
        const prefRes = await apiClient.put<{ settings: ForecastAlertSettings }>(
          '/analytics/cashflow-forecast/preferences',
          {
            last_alert_fingerprint: params.fingerprint,
            last_alert_sent_at: new Date().toISOString(),
          }
        );
        setAlertSettings(prefRes.settings);
        pushToast({
          title: 'Reserve threshold alert dispatched',
          description: `Sent via Gmail to ${params.to}.`,
          variant: 'success',
        });
        return true;
      } catch (err) {
        if (err instanceof GmailApiError && (err.status === 401 || err.status === 403)) {
          handleAuthExpired();
        }
        const msg = err instanceof Error ? err.message : 'Unable to send Gmail alert';
        pushToast({ title: 'Alert send failed', description: msg, variant: 'error' });
        return false;
      } finally {
        setSendingAlert(false);
      }
    },
    [accessToken, handleAuthExpired, pushToast]
  );

  const sendInvoiceEmail = useCallback(
    async (params: {
      to: string;
      subject: string;
      body: string;
    }): Promise<{ ok: boolean; gmailMessageId?: string }> => {
      if (!accessToken) {
        pushToast({
          title: 'Google sign-in required',
          description: 'Connect your Google Workspace account to send invoices via Gmail.',
          variant: 'error',
        });
        return { ok: false };
      }
      try {
        const sent = await sendGmailMessage(accessToken, params);
        return { ok: true, gmailMessageId: sent?.id || '' };
      } catch (err) {
        if (err instanceof GmailApiError && (err.status === 401 || err.status === 403)) {
          handleAuthExpired();
        }
        const msg = err instanceof Error ? err.message : 'Unable to send invoice email via Gmail';
        pushToast({ title: 'Invoice email failed', description: msg, variant: 'error' });
        return { ok: false };
      }
    },
    [accessToken, handleAuthExpired, pushToast]
  );

  const createAutoPostRule = useCallback(
    async (payload: {
      vendor_pattern: string;
      target_account_id: number;
      default_category?: string;
      flow_type: 'inflow' | 'outflow';
      max_amount_cents: number;
      is_active?: boolean;
    }): Promise<GmailAutoPostRule | null> => {
      try {
        const res = await apiClient.post<{ rule: GmailAutoPostRule }>('/gmail/auto-post-rules', payload);
        setAutoPostRules((prev) => [res.rule, ...prev]);
        pushToast({
          title: 'Auto-post rule saved',
          description: `Future matching emails from "${res.rule.vendor_pattern}" will auto-post to ${res.rule.account_name || 'your account'}.`,
          variant: 'success',
        });
        return res.rule;
      } catch (err) {
        const msg = err instanceof ApiError ? err.detail : 'Could not create auto-post rule';
        pushToast({ title: 'Rule creation failed', description: msg, variant: 'error' });
        return null;
      }
    },
    [pushToast]
  );

  const updateAutoPostRule = useCallback(
    async (
      id: number,
      patch: Partial<{
        vendor_pattern: string;
        target_account_id: number;
        default_category: string;
        flow_type: 'inflow' | 'outflow';
        max_amount_cents: number;
        is_active: boolean;
      }>
    ) => {
      try {
        const res = await apiClient.patch<{ rule: GmailAutoPostRule }>(`/gmail/auto-post-rules/${id}`, patch);
        setAutoPostRules((prev) => prev.map((r) => (r.id === id ? res.rule : r)));
      } catch (err) {
        const msg = err instanceof ApiError ? err.detail : 'Could not update auto-post rule';
        pushToast({ title: 'Rule update failed', description: msg, variant: 'error' });
      }
    },
    [pushToast]
  );

  const deleteAutoPostRule = useCallback(
    async (id: number) => {
      try {
        await apiClient.delete(`/gmail/auto-post-rules/${id}`);
        setAutoPostRules((prev) => prev.filter((r) => r.id !== id));
        pushToast({ title: 'Auto-post rule deleted', variant: 'info' });
      } catch (err) {
        const msg = err instanceof ApiError ? err.detail : 'Could not delete auto-post rule';
        pushToast({ title: 'Delete failed', description: msg, variant: 'error' });
      }
    },
    [pushToast]
  );

  return (
    <GmailSyncContext.Provider
      value={{
        googleUser,
        accessToken,
        isCheckingAuth,
        needsAuth,
        isConnectingGoogle,
        authNotice,
        syncedItems,
        loadingSynced,
        syncingEmails,
        lastSyncedAt,
        alertSettings,
        loadingAlertSettings,
        sendingAlert,
        connectGoogle,
        disconnectGoogle,
        refreshSyncedItems,
        syncFinancialEmails,
        updateSyncedDoc,
        postSyncedToLedger,
        deleteSyncedDoc,
        updateAlertSettings,
        sendThresholdAlertEmail,
        sendInvoiceEmail,
        autoPostRules,
        loadingAutoPostRules,
        refreshAutoPostRules,
        createAutoPostRule,
        updateAutoPostRule,
        deleteAutoPostRule,
      }}
    >
      {children}
    </GmailSyncContext.Provider>
  );
}

export function useGmailSync(): GmailSyncContextValue {
  const ctx = useContext(GmailSyncContext);
  if (!ctx) {
    throw new Error('useGmailSync must be used within GmailSyncProvider');
  }
  return ctx;
}

export function useGmailSyncOptional(): GmailSyncContextValue | null {
  return useContext(GmailSyncContext) ?? null;
}
