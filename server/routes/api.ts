import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import {
  generateOpaqueToken,
  hashPasswordArgon2id,
  hashSecretToken,
  normalizeAppRole,
  normalizeEmail,
  parseCookieHeader,
  parseDeviceLabel,
  requireAuth,
  requirePermission,
  signAccessToken,
  signGeoClearanceToken,
  USER_PUBLIC_COLUMNS,
  verifyGeoClearanceToken,
  verifyPasswordAsync,
  verifySecretToken,
  verifyToken,
  type AuthenticatedRequest,
} from '../auth.ts';
import { appCache, invalidateUserAnalyticsCache } from '../cache.ts';
import { evaluateAllFeatureFlags, isFeatureFlagEnabled, listFeatureFlags, setFeatureFlag } from '../featureFlags.ts';
import { backgroundJobQueue } from '../jobQueue.ts';
import { apiLatencyTracker } from '../observability.ts';
import { fetchWithTimeout, fxRatesBreaker, listCircuitBreakerSnapshots } from '../resilience.ts';
import {
  changeRegistrationEmailChallenge,
  createSessionRecord,
  getAuthCookieOptions,
  getClientIp,
  getOtpConfig,
  getPostVerifyResetState,
  invalidatePostVerifyChallenge,
  isSameOriginCookieMutation,
  issueOtpChallenge,
  logSecurityEvent,
  resendOtpChallenge,
  revokeSessionByCookie,
  rotateRefreshSession,
  saveForgotPasswordResetToken,
  SESSION_REMEMBER_MS,
  TRUSTED_DEVICE_MS,
  verifyOtpChallenge,
  issueTrustedDevice,
} from '../otpService.ts';
import {
  getEmailDeliveryStatus,
  listDevOutboxMessages,
  sendRiskAlertEmail,
  sendSecurityAlertEmail,
  sendTestTransactionalEmail,
} from '../email.ts';
import {
  applyWebhookEventUpdate,
  getRawEmailEventById,
  listEmailDeliveryTelemetry,
  markEmailEventRetried,
  recordEmailDeliveryEvent,
  verifyEmailWebhookSignature,
} from '../emailTelemetry.ts';
import { getConfiguredRedisUrl, isRedisRequired } from '../redisOtpStore.ts';
import { createEmptyWorkspaceForUser, seedStarterWorkspaceForUser } from '../seed.ts';
import {
  buildAnalyticsSnapshot,
  buildInvestmentsSummary,
  buildRevenuePeriodSeries,
} from '../analytics.ts';
import {
  buildDemoHubSensitiveDetails,
  buildGeoBiDashboard,
  getGeoAccessPolicy,
  isAuthorizedGeoRole,
  type GeoNetworkMode,
  type RawGeoLocation,
} from '../networkBi.ts';
import {
  analyzeMonthlyCashflowAnomalies,
  buildRedactedAnomalyPromptPayload,
} from '../cashflowAnomalies.ts';
import {
  registerPaymentRoutes,
  recordPaymentStatusHistory,
  recordPaymentAuditLog,
  recordPaymentSecurityIncident,
  getOrCreatePaymentSecuritySettings,
} from './paymentsRoutes.ts';
import {
  ALLOWED_PAYMENT_CURRENCIES,
  computePaymentApprovalPayloadHash,
  computePaymentFeeCents,
  computeNextRecurringDate,
  evaluatePaymentRisk,
  generatePaymentReference,
  requiresPaymentApproval,
} from '../paymentLifecycle.ts';
import { wsManager } from '../ws.ts';
import {
  createDatabaseBackup,
  DEFAULT_BACKUP_RETENTION,
  listDatabaseBackups,
} from '../backups.ts';
import {
  purgeStaleErrorLogs,
  recordErrorLog,
} from '../errorTracking.ts';
import {
  isGeminiConfigured,
  runGeminiInteraction,
} from '../gemini.ts';
import {
  buildPortfolioAnalysisPrompt,
  buildPortfolioRiskSnapshot,
  normalizePortfolioInsightsOutput,
  PORTFOLIO_INSIGHTS_JSON_SCHEMA,
  type PortfolioAccountInput,
  type PortfolioHoldingInput,
  type PortfolioHorizon,
  type PortfolioRiskProfile,
} from '../portfolioInsights.ts';
import {
  deriveExecutivePosture,
  type ExecutiveAiBrief,
  type ExecutivePosture,
  type ExecutiveRiskSnapshot,
} from '../../src/utils/executiveSummary.ts';
import type {
  VarianceBreakdownResponse,
  VarianceCategoryDriver,
  VarianceDrillKind,
  VarianceLineItem,
} from '../../src/utils/varianceBreakdown.ts';
import {
  getWorkspaceKey,
  mergeWorkspaceOnboardingState,
  onboardingPatchSchema,
  parseOnboardingStore,
  sanitizeWorkspaceState,
} from '../onboarding.ts';
import {
  cancelAutomationJob,
  createAutomationApproval,
  decideAutomationApproval,
  emitAutomationEvent,
  executeAutomationRule,
  getAutomationEngineHealth,
  getLatestRunByAutomation,
  getOrCreateAutomationSettings,
  listAutomationApprovals,
  listAutomationEvents,
  listAutomationJobs,
  listAutomationRuns,
  recoverInterruptedAndOverdueJobs,
  retryAutomationJob,
  updateAutomationSettings,
  type AutomationRuleRow,
} from '../automationsEngine.ts';
import {
  AUTOMATION_EVENTS,
  AUTOMATION_TEMPLATES,
  computeNextRunIso,
} from '../../src/utils/automationControl.ts';
import {
  buildCsvDocument,
  calculateDeltaPct,
  calculateFinancialHealthScore,
  calculateProfitMarginPct,
  formatCentsExact,
} from '../../src/utils/finance.ts';
import { sanitizeDashboardLayout } from '../../src/utils/dashboardLayout.ts';
import { extractEmailTransactionMetadata } from '../../src/utils/gmpHelpers.ts';
import {
  buildReceivablesPortfolioRiskSummary,
  type CounterpartyInvoiceSample,
} from '../../src/utils/receivablesRisk.ts';
import {
  buildAgingReport,
  buildRecurringVendorBreakdown,
} from '../../src/utils/agingAndVendors.ts';
import {
  ALLOWED_FX_CODES,
  DEFAULT_MATRIX_CODES,
  FALLBACK_REFERENCE_RATES,
  formatFxRate,
  isValidCurrencyCode,
  NON_ECB_FX_CODES,
  summarizeFxSeries,
  type FxHistoryPoint,
  type FxHistoryResponse,
  type FxRatesResponse,
  type FxSparklinesResponse,
  type FxSparklineSeries,
} from '../../src/utils/fxConverter.ts';
import {
  evaluateFxAlert,
  shouldTriggerCooldown,
  type FxRateAlert,
  type NotificationSeverity,
} from '../../src/utils/fxAlerts.ts';
import {
  buildMonthlyCashflowDrilldown,
  type CashflowTxInput,
} from '../../src/utils/cashflowDrilldown.ts';
import {
  buildCashflowSeries,
  isValidCashflowGranularity,
  isValidCashflowTimeframe,
  timeframeFromDays,
} from '../../src/utils/cashflowChart.ts';
import {
  matchAndClassifyRows,
  parseBankCsv,
  summarizeBatchRows,
  type ReconAction,
  type ReconExistingTx,
  type ReconFlowType,
  type ReconRule,
  type ReconRuleFlow,
} from '../../src/utils/bankReconciliation.ts';
import {
  mapNotificationCategoryToKey,
  parseRichNotificationPrefs,
  shouldHoldForQuietHours,
} from '../../src/utils/notificationPrefs.ts';
import { buildPortfolioRiskAnalytics } from '../../src/utils/portfolioRisk.ts';
import {
  buildRiskAlertEmailContent,
  buildRiskAlertFingerprint,
  evaluateRiskThresholds,
  type LiveRiskMetrics,
  type RiskAlertEventLog,
  type RiskAlertSettings,
} from '../../src/utils/riskAlerts.ts';

import {
  createRateLimiter,
  validateBotShield,
} from '../middleware/security.ts';

export const apiRouter = Router();

apiRouter.use((req: AuthenticatedRequest, res: Response, next) => {
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode < 400 && req.user?.id) {
        invalidateUserAnalyticsCache(req.user.id);
      }
      return origJson(body);
    }) as Response['json'];
  }
  next();
});

interface AnalyticsInputsSnapshot {
  accounts: Array<{ id: number; name: string; account_type: string; balance_cents: number; created_at: string }>;
  transactions: Array<{
    id: number;
    account_id: number;
    account_name: string;
    reference_code: string;
    title: string;
    category: string;
    amount_cents: number;
    type: string;
    payment_method: string;
    status: string;
    description: string;
    occurred_at: string;
    created_at: string;
  }>;
  investments: Array<{
    category: string;
    quantity: number;
    avg_cost_cents: number;
    current_price_cents: number;
    created_at: string;
  }>;
}

const ANALYTICS_INPUTS_TTL_MS = 2_000;
const analyticsInputsCache = new Map<number, { expiresAt: number; data: AnalyticsInputsSnapshot }>();

function invalidateAnalyticsInputsCache(userId?: number): void {
  if (typeof userId === 'number') {
    analyticsInputsCache.delete(userId);
  } else {
    analyticsInputsCache.clear();
  }
}

// Clear per-user analytics cache synchronously after any mutating request finishes
apiRouter.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      const uid = (req as AuthenticatedRequest).user?.id;
      invalidateAnalyticsInputsCache(uid);
    });
  }
  next();
});

const otpConfig = getOtpConfig();
const generalApiRateLimiter = createRateLimiter({ windowMs: 60_000, max: 240, keyPrefix: 'api' });
const authRateLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'auth' });
const otpRateLimiter = createRateLimiter({ windowMs: 60_000, max: otpConfig.rateLimit, keyPrefix: 'otp' });
const supportRateLimiter = createRateLimiter({ windowMs: 60_000, max: 12, keyPrefix: 'support' });
const assistantRateLimiter = createRateLimiter({ windowMs: 60_000, max: 25, keyPrefix: 'assistant' });
const analyticsRateLimiter = createRateLimiter({ windowMs: 60_000, max: 120, keyPrefix: 'analytics' });
const errorReportRateLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'err-report' });

// Global API rate limit (excludes health probe)
apiRouter.use((req, res, next) => {
  if (req.path === '/health') {
    next();
    return;
  }
  generalApiRateLimiter(req, res, next);
});

export const PRIVACY_POLICY_VERSION = '2026-12-v1';

export const RETENTION_SCHEDULE = [
  { category: 'OTP Verification Challenges', window: '5 minutes (purged within 60 seconds after expiry)', basis: 'Authentication security & data minimization' },
  { category: 'Revoked & Expired Auth Sessions', window: '30 days after expiry or revocation', basis: 'Session audit trail & security protection' },
  { category: 'First-Party Route Analytics', window: '90 days rolling retention (consent-gated)', basis: 'User consent (optional analytics only)' },
  { category: 'AI Assistant Conversations', window: 'User-controlled until manual clear or account deletion', basis: 'Requested workspace utility' },
  { category: 'Consent Audit Records', window: 'Duration of account + 3 years anonymized proof', basis: 'Accountability & consent verification' },
  { category: 'Financial Ledger & Payment Records', window: 'Active workspace lifetime; statutory tax/audit retention rules apply in production', basis: 'Contractual service & accounting integrity' },
  { category: 'Redacted Error Diagnostics', window: '30 days rolling retention', basis: 'Application reliability & incident recovery' },
  { category: 'SQLite Database Snapshots', window: `Last ${DEFAULT_BACKUP_RETENTION} verified daily backups (rolling prune)`, basis: 'Disaster recovery & data integrity' },
];

export const PRIVACY_VENDORS = [
  {
    name: 'Google Gemini API (Optional AI Analysis)',
    purpose: 'Natural-language summary generation for AUVRENTA AI queries',
    data_shared: 'Minified, redacted aggregate metrics (account names & PII removed) only after explicit AI opt-in',
    personal_data_involved: false,
    processing_region: 'Configured Google Cloud / Gemini API region',
    controls: 'Explicit user opt-in (disabled by default), server-side key, data minimization, store=false',
  },
  {
    name: 'Resend / Webhook Email Provider',
    purpose: 'Transactional 6-digit OTP verification and security alert delivery',
    data_shared: 'Recipient email address, display name, workspace name, one-time code',
    personal_data_involved: true,
    processing_region: 'Email provider cloud region (US/EU depending on account config)',
    controls: 'TLS transport, DPA required for production, console dev mailbox fallback offline',
  },
  {
    name: 'OpenStreetMap / CARTO Tile Servers',
    purpose: 'Rendering geographic map tiles in Network Map',
    data_shared: 'Browser IP & standard HTTP request headers when Network Map view opens',
    personal_data_involved: false,
    processing_region: 'Global CDN edge nodes',
    controls: 'Strict CSP img-src allowlist, no account/ledger data transmitted',
  },
  {
    name: 'Google Fonts CDN',
    purpose: 'Typography assets (Manrope, Plus Jakarta Sans, JetBrains Mono)',
    data_shared: 'Browser IP & font stylesheet requests',
    personal_data_involved: false,
    processing_region: 'Global CDN edge nodes',
    controls: 'Strict CSP font-src/style-src allowlist, no cookies sent',
  },
];

export function purgeStalePrivacyRecords(): {
  expiredSessions: number;
  staleAnalytics: number;
  expiredDevices: number;
  staleErrors: number;
} {
  const s = db
    .prepare("DELETE FROM auth_sessions WHERE datetime(expires_at) < datetime('now', '-30 days') OR (revoked_at IS NOT NULL AND datetime(revoked_at) < datetime('now', '-30 days'))")
    .run();
  const a = db
    .prepare("DELETE FROM analytics_events WHERE datetime(created_at) < datetime('now', '-90 days')")
    .run();
  const d = db
    .prepare("DELETE FROM trusted_devices WHERE datetime(expires_at) < datetime('now', '-30 days') OR (revoked_at IS NOT NULL AND datetime(revoked_at) < datetime('now', '-30 days'))")
    .run();
  const staleErrors = purgeStaleErrorLogs();
  return {
    expiredSessions: Number(s.changes || 0),
    staleAnalytics: Number(a.changes || 0),
    expiredDevices: Number(d.changes || 0),
    staleErrors,
  };
}

function parsePositiveIntId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const num = Number(raw.trim());
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

function createUserNotification(
  userId: number,
  title: string,
  message: string,
  category: string,
  options?: { severity?: NotificationSeverity; action_url?: string }
): void {
  const alertKey = mapNotificationCategoryToKey(category);
  const isCriticalType = alertKey === 'security' || alertKey === 'payments';

  const userPrefsRow = db
    .prepare('SELECT notifications_enabled, notification_prefs_json, timezone FROM users WHERE id = ?')
    .get(userId) as unknown as
    | { notifications_enabled: number; notification_prefs_json: string; timezone?: string }
    | undefined;

  if (userPrefsRow) {
    const prefs = parseRichNotificationPrefs(userPrefsRow.notification_prefs_json);
    if (!prefs[alertKey]) {
      return; // User turned off this specific alert type
    }
    if (!userPrefsRow.notifications_enabled && !isCriticalType) {
      return; // Master toggle paused non-critical alerts
    }
    const now = new Date();
    const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
    const heldForQuietHours = shouldHoldForQuietHours(prefs, alertKey, nowMinutes);
    const severity = options?.severity ?? 'info';
    const actionUrl = options?.action_url ?? '';
    const res = db
      .prepare(
        'INSERT INTO notifications (user_id, title, message, category, severity, action_url, is_pinned, is_read) VALUES (?, ?, ?, ?, ?, ?, 0, 0)'
      )
      .run(userId, title, message, category, severity, actionUrl);
    if (!heldForQuietHours) {
      const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(res.lastInsertRowid));
      wsManager.broadcastToUser(userId, 'notification.created', notif);
    }
    return;
  }

  const severity = options?.severity ?? 'info';
  const actionUrl = options?.action_url ?? '';
  const res = db
    .prepare(
      'INSERT INTO notifications (user_id, title, message, category, severity, action_url, is_pinned, is_read) VALUES (?, ?, ?, ?, ?, ?, 0, 0)'
    )
    .run(userId, title, message, category, severity, actionUrl);
  const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(res.lastInsertRowid));
  wsManager.broadcastToUser(userId, 'notification.created', notif);
}

function getCurrentWorkspaceForUser(userId: number) {
  return (
    db
      .prepare('SELECT * FROM workspaces WHERE user_id = ? ORDER BY is_current DESC, id ASC LIMIT 1')
      .get(userId) as
      | { id: number; user_id: number; name: string; slug: string; role_label: string; is_current: number }
      | undefined
  ) || null;
}

function resolveOwnedLocationId(userId: number, locationId: number | null | undefined): number | null {
  if (locationId === null || locationId === undefined) return null;
  const row = db
    .prepare('SELECT id FROM workspace_locations WHERE id = ? AND user_id = ?')
    .get(locationId, userId) as { id: number } | undefined;
  return row ? row.id : null;
}

function completeAuthenticatedSession(params: {
  req: Request;
  res: Response;
  userId: number;
  email: string;
  rememberMe: boolean;
  trustDevice?: boolean;
}) {
  const session = createSessionRecord({
    userId: params.userId,
    rememberMe: params.rememberMe,
    req: params.req,
  });

  const refreshMaxAge = params.rememberMe ? SESSION_REMEMBER_MS : undefined;
  params.res.cookie('aurelis_refresh', session.cookieValue, getAuthCookieOptions(params.req, refreshMaxAge));

  if (params.trustDevice) {
    const trusted = issueTrustedDevice(params.userId, params.req);
    params.res.cookie('aurelis_trusted_device', trusted.cookieValue, getAuthCookieOptions(params.req, TRUSTED_DEVICE_MS));
  }

  const accessToken = signAccessToken(params.userId, params.email);
  const user = db.prepare(`SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE id = ?`).get(params.userId);
  const workspace = getCurrentWorkspaceForUser(params.userId);

  return {
    access_token: accessToken,
    token_type: 'bearer',
    user,
    workspace,
    session_id: session.sessionId,
    remember_me: params.rememberMe,
  };
}

// ---------- AUTH ROUTES (EMAIL-BOUND REDIS OTP + SESSION SECURITY) ----------
apiRouter.get('/auth/check-email', authRateLimiter, (req: Request, res: Response) => {
  const rawEmail = typeof req.query.email === 'string' ? normalizeEmail(req.query.email) : '';
  const validFormat = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail);
  if (!validFormat) {
    res.json({ valid: false, available: false });
    return;
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(rawEmail);
  res.json({ valid: true, available: !existing });
});

const registerSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must include both letters and numbers.'),
  confirm_password: z.string().min(1).optional(),
  full_name: z.string().min(2, 'Full name must be at least 2 characters.').max(100),
  workspace_name: z.string().min(2).max(120).optional(),
  company_name: z.string().min(2).max(120).optional(),
  remember_me: z.boolean().optional(),
});

apiRouter.post('/auth/register', otpRateLimiter, async (req: Request, res: Response) => {
  const shield = validateBotShield(req.body as Record<string, unknown>);
  if (!shield.ok) {
    res.status(400).json({ detail: shield.reason || 'Submission blocked by bot protection.' });
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid registration payload.' });
    return;
  }

  if (parsed.data.confirm_password !== undefined && parsed.data.confirm_password !== parsed.data.password) {
    res.status(422).json({ detail: 'Passwords do not match.' });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ detail: 'An account with this email already exists. Please sign in instead.' });
    return;
  }

  const fullName = parsed.data.full_name.trim();
  const workspaceName =
    parsed.data.workspace_name?.trim() || parsed.data.company_name?.trim() || 'Auvrenta Workspace';
  const passwordHash = await hashPasswordArgon2id(parsed.data.password);

  const outcome = await issueOtpChallenge({
    email,
    recipientName: fullName,
    workspaceName,
    purpose: 'register_workspace',
    payload: {
      full_name: fullName,
      company_name: workspaceName,
      password_hash: passwordHash,
      remember_me: Boolean(parsed.data.remember_me),
    },
    ipAddress: getClientIp(req),
  });

  if (!outcome.ok) {
    res.status(outcome.status).json({
      detail: outcome.detail,
      code: outcome.code,
    });
    return;
  }

  res.status(200).json(outcome.challenge);
});

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
  remember_me: z.boolean().optional(),
});

apiRouter.post('/auth/login', otpRateLimiter, async (req: Request, res: Response) => {
  const shield = validateBotShield(req.body as Record<string, unknown>);
  if (!shield.ok) {
    res.status(400).json({ detail: shield.reason || 'Submission blocked by bot protection.' });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: 'Please provide a valid email and password.' });
    return;
  }

  const submittedEmail = normalizeEmail(parsed.data.email);
  const ipAddress = getClientIp(req);
  const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(submittedEmail) as
    | (Record<string, unknown> & {
        id: number;
        email: string;
        full_name: string;
        company_name: string;
        password_hash: string;
        email_verified: number;
        account_status?: string;
      })
    | undefined;

  const passwordCheck = userRow
    ? await verifyPasswordAsync(parsed.data.password, userRow.password_hash)
    : { ok: false, needsRehash: false };

  if (!userRow || !passwordCheck.ok) {
    logSecurityEvent({
      userId: userRow?.id ?? null,
      email: submittedEmail,
      eventType: 'login_failed',
      detail: 'Invalid email or password attempt.',
      ipAddress,
    });

    // Record brute-force / suspicious repeated failed login alert after 5 failures within 15 minutes
    const recentFailuresRow = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM security_events
         WHERE email = ? AND event_type = 'login_failed' AND datetime(created_at) >= datetime('now', '-15 minutes')`
      )
      .get(submittedEmail) as { cnt: number };
    if (recentFailuresRow.cnt === 5) {
      logSecurityEvent({
        userId: userRow?.id ?? null,
        email: submittedEmail,
        eventType: 'suspicious_login_attempts',
        detail: `Repeated failed sign-in attempts (${recentFailuresRow.cnt} within 15 minutes) from ${ipAddress}.`,
        ipAddress,
      });
      if (userRow) {
        createUserNotification(
          userRow.id,
          'Suspicious Sign-In Attempts Detected',
          `${recentFailuresRow.cnt} failed sign-in attempts occurred on your account within 15 minutes (IP: ${ipAddress}).`,
          'security',
          { severity: 'warning', action_url: '/settings' }
        );
        void sendSecurityAlertEmail({
          recipientName: userRow.full_name,
          recipientEmail: normalizeEmail(userRow.email),
          title: 'Repeated Failed Sign-In Attempts',
          summary: `We detected ${recentFailuresRow.cnt} failed sign-in attempts on your Auvrenta account in the last 15 minutes from IP ${ipAddress}. If this wasn't you, consider updating your password.`,
        }).catch(() => {});
      }
    }

    res.status(401).json({ detail: 'Invalid email or password.' });
    return;
  }

  if (userRow.account_status === 'deactivated') {
    res.status(403).json({
      detail: 'This account is currently deactivated. Reactivate your account before signing in.',
      code: 'account_deactivated',
    });
    return;
  }

  const authoritativeEmail = normalizeEmail(userRow.email);
  if (authoritativeEmail !== submittedEmail) {
    res.status(401).json({ detail: 'Invalid email or password.' });
    return;
  }

  if (passwordCheck.needsRehash) {
    try {
      const upgradedHash = await hashPasswordArgon2id(parsed.data.password);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(upgradedHash, userRow.id);
    } catch {
      // Non-fatal: login still succeeds with verified legacy hash
    }
  }

  const rememberMe = Boolean(parsed.data.remember_me);

  // Sign-in always issues an email-bound OTP challenge exclusively to the permanent DB user email
  const outcome = await issueOtpChallenge({
    userId: userRow.id,
    email: authoritativeEmail,
    recipientName: userRow.full_name,
    workspaceName: userRow.company_name,
    purpose: 'login',
    payload: {
      remember_me: rememberMe,
    },
    ipAddress,
  });

  if (!outcome.ok) {
    res.status(outcome.status).json({
      detail: outcome.detail,
      code: outcome.code,
    });
    return;
  }

  res.status(200).json(outcome.challenge);
});

const verifyOtpSchema = z.object({
  challenge_token: z.string().min(8).optional(),
  challenge_id: z.string().min(8).optional(),
  otp: z.string().regex(/^\d{6}$/, 'Enter a 6-digit numeric verification code.'),
  purpose: z.enum(['register_workspace', 'login', 'forgot_password']).optional(),
  email: z.string().optional(),
  remember_me: z.boolean().optional(),
  trust_device: z.boolean().optional(),
});

apiRouter.post('/auth/verify-otp', otpRateLimiter, async (req: Request, res: Response) => {
  const parsed = verifyOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Enter a valid 6-digit code.' });
    return;
  }

  const challengeToken = (parsed.data.challenge_token || parsed.data.challenge_id || '').trim();
  if (!challengeToken) {
    res.status(422).json({ detail: 'Verification challenge token is required.' });
    return;
  }

  const ipAddress = getClientIp(req);
  const result = await verifyOtpChallenge({
    challengeToken,
    otpCode: parsed.data.otp,
    expectedPurpose: parsed.data.purpose,
    expectedEmail: parsed.data.email,
    ipAddress,
  });

  if (!result.ok) {
    res.status(result.status).json({
      detail: result.detail,
      code: result.code,
      ...(typeof result.attempts_remaining === 'number' ? { attempts_remaining: result.attempts_remaining } : {}),
    });
    return;
  }

  const { challenge, payload } = result;
  const rememberMe = parsed.data.remember_me ?? Boolean(payload.remember_me);
  const trustDevice = Boolean(parsed.data.trust_device);

  if (challenge.purpose === 'register_workspace') {
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(challenge.email);
    if (existing) {
      res.status(409).json({ detail: 'An account with this email already exists.' });
      return;
    }

    const fullName = String(payload.full_name || 'Auvrenta Member').trim();
    const companyName = String(payload.company_name || 'Auvrenta Workspace').trim();
    const passwordHash = String(payload.password_hash || '');
    const initials =
      fullName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0].toUpperCase())
        .join('') || 'AF';

    let newUserId = 0;
    try {
      db.exec('BEGIN');
      const ins = db
        .prepare(
          `INSERT INTO users (
             email, full_name, company_name, role, password_hash, avatar_initials, email_verified,
             phone, company_email, company_phone, company_address, onboarding_completed
           )
           VALUES (?, ?, ?, 'Managing Director', ?, ?, 1, '', '', '', '', 0)`
        )
        .run(challenge.email, fullName, companyName, passwordHash, initials);
      newUserId = Number(ins.lastInsertRowid);
      createEmptyWorkspaceForUser(newUserId, companyName, 'Managing Director');
      db.exec('COMMIT');
    } catch {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback if not active
      }
      logSecurityEvent({
        email: challenge.email,
        eventType: 'workspace_registration_db_failed',
        detail: 'Database write failed after single-use OTP consumption; replay remains blocked.',
        ipAddress,
      });
      res.status(503).json({
        detail: 'Unable to complete workspace creation right now. Please request a fresh verification code.',
        code: 'database_error',
      });
      return;
    }

    logSecurityEvent({
      userId: newUserId,
      email: challenge.email,
      eventType: 'workspace_registered',
      detail: `Email verified and workspace "${companyName}" created.`,
      ipAddress,
    });

    await sendSecurityAlertEmail({
      recipientName: fullName,
      recipientEmail: challenge.email,
      title: 'Workspace Activated',
      summary: `Your Auvrenta workspace "${companyName}" has been verified and activated.`,
    });

    const sessionPayload = completeAuthenticatedSession({
      req,
      res,
      userId: newUserId,
      email: challenge.email,
      rememberMe,
      trustDevice,
    });

    res.status(201).json({
      authenticated: true,
      purpose: 'register_workspace',
      ...sessionPayload,
    });
    return;
  }

  if (challenge.purpose === 'login') {
    const userRow = db
      .prepare('SELECT id, email, full_name, email_verified, account_status FROM users WHERE id = ?')
      .get(challenge.user_id) as
      | { id: number; email: string; full_name: string; email_verified: number; account_status?: string }
      | undefined;

    if (!userRow || userRow.account_status === 'deactivated') {
      res.status(401).json({ detail: 'Associated user account is unavailable.' });
      return;
    }

    try {
      if (userRow.email_verified === 0) {
        db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userRow.id);
      }
    } catch {
      res.status(503).json({
        detail: 'Unable to complete sign-in right now. Please request a fresh verification code.',
        code: 'database_error',
      });
      return;
    }

    const deviceLabel = parseDeviceLabel(
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
    );
    const priorSessionCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM auth_sessions WHERE user_id = ?').get(userRow.id) as { cnt: number }
    ).cnt;
    const knownMatch = db
      .prepare('SELECT id FROM auth_sessions WHERE user_id = ? AND ip_address = ? AND user_agent = ? LIMIT 1')
      .get(userRow.id, ipAddress, deviceLabel);
    const recentFailures = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM security_events
           WHERE email = ? AND event_type = 'login_failed' AND datetime(created_at) >= datetime('now', '-15 minutes')`
        )
        .get(normalizeEmail(userRow.email)) as { cnt: number }
    ).cnt;

    const isSuspiciousLogin = (priorSessionCount > 0 && !knownMatch) || recentFailures >= 3;
    if (isSuspiciousLogin) {
      const reasons: string[] = [];
      if (priorSessionCount > 0 && !knownMatch) reasons.push(`new device/IP (${deviceLabel} · ${ipAddress})`);
      if (recentFailures >= 3) reasons.push(`${recentFailures} recent failed password attempts`);
      const summary = `Sign-in succeeded from ${reasons.join(' after ')}.`;
      logSecurityEvent({
        userId: userRow.id,
        email: userRow.email,
        eventType: 'suspicious_login_detected',
        detail: summary,
        ipAddress,
      });
      createUserNotification(
        userRow.id,
        'New Sign-In Security Alert',
        `${summary} If this wasn't you, revoke active sessions in Settings.`,
        'security',
        { severity: 'warning', action_url: '/settings' }
      );
      void sendSecurityAlertEmail({
        recipientName: userRow.full_name,
        recipientEmail: normalizeEmail(userRow.email),
        title: 'New Sign-In Detected on Your Account',
        summary: `A sign-in to your Auvrenta account completed with unusual activity: ${summary} If you do not recognize this sign-in, change your password and review active sessions in Settings.`,
      }).catch(() => {});
    }

    logSecurityEvent({
      userId: userRow.id,
      email: userRow.email,
      eventType: 'login_otp_verified',
      detail: trustDevice
        ? 'Sign-in OTP verified and browser marked as trusted device.'
        : 'Sign-in OTP verified successfully.',
      ipAddress,
    });

    const sessionPayload = completeAuthenticatedSession({
      req,
      res,
      userId: userRow.id,
      email: userRow.email,
      rememberMe,
      trustDevice,
    });

    res.json({
      authenticated: true,
      purpose: 'login',
      ...sessionPayload,
    });
    return;
  }

  // purpose === 'forgot_password'
  const resetToken = generateOpaqueToken(24);
  const resetHash = hashSecretToken(resetToken);
  await saveForgotPasswordResetToken(challenge.challenge_id, {
    ...payload,
    reset_token_hash: resetHash,
    reset_consumed: false,
  });

  res.json({
    authenticated: false,
    verified: true,
    purpose: 'forgot_password',
    challenge_id: challenge.challenge_id,
    challenge_token: challenge.challenge_id,
    reset_token: resetToken,
  });
});

apiRouter.post('/auth/resend-otp', otpRateLimiter, async (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const challengeToken =
    typeof body.challenge_token === 'string'
      ? body.challenge_token.trim()
      : typeof body.challenge_id === 'string'
        ? body.challenge_id.trim()
        : '';

  if (!challengeToken) {
    res.status(422).json({ detail: 'Verification challenge token is required.' });
    return;
  }

  const attemptedRecipientOverride = [body.email, body.recipient, body.to, body.target_email, body.recipient_email].find(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
  const attemptedPurposeOverride = typeof body.purpose === 'string' ? body.purpose.trim() : undefined;

  const reissued = await resendOtpChallenge({
    challengeToken,
    attemptedRecipientOverride,
    attemptedPurposeOverride,
    ipAddress: getClientIp(req),
  });

  if (!reissued.ok) {
    if (reissued.retry_after_seconds) {
      res.setHeader('Retry-After', String(reissued.retry_after_seconds));
    }
    res.status(reissued.status).json({
      detail: reissued.detail,
      code: reissued.code,
      ...(reissued.retry_after_seconds ? { retry_after_seconds: reissued.retry_after_seconds } : {}),
    });
    return;
  }

  res.json(reissued.challenge);
});

const changeRegEmailSchema = z.object({
  challenge_token: z.string().min(8).optional(),
  challenge_id: z.string().min(8).optional(),
  new_email: z.string().email('Enter a valid email address.').optional(),
  email: z.string().email('Enter a valid email address.').optional(),
});

apiRouter.post('/auth/change-registration-email', otpRateLimiter, async (req: Request, res: Response) => {
  const parsed = changeRegEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Enter a valid email address.' });
    return;
  }

  const challengeToken = (parsed.data.challenge_token || parsed.data.challenge_id || '').trim();
  const nextEmail = (parsed.data.new_email || parsed.data.email || '').trim();
  if (!challengeToken || !nextEmail) {
    res.status(422).json({ detail: 'Verification challenge token and new email address are required.' });
    return;
  }

  const outcome = await changeRegistrationEmailChallenge({
    challengeToken,
    newEmail: nextEmail,
    ipAddress: getClientIp(req),
  });

  if (!outcome.ok) {
    res.status(outcome.status).json({
      detail: outcome.detail,
      code: outcome.code,
    });
    return;
  }

  res.status(200).json(outcome.challenge);
});

apiRouter.post('/auth/forgot-password', otpRateLimiter, async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    res.status(422).json({ detail: 'Enter a valid email address.' });
    return;
  }

  const user = db.prepare('SELECT id, email, full_name, company_name FROM users WHERE LOWER(email) = ?').get(email) as
    | { id: number; email: string; full_name: string; company_name: string }
    | undefined;

  if (!user) {
    logSecurityEvent({
      email,
      eventType: 'forgot_password_unknown_email',
      detail: 'Password recovery blocked because no registered account matched this email.',
      ipAddress: getClientIp(req),
    });
    res.status(404).json({
      detail: 'No account is registered with this email address. Check for typos or create a new workspace.',
      code: 'EMAIL_NOT_REGISTERED',
    });
    return;
  }

  const outcome = await issueOtpChallenge({
    userId: user.id,
    email: normalizeEmail(user.email),
    recipientName: user.full_name,
    workspaceName: user.company_name,
    purpose: 'forgot_password',
    payload: {},
    ipAddress: getClientIp(req),
  });

  if (!outcome.ok) {
    res.status(outcome.status).json({
      detail: outcome.detail,
      code: outcome.code,
    });
    return;
  }

  res.json(outcome.challenge);
});

const resetPasswordSchema = z.object({
  challenge_token: z.string().min(8).optional(),
  challenge_id: z.string().min(8).optional(),
  reset_token: z.string().min(8),
  new_password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must include letters and numbers.'),
});

apiRouter.post('/auth/reset-password', authRateLimiter, async (req: Request, res: Response) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid password reset request.' });
    return;
  }

  const challengeId = (parsed.data.challenge_token || parsed.data.challenge_id || '').trim();
  if (!challengeId) {
    res.status(422).json({ detail: 'Verification challenge token is required.' });
    return;
  }

  let state = null;
  try {
    state = await getPostVerifyResetState(challengeId);
  } catch {
    res.status(503).json({ detail: 'Email verification is temporarily unavailable.', code: 'redis_unavailable' });
    return;
  }

  if (!state || state.purpose !== 'forgot_password' || state.status !== 'consumed' || !state.user_id) {
    res.status(400).json({ detail: 'Password reset verification is invalid or expired.' });
    return;
  }

  const payload = state.payload || {};
  if (
    payload.reset_consumed === true ||
    typeof payload.reset_token_hash !== 'string' ||
    !verifySecretToken(parsed.data.reset_token, payload.reset_token_hash)
  ) {
    res.status(400).json({ detail: 'Reset token is invalid or has already been used.' });
    return;
  }

  const nextPasswordHash = await hashPasswordArgon2id(parsed.data.new_password);
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextPasswordHash, state.user_id);
    db.prepare("UPDATE auth_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(
      state.user_id
    );
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback
    }
    throw err;
  }

  try {
    await invalidatePostVerifyChallenge(state.challenge_id);
  } catch {
    // ignore cleanup failure after commit
  }

  logSecurityEvent({
    userId: state.user_id,
    email: state.email,
    eventType: 'password_reset',
    detail: 'Account password reset via email OTP; all prior sessions revoked.',
    ipAddress: getClientIp(req),
  });

  res.json({ reset: true });
});

// Non-production dev mailbox inspector ONLY (strictly disabled in production)
apiRouter.get('/auth/dev-outbox', (req: Request, res: Response) => {
  if (process.env.NODE_ENV === 'production') {
    res.status(404).json({ detail: 'Not available in production.' });
    return;
  }
  const email = typeof req.query.email === 'string' ? req.query.email : undefined;
  res.json({ messages: listDevOutboxMessages(email) });
});

apiRouter.post('/auth/demo', authRateLimiter, (req: Request, res: Response) => {
  if (process.env.ENABLE_DEMO_ACCESS === 'false') {
    res.status(403).json({ detail: 'Interactive demonstration sign-in is disabled in this environment.' });
    return;
  }

  const shield = validateBotShield(req.body as Record<string, unknown>);
  if (!shield.ok) {
    res.status(400).json({ detail: shield.reason || 'Submission blocked by bot protection.' });
    return;
  }

  const demoEmail = 'alex.mercer@aurelisfinancial.com';
  const safeUser = db
    .prepare(`SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE email = ?`)
    .get(demoEmail) as { id: number; email: string; account_status?: string } | undefined;

  if (!safeUser || safeUser.account_status === 'deactivated') {
    res.status(404).json({ detail: 'Demonstration workspace account is unavailable.' });
    return;
  }

  const sessionPayload = completeAuthenticatedSession({
    req,
    res,
    userId: safeUser.id,
    email: safeUser.email,
    rememberMe: true,
    trustDevice: false,
  });

  res.json(sessionPayload);
});

apiRouter.post('/auth/refresh', authRateLimiter, (req: Request, res: Response) => {
  if (!isSameOriginCookieMutation(req)) {
    res.status(403).json({ detail: 'Cross-origin cookie refresh rejected.' });
    return;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const rawCookie = cookies.aurelis_refresh || '';
  if (!rawCookie) {
    res.status(200).json({ authenticated: false, access_token: null, user: null });
    return;
  }

  const rotated = rotateRefreshSession(rawCookie);
  if (!rotated.ok || !rotated.userId || !rotated.newCookieValue) {
    res.clearCookie('aurelis_refresh', getAuthCookieOptions(req));
    res.status(401).json({ detail: 'Session expired or revoked. Please sign in again.' });
    return;
  }

  const user = db
    .prepare(`SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE id = ?`)
    .get(rotated.userId) as { id: number; email: string; account_status?: string } | undefined;

  if (!user || user.account_status === 'deactivated') {
    res.clearCookie('aurelis_refresh', getAuthCookieOptions(req));
    res.status(401).json({ detail: 'User account is unavailable or deactivated.' });
    return;
  }

  const maxAgeMs = rotated.rememberMe ? SESSION_REMEMBER_MS : undefined;
  res.cookie('aurelis_refresh', rotated.newCookieValue, getAuthCookieOptions(req, maxAgeMs));

  const accessToken = signAccessToken(user.id, user.email);
  const workspace = getCurrentWorkspaceForUser(user.id);
  res.json({
    authenticated: true,
    access_token: accessToken,
    token_type: 'bearer',
    user,
    workspace,
    session_id: rotated.sessionId,
    remember_me: Boolean(rotated.rememberMe),
  });
});

apiRouter.post('/auth/logout', authRateLimiter, (req: Request, res: Response) => {
  if (!isSameOriginCookieMutation(req)) {
    res.status(403).json({ detail: 'Cross-origin logout rejected.' });
    return;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  revokeSessionByCookie(cookies.aurelis_refresh);
  res.clearCookie('aurelis_refresh', getAuthCookieOptions(req));
  res.json({ status: 'logged_out' });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user, workspace: getCurrentWorkspaceForUser(req.user!.id) });
});

apiRouter.get('/auth/session', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ authenticated: true, user: req.user, workspace: getCurrentWorkspaceForUser(req.user!.id) });
});

const updateProfileSchema = z.object({
  full_name: z.string().min(2).max(100).optional(),
  company_name: z.string().min(2).max(120).optional(),
  role: z.string().min(2).max(80).optional(),
  theme_preference: z.enum(['light', 'dark', 'system']).optional(),
  currency_preference: z.enum(['USD', 'INR', 'EUR', 'GBP', 'CHF', 'JPY']).optional(),
  timezone: z.string().min(2).max(64).optional(),
  notifications_enabled: z.boolean().optional(),
  phone: z.string().max(40).optional(),
  company_email: z.string().max(120).optional(),
  company_phone: z.string().max(40).optional(),
  company_address: z.string().max(240).optional(),
  date_format: z.string().max(24).optional(),
  number_format: z.string().max(24).optional(),
  default_period: z.string().max(16).optional(),
  language: z.string().max(16).optional(),
  animation_enabled: z.boolean().optional(),
  notification_prefs_json: z.string().max(4000).optional(),
  dashboard_layout_json: z.string().max(3000).optional(),
});

apiRouter.put('/users/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid profile update.' });
    return;
  }

  const u = req.user!;
  const requestedRole = parsed.data.role?.trim();
  if (
    requestedRole !== undefined &&
    requestedRole.toLowerCase() !== u.role.toLowerCase() &&
    isAuthorizedGeoRole(requestedRole) &&
    !isAuthorizedGeoRole(u.role)
  ) {
    logSecurityEvent({
      userId: u.id,
      email: u.email,
      eventType: 'role_escalation_blocked',
      detail: `Blocked unauthorized role change attempt from "${u.role}" to "${requestedRole}".`,
      ipAddress: getClientIp(req),
    });
    res.status(403).json({ detail: 'Privileged roles can only be assigned by a workspace administrator.' });
    return;
  }

  const nextName = parsed.data.full_name?.trim() ?? u.full_name;
  const initials =
    nextName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('') || u.avatar_initials;

  const nextDashboardLayoutJson =
    parsed.data.dashboard_layout_json === undefined
      ? u.dashboard_layout_json
      : parsed.data.dashboard_layout_json.trim() === ''
        ? ''
        : JSON.stringify(sanitizeDashboardLayout(parsed.data.dashboard_layout_json));

  db.prepare(
    `UPDATE users
     SET full_name = ?, company_name = ?, role = ?, avatar_initials = ?,
         theme_preference = ?, currency_preference = ?, timezone = ?, notifications_enabled = ?,
         phone = ?, company_email = ?, company_phone = ?, company_address = ?,
         date_format = ?, number_format = ?, default_period = ?, language = ?,
         animation_enabled = ?, notification_prefs_json = ?, dashboard_layout_json = ?
     WHERE id = ?`
  ).run(
    nextName,
    parsed.data.company_name?.trim() ?? u.company_name,
    requestedRole ?? u.role,
    initials,
    parsed.data.theme_preference ?? u.theme_preference,
    parsed.data.currency_preference ?? u.currency_preference,
    parsed.data.timezone ?? u.timezone,
    parsed.data.notifications_enabled === undefined ? u.notifications_enabled : parsed.data.notifications_enabled ? 1 : 0,
    parsed.data.phone ?? u.phone,
    parsed.data.company_email ?? u.company_email,
    parsed.data.company_phone ?? u.company_phone,
    parsed.data.company_address ?? u.company_address,
    parsed.data.date_format ?? u.date_format,
    parsed.data.number_format ?? u.number_format,
    parsed.data.default_period ?? u.default_period,
    parsed.data.language ?? u.language,
    parsed.data.animation_enabled === undefined ? u.animation_enabled : parsed.data.animation_enabled ? 1 : 0,
    parsed.data.notification_prefs_json ?? u.notification_prefs_json,
    nextDashboardLayoutJson,
    u.id
  );

  const updated = db
    .prepare(`SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE id = ?`)
    .get(u.id);
  res.json({ user: updated });
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z
    .string()
    .min(8, 'New password must be at least 8 characters.')
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'New password must include both letters and numbers.'),
});

apiRouter.post('/auth/change-password', authRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid password update.' });
    return;
  }

  const row = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user!.id) as
    | { id: number; password_hash: string }
    | undefined;
  const check = row ? await verifyPasswordAsync(parsed.data.current_password, row.password_hash) : { ok: false, needsRehash: false };
  if (!row || !check.ok) {
    logSecurityEvent({
      userId: req.user!.id,
      email: req.user!.email,
      eventType: 'password_change_failed',
      detail: 'Password change rejected due to incorrect current password.',
      ipAddress: getClientIp(req),
    });
    res.status(401).json({ detail: 'Current password is incorrect.' });
    return;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const currentSessionId = cookies.aurelis_refresh ? cookies.aurelis_refresh.split('.')[0] : '';
  const nextPasswordHash = await hashPasswordArgon2id(parsed.data.new_password);

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      nextPasswordHash,
      req.user!.id
    );
    db.prepare(
      "UPDATE auth_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL AND session_id != ?"
    ).run(req.user!.id, currentSessionId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logSecurityEvent({
    userId: req.user!.id,
    email: req.user!.email,
    eventType: 'password_changed',
    detail: 'Account password updated; other active sessions revoked.',
    ipAddress: getClientIp(req),
  });
  createUserNotification(
    req.user!.id,
    'Password Updated',
    'Your account password was changed and other sessions were signed out.',
    'security'
  );
  res.json({ updated: true });
});

apiRouter.get('/users/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const accounts = db.prepare('SELECT * FROM accounts WHERE user_id = ?').all(req.user!.id);
  const transactions = db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY occurred_at DESC').all(req.user!.id);
  const payments = db.prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  const budgets = db.prepare('SELECT * FROM budgets WHERE user_id = ?').all(req.user!.id);
  const tasks = db.prepare('SELECT * FROM workspace_tasks WHERE user_id = ?').all(req.user!.id);
  const supportTickets = db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  const consents = db
    .prepare('SELECT id, category, choice, policy_version, method, created_at FROM privacy_consents WHERE user_id = ? ORDER BY id DESC LIMIT 100')
    .all(req.user!.id);

  logSecurityEvent({
    userId: req.user!.id,
    email: req.user!.email,
    eventType: 'data_export_json',
    detail: 'Authenticated user exported personal & workspace JSON archive.',
    ipAddress: getClientIp(req),
  });

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="auvrenta-records-export.json"');
  res.json({
    exported_at: new Date().toISOString(),
    user: req.user,
    accounts,
    transactions,
    payments,
    budgets,
    workspace_tasks: tasks,
    support_tickets: supportTickets,
    privacy_consents: consents,
  });
});

apiRouter.post('/users/reset-demo', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const u = req.user!;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM transactions WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM payments WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM accounts WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM investments WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM watchlist WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM clients WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM budgets WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM notifications WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM automations WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM workspace_tasks WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM workspace_locations WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM ai_anomaly_briefs WHERE user_id = ?').run(u.id);
    seedStarterWorkspaceForUser(u.id, u.full_name, u.avatar_initials);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json({ reset: true });
});

// ---------- ACCOUNTS ----------
const accountSchema = z.object({
  name: z.string().min(2).max(100),
  account_type: z.enum(['savings', 'current', 'investment', 'fixed_deposit', 'credit']),
  currency: z.string().min(3).max(3).default('USD'),
  balance_cents: z.number().int(),
  status: z.enum(['active', 'frozen', 'closed']).default('active'),
  institution: z.string().min(2).max(100).default('Auvrenta Treasury Vault'),
  location_id: z.number().int().positive().nullable().optional(),
});

apiRouter.get('/accounts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM accounts WHERE user_id = ? ORDER BY id ASC')
    .all(req.user!.id);
  res.json({ accounts: rows });
});

apiRouter.post('/accounts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = accountSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid account payload.' });
    return;
  }

  let locationId: number | null = null;
  if (parsed.data.location_id !== undefined && parsed.data.location_id !== null) {
    locationId = resolveOwnedLocationId(req.user!.id, parsed.data.location_id);
    if (!locationId) {
      res.status(404).json({ detail: 'Selected geographic hub was not found in your workspace.' });
      return;
    }
  }

  const acctNum = `AUR-${Math.floor(1000 + Math.random() * 9000)}-${Math.floor(1000 + Math.random() * 9000)}`;
  const result = db
    .prepare(
      `INSERT INTO accounts (user_id, name, account_number, account_type, currency, balance_cents, status, institution, location_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      parsed.data.name.trim(),
      acctNum,
      parsed.data.account_type,
      parsed.data.currency.toUpperCase(),
      parsed.data.balance_cents,
      parsed.data.status,
      parsed.data.institution.trim(),
      locationId
    );

  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(result.lastInsertRowid));
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', account);
  createUserNotification(
    req.user!.id,
    'Account Provisioned',
    `${parsed.data.name.trim()} (${acctNum}) initialized with ${formatCentsExact(parsed.data.balance_cents)}.`,
    'account'
  );
  res.status(201).json({ account });
});

apiRouter.get('/accounts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid account identifier.' });
    return;
  }
  const account = db
    .prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as { id: number; balance_cents: number } | undefined;

  if (!account) {
    res.status(404).json({ detail: 'Account not found.' });
    return;
  }

  const transactions = db
    .prepare('SELECT * FROM transactions WHERE account_id = ? AND user_id = ? ORDER BY occurred_at DESC LIMIT 30')
    .all(id, req.user!.id) as Array<{ amount_cents: number; type: string; occurred_at: string }>;

  // Build balance history stepping backwards from current balance
  let running = account.balance_cents;
  const history = [...transactions]
    .map((tx) => {
      const point = { date: tx.occurred_at.slice(0, 10), balance_cents: running };
      if (tx.type === 'income' || tx.type === 'deposit') running -= tx.amount_cents;
      else if (tx.type === 'expense' || tx.type === 'withdrawal') running += tx.amount_cents;
      return point;
    })
    .reverse();

  res.json({ account, transactions, history });
});

apiRouter.put('/accounts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid account identifier.' });
    return;
  }
  const existing = db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Account not found.' });
    return;
  }

  const parsed = accountSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid account update.' });
    return;
  }

  let nextLocationId = (existing.location_id as number | null | undefined) ?? null;
  if (parsed.data.location_id !== undefined) {
    if (parsed.data.location_id === null) {
      nextLocationId = null;
    } else {
      const resolved = resolveOwnedLocationId(req.user!.id, parsed.data.location_id);
      if (!resolved) {
        res.status(404).json({ detail: 'Selected geographic hub was not found in your workspace.' });
        return;
      }
      nextLocationId = resolved;
    }
  }

  db.prepare(
    `UPDATE accounts
     SET name = ?, account_type = ?, currency = ?, balance_cents = ?, status = ?, institution = ?, location_id = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.name?.trim() ?? String(existing.name),
    parsed.data.account_type ?? String(existing.account_type),
    parsed.data.currency?.toUpperCase() ?? String(existing.currency),
    parsed.data.balance_cents ?? Number(existing.balance_cents),
    parsed.data.status ?? String(existing.status),
    parsed.data.institution?.trim() ?? String(existing.institution),
    nextLocationId,
    id,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updated);
  res.json({ account: updated });
});

apiRouter.delete('/accounts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid account identifier.' });
    return;
  }
  const resDel = db.prepare('DELETE FROM accounts WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (resDel.changes === 0) {
    res.status(404).json({ detail: 'Account not found.' });
    return;
  }
  res.json({ deleted: true, id });
});

apiRouter.get('/accounts/:id/statement', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid account identifier.' });
    return;
  }
  const account = db
    .prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as { id: number; name: string; account_number: string } | undefined;
  if (!account) {
    res.status(404).json({ detail: 'Account not found.' });
    return;
  }
  const txs = db
    .prepare('SELECT reference_code, occurred_at, title, category, type, payment_method, status, amount_cents FROM transactions WHERE account_id = ? AND user_id = ? ORDER BY occurred_at DESC')
    .all(id, req.user!.id) as Array<Record<string, unknown>>;

  const csv = buildCsvDocument(
    ['Reference', 'Date', 'Title', 'Category', 'Type', 'Method', 'Status', 'Amount (USD)'],
    txs.map((t) => [
      String(t.reference_code),
      String(t.occurred_at).slice(0, 10),
      String(t.title),
      String(t.category),
      String(t.type),
      String(t.payment_method),
      String(t.status),
      (Number(t.amount_cents) / 100).toFixed(2),
    ])
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="statement-${account.account_number}.csv"`);
  res.send(csv);
});

// ---------- TRANSACTIONS ----------
const txCreateSchema = z.object({
  account_id: z.number().int().positive(),
  title: z.string().min(2).max(160),
  category: z.string().min(2).max(60),
  amount_cents: z.number().int().positive(),
  type: z.enum(['income', 'expense', 'transfer', 'investment', 'withdrawal', 'deposit']),
  payment_method: z.string().min(2).max(60).default('Wire Transfer'),
  status: z.enum(['completed', 'pending', 'failed', 'processing']).default('completed'),
  description: z.string().max(500).default(''),
  occurred_at: z.string().optional(),
});

function applyAccountDelta(accountId: number, type: string, status: string, amountCents: number, reverse = false): void {
  if (status !== 'completed') return;
  const sign = type === 'income' || type === 'deposit' ? 1 : type === 'expense' || type === 'withdrawal' ? -1 : 0;
  if (sign === 0) return;
  const delta = amountCents * sign * (reverse ? -1 : 1);
  db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ?").run(
    delta,
    accountId
  );
}

apiRouter.get('/transactions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const type = typeof req.query.type === 'string' ? req.query.type : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const accountId = req.query.account_id ? Number(req.query.account_id) : null;
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'date_desc';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 15)));
  const offset = (page - 1) * limit;

  const clauses = ['t.user_id = ?'];
  const params: Array<string | number> = [req.user!.id];

  if (search) {
    clauses.push('(LOWER(t.title) LIKE ? OR LOWER(t.reference_code) LIKE ? OR LOWER(t.category) LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (type && type !== 'all') {
    clauses.push('t.type = ?');
    params.push(type);
  }
  if (status && status !== 'all') {
    clauses.push('t.status = ?');
    params.push(status);
  }
  if (category && category !== 'all') {
    clauses.push('t.category = ?');
    params.push(category);
  }
  if (accountId) {
    clauses.push('t.account_id = ?');
    params.push(accountId);
  }

  const whereSql = clauses.join(' AND ');
  const orderMap: Record<string, string> = {
    date_desc: 't.occurred_at DESC, t.id DESC',
    date_asc: 't.occurred_at ASC, t.id ASC',
    amount_desc: 't.amount_cents DESC',
    amount_asc: 't.amount_cents ASC',
  };
  const orderBy = orderMap[sort] || orderMap.date_desc;

  const totalRow = db
    .prepare(`SELECT COUNT(*) as total FROM transactions t WHERE ${whereSql}`)
    .get(...params) as { total: number };

  const rows = db
    .prepare(
      `SELECT t.*, a.name as account_name
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  res.json({
    transactions: rows,
    pagination: {
      total: totalRow.total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(totalRow.total / limit)),
    },
  });
});

apiRouter.post('/transactions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = txCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid transaction payload.' });
    return;
  }

  const acct = db
    .prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?')
    .get(parsed.data.account_id, req.user!.id);
  if (!acct) {
    res.status(404).json({ detail: 'Target account not found.' });
    return;
  }

  const refCode = `TXN-${Math.floor(10000 + Math.random() * 89999)}`;
  const occurredAt = parsed.data.occurred_at || new Date().toISOString();

  let newTxId = 0;
  db.exec('BEGIN');
  try {
    const result = db
      .prepare(
        `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user!.id,
        parsed.data.account_id,
        refCode,
        parsed.data.title.trim(),
        parsed.data.category.trim(),
        parsed.data.amount_cents,
        parsed.data.type,
        parsed.data.payment_method,
        parsed.data.status,
        parsed.data.description,
        occurredAt
      );
    newTxId = Number(result.lastInsertRowid);
    applyAccountDelta(parsed.data.account_id, parsed.data.type, parsed.data.status, parsed.data.amount_cents);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const tx = db
    .prepare(
      `SELECT t.*, a.name as account_name
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.id = ?`
    )
    .get(newTxId);
  const updatedAccount = db.prepare('SELECT * FROM accounts WHERE id = ?').get(parsed.data.account_id);

  wsManager.broadcastToUser(req.user!.id, 'transaction.created', tx);
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAccount);
  try {
    const evtRes = emitAutomationEvent({
      userId: req.user!.id,
      eventName: 'transaction.created',
      payload: {
        transaction_id: newTxId,
        type: parsed.data.type,
        category: parsed.data.category,
        amount_cents: parsed.data.amount_cents,
      },
      idempotencyKey: `tx-created:${req.user!.id}:${newTxId}`,
    });
    if (evtRes.runs.length > 0) {
      wsManager.broadcastToUser(req.user!.id, 'automation.executed', { event: 'transaction.created', count: evtRes.runs.length });
    }
    emitAutomationEvent({
      userId: req.user!.id,
      eventName: 'account.balance_updated',
      payload: { account_id: parsed.data.account_id },
      idempotencyKey: `acct-bal:${req.user!.id}:${parsed.data.account_id}:tx-${newTxId}`,
    });
  } catch {
    // Non-fatal event hook
  }
  createUserNotification(
    req.user!.id,
    'Transaction Recorded',
    `${parsed.data.title.trim()} (${formatCentsExact(parsed.data.amount_cents)}) recorded as ${parsed.data.status}.`,
    'transaction'
  );

  res.status(201).json({ transaction: tx, account: updatedAccount });
});

apiRouter.get('/transactions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid transaction identifier.' });
    return;
  }
  const tx = db
    .prepare(
      `SELECT t.*, a.name as account_name
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.id = ? AND t.user_id = ?`
    )
    .get(id, req.user!.id);
  if (!tx) {
    res.status(404).json({ detail: 'Transaction not found.' });
    return;
  }
  res.json({ transaction: tx });
});

apiRouter.put('/transactions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid transaction identifier.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as
    | {
        id: number;
        account_id: number;
        title: string;
        category: string;
        amount_cents: number;
        type: string;
        payment_method: string;
        status: string;
        description: string;
        occurred_at: string;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Transaction not found.' });
    return;
  }

  const parsed = txCreateSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid transaction update.' });
    return;
  }

  const nextAccountId = parsed.data.account_id ?? existing.account_id;
  if (nextAccountId !== existing.account_id) {
    const targetAcct = db
      .prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?')
      .get(nextAccountId, req.user!.id);
    if (!targetAcct) {
      res.status(404).json({ detail: 'Target account not found.' });
      return;
    }
  }

  const nextType = parsed.data.type ?? existing.type;
  const nextStatus = parsed.data.status ?? existing.status;
  const nextAmount = parsed.data.amount_cents ?? existing.amount_cents;

  db.exec('BEGIN');
  try {
    applyAccountDelta(existing.account_id, existing.type, existing.status, existing.amount_cents, true);
    db.prepare(
      `UPDATE transactions
       SET account_id = ?, title = ?, category = ?, amount_cents = ?, type = ?, payment_method = ?, status = ?, description = ?, occurred_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      nextAccountId,
      parsed.data.title?.trim() ?? existing.title,
      parsed.data.category?.trim() ?? existing.category,
      nextAmount,
      nextType,
      parsed.data.payment_method ?? existing.payment_method,
      nextStatus,
      parsed.data.description ?? existing.description,
      parsed.data.occurred_at ?? existing.occurred_at,
      id,
      req.user!.id
    );
    applyAccountDelta(nextAccountId, nextType, nextStatus, nextAmount, false);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = db
    .prepare(
      `SELECT t.*, a.name as account_name
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.id = ?`
    )
    .get(id);
  const updatedAccount = db.prepare('SELECT * FROM accounts WHERE id = ?').get(nextAccountId);

  wsManager.broadcastToUser(req.user!.id, 'transaction.updated', updated);
  if (nextStatus !== existing.status) {
    wsManager.broadcastToUser(req.user!.id, 'transaction.status_changed', updated);
  }
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAccount);
  res.json({ transaction: updated, account: updatedAccount });
});

apiRouter.delete('/transactions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid transaction identifier.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as
    | { id: number; account_id: number; type: string; status: string; amount_cents: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Transaction not found.' });
    return;
  }

  db.exec('BEGIN');
  try {
    applyAccountDelta(existing.account_id, existing.type, existing.status, existing.amount_cents, true);
    db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updatedAccount = db.prepare('SELECT * FROM accounts WHERE id = ?').get(existing.account_id);
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAccount);
  res.json({ deleted: true, id });
});

// ---------- PAYMENTS & TRANSFERS ----------
const paymentCreateSchema = z.object({
  from_account_id: z.number().int().positive(),
  to_account_id: z.number().int().positive().nullable().optional(),
  beneficiary_id: z.number().int().positive().nullable().optional(),
  payment_method_id: z.number().int().positive().nullable().optional(),
  recipient_name: z.string().min(2).max(120),
  recipient_reference: z.string().min(2).max(100),
  payment_type: z.enum(['send', 'receive', 'internal_transfer', 'scheduled', 'recurring']),
  amount_cents: z.number().int().positive().max(100_000_000_000),
  currency: z.enum(ALLOWED_PAYMENT_CURRENCIES).default('USD'),
  purpose: z.string().max(120).default('General Payment'),
  payment_method: z.string().max(80).default('Simulated Wire'),
  frequency: z.enum(['once', 'daily', 'weekly', 'monthly', 'quarterly']).default('once'),
  scheduled_date: z.string().min(4),
  max_executions: z.number().int().min(1).max(120).nullable().optional(),
  idempotency_key: z.string().min(4).max(120).optional(),
  notes: z.string().max(400).default(''),
});

apiRouter.get('/payments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const { status, payment_type, search } = req.query;
  const conditions: string[] = ['p.user_id = ?'];
  const params: Array<string | number> = [req.user!.id];

  if (typeof status === 'string' && status && status !== 'all') {
    conditions.push('p.status = ?');
    params.push(status);
  }
  if (typeof payment_type === 'string' && payment_type && payment_type !== 'all') {
    conditions.push('p.payment_type = ?');
    params.push(payment_type);
  }
  if (typeof search === 'string' && search.trim()) {
    const like = `%${search.trim().toLowerCase()}%`;
    conditions.push(
      '(LOWER(p.recipient_name) LIKE ? OR LOWER(p.recipient_reference) LIKE ? OR LOWER(COALESCE(p.payment_reference, \'\')) LIKE ? OR LOWER(COALESCE(p.purpose, \'\')) LIKE ?)'
    );
    params.push(like, like, like, like);
  }

  const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 100;
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.round(rawLimit))) : 100;
  const rawPage = req.query.page !== undefined ? Number(req.query.page) : 1;
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.round(rawPage)) : 1;
  const offset = req.query.offset !== undefined ? Math.max(0, Math.round(Number(req.query.offset) || 0)) : (page - 1) * limit;

  const totalRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM payments p WHERE ${conditions.join(' AND ')}`)
    .get(...params) as { cnt: number };
  const total = Number(totalRow?.cnt || 0);

  const rows = db
    .prepare(
      `SELECT p.*, fa.name as from_account_name, ta.name as to_account_name
       FROM payments p
       JOIN accounts fa ON fa.id = p.from_account_id
       LEFT JOIN accounts ta ON ta.id = p.to_account_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  const hasMore = offset + rows.length < total;
  res.json({
    payments: rows,
    pagination: {
      page,
      limit,
      offset,
      total,
      has_more: hasMore,
      next_offset: hasMore ? offset + rows.length : null,
    },
  });
});

registerPaymentRoutes(apiRouter, {
  createUserNotification: (userId, title, message, type, opts) => {
    createUserNotification(userId, title, message, type || 'payment', {
      severity: opts?.severity === 'success' ? 'info' : opts?.severity,
      action_url: opts?.actionUrl,
    });
  },
  parsePositiveIntId,
});

apiRouter.post('/payments', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
  const parsed = paymentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid payment payload.' });
    return;
  }

  const headerIdempotencyKey =
    typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : '';
  const idempotencyKey = (headerIdempotencyKey || parsed.data.idempotency_key || '').slice(0, 120) || null;

  if (idempotencyKey) {
    const existingByKey = db
      .prepare(
        `SELECT p.*, fa.name as from_account_name, ta.name as to_account_name
         FROM payments p
         JOIN accounts fa ON fa.id = p.from_account_id
         LEFT JOIN accounts ta ON ta.id = p.to_account_id
         WHERE p.user_id = ? AND p.idempotency_key = ?`
      )
      .get(req.user!.id, idempotencyKey);
    if (existingByKey) {
      res.status(200).json({ payment: existingByKey, idempotent_replay: true });
      return;
    }
  }

  const fromAcct = db
    .prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?')
    .get(parsed.data.from_account_id, req.user!.id) as
    | { id: number; name: string; status: string; balance_cents: number }
    | undefined;
  if (!fromAcct) {
    res.status(404).json({ detail: 'Source account not found.' });
    return;
  }
  if (fromAcct.status !== 'active') {
    res.status(400).json({ detail: `Source account (${fromAcct.name}) is ${fromAcct.status} and cannot process payments.` });
    return;
  }

  let toAcct: { id: number; name: string; status: string } | undefined;
  if (parsed.data.to_account_id) {
    toAcct = db
      .prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?')
      .get(parsed.data.to_account_id, req.user!.id) as { id: number; name: string; status: string } | undefined;
    if (!toAcct) {
      res.status(404).json({ detail: 'Destination account not found.' });
      return;
    }
    if (toAcct.id === fromAcct.id) {
      res.status(400).json({ detail: 'Source and destination accounts must be different.' });
      return;
    }
    if (toAcct.status === 'closed') {
      res.status(400).json({ detail: 'Destination account is closed.' });
      return;
    }
  }

  let beneficiaryVerificationStatus: string | null = null;
  if (parsed.data.beneficiary_id) {
    const ben = db
      .prepare('SELECT id, verification_status FROM beneficiaries WHERE id = ? AND user_id = ?')
      .get(parsed.data.beneficiary_id, req.user!.id) as { id: number; verification_status: string } | undefined;
    if (!ben) {
      res.status(404).json({ detail: 'Selected beneficiary not found.' });
      return;
    }
    beneficiaryVerificationStatus = ben.verification_status;
  }

  if (parsed.data.payment_method_id) {
    const pm = db
      .prepare('SELECT id FROM payment_methods WHERE id = ? AND user_id = ?')
      .get(parsed.data.payment_method_id, req.user!.id);
    if (!pm) {
      res.status(404).json({ detail: 'Selected payment method not found.' });
      return;
    }
  }

  const securitySettings = getOrCreatePaymentSecuritySettings(req.user!.id);
  const feeCents = computePaymentFeeCents(
    parsed.data.amount_cents,
    parsed.data.payment_type,
    parsed.data.payment_method
  );
  const totalDebitCents = parsed.data.payment_type === 'receive' ? 0 : parsed.data.amount_cents + feeCents;

  // Duplicate submission protection window (when idempotency key did not already match)
  const dupWindow = Math.max(0, Number(securitySettings.block_duplicate_window_seconds || 0));
  if (dupWindow > 0) {
    const recentDup = db
      .prepare(
        `SELECT id, payment_reference
         FROM payments
         WHERE user_id = ?
           AND from_account_id = ?
           AND payment_type = ?
           AND amount_cents = ?
           AND LOWER(recipient_name) = LOWER(?)
           AND LOWER(recipient_reference) = LOWER(?)
           AND status NOT IN ('cancelled', 'failed')
           AND created_at >= datetime('now', '-' || ? || ' seconds')
         LIMIT 1`
      )
      .get(
        req.user!.id,
        parsed.data.from_account_id,
        parsed.data.payment_type,
        parsed.data.amount_cents,
        parsed.data.recipient_name.trim(),
        parsed.data.recipient_reference.trim(),
        dupWindow
      ) as { id: number; payment_reference: string } | undefined;

    if (recentDup) {
      recordPaymentAuditLog({
        userId: req.user!.id,
        entityType: 'payment',
        entityId: recentDup.payment_reference,
        action: 'payment.duplicate_blocked',
        summary: `Blocked suspected duplicate submission matching ${recentDup.payment_reference} within ${dupWindow}s window`,
        actorName: req.user!.full_name || req.user!.email,
        actorRole: normalizeAppRole(req.user!.role),
        ipAddress: getClientIp(req),
        outcome: 'blocked',
      });
      res.status(409).json({
        code: 'DUPLICATE_PAYMENT_BLOCKED',
        detail: `Duplicate payment blocked within ${dupWindow}s safety window (matches ${recentDup.payment_reference}). Use a fresh Idempotency-Key only if a second payment is intentional.`,
      });
      return;
    }
  }

  let spentTodayCents = 0;
  if (parsed.data.payment_type !== 'receive') {
    if (parsed.data.amount_cents > securitySettings.single_tx_limit_cents) {
      res.status(400).json({
        detail: `Amount exceeds your single-transaction security limit (${formatCentsExact(securitySettings.single_tx_limit_cents)}).`,
      });
      return;
    }
    const spentTodayRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) as total_cents
         FROM payments
         WHERE user_id = ?
           AND payment_type != 'receive'
           AND status IN ('completed', 'processing', 'awaiting_approval', 'partially_refunded')
           AND date(created_at) = date('now')`
      )
      .get(req.user!.id) as { total_cents: number } | undefined;
    spentTodayCents = Number(spentTodayRow?.total_cents || 0);
    if (spentTodayCents + parsed.data.amount_cents > securitySettings.daily_limit_cents) {
      res.status(400).json({
        detail: `Amount exceeds your remaining daily payment limit (${formatCentsExact(Math.max(0, securitySettings.daily_limit_cents - spentTodayCents))} left today).`,
      });
      return;
    }
  }

  const recentAttemptsRow = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM payments
       WHERE user_id = ? AND created_at >= datetime('now', '-10 minutes')`
    )
    .get(req.user!.id) as { cnt: number };
  const recentFailedRow = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM payments
       WHERE user_id = ? AND status = 'failed' AND created_at >= datetime('now', '-24 hours')`
    )
    .get(req.user!.id) as { cnt: number };

  const risk = evaluatePaymentRisk({
    paymentType: parsed.data.payment_type,
    amountCents: parsed.data.amount_cents,
    singleTxLimitCents: securitySettings.single_tx_limit_cents,
    dailyLimitCents: securitySettings.daily_limit_cents,
    spentTodayCents,
    approvalThresholdCents: securitySettings.approval_threshold_cents,
    beneficiaryVerificationStatus,
    recentAttemptsCount: Number(recentAttemptsRow?.cnt || 0),
    recentFailedCount: Number(recentFailedRow?.cnt || 0),
  });

  const needsApprovalByThreshold = requiresPaymentApproval({
    paymentType: parsed.data.payment_type,
    amountCents: parsed.data.amount_cents,
    approvalThresholdCents: securitySettings.approval_threshold_cents,
    requireApprovalAboveThreshold: Boolean(securitySettings.require_approval_above_threshold),
  });
  const needsApproval = needsApprovalByThreshold || risk.requiresHold;

  const isScheduled = parsed.data.payment_type === 'scheduled' || parsed.data.payment_type === 'recurring';
  const status = needsApproval ? 'awaiting_approval' : isScheduled ? 'scheduled' : 'completed';
  const approvalStatus = needsApproval ? 'pending' : 'not_required';

  if (status === 'completed' && parsed.data.payment_type !== 'receive' && fromAcct.balance_cents < totalDebitCents) {
    res.status(400).json({ detail: 'Insufficient source account balance for this disbursement (including fee).' });
    return;
  }

  const paymentReference = generatePaymentReference('PAY');
  const approvalPayloadHash = needsApproval
    ? computePaymentApprovalPayloadHash({
        fromAccountId: parsed.data.from_account_id,
        toAccountId: parsed.data.to_account_id ?? null,
        paymentType: parsed.data.payment_type,
        amountCents: parsed.data.amount_cents,
        currency: parsed.data.currency,
        recipientName: parsed.data.recipient_name.trim(),
        recipientReference: parsed.data.recipient_reference.trim(),
        paymentMethod: parsed.data.payment_method.trim() || 'Simulated Wire',
      })
    : '';
  let paymentId = 0;
  let approvalId: number | null = null;
  let approvalReference = '';
  db.exec('BEGIN');
  try {
    const resPay = db
      .prepare(
        `INSERT INTO payments (
          user_id, from_account_id, to_account_id, beneficiary_id, payment_method_id,
          recipient_name, recipient_reference, payment_type, amount_cents,
          frequency, scheduled_date, status, notes, is_simulated,
          payment_reference, currency, purpose, payment_method, fee_cents,
          idempotency_key, provider, provider_reference, refunded_cents,
          requires_approval, approval_status, max_executions, completed_executions, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, 'demo', ?, 0, ?, ?, ?, 0, datetime('now'))`
      )
      .run(
        req.user!.id,
        parsed.data.from_account_id,
        parsed.data.to_account_id ?? null,
        parsed.data.beneficiary_id ?? null,
        parsed.data.payment_method_id ?? null,
        parsed.data.recipient_name.trim(),
        parsed.data.recipient_reference.trim(),
        parsed.data.payment_type,
        parsed.data.amount_cents,
        parsed.data.frequency,
        parsed.data.scheduled_date,
        status,
        parsed.data.notes,
        paymentReference,
        parsed.data.currency,
        parsed.data.purpose.trim() || 'General Payment',
        parsed.data.payment_method.trim() || 'Simulated Wire',
        feeCents,
        idempotencyKey,
        `DEMO-${paymentReference}`,
        needsApproval ? 1 : 0,
        approvalStatus,
        parsed.data.max_executions ?? null
      );
    paymentId = Number(resPay.lastInsertRowid);

    recordPaymentStatusHistory({
      paymentId,
      userId: req.user!.id,
      fromStatus: 'initiated',
      toStatus: status,
      actorName: req.user!.full_name || req.user!.email,
      reason: needsApproval
        ? `Routed to approval queue (threshold ${formatCentsExact(securitySettings.approval_threshold_cents)})`
        : isScheduled
        ? `Scheduled for ${parsed.data.scheduled_date} (demo mode)`
        : 'Executed immediately in demo mode',
    });

    if (needsApproval) {
      approvalReference = generatePaymentReference('APR');
      const expiresIso = new Date(Date.now() + 7 * 86400_000).toISOString();
      const decisionReason = risk.requiresHold && !needsApprovalByThreshold
        ? `Risk-held (${risk.level.toUpperCase()}, score ${risk.score}): ${risk.reasons.join(' ')}`
        : `Amount ${formatCentsExact(parsed.data.amount_cents)} meets or exceeds approval threshold (${formatCentsExact(securitySettings.approval_threshold_cents)}).`;
      const apprRes = db
        .prepare(
          `INSERT INTO payment_approvals (
             user_id, payment_id, approval_reference, initiator_name, beneficiary_name,
             amount_cents, currency, purpose, status, decision_reason,
             payload_hash, risk_level, risk_reasons_json, expires_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`
        )
        .run(
          req.user!.id,
          paymentId,
          approvalReference,
          req.user!.full_name || req.user!.email,
          parsed.data.recipient_name.trim(),
          parsed.data.amount_cents,
          parsed.data.currency,
          parsed.data.purpose.trim() || 'General Payment',
          decisionReason,
          approvalPayloadHash,
          risk.level,
          JSON.stringify(risk.reasons),
          expiresIso
        );
      approvalId = Number(apprRes.lastInsertRowid);

      if (risk.level === 'critical') {
        recordPaymentSecurityIncident({
          userId: req.user!.id,
          category: 'high_risk_payment_held',
          severity: 'high',
          title: `Critical-risk payment held (${paymentReference})`,
          detail: decisionReason,
          relatedEntityType: 'payment',
          relatedEntityId: paymentReference,
          ipAddress: getClientIp(req),
          evidence: { risk_score: risk.score, approval_reference: approvalReference },
        });
      }
    }

    if (status === 'completed') {
      if (parsed.data.payment_type === 'receive') {
        db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ?").run(
          parsed.data.amount_cents,
          fromAcct.id
        );
        db.prepare(
          `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
           VALUES (?, ?, ?, ?, 'Incoming Settlement', ?, 'deposit', ?, 'completed', ?, ?)`
        ).run(
          req.user!.id,
          fromAcct.id,
          paymentReference,
          `Simulated Receipt: ${parsed.data.recipient_name.trim()}`,
          parsed.data.amount_cents,
          parsed.data.payment_method || 'Simulated Payment',
          parsed.data.notes || 'Simulated payment receipt',
          new Date().toISOString()
        );
      } else if (parsed.data.payment_type === 'internal_transfer' && toAcct) {
        db.prepare("UPDATE accounts SET balance_cents = balance_cents - ?, updated_at = datetime('now') WHERE id = ?").run(
          totalDebitCents,
          fromAcct.id
        );
        db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ?").run(
          parsed.data.amount_cents,
          toAcct.id
        );
        db.prepare(
          `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
           VALUES (?, ?, ?, ?, 'Internal Transfer', ?, 'transfer', 'Internal Ledger', 'completed', ?, ?)`
        ).run(
          req.user!.id,
          fromAcct.id,
          paymentReference,
          `Transfer: ${fromAcct.name} → ${toAcct.name}`,
          parsed.data.amount_cents,
          parsed.data.notes || 'Simulated internal transfer',
          new Date().toISOString()
        );
      } else {
        db.prepare("UPDATE accounts SET balance_cents = balance_cents - ?, updated_at = datetime('now') WHERE id = ?").run(
          totalDebitCents,
          fromAcct.id
        );
        db.prepare(
          `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
           VALUES (?, ?, ?, ?, 'Disbursement', ?, 'expense', ?, 'completed', ?, ?)`
        ).run(
          req.user!.id,
          fromAcct.id,
          paymentReference,
          `Simulated Payment to ${parsed.data.recipient_name.trim()}`,
          parsed.data.amount_cents,
          parsed.data.payment_method || 'Simulated Wire',
          parsed.data.notes || (feeCents > 0 ? `Simulated payment (fee ${formatCentsExact(feeCents)})` : 'Simulated payment transfer'),
          new Date().toISOString()
        );
      }
      db.prepare('UPDATE payments SET completed_executions = 1 WHERE id = ?').run(paymentId);
    }

    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'payment',
      entityId: paymentReference,
      action: needsApproval ? 'payment.approval_requested' : status === 'scheduled' ? 'payment.scheduled' : 'payment.created',
      summary: `${paymentReference} · ${parsed.data.recipient_name.trim()} (${formatCentsExact(parsed.data.amount_cents)}, ${parsed.data.currency}) — ${status}`,
      actorName: req.user!.full_name || req.user!.email,
      actorRole: normalizeAppRole(req.user!.role),
      ipAddress: getClientIp(req),
      previousState: 'initiated',
      newState: status,
      approvalReference,
      outcome: 'success',
      metadata: {
        payment_reference: paymentReference,
        payment_type: parsed.data.payment_type,
        amount_cents: parsed.data.amount_cents,
        fee_cents: feeCents,
        currency: parsed.data.currency,
        risk_level: risk.level,
        status,
        has_idempotency_key: Boolean(idempotencyKey),
        provider: 'demo',
      },
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const payment = db
    .prepare(
      `SELECT p.*, fa.name as from_account_name, ta.name as to_account_name
       FROM payments p
       JOIN accounts fa ON fa.id = p.from_account_id
       LEFT JOIN accounts ta ON ta.id = p.to_account_id
       WHERE p.id = ?`
    )
    .get(paymentId);

  const updatedFrom = db.prepare('SELECT * FROM accounts WHERE id = ?').get(fromAcct.id);
  wsManager.broadcastToUser(req.user!.id, 'payment.created', payment);
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedFrom);
  if (toAcct) {
    const updatedTo = db.prepare('SELECT * FROM accounts WHERE id = ?').get(toAcct.id);
    wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedTo);
  }
  try {
    emitAutomationEvent({
      userId: req.user!.id,
      eventName: 'payment.created',
      payload: { payment_id: paymentId, status, amount_cents: parsed.data.amount_cents },
      idempotencyKey: `pay-created:${req.user!.id}:${paymentId}`,
    });
    emitAutomationEvent({
      userId: req.user!.id,
      eventName: 'payment.status_changed',
      payload: { payment_id: paymentId, status },
      idempotencyKey: `pay-status:${req.user!.id}:${paymentId}:${status}`,
    });
  } catch {
    // Non-fatal event hook
  }
  createUserNotification(
    req.user!.id,
    needsApproval
      ? 'Payment Awaiting Approval (Demo)'
      : status === 'scheduled'
      ? 'Payment Scheduled (Demo)'
      : 'Demo Payment Executed',
    `${parsed.data.recipient_name.trim()} · ${formatCentsExact(parsed.data.amount_cents)} (${paymentReference})`,
    'payment',
    { severity: needsApproval ? 'warning' : 'info', action_url: `/payments?tab=${needsApproval ? 'approvals' : 'transactions'}` }
  );

  res.status(201).json({ payment, approval_id: approvalId, fee_cents: feeCents });
});

apiRouter.post('/payments/:id/execute', requireAuth, requirePermission('payments:write'), (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid payment identifier.' });
    return;
  }
  const payment = db
    .prepare('SELECT * FROM payments WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as
    | {
        id: number;
        from_account_id: number;
        to_account_id: number | null;
        payment_type: string;
        amount_cents: number;
        fee_cents: number | null;
        frequency: string;
        scheduled_date: string;
        payment_reference: string | null;
        payment_method: string | null;
        recipient_name: string;
        status: string;
        completed_executions: number | null;
        max_executions: number | null;
      }
    | undefined;

  if (!payment) {
    res.status(404).json({ detail: 'Payment not found.' });
    return;
  }
  if (payment.status === 'completed') {
    res.status(400).json({ detail: 'Payment already executed.' });
    return;
  }
  if (payment.status !== 'scheduled' && payment.status !== 'pending') {
    res.status(400).json({ detail: `Cannot execute payment with status "${payment.status}".` });
    return;
  }

  const fromAcct = db
    .prepare('SELECT id, status, balance_cents FROM accounts WHERE id = ? AND user_id = ?')
    .get(payment.from_account_id, req.user!.id) as
    | { id: number; status: string; balance_cents: number }
    | undefined;
  if (!fromAcct || fromAcct.status !== 'active') {
    res.status(400).json({ detail: 'Source account is unavailable or inactive.' });
    return;
  }
  const feeCents = Math.max(0, Number(payment.fee_cents || 0));
  const totalDebitCents = payment.payment_type === 'receive' ? 0 : payment.amount_cents + feeCents;
  if (payment.payment_type !== 'receive' && fromAcct.balance_cents < totalDebitCents) {
    res.status(400).json({ detail: 'Insufficient source account balance to execute this payment.' });
    return;
  }

  let toAcct: { id: number; status: string } | undefined;
  if (payment.to_account_id) {
    toAcct = db
      .prepare('SELECT id, status FROM accounts WHERE id = ? AND user_id = ?')
      .get(payment.to_account_id, req.user!.id) as { id: number; status: string } | undefined;
    if (!toAcct || toAcct.status === 'closed') {
      res.status(400).json({ detail: 'Destination account is closed or unavailable.' });
      return;
    }
  }

  const nextExecutions = Number(payment.completed_executions || 0) + 1;
  const isRecurring = payment.payment_type === 'recurring' && payment.frequency !== 'once';
  const hasMoreCycles = isRecurring && (payment.max_executions == null || nextExecutions < payment.max_executions);
  const nextStatus = hasMoreCycles ? 'scheduled' : 'completed';
  const nextScheduledDate = hasMoreCycles
    ? computeNextRecurringDate(payment.scheduled_date, payment.frequency)
    : payment.scheduled_date;
  const refCode = payment.payment_reference || generatePaymentReference('PAY');

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE payments
       SET status = ?, scheduled_date = ?, completed_executions = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(nextStatus, nextScheduledDate, nextExecutions, id, req.user!.id);

    if (payment.payment_type === 'receive') {
      db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        payment.amount_cents,
        payment.from_account_id,
        req.user!.id
      );
    } else if (payment.payment_type === 'internal_transfer' && toAcct) {
      db.prepare("UPDATE accounts SET balance_cents = balance_cents - ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        totalDebitCents,
        payment.from_account_id,
        req.user!.id
      );
      db.prepare("UPDATE accounts SET balance_cents = balance_cents + ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        payment.amount_cents,
        toAcct.id,
        req.user!.id
      );
    } else {
      db.prepare("UPDATE accounts SET balance_cents = balance_cents - ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
        totalDebitCents,
        payment.from_account_id,
        req.user!.id
      );
    }

    db.prepare(
      `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
    ).run(
      req.user!.id,
      payment.from_account_id,
      isRecurring ? `${refCode}-C${nextExecutions}` : refCode,
      isRecurring ? `Recurring Cycle ${nextExecutions}: ${payment.recipient_name}` : `Simulated Payment: ${payment.recipient_name}`,
      isRecurring ? 'Recurring Disbursement' : 'Scheduled Disbursement',
      payment.amount_cents,
      payment.payment_type === 'receive' ? 'deposit' : payment.payment_type === 'internal_transfer' ? 'transfer' : 'expense',
      payment.payment_method || 'Simulated Wire',
      isRecurring ? `Simulated recurring execution #${nextExecutions}` : 'Executed scheduled simulation payment',
      new Date().toISOString()
    );

    recordPaymentStatusHistory({
      paymentId: id,
      userId: req.user!.id,
      fromStatus: payment.status,
      toStatus: nextStatus,
      actorName: req.user!.full_name || req.user!.email,
      reason: hasMoreCycles
        ? `Executed cycle #${nextExecutions}; next scheduled for ${nextScheduledDate}`
        : `Executed payment cycle #${nextExecutions} (demo mode)`,
    });

    recordPaymentAuditLog({
      userId: req.user!.id,
      entityType: 'payment',
      entityId: refCode,
      action: 'payment.executed',
      summary: `${refCode} executed cycle #${nextExecutions} (${formatCentsExact(payment.amount_cents)})`,
      actorName: req.user!.full_name || req.user!.email,
      actorRole: normalizeAppRole(req.user!.role),
      ipAddress: getClientIp(req),
      previousState: payment.status,
      newState: nextStatus,
      outcome: 'success',
      metadata: {
        payment_reference: refCode,
        cycle: nextExecutions,
        next_status: nextStatus,
        next_scheduled_date: nextScheduledDate,
      },
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = db
    .prepare(
      `SELECT p.*, fa.name as from_account_name, ta.name as to_account_name
       FROM payments p
       JOIN accounts fa ON fa.id = p.from_account_id
       LEFT JOIN accounts ta ON ta.id = p.to_account_id
       WHERE p.id = ?`
    )
    .get(id);
  const acct = db.prepare('SELECT * FROM accounts WHERE id = ?').get(payment.from_account_id);
  wsManager.broadcastToUser(req.user!.id, 'payment.status_changed', updated);
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', acct);
  if (toAcct) {
    const destAcct = db.prepare('SELECT * FROM accounts WHERE id = ?').get(toAcct.id);
    wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', destAcct);
  }
  res.json({ payment: updated });
});

// ---------- INVESTMENTS ----------
const investmentSchema = z.object({
  symbol: z.string().min(1).max(12),
  name: z.string().min(2).max(120),
  category: z.enum(['equities', 'mutual_funds', 'etfs', 'bonds', 'fixed_income', 'other']),
  quantity: z.number().positive(),
  avg_cost_cents: z.number().int().positive(),
  current_price_cents: z.number().int().positive(),
});

apiRouter.get('/investments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const holdings = db
    .prepare('SELECT * FROM investments WHERE user_id = ? ORDER BY (quantity * current_price_cents) DESC')
    .all(req.user!.id) as Array<{
    id: number;
    symbol: string;
    name: string;
    category: string;
    quantity: number;
    avg_cost_cents: number;
    current_price_cents: number;
    day_change_pct: number;
    is_demo: number;
    created_at: string;
  }>;

  const watchlist = db.prepare('SELECT * FROM watchlist WHERE user_id = ? ORDER BY id ASC').all(req.user!.id);
  const computed = buildInvestmentsSummary({ holdings });

  res.json({
    summary: computed.summary,
    holdings: computed.holdings,
    allocation: computed.allocation,
    watchlist,
    historical_performance: computed.historical_performance,
  });
});

function loadUserPortfolioRiskSnapshot(userId: number) {
  const holdings = db
    .prepare(
      'SELECT id, symbol, name, category, quantity, avg_cost_cents, current_price_cents, day_change_pct FROM investments WHERE user_id = ? ORDER BY (quantity * current_price_cents) DESC'
    )
    .all(userId) as unknown as PortfolioHoldingInput[];

  const accounts = db
    .prepare('SELECT account_type, balance_cents, status FROM accounts WHERE user_id = ?')
    .all(userId) as unknown as PortfolioAccountInput[];

  return buildPortfolioRiskSnapshot({ holdings, accounts });
}

const portfolioAiInsightsSchema = z.object({
  currency: z.enum(['USD', 'EUR', 'GBP', 'INR', 'AED', 'JPY', 'SGD', 'CAD', 'AUD', 'CHF']).default('USD'),
  fx_rate: z.number().positive().finite().default(1),
  risk_profile: z.enum(['conservative', 'balanced', 'growth']).default('balanced'),
  horizon: z.enum(['3y', '5y', '10y+']).default('5y'),
  focus_prompt: z.string().max(400).optional(),
  force_refresh: z.boolean().optional(),
});

const portfolioInsightsCache = new Map<string, { insights: ReturnType<typeof normalizePortfolioInsightsOutput>; expiresAt: number }>();

const portfolioAiChatSchema = z.object({
  message: z.string().trim().min(1).max(1200),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(2400),
      })
    )
    .max(10)
    .optional(),
  currency: z.enum(['USD', 'EUR', 'GBP', 'INR', 'AED', 'JPY', 'SGD', 'CAD', 'AUD', 'CHF']).default('USD'),
  fx_rate: z.number().positive().finite().default(1),
  risk_profile: z.enum(['conservative', 'balanced', 'growth']).default('balanced'),
  horizon: z.enum(['3y', '5y', '10y+']).default('5y'),
});

function mapPortfolioGeminiError(err: unknown, fallbackLabel: string) {
  const rawMsg = err instanceof Error ? err.message : fallbackLabel;
  const isQuota = rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
  const isAuthErr =
    rawMsg.includes('403') || rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED');
  const isHighDemand =
    rawMsg.includes('503') ||
    rawMsg.toLowerCase().includes('high demand') ||
    rawMsg.includes('UNAVAILABLE');
  const statusCode = isQuota ? 429 : isHighDemand ? 503 : 502;
  return {
    statusCode,
    code: isQuota
      ? 'GEMINI_RATE_LIMIT'
      : isAuthErr
        ? 'GEMINI_AUTH_ERROR'
        : isHighDemand
          ? 'GEMINI_UNAVAILABLE'
          : 'GEMINI_UPSTREAM_ERROR',
    detail: isQuota
      ? 'AI rate limit reached. Please wait a moment and retry.'
      : isAuthErr
        ? 'AI service authentication failed. Check GEMINI_API_KEY in Settings > Secrets.'
        : isHighDemand
          ? 'AI service is temporarily busy. Please click Re-analyze in a moment.'
          : 'AI portfolio analysis is temporarily unavailable. Please try again later.',
  };
}

apiRouter.get('/investments/ai-status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const snapshot = loadUserPortfolioRiskSnapshot(req.user!.id);
  res.json({
    ai_consent_enabled: req.user!.ai_consent_enabled === 1,
    gemini_configured: isGeminiConfigured(),
    risk_snapshot: snapshot,
  });
});

apiRouter.post(
  '/investments/ai-insights',
  assistantRateLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.ai_consent_enabled !== 1) {
      res.status(403).json({
        code: 'AI_CONSENT_REQUIRED',
        detail: 'Enable External AI Assistant consent in Privacy Controls to analyze your portfolio.',
      });
      return;
    }

    const parsed = portfolioAiInsightsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(422).json({
        detail: parsed.error.issues[0]?.message || 'Invalid portfolio analysis request.',
      });
      return;
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        code: 'GEMINI_NOT_CONFIGURED',
        detail: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const snapshot = loadUserPortfolioRiskSnapshot(req.user!.id);
    if (snapshot.holdings_count === 0) {
      res.status(400).json({
        code: 'NO_HOLDINGS',
        detail: 'Add at least one investment position before running an AI risk review.',
      });
      return;
    }

    const { currency, fx_rate, risk_profile, horizon, focus_prompt, force_refresh } = parsed.data;
    const cacheKey = [
      req.user!.id,
      snapshot.holdings_count,
      snapshot.total_value_cents,
      snapshot.hhi_score,
      snapshot.liquid_cash_cents,
      risk_profile,
      horizon,
      currency,
      focus_prompt?.trim() || '',
    ].join(':');

    if (!force_refresh) {
      const hit = portfolioInsightsCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        res.json({ insights: hit.insights, risk_snapshot: snapshot, cached: true });
        return;
      }
    }

    const prompt = buildPortfolioAnalysisPrompt({
      snapshot,
      riskProfile: risk_profile as PortfolioRiskProfile,
      horizon: horizon as PortfolioHorizon,
      displayCurrency: currency,
      fxRate: fx_rate,
      focusPrompt: focus_prompt,
    });

    try {
      const geminiResult = await runGeminiInteraction({
        systemInstruction:
          'You are the Auvrenta Senior Portfolio Risk Analyst. Analyze ONLY the supplied portfolio snapshot, asset class weights, HHI concentration score, liquid cash reserve, and investor risk profile. Cite exact tickers, percentages, and monetary figures in the requested display currency. Never invent unprovided historical returns or claim guaranteed market outcomes. Keep guidance concise, actionable, and educational.',
        input: prompt,
        thinkingLevel: 'minimal',
        timeoutMs: 16_000,
        jsonSchema: PORTFOLIO_INSIGHTS_JSON_SCHEMA,
      });

      const raw = JSON.parse(geminiResult.text) as Record<string, unknown>;
      const insights = normalizePortfolioInsightsOutput(raw, {
        model: geminiResult.model,
        riskProfile: risk_profile as PortfolioRiskProfile,
        horizon: horizon as PortfolioHorizon,
        displayCurrency: currency,
      });

      portfolioInsightsCache.set(cacheKey, {
        insights,
        expiresAt: Date.now() + 5 * 60_000,
      });

      res.json({ insights, risk_snapshot: snapshot });
    } catch (err) {
      const mapped = mapPortfolioGeminiError(err, 'Unable to generate portfolio risk analysis.');
      res.status(mapped.statusCode).json({ code: mapped.code, detail: mapped.detail });
    }
  }
);

apiRouter.post(
  '/investments/ai-chat',
  assistantRateLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.ai_consent_enabled !== 1) {
      res.status(403).json({
        code: 'AI_CONSENT_REQUIRED',
        detail: 'Enable External AI Assistant consent in Privacy Controls to chat with the portfolio advisor.',
      });
      return;
    }

    const parsed = portfolioAiChatSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(422).json({
        detail: parsed.error.issues[0]?.message || 'Invalid portfolio chat payload.',
      });
      return;
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        code: 'GEMINI_NOT_CONFIGURED',
        detail: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const snapshot = loadUserPortfolioRiskSnapshot(req.user!.id);
    const { message, history = [], currency, fx_rate, risk_profile, horizon } = parsed.data;

    const contextBlock = buildPortfolioAnalysisPrompt({
      snapshot,
      riskProfile: risk_profile as PortfolioRiskProfile,
      horizon: horizon as PortfolioHorizon,
      displayCurrency: currency,
      fxRate: fx_rate,
    });

    const conversationText = history.length
      ? `\n\nPrior conversation:\n${history
          .map((turn) => `${turn.role === 'user' ? 'User' : 'Advisor'}: ${turn.text}`)
          .join('\n')}`
      : '';

    try {
      const geminiResult = await runGeminiInteraction({
        systemInstruction:
          'You are the Auvrenta Portfolio Financial Assistant inside an executive wealth dashboard. Answer concisely (under 180 words unless asked for more) in plain text with clean bullet points when helpful. Cite ONLY numbers, holdings, percentages, HHI concentration, and cash reserves from the provided snapshot. Do not use markdown headers or tables. Frame recommendations as educational analysis calibrated to the selected risk profile and horizon.',
        input: `${contextBlock}${conversationText}\n\nUser question: ${message}`,
        thinkingLevel: 'minimal',
        timeoutMs: 12_000,
      });

      res.json({
        reply: geminiResult.text.trim(),
        model: geminiResult.model,
        risk_snapshot: snapshot,
      });
    } catch (err) {
      const mapped = mapPortfolioGeminiError(err, 'Unable to answer portfolio question.');
      res.status(mapped.statusCode).json({ code: mapped.code, detail: mapped.detail });
    }
  }
);

apiRouter.post('/investments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = investmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid investment payload.' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO investments (user_id, symbol, name, category, quantity, avg_cost_cents, current_price_cents, day_change_pct, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)`
    )
    .run(
      req.user!.id,
      parsed.data.symbol.toUpperCase().trim(),
      parsed.data.name.trim(),
      parsed.data.category,
      parsed.data.quantity,
      parsed.data.avg_cost_cents,
      parsed.data.current_price_cents
    );

  const created = db.prepare('SELECT * FROM investments WHERE id = ?').get(Number(result.lastInsertRowid));
  wsManager.broadcastToUser(req.user!.id, 'investment.updated', created);
  res.status(201).json({ investment: created });
});

const investmentUpdateSchema = z.object({
  symbol: z.string().min(1).max(20).optional(),
  name: z.string().min(1).max(120).optional(),
  category: z.enum(['equities', 'mutual_funds', 'etfs', 'bonds', 'fixed_income', 'other']).optional(),
  quantity: z.number().positive().finite().optional(),
  avg_cost_cents: z.number().int().nonnegative().finite().optional(),
  current_price_cents: z.number().int().positive().finite().optional(),
  day_change_pct: z.number().min(-99.9).max(500).finite().optional(),
});

apiRouter.put('/investments/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid investment ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM investments WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as
    | {
        id: number;
        symbol: string;
        name: string;
        category: string;
        quantity: number;
        avg_cost_cents: number;
        current_price_cents: number;
        day_change_pct: number;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Investment holding not found.' });
    return;
  }
  const parsed = investmentUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid investment update payload.' });
    return;
  }

  db.prepare(
    `UPDATE investments
     SET symbol = ?, name = ?, category = ?, quantity = ?, avg_cost_cents = ?, current_price_cents = ?, day_change_pct = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.symbol !== undefined ? parsed.data.symbol.toUpperCase().trim() : existing.symbol,
    parsed.data.name !== undefined ? parsed.data.name.trim() : existing.name,
    parsed.data.category ?? existing.category,
    parsed.data.quantity ?? existing.quantity,
    parsed.data.avg_cost_cents ?? existing.avg_cost_cents,
    parsed.data.current_price_cents ?? existing.current_price_cents,
    parsed.data.day_change_pct ?? existing.day_change_pct,
    id,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM investments WHERE id = ? AND user_id = ?').get(id, req.user!.id);
  wsManager.broadcastToUser(req.user!.id, 'investment.updated', updated);
  res.json({ investment: updated });
});

apiRouter.delete('/investments/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid investment ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM investments WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ detail: 'Investment holding not found.' });
    return;
  }
  wsManager.broadcastToUser(req.user!.id, 'investment.updated', { id, deleted: true });
  res.json({ deleted: true, id });
});

// ---------- CLIENTS ----------
const clientSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  company: z.string().min(2).max(120),
  account_type: z.string().min(2).max(80),
  managed_assets_cents: z.number().int().nonnegative(),
  status: z.enum(['active', 'onboarding', 'vip', 'inactive']).default('active'),
  location_id: z.number().int().positive().nullable().optional(),
});

apiRouter.get('/clients', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const clauses = ['user_id = ?'];
  const params: Array<string | number> = [req.user!.id];

  if (search) {
    clauses.push('(LOWER(name) LIKE ? OR LOWER(company) LIKE ? OR LOWER(email) LIKE ? OR LOWER(client_code) LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (status && status !== 'all') {
    clauses.push('status = ?');
    params.push(status);
  }

  const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 100;
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.round(rawLimit))) : 100;
  const rawPage = req.query.page !== undefined ? Number(req.query.page) : 1;
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.round(rawPage)) : 1;
  const offset = req.query.offset !== undefined ? Math.max(0, Math.round(Number(req.query.offset) || 0)) : (page - 1) * limit;

  const totalRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM clients WHERE ${clauses.join(' AND ')}`)
    .get(...params) as { cnt: number };
  const total = Number(totalRow?.cnt || 0);

  const clients = db
    .prepare(`SELECT * FROM clients WHERE ${clauses.join(' AND ')} ORDER BY managed_assets_cents DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);

  const all = db.prepare('SELECT status, managed_assets_cents FROM clients WHERE user_id = ?').all(req.user!.id) as Array<{
    status: string;
    managed_assets_cents: number;
  }>;

  const hasMore = offset + clients.length < total;
  res.json({
    clients,
    metrics: {
      total_clients: all.length,
      active_clients: all.filter((c) => c.status === 'active' || c.status === 'vip').length,
      new_clients: all.filter((c) => c.status === 'onboarding').length,
      high_value_clients: all.filter((c) => c.managed_assets_cents >= 300000000).length,
    },
    pagination: {
      page,
      limit,
      offset,
      total,
      has_more: hasMore,
      next_offset: hasMore ? offset + clients.length : null,
    },
  });
});

apiRouter.post('/clients', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = clientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid client payload.' });
    return;
  }

  let locationId: number | null = null;
  if (parsed.data.location_id !== undefined && parsed.data.location_id !== null) {
    locationId = resolveOwnedLocationId(req.user!.id, parsed.data.location_id);
    if (!locationId) {
      res.status(404).json({ detail: 'Selected geographic hub was not found in your workspace.' });
      return;
    }
  }

  const code = `CL-${Math.floor(1050 + Math.random() * 8900)}`;
  const resIns = db
    .prepare(
      `INSERT INTO clients (user_id, client_code, name, email, company, account_type, managed_assets_cents, status, is_demo, last_activity_at, location_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      req.user!.id,
      code,
      parsed.data.name.trim(),
      parsed.data.email.trim().toLowerCase(),
      parsed.data.company.trim(),
      parsed.data.account_type.trim(),
      parsed.data.managed_assets_cents,
      parsed.data.status,
      new Date().toISOString(),
      locationId
    );

  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(Number(resIns.lastInsertRowid));
  res.status(201).json({ client });
});

apiRouter.put('/clients/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid client identifier.' });
    return;
  }
  const existing = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Client not found.' });
    return;
  }

  const parsed = clientSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid client update.' });
    return;
  }

  let nextLocationId = (existing.location_id as number | null | undefined) ?? null;
  if (parsed.data.location_id !== undefined) {
    if (parsed.data.location_id === null) {
      nextLocationId = null;
    } else {
      const resolved = resolveOwnedLocationId(req.user!.id, parsed.data.location_id);
      if (!resolved) {
        res.status(404).json({ detail: 'Selected geographic hub was not found in your workspace.' });
        return;
      }
      nextLocationId = resolved;
    }
  }

  db.prepare(
    `UPDATE clients
     SET name = ?, email = ?, company = ?, account_type = ?, managed_assets_cents = ?, status = ?, location_id = ?, last_activity_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.name?.trim() ?? String(existing.name),
    parsed.data.email?.trim().toLowerCase() ?? String(existing.email),
    parsed.data.company?.trim() ?? String(existing.company),
    parsed.data.account_type?.trim() ?? String(existing.account_type),
    parsed.data.managed_assets_cents ?? Number(existing.managed_assets_cents),
    parsed.data.status ?? String(existing.status),
    nextLocationId,
    new Date().toISOString(),
    id,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  res.json({ client: updated });
});

apiRouter.delete('/clients/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid client identifier.' });
    return;
  }
  const resDel = db.prepare('DELETE FROM clients WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (resDel.changes === 0) {
    res.status(404).json({ detail: 'Client not found.' });
    return;
  }
  res.json({ deleted: true, id });
});

// ---------- ANALYTICS & REPORTING ----------
function loadUserAnalyticsInputs(userId: number): AnalyticsInputsSnapshot {
  const now = Date.now();
  const cached = analyticsInputsCache.get(userId);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const accounts = db
    .prepare('SELECT id, name, account_type, balance_cents, created_at FROM accounts WHERE user_id = ?')
    .all(userId) as AnalyticsInputsSnapshot['accounts'];

  const transactions = db
    .prepare(
      'SELECT t.*, a.name as account_name FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.user_id = ? ORDER BY t.occurred_at DESC'
    )
    .all(userId) as AnalyticsInputsSnapshot['transactions'];

  const investments = db
    .prepare('SELECT category, quantity, avg_cost_cents, current_price_cents, created_at FROM investments WHERE user_id = ?')
    .all(userId) as AnalyticsInputsSnapshot['investments'];

  const data: AnalyticsInputsSnapshot = { accounts, transactions, investments };
  if (analyticsInputsCache.size >= 200) {
    for (const [k, v] of analyticsInputsCache.entries()) {
      if (v.expiresAt <= now) analyticsInputsCache.delete(k);
    }
    if (analyticsInputsCache.size >= 200) analyticsInputsCache.clear();
  }
  analyticsInputsCache.set(userId, { expiresAt: now + ANALYTICS_INPUTS_TTL_MS, data });
  return data;
}

function computeAnalyticsSnapshot(userId: number, rangeDays = 30, accountFilter = 'all') {
  const { accounts, transactions, investments } = loadUserAnalyticsInputs(userId);
  return buildAnalyticsSnapshot({
    accounts,
    transactions,
    investments,
    rangeDays,
    scope: accountFilter,
  });
}

apiRouter.get('/analytics/overview', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const days = Number(req.query.days || 30);
  const safeDays = Number.isFinite(days) ? days : 30;
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
  const cacheKey = `analytics:${req.user!.id}:overview:${safeDays}:${scope}`;
  const snapshot = await appCache.getOrSet(cacheKey, 15, () =>
    computeAnalyticsSnapshot(req.user!.id, safeDays, scope)
  );
  res.json(snapshot);
});

apiRouter.get('/analytics/revenue', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const period = typeof req.query.period === 'string' ? req.query.period : 'monthly';
  const days = Number(req.query.days || 30);
  const safeDays = Number.isFinite(days) ? days : 30;
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
  const cacheKey = `analytics:${req.user!.id}:revenue:${period}:${safeDays}:${scope}`;
  const payload = await appCache.getOrSet(cacheKey, 15, () => {
    const { accounts, transactions, investments } = loadUserAnalyticsInputs(req.user!.id);
    const snapshot = buildAnalyticsSnapshot({
      accounts,
      transactions,
      investments,
      rangeDays: safeDays,
      scope,
    });
    const revenuePeriod = buildRevenuePeriodSeries({
      accounts,
      transactions,
      period,
      scope,
    });
    return {
      period: revenuePeriod.period,
      series: revenuePeriod.series,
      total_revenue_cents: snapshot.kpis.total_revenue_cents,
    };
  });

  res.json(payload);
});

apiRouter.get('/analytics/expenses', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const days = Number(req.query.days || 30);
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
  const snapshot = computeAnalyticsSnapshot(req.user!.id, Number.isFinite(days) ? days : 30, scope);
  res.json({
    total_expenses_cents: snapshot.kpis.total_expenses_cents,
    expenses_delta_pct: snapshot.kpis.expenses_delta_pct,
    by_category: snapshot.expense_by_category,
    series: snapshot.monthly_series.map((m) => ({ label: m.label, expenses: m.expenses })),
  });
});

apiRouter.get('/analytics/cashflow', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const scope = typeof req.query.scope === 'string' && req.query.scope.trim() ? req.query.scope.trim() : 'all';
  const rawTimeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe.trim() : undefined;
  const rawGranularity = typeof req.query.granularity === 'string' ? req.query.granularity.trim() : undefined;
  const startDate = typeof req.query.start === 'string' ? req.query.start.trim() : undefined;
  const endDate = typeof req.query.end === 'string' ? req.query.end.trim() : undefined;
  const rawIncomeCategory =
    typeof req.query.income_category === 'string' ? req.query.income_category.trim() : undefined;
  const rawExpenseCategory =
    typeof req.query.expense_category === 'string' ? req.query.expense_category.trim() : undefined;
  const incomeCategory =
    rawIncomeCategory && rawIncomeCategory.toLowerCase() !== 'all' ? rawIncomeCategory : undefined;
  const expenseCategory =
    rawExpenseCategory && rawExpenseCategory.toLowerCase() !== 'all' ? rawExpenseCategory : undefined;
  const rawDays = Number(req.query.days || 30);
  const safeDays = Number.isFinite(rawDays) ? rawDays : 30;

  const timeframe = isValidCashflowTimeframe(rawTimeframe)
    ? rawTimeframe
    : timeframeFromDays(safeDays);
  const granularity = isValidCashflowGranularity(rawGranularity) ? rawGranularity : undefined;

  const { accounts, transactions } = loadUserAnalyticsInputs(req.user!.id);
  const allowedAcctIds =
    scope === 'all'
      ? null
      : new Set(accounts.filter((a) => a.account_type === scope || String(a.id) === scope).map((a) => a.id));

  const scopedTxs = transactions
    .filter((t) => !allowedAcctIds || allowedAcctIds.has(t.account_id))
    .map((t) => ({
      id: t.id,
      account_id: t.account_id,
      amount_cents: t.amount_cents,
      type: t.type,
      status: t.status,
      occurred_at: t.occurred_at,
      category: t.category,
    }));

  const result = buildCashflowSeries({
    transactions: scopedTxs,
    timeframe,
    startDate,
    endDate,
    granularity,
    incomeCategory,
    expenseCategory,
  });

  res.json({
    timeframe: result.timeframe,
    granularity: result.granularity,
    start_date: result.start_date,
    end_date: result.end_date,
    incoming_cash_cents: result.summary.total_inflow_cents,
    outgoing_cash_cents: result.summary.total_outflow_cents,
    net_cashflow_cents: result.summary.net_cents,
    buckets: result.buckets,
    summary: result.summary,
    available_categories: result.available_categories,
    filters: result.filters,
    series: result.buckets.map((b) => ({
      label: b.short_label,
      inflow: b.inflow,
      outflow: b.outflow,
      net: b.net,
    })),
  });
});

apiRouter.get('/analytics/cashflow-drilldown', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawMonths = Number(req.query.months || 12);
  const monthsCount = Number.isFinite(rawMonths) ? Math.max(3, Math.min(24, Math.round(rawMonths))) : 12;
  const scope = typeof req.query.scope === 'string' && req.query.scope.trim() ? req.query.scope.trim() : 'all';

  const { accounts, transactions } = loadUserAnalyticsInputs(req.user!.id);
  const acctById = new Map(accounts.map((a) => [a.id, a]));
  const allowedAcctIds =
    scope === 'all'
      ? null
      : new Set(accounts.filter((a) => a.account_type === scope || String(a.id) === scope).map((a) => a.id));

  const scopedTxs: CashflowTxInput[] = transactions
    .filter((t) => !allowedAcctIds || allowedAcctIds.has(t.account_id))
    .map((t) => ({
      id: t.id,
      account_id: t.account_id,
      account_name: acctById.get(t.account_id)?.name || '',
      reference_code: t.reference_code,
      title: t.title,
      category: t.category,
      amount_cents: t.amount_cents,
      type: t.type,
      payment_method: t.payment_method,
      status: t.status,
      occurred_at: t.occurred_at,
    }));

  const buckets = buildMonthlyCashflowDrilldown(scopedTxs, monthsCount);
  const validMonths = new Set(buckets.map((b) => b.month));
  const recentTxs = scopedTxs
    .filter((t) => validMonths.has((t.occurred_at || '').slice(0, 7)))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id - a.id)
    .slice(0, 500);

  res.json({
    months_count: monthsCount,
    scope,
    buckets,
    transactions: recentTxs,
  });
});

interface CachedAnomalyBriefRow {
  fingerprint: string;
  model: string;
  executive_summary: string;
  severity: 'nominal' | 'watch' | 'elevated';
  bullet_insights_json: string;
  generated_at: string;
}

const anomalySummaryRequestSchema = z.object({
  months: z.number().int().min(3).max(12).default(6),
  scope: z.string().min(1).max(60).default('all'),
});

function parseCachedBrief(row: CachedAnomalyBriefRow | undefined, currentFingerprint: string) {
  if (!row) return null;
  let bullets: Array<{
    title: string;
    insight: string;
    metric_impact: string;
    recommended_action: string;
  }> = [];
  try {
    const parsed = JSON.parse(row.bullet_insights_json);
    if (Array.isArray(parsed)) bullets = parsed;
  } catch {
    bullets = [];
  }
  return {
    executive_summary: row.executive_summary,
    severity: row.severity,
    bullet_insights: bullets,
    model: row.model,
    generated_at: row.generated_at,
    fingerprint: row.fingerprint,
    is_stale: row.fingerprint !== currentFingerprint,
  };
}

apiRouter.get('/analytics/cashflow-anomalies', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawMonths = Number(req.query.months || 6);
  const months = Number.isFinite(rawMonths) ? Math.max(3, Math.min(12, Math.round(rawMonths))) : 6;
  const scope = typeof req.query.scope === 'string' && req.query.scope.trim() ? req.query.scope.trim().slice(0, 60) : 'all';

  const { accounts, transactions } = loadUserAnalyticsInputs(req.user!.id);
  const report = analyzeMonthlyCashflowAnomalies({
    accounts,
    transactions,
    months,
    scope,
  });

  const cachedRow = db
    .prepare(
      `SELECT fingerprint, model, executive_summary, severity, bullet_insights_json, generated_at
       FROM ai_anomaly_briefs WHERE user_id = ? AND months = ? AND scope = ?`
    )
    .get(req.user!.id, months, scope) as CachedAnomalyBriefRow | undefined;

  const rawGeminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const geminiConfigured = Boolean(rawGeminiKey && rawGeminiKey !== 'MY_GEMINI_API_KEY');

  res.json({
    report,
    gemini_configured: geminiConfigured,
    ai_consent_enabled: req.user!.ai_consent_enabled === 1,
    gemini_brief: parseCachedBrief(cachedRow, report.fingerprint),
  });
});

apiRouter.post('/analytics/cashflow-anomalies/summary', assistantRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = anomalySummaryRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid anomaly summary parameters.' });
    return;
  }

  const { months, scope } = parsed.data;
  if (req.user!.ai_consent_enabled !== 1) {
    res.status(403).json({
      code: 'AI_CONSENT_REQUIRED',
      detail: 'External AI synthesis is currently disabled in Privacy Controls. Enable AI Assistant sharing to generate a Gemini executive summary.',
    });
    return;
  }

  const { accounts, transactions } = loadUserAnalyticsInputs(req.user!.id);
  const report = analyzeMonthlyCashflowAnomalies({
    accounts,
    transactions,
    months,
    scope,
  });

  if (!report.hasRecords) {
    res.status(400).json({
      code: 'NO_LEDGER_DATA',
      detail: 'No cash flow transactions exist yet. Record income or expenses before generating a Gemini anomaly summary.',
    });
    return;
  }

  if (!isGeminiConfigured()) {
    res.status(503).json({
      code: 'GEMINI_NOT_CONFIGURED',
      detail: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to generate live AI anomaly summaries.',
    });
    return;
  }

  const currency = 'USD';
  const redactedPayload = buildRedactedAnomalyPromptPayload(report, currency);

  try {
    const geminiResult = await runGeminiInteraction({
      systemInstruction:
        'You are the Auvrenta treasury anomaly analyst. Synthesize the verified redacted monthly cash flow baseline and statistical anomalies into a concise 2-3 sentence executive summary plus 3-5 high-signal bullet insights with concrete metric impact and an actionable next step. Cite ONLY numbers and months present in the input payload.',
      input: `Analyze these monthly cash flow metrics and anomalies for the trailing ${months} months:\n\n${JSON.stringify(
        redactedPayload
      )}`,
      thinkingLevel: 'minimal',
      timeoutMs: 14_000,
      jsonSchema: {
        type: 'object',
        properties: {
          executive_summary: {
            type: 'string',
            description: 'Concise 2-3 sentence CFO-level synthesis of monthly cash flow anomalies and trajectory.',
          },
          severity: {
            type: 'string',
            enum: ['nominal', 'watch', 'elevated'],
          },
          bullet_insights: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                insight: { type: 'string' },
                metric_impact: { type: 'string' },
                recommended_action: { type: 'string' },
              },
              required: ['title', 'insight', 'metric_impact', 'recommended_action'],
            },
          },
        },
        required: ['executive_summary', 'severity', 'bullet_insights'],
      },
    });

    const structured = JSON.parse(geminiResult.text) as {
      executive_summary?: string;
      severity?: string;
      bullet_insights?: Array<{
        title?: string;
        insight?: string;
        metric_impact?: string;
        recommended_action?: string;
      }>;
    };

    const executiveSummary = String(structured.executive_summary || '').trim();
    const severity: 'nominal' | 'watch' | 'elevated' =
      structured.severity === 'elevated' || structured.severity === 'watch' ? structured.severity : 'nominal';
    const bulletInsights = Array.isArray(structured.bullet_insights)
      ? structured.bullet_insights
          .filter((b) => b && (b.title || b.insight))
          .slice(0, 6)
          .map((b) => ({
            title: String(b.title || 'Cash Flow Observation').trim(),
            insight: String(b.insight || '').trim(),
            metric_impact: String(b.metric_impact || 'Reviewed').trim(),
            recommended_action: String(b.recommended_action || 'Monitor next monthly close').trim(),
          }))
      : [];

    if (!executiveSummary || bulletInsights.length === 0) {
      res.status(502).json({
        code: 'GEMINI_INVALID_FORMAT',
        detail: 'Gemini returned an incomplete structured brief. Please retry.',
      });
      return;
    }

    const generatedAt = new Date().toISOString();
    const modelName = geminiResult.model;

    db.prepare(
      `INSERT INTO ai_anomaly_briefs (user_id, months, scope, fingerprint, model, executive_summary, severity, bullet_insights_json, generated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, months, scope) DO UPDATE SET
         fingerprint = excluded.fingerprint,
         model = excluded.model,
         executive_summary = excluded.executive_summary,
         severity = excluded.severity,
         bullet_insights_json = excluded.bullet_insights_json,
         generated_at = excluded.generated_at`
    ).run(
      req.user!.id,
      months,
      scope,
      report.fingerprint,
      modelName,
      executiveSummary,
      severity,
      JSON.stringify(bulletInsights),
      generatedAt
    );

    res.json({
      report,
      gemini_configured: true,
      ai_consent_enabled: true,
      brief: {
        executive_summary: executiveSummary,
        severity,
        bullet_insights: bulletInsights,
        model: modelName,
        generated_at: generatedAt,
        fingerprint: report.fingerprint,
        is_stale: false,
      },
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unable to generate Gemini cash flow anomaly summary.';
    const isQuota = rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
    const isAuthErr = rawMsg.includes('403') || rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED');
    const isHighDemand = rawMsg.includes('503') || rawMsg.toLowerCase().includes('high demand') || rawMsg.includes('UNAVAILABLE');
    const statusCode = isQuota ? 429 : isHighDemand ? 503 : 502;
    const friendlyDetail = isQuota
      ? 'AI rate limit reached. Please wait a moment before regenerating the cash flow brief.'
      : isAuthErr
        ? 'AI service authentication failed. Please contact the workspace administrator.'
        : isHighDemand
          ? 'AI service is temporarily experiencing high demand. Your statistical monthly anomalies remain available below — click Regenerate Brief to retry.'
          : 'AI analysis is temporarily unavailable. Your statistical monthly anomalies remain available below.';
    res.status(statusCode).json({
      code: isQuota ? 'GEMINI_RATE_LIMIT' : isAuthErr ? 'GEMINI_AUTH_ERROR' : isHighDemand ? 'GEMINI_UNAVAILABLE' : 'GEMINI_UPSTREAM_ERROR',
      detail: friendlyDetail,
    });
  }
});

apiRouter.get('/analytics/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const txs = db
    .prepare(
      `SELECT t.reference_code, t.occurred_at, a.name as account_name, t.title, t.category, t.type, t.status, t.amount_cents
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.user_id = ? ORDER BY t.occurred_at DESC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const csv = buildCsvDocument(
    ['Reference', 'Date', 'Account', 'Title', 'Category', 'Type', 'Status', 'Amount (USD)'],
    txs.map((r) => [
      String(r.reference_code),
      String(r.occurred_at).slice(0, 10),
      String(r.account_name),
      String(r.title),
      String(r.category),
      String(r.type),
      String(r.status),
      (Number(r.amount_cents) / 100).toFixed(2),
    ])
  );

  logSecurityEvent({
    userId: req.user!.id,
    email: req.user!.email,
    eventType: 'data_export_csv',
    detail: 'Authenticated user downloaded transaction ledger CSV report.',
    ipAddress: getClientIp(req),
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="auvrenta-financial-report.csv"');
  res.send(csv);
});

// ---------- BUDGETS & TOOLS FX ----------
apiRouter.get('/budgets', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY id ASC').all(req.user!.id);
  res.json({ budgets: rows });
});

const budgetSaveSchema = z.object({
  items: z.array(
    z.object({
      category: z.string().min(1).max(60),
      allocated_cents: z.number().int().min(0),
      spent_cents: z.number().int().min(0).default(0),
      period: z.string().default('monthly'),
    })
  ).min(1),
});

apiRouter.post('/budgets', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = budgetSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid budget payload.' });
    return;
  }

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM budgets WHERE user_id = ?').run(req.user!.id);
    const ins = db.prepare(
      'INSERT INTO budgets (user_id, category, allocated_cents, spent_cents, period) VALUES (?, ?, ?, ?, ?)'
    );
    for (const item of parsed.data.items) {
      ins.run(req.user!.id, item.category, item.allocated_cents, item.spent_cents, item.period);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const budgets = db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY id ASC').all(req.user!.id);
  res.status(201).json({ budgets });
});

const FX_RATES_TTL_MS = 10 * 60 * 1000;
const FX_HISTORY_TTL_MS = 30 * 60 * 1000;

let cachedFxRates: { expiresAt: number; payload: FxRatesResponse } | null = null;
let fxRatesInFlight: Promise<FxRatesResponse> | null = null;
const cachedFxHistory = new Map<string, { expiresAt: number; payload: FxHistoryResponse }>();
const cachedFxSparklines = new Map<string, { expiresAt: number; payload: FxSparklinesResponse }>();

function filterAllowedFxRates(rawRates: Record<string, unknown>): Record<string, number> {
  const filtered: Record<string, number> = { USD: 1.0 };
  for (const code of ALLOWED_FX_CODES) {
    const val = Number(rawRates[code]);
    if (Number.isFinite(val) && val > 0) {
      filtered[code] = val;
    }
  }
  if (!filtered.AED && FALLBACK_REFERENCE_RATES.AED) {
    filtered.AED = FALLBACK_REFERENCE_RATES.AED;
  }
  return filtered;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 2500): Promise<Record<string, unknown>> {
  const upstream = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, timeoutMs);
  if (!upstream.ok) {
    throw new Error(`FX upstream HTTP ${upstream.status}`);
  }
  return (await upstream.json()) as Record<string, unknown>;
}

function refreshFxRatesSingleFlight(): Promise<FxRatesResponse> {
  if (fxRatesInFlight) return fxRatesInFlight;
  const now = Date.now();
  fxRatesInFlight = (async (): Promise<FxRatesResponse> => {
    try {
      if (!isFeatureFlagEnabled('live_fx_rates')) {
        throw new Error('Live FX rates temporarily disabled by feature flag.');
      }
      const data = await fxRatesBreaker.execute(() =>
        fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD', 2500)
      );
      if (data.result === 'success' && data.rates && typeof data.rates === 'object') {
        const rates = filterAllowedFxRates(data.rates as Record<string, unknown>);
        const updatedUnix = Number(data.time_last_update_unix);
        const nextUnix = Number(data.time_next_update_unix);
        const payload: FxRatesResponse = {
          base: 'USD',
          is_live: true,
          is_demo: false,
          provider: 'ExchangeRate-API',
          label: 'Live spot exchange rates via ExchangeRate-API',
          updated_at:
            Number.isFinite(updatedUnix) && updatedUnix > 0
              ? new Date(updatedUnix * 1000).toISOString()
              : new Date(now).toISOString(),
          next_update_at:
            Number.isFinite(nextUnix) && nextUnix > 0
              ? new Date(nextUnix * 1000).toISOString()
              : undefined,
          rates,
        };
        cachedFxRates = { expiresAt: Date.now() + FX_RATES_TTL_MS, payload };
        return payload;
      }
    } catch {
      // Fall through to secondary provider
    }

    try {
      const data = await fetchJsonWithTimeout('https://api.frankfurter.dev/v1/latest?base=USD', 2500);
      if (data.rates && typeof data.rates === 'object') {
        const rates = filterAllowedFxRates(data.rates as Record<string, unknown>);
        const dateStr = typeof data.date === 'string' ? data.date : new Date(now).toISOString().slice(0, 10);
        const payload: FxRatesResponse = {
          base: 'USD',
          is_live: true,
          is_demo: false,
          provider: 'Frankfurter (ECB)',
          label: 'Live ECB reference exchange rates via Frankfurter',
          updated_at: `${dateStr}T00:00:00.000Z`,
          rates,
        };
        cachedFxRates = { expiresAt: Date.now() + FX_RATES_TTL_MS, payload };
        return payload;
      }
    } catch {
      // Fall through to cached or fallback
    }

    if (cachedFxRates) {
      return {
        ...cachedFxRates.payload,
        is_stale: true,
        label: `${cachedFxRates.payload.label} (cached)`,
      };
    }

    return {
      base: 'USD',
      is_live: false,
      is_demo: true,
      provider: 'Reference Fallback',
      label: 'Reference fallback rates (live feed temporarily unreachable)',
      updated_at: new Date(now).toISOString(),
      rates: FALLBACK_REFERENCE_RATES,
    } satisfies FxRatesResponse;
  })().finally(() => {
    fxRatesInFlight = null;
  });

  return fxRatesInFlight;
}

apiRouter.get('/tools/fx-rates', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const now = Date.now();

  if (!forceRefresh && cachedFxRates) {
    if (cachedFxRates.expiresAt > now) {
      res.json(cachedFxRates.payload);
      return;
    }
    // Stale-while-revalidate: serve cached spot rates immediately and refresh in background
    void refreshFxRatesSingleFlight();
    res.json({
      ...cachedFxRates.payload,
      is_stale: true,
      label: `${cachedFxRates.payload.label} (refreshing)`,
    });
    return;
  }

  const payload = await refreshFxRatesSingleFlight();
  res.json(payload);
});

apiRouter.get('/tools/fx-history', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const from = String(req.query.from || 'USD').trim().toUpperCase();
  const to = String(req.query.to || 'EUR').trim().toUpperCase();
  const rawDays = Number(req.query.days || 30);
  const days = Number.isFinite(rawDays) ? Math.max(7, Math.min(90, Math.round(rawDays))) : 30;

  if (!isValidCurrencyCode(from) || !isValidCurrencyCode(to)) {
    res.status(400).json({ detail: 'Unsupported currency code.' });
    return;
  }

  if (from === to) {
    const today = new Date().toISOString().slice(0, 10);
    res.json({
      from,
      to,
      days,
      available: true,
      provider: 'Identity Parity',
      points: [{ date: today, rate: 1 }],
      summary: summarizeFxSeries([{ date: today, rate: 1 }]),
    } satisfies FxHistoryResponse);
    return;
  }

  const cacheKey = `${from}_${to}_${days}`;
  const now = Date.now();
  const existing = cachedFxHistory.get(cacheKey);
  if (existing && existing.expiresAt > now) {
    res.json(existing.payload);
    return;
  }

  const endDate = new Date(now).toISOString().slice(0, 10);
  const startDate = new Date(now - days * 86_400_000).toISOString().slice(0, 10);

  if (NON_ECB_FX_CODES.has(from) || NON_ECB_FX_CODES.has(to)) {
    const unavailable: FxHistoryResponse = {
      from,
      to,
      days,
      available: false,
      provider: 'Frankfurter (ECB)',
      reason: `Historical ECB timeseries is not published for ${from}/${to}. Live spot conversion remains active.`,
      points: [],
      summary: null,
    };
    cachedFxHistory.set(cacheKey, { expiresAt: now + FX_HISTORY_TTL_MS, payload: unavailable });
    res.json(unavailable);
    return;
  }

  try {
    const url = `https://api.frankfurter.dev/v1/${encodeURIComponent(startDate)}..${encodeURIComponent(endDate)}?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(to)}`;
    const data = await fetchJsonWithTimeout(url, 4500);
    const ratesObj = data.rates && typeof data.rates === 'object' ? (data.rates as Record<string, Record<string, number>>) : {};
    const points: FxHistoryPoint[] = Object.keys(ratesObj)
      .sort()
      .map((date) => ({ date, rate: Number(ratesObj[date]?.[to]) }))
      .filter((p) => Number.isFinite(p.rate) && p.rate > 0);

    if (points.length === 0) {
      const unavailable: FxHistoryResponse = {
        from,
        to,
        days,
        available: false,
        provider: 'Frankfurter (ECB)',
        reason: `Historical ECB timeseries is not published for ${from}/${to}.`,
        points: [],
        summary: null,
      };
      cachedFxHistory.set(cacheKey, { expiresAt: now + FX_HISTORY_TTL_MS, payload: unavailable });
      res.json(unavailable);
      return;
    }

    const payload: FxHistoryResponse = {
      from,
      to,
      days,
      available: true,
      provider: 'Frankfurter (ECB)',
      points,
      summary: summarizeFxSeries(points),
    };
    cachedFxHistory.set(cacheKey, { expiresAt: now + FX_HISTORY_TTL_MS, payload });
    res.json(payload);
  } catch {
    res.json({
      from,
      to,
      days,
      available: false,
      provider: 'Frankfurter (ECB)',
      reason: `Historical series temporarily unavailable for ${from}/${to}.`,
      points: [],
      summary: null,
    } satisfies FxHistoryResponse);
  }
});

apiRouter.get('/tools/fx-sparklines', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const from = String(req.query.from || 'USD').trim().toUpperCase();
  const rawDays = Number(req.query.days || 30);
  const days = Number.isFinite(rawDays) ? Math.max(7, Math.min(90, Math.round(rawDays))) : 30;

  if (!isValidCurrencyCode(from)) {
    res.status(400).json({ detail: 'Unsupported base currency code.' });
    return;
  }

  const cacheKey = `${from}_${days}`;
  const now = Date.now();
  const existing = cachedFxSparklines.get(cacheKey);
  if (existing && existing.expiresAt > now) {
    res.json(existing.payload);
    return;
  }

  if (NON_ECB_FX_CODES.has(from)) {
    const unavailable: FxSparklinesResponse = {
      from,
      days,
      provider: 'Frankfurter (ECB)',
      available: false,
      series: {},
    };
    cachedFxSparklines.set(cacheKey, { expiresAt: now + FX_HISTORY_TTL_MS, payload: unavailable });
    res.json(unavailable);
    return;
  }

  const symbols = DEFAULT_MATRIX_CODES.filter((c) => c !== from && !NON_ECB_FX_CODES.has(c));
  const endDate = new Date(now).toISOString().slice(0, 10);
  const startDate = new Date(now - days * 86_400_000).toISOString().slice(0, 10);

  try {
    const url = `https://api.frankfurter.dev/v1/${encodeURIComponent(startDate)}..${encodeURIComponent(endDate)}?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(symbols.join(','))}`;
    const data = await fetchJsonWithTimeout(url, 4500);
    const ratesObj =
      data.rates && typeof data.rates === 'object'
        ? (data.rates as Record<string, Record<string, number>>)
        : {};
    const dates = Object.keys(ratesObj).sort();
    const series: Record<string, FxSparklineSeries> = {};

    for (const code of symbols) {
      const points = dates
        .map((d) => Number(ratesObj[d]?.[code]))
        .filter((v) => Number.isFinite(v) && v > 0);
      if (points.length >= 2) {
        const start = points[0];
        const end = points[points.length - 1];
        const changePct = start > 0 ? Math.round(((end - start) / start) * 10000) / 100 : 0;
        series[code] = { code, points, change_pct: changePct };
      }
    }

    const payload: FxSparklinesResponse = {
      from,
      days,
      provider: 'Frankfurter (ECB)',
      available: Object.keys(series).length > 0,
      series,
    };
    cachedFxSparklines.set(cacheKey, { expiresAt: now + FX_HISTORY_TTL_MS, payload });
    res.json(payload);
  } catch {
    res.json({
      from,
      days,
      provider: 'Frankfurter (ECB)',
      available: false,
      series: {},
    } satisfies FxSparklinesResponse);
  }
});

// ---------- CURRENCY RATE ALERTS ----------
const fxAlertCreateSchema = z.object({
  base_currency: z.string().min(3).max(4),
  target_currency: z.string().min(3).max(4),
  condition: z.enum(['above', 'below']),
  target_rate: z.number().finite().positive().max(1_000_000),
  note: z.string().max(160).optional().default(''),
});

const fxAlertUpdateSchema = z.object({
  condition: z.enum(['above', 'below']).optional(),
  target_rate: z.number().finite().positive().max(1_000_000).optional(),
  note: z.string().max(160).optional(),
  is_active: z.boolean().optional(),
});

function getLatestFxRatesMap(): Record<string, number> {
  if (cachedFxRates?.payload?.rates) {
    return cachedFxRates.payload.rates;
  }
  return FALLBACK_REFERENCE_RATES;
}

function enrichFxAlerts(userId: number, rates: Record<string, number>): FxRateAlert[] {
  const rows = db
    .prepare('SELECT * FROM fx_rate_alerts WHERE user_id = ? ORDER BY is_active DESC, created_at DESC, id DESC')
    .all(userId) as unknown as FxRateAlert[];
  return rows.map((row) => {
    const evalRes = evaluateFxAlert(row, rates);
    return {
      ...row,
      current_rate: evalRes.current_rate,
      distance_pct: evalRes.distance_pct,
      is_currently_met: evalRes.is_met,
    };
  });
}

function evaluateAndTriggerFxAlerts(userId: number, rates: Record<string, number>): FxRateAlert[] {
  const activeAlerts = db
    .prepare('SELECT * FROM fx_rate_alerts WHERE user_id = ? AND is_active = 1')
    .all(userId) as unknown as FxRateAlert[];
  const triggered: FxRateAlert[] = [];
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  for (const alert of activeAlerts) {
    const evalRes = evaluateFxAlert(alert, rates);
    if (!evalRes.is_met) continue;
    if (!shouldTriggerCooldown(alert.last_triggered_at, nowMs)) continue;

    db.prepare(
      `UPDATE fx_rate_alerts
       SET last_triggered_at = ?, last_triggered_rate = ?, trigger_count = trigger_count + 1, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(nowIso, evalRes.current_rate, alert.id, userId);

    const comparator = alert.condition === 'above' ? '≥' : '≤';
    const noteSuffix = alert.note.trim() ? ` · ${alert.note.trim()}` : '';
    createUserNotification(
      userId,
      `FX Alert: ${alert.base_currency}/${alert.target_currency} ${comparator} ${formatFxRate(alert.target_rate, alert.target_currency)}`,
      `Live rate reached ${formatFxRate(evalRes.current_rate, alert.target_currency)} ${alert.target_currency} (target ${alert.condition} ${formatFxRate(alert.target_rate, alert.target_currency)})${noteSuffix}.`,
      'fx_alert',
      { severity: 'warning', action_url: '/tools' }
    );

    const updated = db
      .prepare('SELECT * FROM fx_rate_alerts WHERE id = ?')
      .get(alert.id) as unknown as FxRateAlert;
    triggered.push({
      ...updated,
      current_rate: evalRes.current_rate,
      distance_pct: evalRes.distance_pct,
      is_currently_met: true,
    });
  }

  return triggered;
}

apiRouter.get('/tools/fx-alerts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rates = getLatestFxRatesMap();
  res.json({ alerts: enrichFxAlerts(req.user!.id, rates) });
});

apiRouter.post('/tools/fx-alerts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = fxAlertCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid FX alert payload.' });
    return;
  }
  const base = parsed.data.base_currency.trim().toUpperCase();
  const target = parsed.data.target_currency.trim().toUpperCase();
  if (!isValidCurrencyCode(base) || !isValidCurrencyCode(target)) {
    res.status(400).json({ detail: 'Unsupported currency code.' });
    return;
  }
  if (base === target) {
    res.status(400).json({ detail: 'Base and target currencies must be different.' });
    return;
  }

  const ins = db
    .prepare(
      `INSERT INTO fx_rate_alerts (user_id, base_currency, target_currency, condition, target_rate, note, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    )
    .run(req.user!.id, base, target, parsed.data.condition, parsed.data.target_rate, parsed.data.note.trim());

  const rates = getLatestFxRatesMap();
  const triggered = evaluateAndTriggerFxAlerts(req.user!.id, rates);
  const created = db
    .prepare('SELECT * FROM fx_rate_alerts WHERE id = ?')
    .get(Number(ins.lastInsertRowid)) as unknown as FxRateAlert;
  const evalRes = evaluateFxAlert(created, rates);

  res.status(201).json({
    alert: {
      ...created,
      current_rate: evalRes.current_rate,
      distance_pct: evalRes.distance_pct,
      is_currently_met: evalRes.is_met,
    },
    triggered_count: triggered.length,
  });
});

apiRouter.patch('/tools/fx-alerts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid alert identifier.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM fx_rate_alerts WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as FxRateAlert | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'FX alert not found.' });
    return;
  }

  const parsed = fxAlertUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid alert update.' });
    return;
  }

  const nextCondition = parsed.data.condition ?? existing.condition;
  const nextRate = parsed.data.target_rate ?? existing.target_rate;
  const nextNote = parsed.data.note !== undefined ? parsed.data.note.trim() : existing.note;
  const nextActive =
    parsed.data.is_active === undefined ? existing.is_active : parsed.data.is_active ? 1 : 0;
  const thresholdChanged =
    nextCondition !== existing.condition || nextRate !== existing.target_rate;

  db.prepare(
    `UPDATE fx_rate_alerts
     SET condition = ?, target_rate = ?, note = ?, is_active = ?,
         last_triggered_at = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(
    nextCondition,
    nextRate,
    nextNote,
    nextActive,
    thresholdChanged ? null : existing.last_triggered_at,
    id,
    req.user!.id
  );

  const rates = getLatestFxRatesMap();
  const triggered = nextActive ? evaluateAndTriggerFxAlerts(req.user!.id, rates) : [];
  const updated = db.prepare('SELECT * FROM fx_rate_alerts WHERE id = ?').get(id) as unknown as FxRateAlert;
  const evalRes = evaluateFxAlert(updated, rates);

  res.json({
    alert: {
      ...updated,
      current_rate: evalRes.current_rate,
      distance_pct: evalRes.distance_pct,
      is_currently_met: evalRes.is_met,
    },
    triggered_count: triggered.length,
  });
});

apiRouter.delete('/tools/fx-alerts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid alert identifier.' });
    return;
  }
  const del = db
    .prepare('DELETE FROM fx_rate_alerts WHERE id = ? AND user_id = ?')
    .run(id, req.user!.id);
  if (del.changes === 0) {
    res.status(404).json({ detail: 'FX alert not found.' });
    return;
  }
  res.json({ deleted: true });
});

apiRouter.post('/tools/fx-alerts/check', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  let rates = getLatestFxRatesMap();
  if (forceRefresh || !cachedFxRates || cachedFxRates.expiresAt <= Date.now()) {
    try {
      const data = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD', 4500);
      const rawRates = data.rates && typeof data.rates === 'object' ? (data.rates as Record<string, unknown>) : {};
      const filtered = filterAllowedFxRates(rawRates);
      if (Object.keys(filtered).length >= 8) {
        rates = filtered;
        cachedFxRates = {
          expiresAt: Date.now() + FX_RATES_TTL_MS,
          payload: {
            base: 'USD',
            is_live: true,
            is_demo: false,
            is_stale: false,
            provider: 'ExchangeRate-API',
            label: 'Live spot rates · ExchangeRate-API',
            updated_at: new Date().toISOString(),
            rates: filtered,
          },
        };
      }
    } catch {
      // Keep latest cached or reference snapshot
    }
  }

  const triggered = evaluateAndTriggerFxAlerts(req.user!.id, rates);
  res.json({
    checked_at: new Date().toISOString(),
    triggered_count: triggered.length,
    triggered,
    alerts: enrichFxAlerts(req.user!.id, rates),
  });
});

// ---------- SUPPORT TICKETS ----------
const supportTicketSchema = z.object({
  category: z.string().min(2).max(60),
  subject: z.string().min(3).max(160),
  description: z.string().min(8).max(2000),
});

apiRouter.get('/support/tickets', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC, id DESC')
    .all(req.user!.id);
  res.json({ tickets: rows, is_demo_workflow: true });
});

apiRouter.post('/support/tickets', supportRateLimiter, requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const shield = validateBotShield(req.body as Record<string, unknown>);
  if (!shield.ok) {
    res.status(400).json({ detail: shield.reason || 'Submission blocked by bot protection.' });
    return;
  }

  const parsed = supportTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Please complete all support ticket fields.' });
    return;
  }

  const recentDup = db
    .prepare(
      `SELECT id FROM support_tickets
       WHERE user_id = ? AND LOWER(subject) = LOWER(?) AND created_at >= datetime('now', '-15 seconds')`
    )
    .get(req.user!.id, parsed.data.subject.trim());
  if (recentDup) {
    res.status(429).json({ detail: 'Duplicate support submission detected. Please wait a moment before resubmitting.' });
    return;
  }

  const code = `SUP-${Math.floor(10000 + Math.random() * 89999)}`;
  const result = db
    .prepare(
      `INSERT INTO support_tickets (user_id, ticket_code, category, subject, description, status, is_demo)
       VALUES (?, ?, ?, ?, ?, 'submitted', 1)`
    )
    .run(req.user!.id, code, parsed.data.category.trim(), parsed.data.subject.trim(), parsed.data.description.trim());

  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(Number(result.lastInsertRowid));
  createUserNotification(
    req.user!.id,
    'Support Ticket Logged',
    `In-app demonstration ticket ${code}: ${parsed.data.subject.trim()}`,
    'support'
  );
  res.status(201).json({ ticket, is_demo_workflow: true });
});

// ---------- NOTIFICATIONS ----------
apiRouter.get('/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawLimit = Number(req.query.limit || 50);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.round(rawLimit))) : 50;
  const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : 0;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.round(rawOffset)) : 0;
  const totalRow = db
    .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?')
    .get(req.user!.id) as { cnt: number };
  const total = Number(totalRow?.cnt || 0);
  const rows = db
    .prepare(
      'SELECT * FROM notifications WHERE user_id = ? ORDER BY is_pinned DESC, created_at DESC, id DESC LIMIT ? OFFSET ?'
    )
    .all(req.user!.id, limit, offset);
  const unreadRow = db
    .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.user!.id) as { cnt: number };
  const hasMore = offset + rows.length < total;
  res.json({
    notifications: rows,
    unread_count: unreadRow.cnt,
    pagination: {
      limit,
      offset,
      total,
      has_more: hasMore,
      next_offset: hasMore ? offset + rows.length : null,
    },
  });
});

apiRouter.put('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const upd = db
    .prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0')
    .run(req.user!.id);
  res.json({ updated: true, count: upd.changes });
});

apiRouter.delete('/notifications/clear-read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const del = db
    .prepare('DELETE FROM notifications WHERE user_id = ? AND is_read = 1 AND is_pinned = 0')
    .run(req.user!.id);
  res.json({ deleted: true, count: del.changes });
});

apiRouter.put('/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid notification identifier.' });
    return;
  }
  const desired =
    typeof req.body?.is_read === 'boolean' ? (req.body.is_read ? 1 : 0) : 1;
  const resUpd = db
    .prepare('UPDATE notifications SET is_read = ? WHERE id = ? AND user_id = ?')
    .run(desired, id, req.user!.id);
  if (resUpd.changes === 0) {
    res.status(404).json({ detail: 'Notification not found.' });
    return;
  }
  const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id);
  res.json({ notification: notif });
});

apiRouter.put('/notifications/:id/pin', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid notification identifier.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, is_pinned FROM notifications WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as { id: number; is_pinned: number } | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Notification not found.' });
    return;
  }
  const nextPin = existing.is_pinned ? 0 : 1;
  db.prepare('UPDATE notifications SET is_pinned = ? WHERE id = ? AND user_id = ?').run(
    nextPin,
    id,
    req.user!.id
  );
  const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id);
  res.json({ notification: notif });
});

apiRouter.delete('/notifications/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid notification identifier.' });
    return;
  }
  const del = db
    .prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?')
    .run(id, req.user!.id);
  if (del.changes === 0) {
    res.status(404).json({ detail: 'Notification not found.' });
    return;
  }
  res.json({ deleted: true });
});

// ---------- WORKSPACE KANBAN ----------
const taskSchema = z.object({
  title: z.string().min(2).max(160),
  description: z.string().max(600).default(''),
  status_column: z.enum(['todo', 'in_progress', 'review', 'completed']).default('todo'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  category_label: z.string().min(2).max(40).default('Treasury'),
  assignee_name: z.string().min(2).max(80).default('Workspace Owner'),
  due_date: z.string().min(4),
  progress_pct: z.number().int().min(0).max(100).default(0),
  comments_json: z.string().optional(),
  sort_order: z.number().int().optional(),
});

apiRouter.get('/workspace/tasks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM workspace_tasks WHERE user_id = ? ORDER BY sort_order ASC, id ASC')
    .all(req.user!.id);
  res.json({ tasks: rows });
});

apiRouter.post('/workspace/tasks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = taskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid workspace task payload.' });
    return;
  }

  const initials = parsed.data.assignee_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'AM';

  const result = db
    .prepare(
      `INSERT INTO workspace_tasks (user_id, title, description, status_column, priority, category_label, assignee_name, assignee_initials, due_date, progress_pct, comments_json, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      parsed.data.title.trim(),
      parsed.data.description,
      parsed.data.status_column,
      parsed.data.priority,
      parsed.data.category_label,
      parsed.data.assignee_name.trim(),
      initials,
      parsed.data.due_date,
      parsed.data.status_column === 'completed' ? 100 : parsed.data.progress_pct,
      parsed.data.comments_json || '[]',
      parsed.data.sort_order ?? 0
    );

  const task = db.prepare('SELECT * FROM workspace_tasks WHERE id = ?').get(Number(result.lastInsertRowid));
  wsManager.broadcastToUser(req.user!.id, 'workspace.task_updated', task);
  res.status(201).json({ task });
});

apiRouter.put('/workspace/tasks/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid workspace task identifier.' });
    return;
  }
  const existing = db.prepare('SELECT * FROM workspace_tasks WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Workspace task not found.' });
    return;
  }

  const parsed = taskSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid task update.' });
    return;
  }

  const nextAssignee = parsed.data.assignee_name?.trim() ?? String(existing.assignee_name);
  const initials =
    nextAssignee
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('') || String(existing.assignee_initials);

  const nextStatus = parsed.data.status_column ?? String(existing.status_column);
  const nextProgress =
    nextStatus === 'completed' ? 100 : parsed.data.progress_pct ?? Number(existing.progress_pct);

  db.prepare(
    `UPDATE workspace_tasks
     SET title = ?, description = ?, status_column = ?, priority = ?, category_label = ?, assignee_name = ?, assignee_initials = ?, due_date = ?, progress_pct = ?, comments_json = ?, sort_order = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.title?.trim() ?? String(existing.title),
    parsed.data.description ?? String(existing.description),
    nextStatus,
    parsed.data.priority ?? String(existing.priority),
    parsed.data.category_label ?? String(existing.category_label),
    nextAssignee,
    initials,
    parsed.data.due_date ?? String(existing.due_date),
    nextProgress,
    parsed.data.comments_json ?? String(existing.comments_json),
    parsed.data.sort_order ?? Number(existing.sort_order),
    id,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM workspace_tasks WHERE id = ?').get(id);
  wsManager.broadcastToUser(req.user!.id, 'workspace.task_updated', updated);
  res.json({ task: updated });
});

apiRouter.delete('/workspace/tasks/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid workspace task identifier.' });
    return;
  }
  const resDel = db.prepare('DELETE FROM workspace_tasks WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (resDel.changes === 0) {
    res.status(404).json({ detail: 'Workspace task not found.' });
    return;
  }
  wsManager.broadcastToUser(req.user!.id, 'workspace.task_updated', { id, deleted: true });
  res.json({ deleted: true, id });
});

// ---------- AUTOMATIONS ----------
const automationSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().min(2).max(400),
  category: z.string().min(2).max(80),
  frequency: z.string().min(2).max(80),
  is_active: z.boolean().default(true),
  config_json: z.string().default('{}'),
  trigger_type: z.enum(['schedule', 'event', 'condition']).optional(),
  event_name: z.string().max(80).optional(),
  autonomy_level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  max_retries: z.number().int().min(1).max(6).optional(),
  timeout_ms: z.number().int().min(1000).max(60000).optional(),
});

apiRouter.get('/automations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM automations WHERE user_id = ? ORDER BY id ASC')
    .all(req.user!.id) as unknown as AutomationRuleRow[];
  const latestMap = getLatestRunByAutomation(req.user!.id);
  const runCountRows = db
    .prepare('SELECT automation_id, COUNT(*) AS cnt FROM automation_runs WHERE user_id = ? GROUP BY automation_id')
    .all(req.user!.id) as Array<{ automation_id: number; cnt: number }>;
  const runCountMap = new Map<number, number>(runCountRows.map((r) => [Number(r.automation_id), Number(r.cnt)]));

  const enriched = rows.map((row) => ({
    ...row,
    latest_run: latestMap.get(row.id) ?? null,
    run_count: runCountMap.get(row.id) ?? 0,
  }));
  const recentRuns = listAutomationRuns(req.user!.id, { limit: 30 });
  const settings = getOrCreateAutomationSettings(req.user!.id);
  const engineHealth = getAutomationEngineHealth(req.user!.id);
  const approvals = listAutomationApprovals(req.user!.id, 30);
  const jobs = listAutomationJobs(req.user!.id, 30);
  const recentEvents = listAutomationEvents(req.user!.id, 25);

  res.json({
    automations: enriched,
    recent_runs: recentRuns,
    settings,
    engine_health: engineHealth,
    approvals,
    jobs,
    recent_events: recentEvents,
    templates: AUTOMATION_TEMPLATES,
  });
});

apiRouter.get('/automations/runs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawLimit = Number(req.query.limit || 25);
  const rawAutoId = typeof req.query.automation_id === 'string' ? parsePositiveIntId(req.query.automation_id) : null;
  const runs = listAutomationRuns(req.user!.id, {
    automationId: rawAutoId ?? undefined,
    limit: Number.isFinite(rawLimit) ? rawLimit : 25,
  });
  res.json({ runs });
});

apiRouter.post('/automations/run-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const includePaused = Boolean((req.body as { include_paused?: boolean } | undefined)?.include_paused);
  const rows = db
    .prepare(
      includePaused
        ? 'SELECT * FROM automations WHERE user_id = ? ORDER BY id ASC'
        : 'SELECT * FROM automations WHERE user_id = ? AND is_active = 1 ORDER BY id ASC'
    )
    .all(req.user!.id) as unknown as AutomationRuleRow[];

  const runs = [];
  let triggered = 0;
  let healthy = 0;
  let completed = 0;
  let failed = 0;

  for (const row of rows) {
    const result = executeAutomationRule(row, 'batch_test');
    runs.push(result.run);
    if (result.run.status === 'triggered') triggered += 1;
    else if (result.run.status === 'healthy') healthy += 1;
    else if (result.run.status === 'completed') completed += 1;
    else failed += 1;
    wsManager.broadcastToUser(req.user!.id, 'automation.executed', result.automation);
  }

  createUserNotification(
    req.user!.id,
    'Automation Test Run Complete',
    `Executed ${runs.length} rule(s): ${triggered} alert(s) triggered, ${healthy} healthy, ${completed} report(s) compiled.`,
    'automation',
    { severity: triggered > 0 ? 'warning' : 'success', action_url: '/automations' }
  );

  res.json({
    runs,
    summary: {
      total: runs.length,
      triggered,
      healthy,
      completed,
      failed,
    },
  });
});

apiRouter.post('/automations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = automationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid automation payload.' });
    return;
  }

  const triggerType = parsed.data.trigger_type ?? 'schedule';
  const nextRunAt = triggerType === 'event' ? null : computeNextRunIso(parsed.data.frequency);
  const nowIso = new Date().toISOString();

  const resIns = db
    .prepare(
      `INSERT INTO automations
       (user_id, name, description, category, frequency, is_active, execution_mode, config_json,
        trigger_type, event_name, autonomy_level, next_run_at, max_retries, timeout_ms, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'live_rule_engine', ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      parsed.data.name.trim(),
      parsed.data.description.trim(),
      parsed.data.category.trim(),
      parsed.data.frequency.trim(),
      parsed.data.is_active ? 1 : 0,
      parsed.data.config_json,
      triggerType,
      parsed.data.event_name?.trim() ?? '',
      parsed.data.autonomy_level ?? 1,
      nextRunAt,
      parsed.data.max_retries ?? 3,
      parsed.data.timeout_ms ?? 15000,
      nowIso
    );

  const automation = db.prepare('SELECT * FROM automations WHERE id = ?').get(Number(resIns.lastInsertRowid));
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', automation);
  res.status(201).json({ automation });
});

apiRouter.post('/automations/templates', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const key = typeof (req.body as { template_key?: string } | undefined)?.template_key === 'string'
    ? (req.body as { template_key: string }).template_key.trim()
    : '';
  const tpl = AUTOMATION_TEMPLATES.find((t) => t.key === key);
  if (!tpl) {
    res.status(404).json({ detail: 'Automation template not found.' });
    return;
  }

  const nextRunAt = tpl.trigger_type === 'event' ? null : computeNextRunIso(tpl.frequency);
  const nowIso = new Date().toISOString();
  const resIns = db
    .prepare(
      `INSERT INTO automations
       (user_id, name, description, category, frequency, is_active, execution_mode, config_json,
        trigger_type, event_name, autonomy_level, next_run_at, max_retries, timeout_ms, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 'live_rule_engine', ?, ?, ?, ?, ?, 3, 15000, ?)`
    )
    .run(
      req.user!.id,
      tpl.name,
      tpl.description,
      tpl.category,
      tpl.frequency,
      JSON.stringify(tpl.default_config),
      tpl.trigger_type,
      tpl.event_name,
      tpl.autonomy_level,
      nextRunAt,
      nowIso
    );

  const created = db
    .prepare('SELECT * FROM automations WHERE id = ?')
    .get(Number(resIns.lastInsertRowid)) as unknown as AutomationRuleRow;
  // Execute immediately so users get verified baseline metrics right away
  const { automation, run } = executeAutomationRule(created, 'manual', {
    idempotencyKey: `tpl:${req.user!.id}:${created.id}:init`,
  });
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { ...automation, latest_run: run });
  res.status(201).json({ automation: { ...automation, latest_run: run }, run });
});

apiRouter.get('/automations/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    settings: getOrCreateAutomationSettings(req.user!.id),
    engine_health: getAutomationEngineHealth(req.user!.id),
  });
});

const automationSettingsSchema = z.object({
  emergency_paused: z.boolean().optional(),
  default_autonomy_level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  timezone: z.string().min(1).max(64).optional(),
  quiet_hours_start: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  quiet_hours_end: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  daily_digest_enabled: z.boolean().optional(),
  weekly_digest_enabled: z.boolean().optional(),
  auto_recover_on_start: z.boolean().optional(),
});

apiRouter.put('/automations/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = automationSettingsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid automation settings.' });
    return;
  }
  const updated = updateAutomationSettings(req.user!.id, parsed.data);
  if (parsed.data.emergency_paused !== undefined) {
    createUserNotification(
      req.user!.id,
      parsed.data.emergency_paused ? 'Automations Emergency Paused' : 'Automations Resumed',
      parsed.data.emergency_paused
        ? 'Non-essential scheduled and event automations are paused. Security monitoring and backup checks stay active.'
        : 'All active scheduled and event-driven automation workflows have resumed.',
      'automation',
      { severity: parsed.data.emergency_paused ? 'warning' : 'success', action_url: '/automations' }
    );
  }
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { settings_updated: true });
  res.json({
    settings: updated,
    engine_health: getAutomationEngineHealth(req.user!.id),
  });
});

apiRouter.post('/automations/recover', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = recoverInterruptedAndOverdueJobs(req.user!.id);
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { recovery: true, ...result });
  res.json({
    ...result,
    engine_health: getAutomationEngineHealth(req.user!.id),
  });
});

apiRouter.get('/automations/jobs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const limit = Number(req.query.limit || 30);
  res.json({
    jobs: listAutomationJobs(req.user!.id, Number.isFinite(limit) ? limit : 30),
    engine_health: getAutomationEngineHealth(req.user!.id),
  });
});

apiRouter.post('/automations/jobs/:jobId/retry', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const jobId = parsePositiveIntId(req.params.jobId);
  if (!jobId) {
    res.status(400).json({ detail: 'Invalid job ID.' });
    return;
  }
  const updated = retryAutomationJob(req.user!.id, jobId);
  if (!updated) {
    res.status(404).json({ detail: 'Job not found.' });
    return;
  }
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { job_retried: jobId });
  res.json({ job: updated });
});

apiRouter.post('/automations/jobs/:jobId/cancel', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const jobId = parsePositiveIntId(req.params.jobId);
  if (!jobId) {
    res.status(400).json({ detail: 'Invalid job ID.' });
    return;
  }
  const updated = cancelAutomationJob(req.user!.id, jobId);
  if (!updated) {
    res.status(404).json({ detail: 'Pending or retrying job not found.' });
    return;
  }
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { job_cancelled: jobId });
  res.json({ job: updated });
});

apiRouter.get('/automations/approvals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ approvals: listAutomationApprovals(req.user!.id, 40) });
});

const approvalCreateSchema = z.object({
  automation_id: z.number().int().positive().nullable().optional(),
  title: z.string().min(2).max(140),
  action_type: z.string().min(2).max(60),
  category: z.string().min(2).max(60).default('Payments'),
  autonomy_level: z.union([z.literal(2), z.literal(3)]).default(3),
  summary: z.string().max(400).default(''),
  payload: z.record(z.string(), z.unknown()).default({}),
});

apiRouter.post('/automations/approvals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = approvalCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid approval request.' });
    return;
  }
  const approval = createAutomationApproval({
    userId: req.user!.id,
    automationId: parsed.data.automation_id ?? null,
    title: parsed.data.title,
    actionType: parsed.data.action_type,
    category: parsed.data.category,
    autonomyLevel: parsed.data.autonomy_level,
    summary: parsed.data.summary,
    payload: parsed.data.payload,
  });
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { approval_created: approval.id });
  res.status(201).json({ approval });
});

const approvalDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().max(300).optional(),
  expected_payload_hash: z.string().max(128).optional(),
});

apiRouter.post('/automations/approvals/:id/decision', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid approval identifier.' });
    return;
  }
  const parsed = approvalDecisionSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: 'Decision must be approved or rejected.' });
    return;
  }
  const { approval, error } = decideAutomationApproval({
    userId: req.user!.id,
    approvalId: id,
    decision: parsed.data.decision,
    reviewerName: req.user!.full_name || req.user!.email,
    reason: parsed.data.reason,
    expectedPayloadHash: parsed.data.expected_payload_hash,
  });
  if (error) {
    res.status(409).json({ detail: error, approval });
    return;
  }
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { approval_decided: id, decision: parsed.data.decision });
  res.json({ approval });
});

apiRouter.get('/automations/events', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const limit = Number(req.query.limit || 25);
  res.json({
    events: listAutomationEvents(req.user!.id, Number.isFinite(limit) ? limit : 25),
    available_events: AUTOMATION_EVENTS,
  });
});

apiRouter.post('/automations/events/dispatch', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawName = typeof (req.body as { event_name?: string } | undefined)?.event_name === 'string'
    ? (req.body as { event_name: string }).event_name.trim()
    : '';
  if (!AUTOMATION_EVENTS.includes(rawName as (typeof AUTOMATION_EVENTS)[number])) {
    res.status(422).json({ detail: 'Unsupported automation event name.' });
    return;
  }
  const payload =
    (req.body as { payload?: Record<string, unknown> } | undefined)?.payload ?? {};
  const result = emitAutomationEvent({
    userId: req.user!.id,
    eventName: rawName,
    payload,
  });
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { event_dispatched: rawName, count: result.runs.length });
  res.json(result);
});

apiRouter.put('/automations/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid automation identifier.' });
    return;
  }
  const existing = db.prepare('SELECT * FROM automations WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Automation rule not found.' });
    return;
  }

  const parsed = automationSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid automation update.' });
    return;
  }

  db.prepare(
    `UPDATE automations
     SET name = ?, description = ?, category = ?, frequency = ?, is_active = ?, config_json = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.name?.trim() ?? String(existing.name),
    parsed.data.description?.trim() ?? String(existing.description),
    parsed.data.category?.trim() ?? String(existing.category),
    parsed.data.frequency?.trim() ?? String(existing.frequency),
    parsed.data.is_active === undefined ? Number(existing.is_active) : parsed.data.is_active ? 1 : 0,
    parsed.data.config_json ?? String(existing.config_json),
    id,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM automations WHERE id = ?').get(id);
  res.json({ automation: updated });
});

apiRouter.post('/automations/:id/run', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid automation identifier.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM automations WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as unknown as AutomationRuleRow | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Automation rule not found.' });
    return;
  }

  const { automation: updated, run } = executeAutomationRule(existing, 'manual');
  wsManager.broadcastToUser(req.user!.id, 'automation.executed', { ...updated, latest_run: run });
  createUserNotification(
    req.user!.id,
    run.status === 'triggered' ? `${existing.name}: Alert Triggered` : `${existing.name}: Completed`,
    run.summary,
    'automation',
    {
      severity: run.status === 'triggered' ? 'warning' : run.status === 'failed' ? 'critical' : 'success',
      action_url: '/automations',
    }
  );
  res.json({ automation: { ...updated, latest_run: run }, run });
});

apiRouter.delete('/automations/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid automation identifier.' });
    return;
  }
  const resDel = db.prepare('DELETE FROM automations WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (resDel.changes === 0) {
    res.status(404).json({ detail: 'Automation rule not found.' });
    return;
  }
  res.json({ deleted: true, id });
});

// ---------- LOCATIONS & GEOGRAPHICAL BUSINESS INTELLIGENCE (LEAFLET MAP) ----------
const workspaceLocationSchema = z.object({
  name: z.string().min(2).max(120),
  city: z.string().min(2).max(80),
  country: z.string().min(2).max(80),
  region: z.string().min(2).max(80),
  office_type: z.enum(['Headquarters', 'Regional Office', 'Branch', 'Client Distribution']),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: z.string().max(200).optional().default(''),
  summary: z.string().max(400).optional().default(''),
  account_ids: z.array(z.number().int().positive()).max(50).optional(),
  client_ids: z.array(z.number().int().positive()).max(50).optional(),
});

function buildEnrichedWorkspaceLocations(userId: number): RawGeoLocation[] {
  const hubs = db
    .prepare('SELECT * FROM workspace_locations WHERE user_id = ? ORDER BY id ASC')
    .all(userId) as unknown as Array<RawGeoLocation>;
  if (hubs.length === 0) return [];

  const linkedAccounts = db
    .prepare('SELECT id, location_id, balance_cents FROM accounts WHERE user_id = ? AND location_id IS NOT NULL')
    .all(userId) as Array<{ id: number; location_id: number; balance_cents: number }>;

  const linkedClients = db
    .prepare('SELECT id, location_id, managed_assets_cents FROM clients WHERE user_id = ? AND location_id IS NOT NULL')
    .all(userId) as Array<{ id: number; location_id: number; managed_assets_cents: number }>;

  const txVolumesByAccount = new Map<number, number>();
  const txRows = db
    .prepare(
      `SELECT t.account_id, SUM(ABS(t.amount_cents)) as volume_cents, COUNT(*) as tx_count
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE t.user_id = ? AND a.user_id = ? AND a.location_id IS NOT NULL
       GROUP BY t.account_id`
    )
    .all(userId, userId) as Array<{ account_id: number; volume_cents: number; tx_count: number }>;
  const txCountByAccount = new Map<number, number>();
  for (const r of txRows) {
    txVolumesByAccount.set(r.account_id, Number(r.volume_cents) || 0);
    txCountByAccount.set(r.account_id, Number(r.tx_count) || 0);
  }

  return hubs.map((hub) => {
    const accts = linkedAccounts.filter((a) => a.location_id === hub.id);
    const cls = linkedClients.filter((c) => c.location_id === hub.id);
    const acctAssets = accts.reduce((s, a) => s + Math.max(0, Number(a.balance_cents) || 0), 0);
    const clientAssets = cls.reduce((s, c) => s + Math.max(0, Number(c.managed_assets_cents) || 0), 0);
    const txVolume = accts.reduce((s, a) => s + (txVolumesByAccount.get(a.id) || 0), 0);
    const txCount = accts.reduce((s, a) => s + (txCountByAccount.get(a.id) || 0), 0);

    return {
      ...hub,
      active_accounts: accts.length,
      client_count: cls.length,
      managed_assets_cents: acctAssets + clientAssets,
      transaction_volume_cents: txVolume,
      recent_activity_json: JSON.stringify(Array.from({ length: txCount }, (_, idx) => `entry-${idx}`)),
    };
  });
}

apiRouter.get('/locations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const mode: GeoNetworkMode = req.query.mode === 'workspace' ? 'workspace' : 'demonstration';
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  const accessPolicy = getGeoAccessPolicy({
    roleLabel: workspace?.role_label || '',
    accountStatus: req.user!.account_status,
    emailVerified: req.user!.email_verified,
  });

  const rawRows: RawGeoLocation[] =
    mode === 'workspace'
      ? buildEnrichedWorkspaceLocations(req.user!.id)
      : (db.prepare('SELECT * FROM locations ORDER BY managed_assets_cents DESC').all() as unknown as Array<RawGeoLocation>);

  const dashboard = buildGeoBiDashboard({
    locations: rawRows,
    mode,
  });

  res.json({
    ...dashboard,
    access_policy: accessPolicy,
    workspace_id: workspace?.id ?? null,
  });
});

apiRouter.post('/locations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  const roleLabel = workspace?.role_label || '';
  if (!isAuthorizedGeoRole(roleLabel)) {
    logSecurityEvent({
      userId: req.user!.id,
      email: req.user!.email,
      eventType: 'geo_hub_create_denied',
      detail: `Blocked hub creation for restricted role "${roleLabel}".`,
      ipAddress: getClientIp(req),
    });
    res.status(403).json({ detail: `Role "${roleLabel}" cannot modify workspace network locations.` });
    return;
  }

  const parsed = workspaceLocationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid geographic hub payload.' });
    return;
  }

  let newId = 0;
  db.exec('BEGIN');
  try {
    const ins = db
      .prepare(
        `INSERT INTO workspace_locations
         (user_id, name, city, country, region, office_type, latitude, longitude, address, summary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user!.id,
        parsed.data.name.trim(),
        parsed.data.city.trim(),
        parsed.data.country.trim(),
        parsed.data.region.trim(),
        parsed.data.office_type,
        parsed.data.latitude,
        parsed.data.longitude,
        parsed.data.address.trim(),
        parsed.data.summary.trim()
      );
    newId = Number(ins.lastInsertRowid);

    if (parsed.data.account_ids && parsed.data.account_ids.length > 0) {
      const updAcct = db.prepare('UPDATE accounts SET location_id = ? WHERE id = ? AND user_id = ?');
      for (const acctId of parsed.data.account_ids) {
        updAcct.run(newId, acctId, req.user!.id);
      }
    }
    if (parsed.data.client_ids && parsed.data.client_ids.length > 0) {
      const updClient = db.prepare('UPDATE clients SET location_id = ? WHERE id = ? AND user_id = ?');
      for (const clientId of parsed.data.client_ids) {
        updClient.run(newId, clientId, req.user!.id);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = db.prepare('SELECT * FROM workspace_locations WHERE id = ?').get(newId);
  res.status(201).json({ location: created });
});

apiRouter.delete('/locations/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid location identifier.' });
    return;
  }
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  const roleLabel = workspace?.role_label || '';
  if (!isAuthorizedGeoRole(roleLabel)) {
    res.status(403).json({ detail: `Role "${roleLabel}" cannot remove workspace network locations.` });
    return;
  }

  const del = db.prepare('DELETE FROM workspace_locations WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (del.changes === 0) {
    res.status(404).json({ detail: 'Workspace location not found.' });
    return;
  }
  res.json({ deleted: true, id });
});

const geoAuthorizeSchema = z.object({
  password: z.string().min(1, 'Account password is required to unlock sensitive records.'),
});

apiRouter.post('/locations/authorize-sensitive', requireAuth, otpRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  const roleLabel = workspace?.role_label || '';
  const policy = getGeoAccessPolicy({
    roleLabel,
    accountStatus: req.user!.account_status,
    emailVerified: req.user!.email_verified,
  });

  if (!policy.authorized || !workspace) {
    logSecurityEvent({
      userId: req.user!.id,
      email: req.user!.email,
      eventType: 'geo_sensitive_access_denied',
      detail: `Sensitive Geo-BI unlock denied for role "${roleLabel}".`,
      ipAddress: getClientIp(req),
    });
    res.status(403).json({ detail: policy.reason });
    return;
  }

  const parsed = geoAuthorizeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Password is required.' });
    return;
  }

  const userRow = db
    .prepare('SELECT id, password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { id: number; password_hash: string } | undefined;

  const geoPwCheck = userRow
    ? await verifyPasswordAsync(parsed.data.password, userRow.password_hash)
    : { ok: false, needsRehash: false };
  if (!userRow || !geoPwCheck.ok) {
    logSecurityEvent({
      userId: req.user!.id,
      email: req.user!.email,
      eventType: 'geo_sensitive_access_failed',
      detail: 'Incorrect password supplied during Geo-BI sensitive detail unlock.',
      ipAddress: getClientIp(req),
    });
    res.status(401).json({ detail: 'Incorrect password. Sensitive transaction and client records remain masked.' });
    return;
  }

  const clearanceToken = signGeoClearanceToken(req.user!.id, workspace.id, policy.role_label);
  logSecurityEvent({
    userId: req.user!.id,
    email: req.user!.email,
    eventType: 'geo_sensitive_access_granted',
    detail: `Authorized temporary Geo-BI sensitive clearance (${policy.role_label}) on workspace "${workspace.name}".`,
    ipAddress: getClientIp(req),
  });

  res.json({
    authorized: true,
    clearance_token: clearanceToken,
    expires_in_seconds: 600,
    role_label: policy.role_label,
  });
});

apiRouter.get('/locations/:id/sensitive', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid location identifier.' });
    return;
  }

  const mode: GeoNetworkMode = req.query.mode === 'workspace' ? 'workspace' : 'demonstration';
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  const roleLabel = workspace?.role_label || '';
  const policy = getGeoAccessPolicy({
    roleLabel,
    accountStatus: req.user!.account_status,
    emailVerified: req.user!.email_verified,
  });

  const clearanceHeader = typeof req.headers['x-geo-clearance'] === 'string' ? req.headers['x-geo-clearance'].trim() : '';
  const clearance = clearanceHeader ? verifyGeoClearanceToken(clearanceHeader) : null;

  const clearanceValid =
    Boolean(policy.authorized) &&
    Boolean(workspace) &&
    Boolean(clearance) &&
    clearance!.sub === req.user!.id &&
    clearance!.ws === workspace!.id &&
    clearance!.role.toLowerCase() === policy.role_label.toLowerCase();

  if (!clearanceValid) {
    logSecurityEvent({
      userId: req.user!.id,
      email: req.user!.email,
      eventType: 'geo_sensitive_access_denied',
      detail: `Unauthorized request to /locations/${id}/sensitive (mode=${mode}, role=${policy.role_label}).`,
      ipAddress: getClientIp(req),
    });
    res.status(403).json({
      detail: policy.authorized
        ? 'Privacy clearance verification required before inspecting regional transactions and client identities.'
        : policy.reason,
    });
    return;
  }

  if (mode === 'workspace') {
    const hub = db
      .prepare('SELECT * FROM workspace_locations WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as RawGeoLocation | undefined;
    if (!hub) {
      res.status(404).json({ detail: 'Workspace location not found.' });
      return;
    }

    const transactions = db
      .prepare(
        `SELECT t.id, t.reference_code, t.title, t.category, t.amount_cents, t.type, t.payment_method, t.status, t.occurred_at,
                a.name as account_name
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE t.user_id = ? AND a.user_id = ? AND a.location_id = ?
         ORDER BY t.occurred_at DESC, t.id DESC
         LIMIT 25`
      )
      .all(req.user!.id, req.user!.id, hub.id);

    const clients = db
      .prepare(
        `SELECT id, client_code, name, email, company, account_type, managed_assets_cents, status
         FROM clients
         WHERE user_id = ? AND location_id = ?
         ORDER BY managed_assets_cents DESC, id DESC`
      )
      .all(req.user!.id, hub.id);

    res.json({
      location_id: hub.id,
      hub_name: hub.name,
      city: hub.city,
      country: hub.country,
      region: hub.region,
      full_address: hub.address || `${hub.city}, ${hub.country}`,
      is_demonstration: false,
      transactions,
      clients,
    });
    return;
  }

  const demoLoc = db.prepare('SELECT * FROM locations WHERE id = ?').get(id) as RawGeoLocation | undefined;
  if (!demoLoc) {
    res.status(404).json({ detail: 'Demonstration location not found.' });
    return;
  }

  res.json(buildDemoHubSensitiveDetails(demoLoc));
});

// ---------- AI FINANCIAL ASSISTANT ----------
apiRouter.get('/assistant/conversations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare(
    `DELETE FROM ai_conversations
     WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM ai_messages WHERE conversation_id = ai_conversations.id)`
  ).run(req.user!.id);
  const rows = db
    .prepare('SELECT * FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 30')
    .all(req.user!.id);
  res.json({ conversations: rows });
});

apiRouter.post('/assistant/conversations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim().slice(0, 120) : 'New Financial Analysis';
  const r = db.prepare('INSERT INTO ai_conversations (user_id, title) VALUES (?, ?)').run(req.user!.id, title);
  const conversation = db.prepare('SELECT * FROM ai_conversations WHERE id = ?').get(Number(r.lastInsertRowid));
  res.status(201).json({ conversation });
});

apiRouter.get('/assistant/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const convId = parsePositiveIntId(req.params.id);
  if (!convId) {
    res.status(400).json({ detail: 'Invalid conversation identifier.' });
    return;
  }
  const conv = db.prepare('SELECT * FROM ai_conversations WHERE id = ? AND user_id = ?').get(convId, req.user!.id);
  if (!conv) {
    res.status(404).json({ detail: 'Conversation not found.' });
    return;
  }
  const rows = db
    .prepare('SELECT id, role, content, source_mode, summary_cards_json, chart_preview_json, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY id ASC')
    .all(convId) as Array<Record<string, unknown>>;

  res.json({
    conversation: conv,
    messages: rows.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      source_mode: m.source_mode,
      summary_cards: JSON.parse(String(m.summary_cards_json || '[]')),
      chart_preview: JSON.parse(String(m.chart_preview_json || '[]')),
      created_at: m.created_at,
    })),
  });
});

apiRouter.delete('/assistant/conversations/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const convId = parsePositiveIntId(req.params.id);
  if (!convId) {
    res.status(400).json({ detail: 'Invalid conversation identifier.' });
    return;
  }
  const resDel = db.prepare('DELETE FROM ai_conversations WHERE id = ? AND user_id = ?').run(convId, req.user!.id);
  if (resDel.changes === 0) {
    res.status(404).json({ detail: 'Conversation not found.' });
    return;
  }
  res.json({ deleted: true, id: convId });
});

const assistantSchema = z.object({
  message: z.string().min(1).max(1000),
  conversation_id: z.number().int().positive().optional(),
});

apiRouter.post('/assistant/chat', assistantRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const shield = validateBotShield(req.body as Record<string, unknown>);
  if (!shield.ok) {
    res.status(400).json({ detail: shield.reason || 'Automated query rejected.' });
    return;
  }

  const parsed = assistantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: 'Please enter a valid question.' });
    return;
  }

  let conversationId = parsed.data.conversation_id;
  if (conversationId) {
    const owned = db.prepare('SELECT id FROM ai_conversations WHERE id = ? AND user_id = ?').get(conversationId, req.user!.id);
    if (!owned) conversationId = undefined;
  }

  const snapshot = computeAnalyticsSnapshot(req.user!.id, 30);
  const accounts = db
    .prepare('SELECT name, account_type, balance_cents FROM accounts WHERE user_id = ?')
    .all(req.user!.id) as Array<{ name: string; account_type: string; balance_cents: number }>;
  const investments = db
    .prepare('SELECT symbol, name, quantity, avg_cost_cents, current_price_cents FROM investments WHERE user_id = ?')
    .all(req.user!.id) as Array<{
    symbol: string;
    name: string;
    quantity: number;
    avg_cost_cents: number;
    current_price_cents: number;
  }>;

  const portfolioValueCents = investments.reduce((acc, i) => acc + Math.round(i.quantity * i.current_price_cents), 0);
  const portfolioCostCents = investments.reduce((acc, i) => acc + Math.round(i.quantity * i.avg_cost_cents), 0);
  const portfolioGainCents = portfolioValueCents - portfolioCostCents;
  const topExpense = snapshot.expense_by_category[0] || { category: 'Operations', amount_cents: 0 };

  const authoritativeData = {
    hasRecords: accounts.length > 0 || snapshot.transactions_count > 0,
    totalAssets: formatCentsExact(snapshot.kpis.total_assets_cents),
    monthlyRevenue: formatCentsExact(snapshot.kpis.total_revenue_cents),
    monthlyExpenses: formatCentsExact(snapshot.kpis.total_expenses_cents),
    netProfit: formatCentsExact(snapshot.kpis.net_profit_cents),
    profitMarginPct: `${snapshot.kpis.profit_margin_pct}%`,
    incomingCash: formatCentsExact(snapshot.kpis.incoming_cash_cents),
    outgoingCash: formatCentsExact(snapshot.kpis.outgoing_cash_cents),
    netCashFlow: formatCentsExact(snapshot.kpis.net_cashflow_cents),
    healthScore: `${snapshot.health.score}/100 (${snapshot.health.tierLabel})`,
    largestExpenseCategory: `${topExpense.category} (${formatCentsExact(topExpense.amount_cents)})`,
    portfolioValue: formatCentsExact(portfolioValueCents),
    portfolioGain: formatCentsExact(portfolioGainCents),
    accounts: accounts.map((a) => ({
      name: a.name,
      type: a.account_type,
      balance: formatCentsExact(a.balance_cents),
    })),
    expenseBreakdown: snapshot.expense_by_category.slice(0, 4).map((e) => ({
      category: e.category,
      amount: formatCentsExact(e.amount_cents),
    })),
  };

  const redactedExternalContext = {
    totalAssets: authoritativeData.totalAssets,
    monthlyRevenue: authoritativeData.monthlyRevenue,
    monthlyExpenses: authoritativeData.monthlyExpenses,
    netProfit: authoritativeData.netProfit,
    profitMarginPct: authoritativeData.profitMarginPct,
    incomingCash: authoritativeData.incomingCash,
    outgoingCash: authoritativeData.outgoingCash,
    netCashFlow: authoritativeData.netCashFlow,
    healthScore: authoritativeData.healthScore,
    largestExpenseCategory: authoritativeData.largestExpenseCategory,
    portfolioValue: authoritativeData.portfolioValue,
    portfolioGain: authoritativeData.portfolioGain,
    accountSummaries: accounts.map((a, idx) => ({
      label: `Account ${idx + 1}`,
      type: a.account_type,
      balance: formatCentsExact(a.balance_cents),
    })),
    expenseBreakdown: authoritativeData.expenseBreakdown,
  };

  let replyText = '';
  let sourceMode: 'gemini_grounded' | 'authoritative_ledger' = 'authoritative_ledger';
  const rawGeminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const geminiConfigured = Boolean(rawGeminiKey && rawGeminiKey !== 'MY_GEMINI_API_KEY');
  const aiExternalConsented = req.user!.ai_consent_enabled === 1;

  if (isGeminiConfigured() && aiExternalConsented && authoritativeData.hasRecords) {
    try {
      const priorRows = conversationId
        ? (db
            .prepare('SELECT role, content FROM ai_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 6')
            .all(conversationId) as Array<{ role: string; content: string }>)
        : [];
      const priorHistory = priorRows
        .reverse()
        .map((r) => `${r.role === 'user' ? 'User' : 'Analyst'}: ${r.content}`)
        .join('\n');

      const geminiResult = await runGeminiInteraction({
        systemInstruction:
          'You are the Auvrenta executive analyst. Answer concisely (3-5 sentences) using ONLY the verified redacted financial aggregate metrics provided. Never invent numbers or personal names.',
        input: `${priorHistory ? `Recent conversation:\n${priorHistory}\n\n` : ''}User question: ${parsed.data.message}\n\nRedacted Auvrenta Aggregate Metrics:\n${JSON.stringify(
          redactedExternalContext
        )}`,
        thinkingLevel: 'minimal',
        timeoutMs: 10_000,
      });

      if (geminiResult.text.trim().length > 0) {
        replyText = geminiResult.text.trim();
        sourceMode = 'gemini_grounded';
      }
    } catch {
      // Fall back cleanly to deterministic authoritative answer when Gemini key is absent/unavailable
    }
  }

  if (!replyText) {
    if (!authoritativeData.hasRecords) {
      replyText =
        'No active account or transaction records exist in your workspace yet. Add an account or import transactions to generate live financial intelligence.';
    } else {
      const q = parsed.data.message.toLowerCase();
      if (q.includes('unusual') || q.includes('pattern')) {
        replyText = `Across your recent ledger activity, ${authoritativeData.largestExpenseCategory} accounts for the largest share of your ${authoritativeData.monthlyExpenses} 30-day expenses (${
          snapshot.kpis.expenses_delta_pct >= 0 ? '+' : ''
        }${snapshot.kpis.expenses_delta_pct}% vs the prior period). ${
          snapshot.expense_by_category[1]
            ? `${snapshot.expense_by_category[1].category} follows at ${formatCentsExact(snapshot.expense_by_category[1].amount_cents)}.`
            : ''
        }`;
      } else if (q.includes('expense') || q.includes('spend')) {
        replyText = `Over the past 30 days, total recorded expenditure is ${authoritativeData.monthlyExpenses}. Your largest spending category is ${authoritativeData.largestExpenseCategory}, followed by ${
          authoritativeData.expenseBreakdown[1]?.category ?? 'operating overhead'
        }.`;
      } else if (q.includes('portfolio') || q.includes('invest')) {
        replyText = `Your demonstration investment portfolio currently holds a total market value of ${authoritativeData.portfolioValue}, representing ${authoritativeData.portfolioGain} in unrealised gains across ${investments.length} positions.`;
      } else if (q.includes('cash') || q.includes('flow')) {
        replyText = `30-day incoming cash totals ${authoritativeData.incomingCash} against ${authoritativeData.outgoingCash} in outflows, yielding a net cash flow of ${authoritativeData.netCashFlow}.`;
      } else if (q.includes('growth') || q.includes('compare') || q.includes('month')) {
        replyText = `This period's revenue stands at ${authoritativeData.monthlyRevenue} (${
          snapshot.kpis.revenue_delta_pct >= 0 ? '+' : ''
        }${snapshot.kpis.revenue_delta_pct}% vs prior period) with a net profit of ${authoritativeData.netProfit} and a ${authoritativeData.profitMarginPct} operating margin.`;
      } else {
        replyText = `Your total financial position across ${accounts.length} active accounts is ${authoritativeData.totalAssets}, with a financial health score of ${authoritativeData.healthScore}. Monthly revenue is ${authoritativeData.monthlyRevenue}, expenses are ${authoritativeData.monthlyExpenses}, and net cash flow stands at ${authoritativeData.netCashFlow}.`;
      }
      if (!geminiConfigured) {
        replyText += ' (Displaying local authoritative ledger analysis; external AI key is not active.)';
      } else if (!aiExternalConsented) {
        replyText += ' (Processed strictly inside Auvrenta because external AI sharing is opted out in Privacy Controls.)';
      }
    }
  }

  const summaryCards = [
    { label: 'Total Assets', value: authoritativeData.totalAssets },
    { label: 'Net Profit', value: authoritativeData.netProfit },
    { label: 'Net Cash Flow', value: authoritativeData.netCashFlow },
    { label: 'Health Score', value: authoritativeData.healthScore },
  ];
  const chartPreview = snapshot.monthly_series.slice(-5).map((m) => ({
    label: m.label,
    revenue: m.revenue,
    expenses: m.expenses,
  }));

  db.exec('BEGIN');
  try {
    if (!conversationId) {
      const title = parsed.data.message.trim().slice(0, 64);
      const created = db.prepare('INSERT INTO ai_conversations (user_id, title) VALUES (?, ?)').run(req.user!.id, title);
      conversationId = Number(created.lastInsertRowid);
    }

    db.prepare(
      'INSERT INTO ai_messages (conversation_id, user_id, role, content, source_mode) VALUES (?, ?, ?, ?, ?)'
    ).run(conversationId, req.user!.id, 'user', parsed.data.message.trim(), 'user');

    db.prepare(
      `INSERT INTO ai_messages (conversation_id, user_id, role, content, source_mode, summary_cards_json, chart_preview_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      conversationId,
      req.user!.id,
      'assistant',
      replyText,
      sourceMode,
      JSON.stringify(summaryCards),
      JSON.stringify(chartPreview)
    );
    db.prepare("UPDATE ai_conversations SET updated_at = datetime('now') WHERE id = ?").run(conversationId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({
    conversation_id: conversationId,
    reply: replyText,
    source_mode: sourceMode,
    gemini_configured: geminiConfigured,
    ai_consent_enabled: aiExternalConsented,
    summary_cards: summaryCards,
    chart_preview: chartPreview,
  });
});

// ---------- SITE ANALYTICS & WEB VITALS TELEMETRY ----------
const telemetryEventSchema = z.object({
  session_id: z.string().min(4).max(80),
  event_type: z.enum(['page_view', 'cta_click', 'performance']),
  route: z.string().min(1).max(160),
  label: z.string().max(160).default(''),
  duration_ms: z.number().int().min(0).max(120000).nullable().optional(),
});

apiRouter.post('/analytics/events', analyticsRateLimiter, (req: Request, res: Response) => {
  const parsed = telemetryEventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: 'Invalid analytics telemetry payload.' });
    return;
  }

  let userId: number | null = null;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const payload = verifyToken(authHeader.slice(7).trim());
    if (payload?.type === 'access') userId = payload.sub;
  }

  db.prepare(
    `INSERT INTO analytics_events (user_id, session_id, event_type, route, label, duration_ms)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    parsed.data.session_id.trim(),
    parsed.data.event_type,
    parsed.data.route.trim(),
    parsed.data.label.trim(),
    parsed.data.duration_ms ?? null
  );

  res.status(201).json({ recorded: true });
});

apiRouter.get('/analytics/telemetry', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const counts = db
    .prepare(
      `SELECT
        SUM(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END) as page_views,
        SUM(CASE WHEN event_type = 'cta_click' THEN 1 ELSE 0 END) as cta_clicks,
        COUNT(DISTINCT session_id) as unique_sessions
       FROM analytics_events
       WHERE user_id = ?`
    )
    .get(userId) as { page_views: number | null; cta_clicks: number | null; unique_sessions: number | null };

  const perfRows = db
    .prepare(
      `SELECT duration_ms FROM analytics_events
       WHERE user_id = ? AND event_type = 'performance' AND duration_ms IS NOT NULL
       ORDER BY duration_ms ASC`
    )
    .all(userId) as Array<{ duration_ms: number }>;

  const avgLoadMs =
    perfRows.length > 0
      ? Math.round(perfRows.reduce((sum, r) => sum + r.duration_ms, 0) / perfRows.length)
      : 0;
  const p95LoadMs =
    perfRows.length > 0 ? perfRows[Math.min(perfRows.length - 1, Math.floor(perfRows.length * 0.95))].duration_ms : 0;

  const topRoutes = db
    .prepare(
      `SELECT route, COUNT(*) as views
       FROM analytics_events
       WHERE user_id = ? AND event_type = 'page_view'
       GROUP BY route
       ORDER BY views DESC
       LIMIT 6`
    )
    .all(userId);

  const recentEvents = db
    .prepare(
      `SELECT id, event_type, route, label, duration_ms, created_at
       FROM analytics_events
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 10`
    )
    .all(userId);

  res.json({
    total_page_views: counts.page_views ?? 0,
    total_cta_clicks: counts.cta_clicks ?? 0,
    unique_sessions: counts.unique_sessions ?? 0,
    avg_load_ms: avgLoadMs,
    p95_load_ms: p95LoadMs,
    top_routes: topRoutes,
    recent_events: recentEvents,
  });
});

// ---------- WORKSPACES ----------
apiRouter.get('/workspaces', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM workspaces WHERE user_id = ? ORDER BY is_current DESC, id ASC').all(req.user!.id);
  res.json({ workspaces: rows });
});

apiRouter.get('/workspaces/current', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  res.json({ workspace });
});

const workspaceCreateSchema = z.object({
  name: z.string().min(2).max(120),
  role_label: z.string().min(2).max(80).default('Managing Director'),
});

apiRouter.post('/workspaces', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = workspaceCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid workspace name.' });
    return;
  }

  const name = parsed.data.name.trim();
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'workspace';

  db.exec('BEGIN');
  let newId = 0;
  try {
    db.prepare('UPDATE workspaces SET is_current = 0 WHERE user_id = ?').run(req.user!.id);
    const ins = db
      .prepare('INSERT INTO workspaces (user_id, name, slug, role_label, is_current) VALUES (?, ?, ?, ?, 1)')
      .run(req.user!.id, name, slug, parsed.data.role_label.trim());
    newId = Number(ins.lastInsertRowid);
    db.prepare('UPDATE users SET company_name = ? WHERE id = ?').run(name, req.user!.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const workspace = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(newId);
  res.status(201).json({ workspace });
});

apiRouter.put('/workspaces/:id/select', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid workspace identifier.' });
    return;
  }
  const owned = db
    .prepare('SELECT * FROM workspaces WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as { id: number; name: string } | undefined;

  if (!owned) {
    res.status(404).json({ detail: 'Workspace not found.' });
    return;
  }

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE workspaces SET is_current = 0 WHERE user_id = ?').run(req.user!.id);
    db.prepare('UPDATE workspaces SET is_current = 1 WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    db.prepare('UPDATE users SET company_name = ? WHERE id = ?').run(owned.name, req.user!.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const workspace = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id);
  res.json({ workspace });
});

// ---------- SECURITY: ACTIVE SESSIONS, TRUSTED DEVICES, EVENTS ----------
apiRouter.get('/security/sessions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const cookies = parseCookieHeader(req.headers.cookie);
  const currentSessionId = cookies.aurelis_refresh ? cookies.aurelis_refresh.split('.')[0] : '';

  const rows = db
    .prepare(
      `SELECT id, session_id, remember_me, user_agent, ip_address, expires_at, last_used_at, created_at
       FROM auth_sessions
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')
       ORDER BY last_used_at DESC, id DESC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    sessions: rows.map((r) => ({
      ...r,
      is_current: r.session_id === currentSessionId,
    })),
  });
});

apiRouter.delete('/security/sessions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const target = req.params.id;
  const cookies = parseCookieHeader(req.headers.cookie);
  const currentSessionId = cookies.aurelis_refresh ? cookies.aurelis_refresh.split('.')[0] : '';

  if (target === 'others') {
    const r = db
      .prepare(
        "UPDATE auth_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL AND session_id != ?"
      )
      .run(req.user!.id, currentSessionId);
    logSecurityEvent({
      userId: req.user!.id,
      email: req.user!.email,
      eventType: 'sessions_revoked_bulk',
      detail: `Revoked ${r.changes} other active session(s).`,
      ipAddress: getClientIp(req),
    });
    res.json({ revoked_count: r.changes });
    return;
  }

  const r = db
    .prepare("UPDATE auth_sessions SET revoked_at = datetime('now') WHERE (session_id = ? OR id = ?) AND user_id = ? AND revoked_at IS NULL")
    .run(target, Number(target) || -1, req.user!.id);

  if (r.changes === 0) {
    res.status(404).json({ detail: 'Active session not found.' });
    return;
  }

  if (target === currentSessionId) {
    res.clearCookie('aurelis_refresh', getAuthCookieOptions(req));
  }

  logSecurityEvent({
    userId: req.user!.id,
    email: req.user!.email,
    eventType: 'session_revoked',
    detail: `Session ${target} revoked manually.`,
    ipAddress: getClientIp(req),
  });
  res.json({ revoked: true, id: target });
});

apiRouter.get('/security/trusted-devices', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const cookies = parseCookieHeader(req.headers.cookie);
  const currentDeviceId = cookies.aurelis_trusted_device ? cookies.aurelis_trusted_device.split('.')[0] : '';

  const rows = db
    .prepare(
      `SELECT id, device_id, device_label, expires_at, last_used_at, created_at
       FROM trusted_devices
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')
       ORDER BY last_used_at DESC, id DESC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    devices: rows.map((d) => ({
      ...d,
      is_current: d.device_id === currentDeviceId,
    })),
  });
});

apiRouter.delete('/security/trusted-devices/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const target = req.params.id;
  const cookies = parseCookieHeader(req.headers.cookie);
  const currentDeviceId = cookies.aurelis_trusted_device ? cookies.aurelis_trusted_device.split('.')[0] : '';

  const r = db
    .prepare(
      "UPDATE trusted_devices SET revoked_at = datetime('now') WHERE (device_id = ? OR id = ?) AND user_id = ? AND revoked_at IS NULL"
    )
    .run(target, Number(target) || -1, req.user!.id);

  if (r.changes === 0) {
    res.status(404).json({ detail: 'Trusted device not found.' });
    return;
  }

  if (target === currentDeviceId) {
    res.clearCookie('aurelis_trusted_device', getAuthCookieOptions(req));
  }

  logSecurityEvent({
    userId: req.user!.id,
    email: req.user!.email,
    eventType: 'trusted_device_revoked',
    detail: `Trusted device ${target} revoked.`,
    ipAddress: getClientIp(req),
  });
  res.json({ revoked: true, id: target });
});

apiRouter.get('/security/events', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT id, event_type, detail, ip_address, created_at
       FROM security_events
       WHERE user_id = ? OR email = ?
       ORDER BY id DESC
       LIMIT 20`
    )
    .all(req.user!.id, req.user!.email);
  res.json({ events: rows });
});

// ---------- REACTIONS, SUPPORT FEEDBACK & ADVISOR CALLBACK ----------
apiRouter.get('/reactions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const targetType = typeof req.query.target_type === 'string' ? req.query.target_type : '';
  const rows = targetType
    ? db
        .prepare('SELECT target_type, target_id, reaction FROM item_reactions WHERE user_id = ? AND target_type = ?')
        .all(req.user!.id, targetType)
    : db.prepare('SELECT target_type, target_id, reaction FROM item_reactions WHERE user_id = ?').all(req.user!.id);
  res.json({ reactions: rows });
});

const reactionSchema = z.object({
  target_type: z.enum(['ai_message', 'task', 'notification', 'watchlist']),
  target_id: z.string().min(1).max(80),
  reaction: z.enum(['helpful', 'bookmark', 'acknowledge', 'flag']),
});

apiRouter.post('/reactions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = reactionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: 'Invalid reaction request.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM item_reactions WHERE user_id = ? AND target_type = ? AND target_id = ? AND reaction = ?')
    .get(req.user!.id, parsed.data.target_type, parsed.data.target_id, parsed.data.reaction) as { id: number } | undefined;

  if (existing) {
    db.prepare('DELETE FROM item_reactions WHERE id = ?').run(existing.id);
    res.json({ active: false, ...parsed.data });
    return;
  }

  db.prepare('INSERT INTO item_reactions (user_id, target_type, target_id, reaction) VALUES (?, ?, ?, ?)').run(
    req.user!.id,
    parsed.data.target_type,
    parsed.data.target_id,
    parsed.data.reaction
  );
  res.status(201).json({ active: true, ...parsed.data });
});

const feedbackSchema = z.object({
  surface: z.string().min(2).max(60).default('help_centre'),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).default(''),
});

apiRouter.get('/support/feedback', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const latest = db
    .prepare('SELECT * FROM feedback_ratings WHERE user_id = ? ORDER BY id DESC LIMIT 1')
    .get(req.user!.id);
  res.json({ latest: latest || null });
});

apiRouter.post('/support/feedback', supportRateLimiter, requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: 'Please select a rating between 1 and 5.' });
    return;
  }

  const ins = db
    .prepare('INSERT INTO feedback_ratings (user_id, surface, rating, comment) VALUES (?, ?, ?, ?)')
    .run(req.user!.id, parsed.data.surface, parsed.data.rating, parsed.data.comment.trim());

  const feedback = db.prepare('SELECT * FROM feedback_ratings WHERE id = ?').get(Number(ins.lastInsertRowid));
  res.status(201).json({ feedback });
});

const callbackSchema = z.object({
  phone: z.string().min(6).max(40),
  preferred_window: z.string().min(2).max(80).default('Within 30 minutes'),
  topic: z.string().min(3).max(160).default('Treasury Advisory Desk Callback'),
});

apiRouter.post('/support/callback', supportRateLimiter, requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = callbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Enter a valid callback phone number.' });
    return;
  }

  const code = `CBK-${Math.floor(10000 + Math.random() * 89999)}`;
  const ins = db
    .prepare(
      `INSERT INTO support_tickets (user_id, ticket_code, category, subject, description, status, is_demo, ticket_type, callback_phone, preferred_window)
       VALUES (?, ?, 'Advisory Callback', ?, ?, 'callback_scheduled', 1, 'callback', ?, ?)`
    )
    .run(
      req.user!.id,
      code,
      parsed.data.topic.trim(),
      `Callback requested to ${parsed.data.phone.trim()} (${parsed.data.preferred_window.trim()}).`,
      parsed.data.phone.trim(),
      parsed.data.preferred_window.trim()
    );

  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(Number(ins.lastInsertRowid));
  createUserNotification(
    req.user!.id,
    'Advisor Callback Scheduled',
    `Request ${code} queued for ${parsed.data.phone.trim()} (${parsed.data.preferred_window.trim()}).`,
    'support'
  );
  res.status(201).json({ ticket, status_label: 'Request Scheduled' });
});

// ---------- PRIVACY, CONSENT MANAGEMENT, RETENTION & ACCOUNT CLOSURE ----------
apiRouter.get('/privacy/state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const history = db
    .prepare(
      `SELECT id, category, choice, policy_version, method, created_at
       FROM privacy_consents
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 30`
    )
    .all(req.user!.id);

  res.json({
    policy_version: PRIVACY_POLICY_VERSION,
    ai_consent_enabled: req.user!.ai_consent_enabled === 1,
    consents: history,
    retention_schedule: RETENTION_SCHEDULE,
    vendors: PRIVACY_VENDORS,
  });
});

const privacyConsentSchema = z.object({
  consent_subject: z.string().min(4).max(100).optional(),
  method: z.enum(['banner', 'settings', 'assistant_opt_in']).default('banner'),
  categories: z
    .object({
      analytics: z.boolean().optional(),
      personalization: z.boolean().optional(),
      ai_assistant: z.boolean().optional(),
    })
    .refine(
      (c) => c.analytics !== undefined || c.personalization !== undefined || c.ai_assistant !== undefined,
      'Select at least one consent preference category.'
    ),
});

apiRouter.post('/privacy/consent', analyticsRateLimiter, (req: Request, res: Response) => {
  const parsed = privacyConsentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid consent preference payload.' });
    return;
  }

  let userId: number | null = null;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const payload = verifyToken(authHeader.slice(7).trim());
    if (payload?.type === 'access') {
      const activeUser = db
        .prepare('SELECT id, account_status FROM users WHERE id = ?')
        .get(payload.sub) as { id: number; account_status?: string } | undefined;
      if (activeUser && activeUser.account_status !== 'deactivated') {
        userId = activeUser.id;
      }
    }
  }

  const subject = userId
    ? `user:${userId}`
    : `anon:${hashSecretToken(parsed.data.consent_subject || 'browser').slice(0, 20)}`;

  const ins = db.prepare(
    `INSERT INTO privacy_consents (user_id, consent_subject, category, choice, policy_version, method)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const cats = parsed.data.categories;
  db.exec('BEGIN');
  try {
    if (cats.analytics !== undefined) {
      ins.run(userId, subject, 'analytics', cats.analytics ? 'granted' : 'withdrawn', PRIVACY_POLICY_VERSION, parsed.data.method);
    }
    if (cats.personalization !== undefined) {
      ins.run(userId, subject, 'personalization', cats.personalization ? 'granted' : 'withdrawn', PRIVACY_POLICY_VERSION, parsed.data.method);
    }
    if (cats.ai_assistant !== undefined) {
      ins.run(userId, subject, 'ai_assistant', cats.ai_assistant ? 'granted' : 'withdrawn', PRIVACY_POLICY_VERSION, parsed.data.method);
      if (userId !== null) {
        db.prepare('UPDATE users SET ai_consent_enabled = ? WHERE id = ?').run(cats.ai_assistant ? 1 : 0, userId);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.status(201).json({
    recorded: true,
    policy_version: PRIVACY_POLICY_VERSION,
    user_linked: userId !== null,
  });
});

apiRouter.post('/privacy/purge-stale', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const purged = purgeStalePrivacyRecords();
  logSecurityEvent({
    userId: req.user!.id,
    email: req.user!.email,
    eventType: 'retention_purge_executed',
    detail: `Purged ${purged.expiredSessions} stale sessions, ${purged.staleAnalytics} aged telemetry rows, ${purged.expiredDevices} expired device tokens.`,
    ipAddress: getClientIp(req),
  });
  res.json({ purged });
});

const deactivateSchema = z.object({
  current_password: z.string().min(1, 'Current password is required to deactivate your account.'),
});

apiRouter.post('/privacy/account/deactivate', authRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = deactivateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Current password is required.' });
    return;
  }

  const row = db
    .prepare('SELECT id, password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { id: number; password_hash: string } | undefined;
  const deactCheck = row
    ? await verifyPasswordAsync(parsed.data.current_password, row.password_hash)
    : { ok: false, needsRehash: false };
  if (!row || !deactCheck.ok) {
    res.status(401).json({ detail: 'Password verification failed.' });
    return;
  }

  db.exec('BEGIN');
  try {
    db.prepare("UPDATE users SET account_status = 'deactivated', deactivated_at = datetime('now') WHERE id = ?").run(req.user!.id);
    db.prepare("UPDATE auth_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(req.user!.id);
    db.prepare("UPDATE trusted_devices SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(req.user!.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logSecurityEvent({
    userId: req.user!.id,
    email: req.user!.email,
    eventType: 'account_deactivated',
    detail: 'Account temporarily deactivated; all active sessions and trusted devices revoked.',
    ipAddress: getClientIp(req),
  });

  res.clearCookie('aurelis_refresh', getAuthCookieOptions(req));
  res.clearCookie('aurelis_trusted_device', getAuthCookieOptions(req));
  res.json({
    deactivated: true,
    recoverable: true,
    message: 'Your account has been deactivated and all active sessions were revoked.',
  });
});

const reactivateSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

apiRouter.post('/auth/reactivate', authRateLimiter, async (req: Request, res: Response) => {
  const parsed = reactivateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: 'Valid email and password are required to reactivate an account.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const row = db
    .prepare('SELECT id, email, password_hash, account_status FROM users WHERE email = ?')
    .get(email) as { id: number; email: string; password_hash: string; account_status: string } | undefined;

  const reactCheck = row
    ? await verifyPasswordAsync(parsed.data.password, row.password_hash)
    : { ok: false, needsRehash: false };
  if (!row || !reactCheck.ok) {
    res.status(401).json({ detail: 'Invalid email or password.' });
    return;
  }
  if (row.account_status !== 'deactivated') {
    res.status(400).json({ detail: 'Account is already active.' });
    return;
  }

  db.prepare("UPDATE users SET account_status = 'active', deactivated_at = NULL WHERE id = ?").run(row.id);
  logSecurityEvent({
    userId: row.id,
    email: row.email,
    eventType: 'account_reactivated',
    detail: 'Deactivated account reactivated following password verification.',
    ipAddress: getClientIp(req),
  });
  res.json({ reactivated: true });
});

const deleteAccountSchema = z.object({
  current_password: z.string().min(1, 'Current password is required to permanently delete your account.'),
  confirmation: z.literal('DELETE'),
});

apiRouter.post('/privacy/account/delete', authRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = deleteAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({
      detail: 'Permanent account closure requires your current password and typing DELETE to confirm.',
    });
    return;
  }

  const row = db
    .prepare('SELECT id, email, password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { id: number; email: string; password_hash: string } | undefined;
  const delCheck = row
    ? await verifyPasswordAsync(parsed.data.current_password, row.password_hash)
    : { ok: false, needsRehash: false };
  if (!row || !delCheck.ok) {
    res.status(401).json({ detail: 'Password verification failed.' });
    return;
  }

  const userId = row.id;
  const redactedSubject = `deleted:${hashSecretToken(row.email).slice(0, 16)}`;

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM analytics_events WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM otp_challenges WHERE user_id = ? OR email = ?').run(userId, row.email);
    db.prepare(
      'INSERT INTO security_events (user_id, email, event_type, detail, ip_address) VALUES (NULL, ?, ?, ?, ?)'
    ).run(
      redactedSubject,
      'account_deleted_completed',
      'User requested permanent account deletion; workspace tables, sessions, and trusted devices removed from primary database.',
      getClientIp(req)
    );
    // Cascading delete on users removes workspaces, accounts, transactions, payments,
    // investments, watchlist, clients, budgets, notifications, automations, workspace_tasks,
    // support_tickets, ai_conversations, ai_messages, auth_sessions, trusted_devices,
    // item_reactions, feedback_ratings, and sets privacy_consents.user_id = NULL.
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.clearCookie('aurelis_refresh', getAuthCookieOptions(req));
  res.clearCookie('aurelis_trusted_device', getAuthCookieOptions(req));
  res.json({
    deleted: true,
    completed_at: new Date().toISOString(),
    backup_notice:
      'Primary application records and sessions have been erased. Rolling database backups expire on the documented backup schedule.',
  });
});

// ---------- FORECAST THRESHOLD PREFERENCES & GEMINI FORECAST RISK/OPPORTUNITY INSIGHTS ----------
const forecastPrefsSchema = z.object({
  safety_threshold_cents: z.number().int().min(0).max(500_000_000).optional(),
  alert_recipient_email: z.string().max(160).optional(),
  auto_alert_armed: z.boolean().optional(),
  last_alert_fingerprint: z.string().max(160).optional(),
  last_alert_sent_at: z.string().max(64).optional(),
});

function getOrCreateForecastPrefs(userId: number, fallbackEmail: string) {
  let row = db
    .prepare('SELECT * FROM forecast_alert_settings WHERE user_id = ?')
    .get(userId) as
    | {
        user_id: number;
        safety_threshold_cents: number;
        alert_recipient_email: string;
        auto_alert_armed: number;
        last_alert_fingerprint: string;
        last_alert_sent_at: string;
      }
    | undefined;
  if (!row) {
    db.prepare(
      `INSERT INTO forecast_alert_settings (user_id, safety_threshold_cents, alert_recipient_email, auto_alert_armed, last_alert_fingerprint, last_alert_sent_at)
       VALUES (?, 0, ?, 0, '', '')`
    ).run(userId, fallbackEmail);
    row = db.prepare('SELECT * FROM forecast_alert_settings WHERE user_id = ?').get(userId) as typeof row;
  }
  return row!;
}

apiRouter.get('/analytics/cashflow-forecast/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const settings = getOrCreateForecastPrefs(req.user!.id, req.user!.email);
  res.json({ settings });
});

apiRouter.put('/analytics/cashflow-forecast/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = forecastPrefsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid forecast threshold preferences.' });
    return;
  }

  const current = getOrCreateForecastPrefs(req.user!.id, req.user!.email);
  const nextThreshold = parsed.data.safety_threshold_cents ?? current.safety_threshold_cents;
  const nextRecipient =
    parsed.data.alert_recipient_email !== undefined
      ? parsed.data.alert_recipient_email.trim()
      : current.alert_recipient_email;
  const nextArmed =
    parsed.data.auto_alert_armed !== undefined
      ? parsed.data.auto_alert_armed
        ? 1
        : 0
      : current.auto_alert_armed;
  const nextFingerprint =
    parsed.data.last_alert_fingerprint !== undefined
      ? parsed.data.last_alert_fingerprint
      : current.last_alert_fingerprint;
  const nextSentAt =
    parsed.data.last_alert_sent_at !== undefined
      ? parsed.data.last_alert_sent_at
      : current.last_alert_sent_at;

  db.prepare(
    `UPDATE forecast_alert_settings
     SET safety_threshold_cents = ?, alert_recipient_email = ?, auto_alert_armed = ?, last_alert_fingerprint = ?, last_alert_sent_at = ?
     WHERE user_id = ?`
  ).run(nextThreshold, nextRecipient, nextArmed, nextFingerprint, nextSentAt, req.user!.id);

  const settings = getOrCreateForecastPrefs(req.user!.id, req.user!.email);
  res.json({ settings });
});

const forecastInsightsRequestSchema = z.object({
  scenario: z.enum(['conservative', 'base', 'growth', 'stress']).default('base'),
  currency: z.string().min(3).max(6).default('USD'),
  safety_threshold: z.number().min(0).max(500_000_000).default(0),
  starting_balance: z.number().min(-500_000_000).max(500_000_000),
  baseline_avg_inflow: z.number().min(0),
  baseline_avg_outflow: z.number().min(0),
  synced_items_applied: z.number().int().min(0).default(0),
  synced_net_adjustment: z.number().default(0),
  comparison: z.object({
    optimisticTotalInflow: z.number(),
    optimisticTotalOutflow: z.number(),
    optimisticTotalNet: z.number(),
    optimisticEndingBalance: z.number(),
    conservativeTotalInflow: z.number(),
    conservativeTotalOutflow: z.number(),
    conservativeTotalNet: z.number(),
    conservativeEndingBalance: z.number(),
    endingBalanceSpread: z.number(),
  }),
  points: z
    .array(
      z.object({
        label: z.string().max(24),
        projectedInflow: z.number(),
        projectedOutflow: z.number(),
        projectedNet: z.number(),
        projectedBalance: z.number(),
        growthBalance: z.number(),
        conservativeBalance: z.number(),
      })
    )
    .min(1)
    .max(12),
});

apiRouter.post('/analytics/cashflow-forecast/insights', assistantRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.ai_consent_enabled !== 1) {
    res.status(403).json({
      code: 'AI_CONSENT_REQUIRED',
      detail: 'Enable External AI Assistant consent in Privacy Controls to generate Gemini forecast runway & optimization analysis.',
    });
    return;
  }

  const parsed = forecastInsightsRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid forecast analysis payload.' });
    return;
  }

  if (!isGeminiConfigured()) {
    res.status(503).json({
      code: 'GEMINI_NOT_CONFIGURED',
      detail: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to generate AI forecast risk analysis.',
    });
    return;
  }

  const payload = parsed.data;
  try {
    const geminiResult = await runGeminiInteraction({
      systemInstruction:
        'You are the Auvrenta Treasury Forecasting Strategist. Evaluate the 12-month projected cash flow trajectory, Optimistic vs Conservative variance spread, reserve safety threshold dips, and synced Gmail invoice impacts. Identify specific runway risks and concrete capital optimization opportunities citing ONLY the numbers and months provided in the input.',
      input: `Evaluate this 12-month cash flow forecast:\n\n${JSON.stringify(payload)}`,
      thinkingLevel: 'minimal',
      timeoutMs: 14_000,
      jsonSchema: {
        type: 'object',
        properties: {
          executive_assessment: {
            type: 'string',
            description: '2-3 sentence assessment of 12-month liquidity trajectory, optimistic vs conservative spread, and reserve safety margin.',
          },
          risk_level: {
            type: 'string',
            enum: ['low', 'moderate', 'critical'],
          },
          runway_risks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                severity: { type: 'string', enum: ['high', 'medium', 'watch'] },
                month_label: { type: 'string' },
                impact: { type: 'string' },
                mitigation: { type: 'string' },
              },
              required: ['title', 'severity', 'month_label', 'impact', 'mitigation'],
            },
          },
          optimization_opportunities: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                potential_impact: { type: 'string' },
                timeframe: { type: 'string' },
                action_step: { type: 'string' },
              },
              required: ['title', 'potential_impact', 'timeframe', 'action_step'],
            },
          },
        },
        required: ['executive_assessment', 'risk_level', 'runway_risks', 'optimization_opportunities'],
      },
    });

    const structured = JSON.parse(geminiResult.text) as {
      executive_assessment?: string;
      risk_level?: string;
      runway_risks?: Array<{
        title?: string;
        severity?: string;
        month_label?: string;
        impact?: string;
        mitigation?: string;
      }>;
      optimization_opportunities?: Array<{
        title?: string;
        potential_impact?: string;
        timeframe?: string;
        action_step?: string;
      }>;
    };

    const insights = {
      executive_assessment: String(structured.executive_assessment || '').trim(),
      risk_level:
        structured.risk_level === 'critical' || structured.risk_level === 'moderate' ? structured.risk_level : 'low',
      model: geminiResult.model,
      generated_at: new Date().toISOString(),
      runway_risks: Array.isArray(structured.runway_risks)
        ? structured.runway_risks.slice(0, 4).map((r) => ({
            title: String(r.title || 'Liquidity Watch').trim(),
            severity: r.severity === 'high' || r.severity === 'medium' ? r.severity : 'watch',
            month_label: String(r.month_label || 'Next 12M').trim(),
            impact: String(r.impact || '').trim(),
            mitigation: String(r.mitigation || '').trim(),
          }))
        : [],
      optimization_opportunities: Array.isArray(structured.optimization_opportunities)
        ? structured.optimization_opportunities.slice(0, 4).map((o) => ({
            title: String(o.title || 'Capital Efficiency').trim(),
            potential_impact: String(o.potential_impact || '').trim(),
            timeframe: String(o.timeframe || 'Next Quarter').trim(),
            action_step: String(o.action_step || '').trim(),
          }))
        : [],
    };

    res.json({ insights });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unable to generate Gemini forecast insights.';
    const isQuota = rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
    const isAuthErr = rawMsg.includes('403') || rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED');
    const isHighDemand = rawMsg.includes('503') || rawMsg.toLowerCase().includes('high demand') || rawMsg.includes('UNAVAILABLE');
    const statusCode = isQuota ? 429 : isHighDemand ? 503 : 502;
    res.status(statusCode).json({
      code: isQuota ? 'GEMINI_RATE_LIMIT' : isAuthErr ? 'GEMINI_AUTH_ERROR' : isHighDemand ? 'GEMINI_UNAVAILABLE' : 'GEMINI_UPSTREAM_ERROR',
      detail: isQuota
        ? 'AI rate limit reached. Please retry in a moment.'
        : isAuthErr
          ? 'AI service authentication failed. Please contact the workspace administrator.'
          : isHighDemand
            ? 'AI service is temporarily busy. Please click Refresh AI Insights to retry.'
            : 'AI forecast analysis is temporarily unavailable. Please try again later.',
    });
  }
});

// ---------- GMAIL INVOICES / RECEIPTS / PDF SYNC & LEDGER INGESTION ----------
apiRouter.get('/gmail/synced', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const items = db
    .prepare('SELECT * FROM gmail_synced_documents WHERE user_id = ? ORDER BY occurred_at DESC, id DESC LIMIT 100')
    .all(req.user!.id);
  const rawGeminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const geminiConfigured = Boolean(rawGeminiKey && rawGeminiKey !== 'MY_GEMINI_API_KEY');
  res.json({
    items,
    gemini_configured: geminiConfigured,
    ai_consent_enabled: req.user!.ai_consent_enabled === 1,
  });
});

const parseGmailBatchSchema = z.object({
  items: z
    .array(
      z.object({
        gmail_message_id: z.string().min(1).max(160),
        thread_id: z.string().max(160).default(''),
        from: z.string().max(240).default(''),
        subject: z.string().max(400).default(''),
        date: z.string().max(120).default(''),
        snippet: z.string().max(800).default(''),
        body_text: z.string().max(8000).default(''),
        attachment_id: z.string().max(300).default(''),
        attachment_filename: z.string().max(240).default(''),
        pdf_base64: z.string().max(4_500_000).optional(),
      })
    )
    .max(25),
});

apiRouter.post('/gmail/parse-documents', assistantRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = parseGmailBatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid Gmail document batch.' });
    return;
  }

  const canUseGemini = Boolean(isGeminiConfigured() && req.user!.ai_consent_enabled === 1);

  let geminiErrorNotice: string | null = null;
  let geminiUsedCount = 0;

  for (const item of parsed.data.items) {
    // Sanitize attachment filename to strip directory separators and control characters
    const safeFilename = item.attachment_filename
      .replace(/[/\\]/g, '_')
      .replace(/[\x00-\x1f\x7f]/g, '')
      .trim()
      .slice(0, 180);

    // Strictly validate uploaded PDF payloads by base64 syntax, decoded byte limit, and %PDF- magic bytes
    let validatedPdfBase64: string | undefined;
    if (item.pdf_base64) {
      const cleanB64 = item.pdf_base64.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/]+=*$/.test(cleanB64) || cleanB64.length % 4 !== 0) {
        res.status(422).json({ detail: 'Uploaded attachment is not valid base64-encoded PDF data.' });
        return;
      }
      const pdfBytes = Buffer.from(cleanB64, 'base64');
      if (pdfBytes.length > 3_300_000) {
        res.status(413).json({ detail: 'Uploaded PDF attachment exceeds the 3.3 MB limit.' });
        return;
      }
      if (pdfBytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
        res.status(422).json({ detail: 'Only valid PDF files (%PDF- header) are accepted for document parsing.' });
        return;
      }
      validatedPdfBase64 = cleanB64;
    }

    const attachments = item.attachment_id
      ? [
          {
            attachmentId: item.attachment_id,
            filename: safeFilename || 'statement.pdf',
            mimeType: 'application/pdf',
            size: validatedPdfBase64 ? Math.floor((validatedPdfBase64.length * 3) / 4) : 0,
            isPdf: true,
          },
        ]
      : [];

    const fallback = extractEmailTransactionMetadata({
      from: item.from,
      subject: item.subject,
      date: item.date,
      snippet: item.snippet,
      bodyText: item.body_text,
      attachments,
    });

    if (!fallback.isFinancialEmail && !item.pdf_base64) {
      continue;
    }

    let finalDoc = {
      vendor: fallback.vendor,
      title: fallback.title,
      category: fallback.category,
      documentKind: fallback.documentKind,
      flowType: fallback.flowType,
      sourceType: (item.pdf_base64 || item.attachment_id ? 'pdf' : 'email') as 'email' | 'pdf',
      amountCents: fallback.amountCents,
      currency: fallback.currency,
      occurredAt: fallback.occurredAt,
      aiParsed: 0,
      confidenceNote: fallback.confidenceNote,
    };

    const existingRow = db
      .prepare('SELECT id, ai_parsed, amount_cents FROM gmail_synced_documents WHERE user_id = ? AND gmail_message_id = ?')
      .get(req.user!.id, item.gmail_message_id) as { id: number; ai_parsed: number; amount_cents: number } | undefined;

    // Only invoke Gemini if we haven't already AI-parsed this exact message, and either it carries a PDF statement or financial email content
    const shouldInvokeGemini = Boolean(canUseGemini && (!existingRow || (item.pdf_base64 && existingRow.ai_parsed === 0)));

    if (shouldInvokeGemini) {
      try {
        const contentParts: Array<
          | { type: 'document'; mime_type: 'application/pdf'; data: string }
          | { type: 'text'; text: string }
        > = [];
        if (validatedPdfBase64) {
          contentParts.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: validatedPdfBase64,
          });
        }
        contentParts.push({
          type: 'text',
          text: [
            `Extract financial invoice/receipt/confirmation structured fields.`,
            `From: ${item.from}`,
            `Subject: ${item.subject}`,
            `Date: ${item.date}`,
            `Attachment: ${item.attachment_filename || 'none'}`,
            `Snippet: ${item.snippet}`,
            `Body:\n${item.body_text.slice(0, 3500)}`,
          ].join('\n'),
        });

        const interactionResult = await runGeminiInteraction({
          systemInstruction:
            'You extract accounting metadata from corporate emails and PDF invoice/receipt statements. Identify vendor, concise transaction title, ledger category (e.g. Cloud & Infrastructure, Software & SaaS, Client Retainer, Payroll & Advisory, Travel & Operations, Tax & Compliance, Treasury Yield, Operating Expense), document_kind (invoice, receipt, or confirmation), flow_type (inflow if funds received by workspace, outflow if payable/expense), exact total amount in major currency units, ISO currency code, and ISO occurred_at/due date.',
          input: contentParts,
          thinkingLevel: 'minimal',
          timeoutMs: 14_000,
          jsonSchema: {
            type: 'object',
            properties: {
              is_financial_document: { type: 'boolean' },
              vendor: { type: 'string' },
              title: { type: 'string' },
              category: { type: 'string' },
              document_kind: { type: 'string', enum: ['invoice', 'receipt', 'confirmation'] },
              flow_type: { type: 'string', enum: ['inflow', 'outflow'] },
              amount_major: { type: 'number' },
              currency: { type: 'string', enum: ['USD', 'EUR', 'GBP', 'INR', 'CHF'] },
              occurred_at_iso: { type: 'string' },
              confidence_note: { type: 'string' },
            },
            required: ['is_financial_document', 'vendor', 'title', 'category', 'document_kind', 'flow_type', 'amount_major', 'currency'],
          },
        });

        const rawJson = interactionResult.text;
        if (rawJson) {
          const g = JSON.parse(rawJson) as {
            is_financial_document?: boolean;
            vendor?: string;
            title?: string;
            category?: string;
            document_kind?: 'invoice' | 'receipt' | 'confirmation';
            flow_type?: 'inflow' | 'outflow';
            amount_major?: number;
            currency?: string;
            occurred_at_iso?: string;
            confidence_note?: string;
          };

          if (g.is_financial_document === false && fallback.amountCents === 0 && !item.pdf_base64) {
            continue;
          }

          const gCents =
            typeof g.amount_major === 'number' && Number.isFinite(g.amount_major) && g.amount_major > 0
              ? Math.round(g.amount_major * 100)
              : fallback.amountCents;
          const gMs = g.occurred_at_iso ? Date.parse(g.occurred_at_iso) : NaN;
          const allowedCurrencies = new Set(['USD', 'EUR', 'GBP', 'INR', 'CHF']);
          const normalizedCurrency =
            typeof g.currency === 'string' && allowedCurrencies.has(g.currency.toUpperCase())
              ? (g.currency.toUpperCase() as 'USD' | 'EUR' | 'GBP' | 'INR' | 'CHF')
              : fallback.currency;
          finalDoc = {
            vendor: String(g.vendor || fallback.vendor).trim().slice(0, 80) || fallback.vendor,
            title: String(g.title || fallback.title).trim().slice(0, 96) || fallback.title,
            category: String(g.category || fallback.category).trim().slice(0, 60) || fallback.category,
            documentKind: g.document_kind || fallback.documentKind,
            flowType: g.flow_type || fallback.flowType,
            sourceType: item.pdf_base64 || item.attachment_id ? 'pdf' : 'email',
            amountCents: gCents,
            currency: normalizedCurrency,
            occurredAt: Number.isFinite(gMs) ? new Date(gMs).toISOString() : fallback.occurredAt,
            aiParsed: 1,
            confidenceNote:
              String(g.confidence_note || '').trim() ||
              (item.pdf_base64 ? `Gemini PDF parser (${item.attachment_filename})` : 'Gemini categorized financial email'),
          };
          geminiUsedCount += 1;
        }
      } catch {
        geminiErrorNotice = 'AI document parser is temporarily unavailable; used local extraction instead.';
      }
    }

    db.prepare(
      `INSERT INTO gmail_synced_documents (
         user_id, gmail_message_id, thread_id, attachment_id, attachment_filename,
         from_header, subject, vendor, title, category, document_kind, flow_type, source_type,
         amount_cents, currency, occurred_at, include_in_forecast, ai_parsed, confidence_note, raw_snippet
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
       ON CONFLICT(user_id, gmail_message_id) DO UPDATE SET
         attachment_id = CASE WHEN excluded.attachment_id != '' THEN excluded.attachment_id ELSE gmail_synced_documents.attachment_id END,
         attachment_filename = CASE WHEN excluded.attachment_filename != '' THEN excluded.attachment_filename ELSE gmail_synced_documents.attachment_filename END,
         vendor = CASE WHEN excluded.ai_parsed = 1 OR gmail_synced_documents.ai_parsed = 0 THEN excluded.vendor ELSE gmail_synced_documents.vendor END,
         title = CASE WHEN excluded.ai_parsed = 1 OR gmail_synced_documents.ai_parsed = 0 THEN excluded.title ELSE gmail_synced_documents.title END,
         category = CASE WHEN excluded.ai_parsed = 1 OR gmail_synced_documents.ai_parsed = 0 THEN excluded.category ELSE gmail_synced_documents.category END,
         document_kind = CASE WHEN excluded.ai_parsed = 1 OR gmail_synced_documents.ai_parsed = 0 THEN excluded.document_kind ELSE gmail_synced_documents.document_kind END,
         flow_type = CASE WHEN excluded.ai_parsed = 1 OR gmail_synced_documents.ai_parsed = 0 THEN excluded.flow_type ELSE gmail_synced_documents.flow_type END,
         source_type = CASE WHEN excluded.source_type = 'pdf' THEN 'pdf' ELSE gmail_synced_documents.source_type END,
         amount_cents = CASE WHEN (excluded.ai_parsed = 1 OR gmail_synced_documents.amount_cents = 0) AND excluded.amount_cents > 0 THEN excluded.amount_cents ELSE gmail_synced_documents.amount_cents END,
         currency = excluded.currency,
         ai_parsed = MAX(gmail_synced_documents.ai_parsed, excluded.ai_parsed),
         confidence_note = CASE WHEN excluded.ai_parsed = 1 THEN excluded.confidence_note ELSE gmail_synced_documents.confidence_note END,
         updated_at = datetime('now')`
    ).run(
      req.user!.id,
      item.gmail_message_id,
      item.thread_id,
      item.attachment_id,
      item.attachment_filename,
      item.from.slice(0, 240),
      item.subject.slice(0, 400),
      finalDoc.vendor,
      finalDoc.title,
      finalDoc.category,
      finalDoc.documentKind,
      finalDoc.flowType,
      finalDoc.sourceType,
      finalDoc.amountCents,
      finalDoc.currency,
      finalDoc.occurredAt,
      finalDoc.aiParsed,
      finalDoc.confidenceNote.slice(0, 240),
      item.snippet.slice(0, 500)
    );
  }

  const activeRules = db
    .prepare(
      `SELECT r.*, a.name AS account_name, a.status AS account_status
       FROM gmail_auto_post_rules r
       JOIN accounts a ON a.id = r.target_account_id AND a.user_id = r.user_id
       WHERE r.user_id = ? AND r.is_active = 1 AND a.status != 'closed'
       ORDER BY r.id ASC`
    )
    .all(req.user!.id) as Array<{
    id: number;
    vendor_pattern: string;
    target_account_id: number;
    account_name: string;
    default_category: string;
    flow_type: 'inflow' | 'outflow';
    max_amount_cents: number;
  }>;

  const autoPostedIds: number[] = [];
  if (activeRules.length > 0) {
    const candidateDocs = db
      .prepare(
        `SELECT * FROM gmail_synced_documents
         WHERE user_id = ? AND imported_tx_id IS NULL AND amount_cents > 0
         ORDER BY occurred_at DESC, id DESC LIMIT 100`
      )
      .all(req.user!.id) as Array<{
      id: number;
      vendor: string;
      title: string;
      from_header: string;
      category: string;
      document_kind: string;
      flow_type: 'inflow' | 'outflow';
      source_type: string;
      attachment_filename: string;
      amount_cents: number;
      occurred_at: string;
    }>;

    for (const docRow of candidateDocs) {
      const haystack = `${docRow.vendor} ${docRow.title} ${docRow.from_header}`.toLowerCase();
      const matched = activeRules.find((r) => {
        const pattern = r.vendor_pattern.trim().toLowerCase();
        if (!pattern || !haystack.includes(pattern)) return false;
        if (r.flow_type && r.flow_type !== docRow.flow_type) return false;
        if (r.max_amount_cents > 0 && docRow.amount_cents > r.max_amount_cents) return false;
        return true;
      });
      if (!matched) continue;

      const txType = docRow.flow_type === 'inflow' ? 'income' : 'expense';
      const category = matched.default_category?.trim() || docRow.category;
      const refCode = `AUT-${Math.floor(10000 + Math.random() * 89999)}`;
      let newTxId = 0;

      db.exec('BEGIN');
      try {
        const resTx = db
          .prepare(
            `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
          )
          .run(
            req.user!.id,
            matched.target_account_id,
            refCode,
            docRow.title,
            category,
            docRow.amount_cents,
            txType,
            docRow.source_type === 'pdf' ? 'Gmail Auto-Rule (PDF)' : 'Gmail Auto-Rule',
            `Auto-posted by vendor rule "${matched.vendor_pattern}" (${docRow.document_kind}${docRow.attachment_filename ? ` · ${docRow.attachment_filename}` : ''}) — ${docRow.vendor}`,
            docRow.occurred_at
          );
        newTxId = Number(resTx.lastInsertRowid);
        applyAccountDelta(matched.target_account_id, txType, 'completed', docRow.amount_cents);
        db.prepare(
          `UPDATE gmail_synced_documents
           SET imported_tx_id = ?, category = ?, updated_at = datetime('now')
           WHERE id = ? AND user_id = ?`
        ).run(newTxId, category, docRow.id, req.user!.id);
        db.prepare(
          `UPDATE gmail_auto_post_rules
           SET auto_posted_count = auto_posted_count + 1, last_matched_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ? AND user_id = ?`
        ).run(matched.id, req.user!.id);
        db.exec('COMMIT');
        autoPostedIds.push(docRow.id);
      } catch {
        db.exec('ROLLBACK');
        continue;
      }

      const tx = db
        .prepare(
          `SELECT t.*, a.name as account_name
           FROM transactions t JOIN accounts a ON a.id = t.account_id
           WHERE t.id = ?`
        )
        .get(newTxId);
      const updatedAccount = db.prepare('SELECT * FROM accounts WHERE id = ?').get(matched.target_account_id);
      wsManager.broadcastToUser(req.user!.id, 'transaction.created', tx);
      wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAccount);
      createUserNotification(
        req.user!.id,
        'Auto-Posted Gmail Transaction',
        `${docRow.vendor} (${formatCentsExact(docRow.amount_cents)}) auto-posted to ${matched.account_name} via rule "${matched.vendor_pattern}".`,
        'transaction'
      );
    }
  }

  const items = db
    .prepare('SELECT * FROM gmail_synced_documents WHERE user_id = ? ORDER BY occurred_at DESC, id DESC LIMIT 100')
    .all(req.user!.id);

  res.json({
    items,
    parse_mode: geminiUsedCount > 0 ? 'gemini' : 'deterministic',
    gemini_used_count: geminiUsedCount,
    gemini_error: geminiErrorNotice,
    auto_posted_count: autoPostedIds.length,
    auto_posted_ids: autoPostedIds,
  });
});

const syncedDocPatchSchema = z.object({
  include_in_forecast: z.boolean().optional(),
  category: z.string().min(1).max(60).optional(),
  flow_type: z.enum(['inflow', 'outflow']).optional(),
  amount_cents: z.number().int().min(0).max(500_000_000).optional(),
  title: z.string().min(1).max(120).optional(),
  occurred_at: z.string().min(4).max(64).optional(),
});

apiRouter.patch('/gmail/synced/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid synced document ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM gmail_synced_documents WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Synced Gmail document not found.' });
    return;
  }
  const parsed = syncedDocPatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid synced document update.' });
    return;
  }

  db.prepare(
    `UPDATE gmail_synced_documents
     SET include_in_forecast = ?, category = ?, flow_type = ?, amount_cents = ?, title = ?, occurred_at = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.include_in_forecast !== undefined
      ? parsed.data.include_in_forecast
        ? 1
        : 0
      : Number(existing.include_in_forecast ?? 1),
    parsed.data.category?.trim() ?? String(existing.category),
    parsed.data.flow_type ?? String(existing.flow_type),
    parsed.data.amount_cents ?? Number(existing.amount_cents),
    parsed.data.title?.trim() ?? String(existing.title),
    parsed.data.occurred_at ?? String(existing.occurred_at),
    id,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM gmail_synced_documents WHERE id = ?').get(id);
  res.json({ item: updated });
});

const postSyncedLedgerSchema = z.object({
  account_id: z.number().int().positive(),
  amount_cents: z.number().int().positive().optional(),
  category: z.string().min(1).max(60).optional(),
  flow_type: z.enum(['inflow', 'outflow']).optional(),
});

apiRouter.post('/gmail/synced/:id/post-ledger', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid synced document ID.' });
    return;
  }
  const parsed = postSyncedLedgerSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Select an account to import into ledger.' });
    return;
  }

  const docRow = db
    .prepare('SELECT * FROM gmail_synced_documents WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as
    | {
        id: number;
        vendor: string;
        title: string;
        category: string;
        document_kind: string;
        flow_type: 'inflow' | 'outflow';
        source_type: string;
        attachment_filename: string;
        amount_cents: number;
        occurred_at: string;
        imported_tx_id: number | null;
      }
    | undefined;
  if (!docRow) {
    res.status(404).json({ detail: 'Synced Gmail document not found.' });
    return;
  }
  if (docRow.imported_tx_id) {
    res.status(409).json({ detail: 'This Gmail document has already been posted to your Auvrenta ledger.' });
    return;
  }

  const acct = db
    .prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?')
    .get(parsed.data.account_id, req.user!.id) as { id: number; name: string; status: string } | undefined;
  if (!acct) {
    res.status(404).json({ detail: 'Target ledger account not found.' });
    return;
  }
  if (acct.status === 'closed') {
    res.status(400).json({ detail: `Account (${acct.name}) is closed.` });
    return;
  }

  const finalAmountCents = parsed.data.amount_cents ?? docRow.amount_cents;
  if (!finalAmountCents || finalAmountCents <= 0) {
    res.status(422).json({ detail: 'Enter a positive transaction amount before posting to ledger.' });
    return;
  }

  const finalFlow = parsed.data.flow_type ?? docRow.flow_type;
  const txType = finalFlow === 'inflow' ? 'income' : 'expense';
  const finalCategory = parsed.data.category?.trim() || docRow.category;
  const refCode = `GML-${Math.floor(10000 + Math.random() * 89999)}`;

  let newTxId = 0;
  db.exec('BEGIN');
  try {
    const resTx = db
      .prepare(
        `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
      )
      .run(
        req.user!.id,
        acct.id,
        refCode,
        docRow.title,
        finalCategory,
        finalAmountCents,
        txType,
        docRow.source_type === 'pdf' ? 'Gmail PDF Statement' : 'Gmail Email Sync',
        `Imported from Gmail (${docRow.document_kind}${docRow.attachment_filename ? ` · ${docRow.attachment_filename}` : ''}) — Counterparty: ${docRow.vendor}`,
        docRow.occurred_at
      );
    newTxId = Number(resTx.lastInsertRowid);
    applyAccountDelta(acct.id, txType, 'completed', finalAmountCents);
    db.prepare(
      `UPDATE gmail_synced_documents
       SET imported_tx_id = ?, amount_cents = ?, category = ?, flow_type = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(newTxId, finalAmountCents, finalCategory, finalFlow, docRow.id, req.user!.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const tx = db
    .prepare(
      `SELECT t.*, a.name as account_name
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.id = ?`
    )
    .get(newTxId);
  const updatedAccount = db.prepare('SELECT * FROM accounts WHERE id = ?').get(acct.id);
  const syncedItem = db.prepare('SELECT * FROM gmail_synced_documents WHERE id = ?').get(docRow.id);

  wsManager.broadcastToUser(req.user!.id, 'transaction.created', tx);
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAccount);
  createUserNotification(
    req.user!.id,
    'Gmail Document Imported to Ledger',
    `${docRow.vendor} · ${docRow.title} (${formatCentsExact(finalAmountCents)}) posted to ${acct.name}.`,
    'transaction'
  );

  res.status(201).json({ synced_item: syncedItem, transaction: tx, account: updatedAccount });
});

apiRouter.delete('/gmail/synced/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid synced document ID.' });
    return;
  }
  const result = db
    .prepare('DELETE FROM gmail_synced_documents WHERE id = ? AND user_id = ?')
    .run(id, req.user!.id);
  res.json({ deleted: Number(result.changes) > 0, id });
});

// ---------------------------------------------------------------------------
// Gmail Auto-Post Rules (Trusted Recurring Vendors)
// ---------------------------------------------------------------------------

const autoPostRuleCreateSchema = z.object({
  vendor_pattern: z.string().trim().min(2).max(80),
  target_account_id: z.number().int().positive(),
  default_category: z.string().trim().min(1).max(60).optional(),
  flow_type: z.enum(['inflow', 'outflow']).default('outflow'),
  max_amount_cents: z.number().int().min(0).max(500_000_000).default(0),
  is_active: z.boolean().optional(),
});

const autoPostRulePatchSchema = z.object({
  vendor_pattern: z.string().trim().min(2).max(80).optional(),
  target_account_id: z.number().int().positive().optional(),
  default_category: z.string().trim().min(1).max(60).optional(),
  flow_type: z.enum(['inflow', 'outflow']).optional(),
  max_amount_cents: z.number().int().min(0).max(500_000_000).optional(),
  is_active: z.boolean().optional(),
});

apiRouter.get('/gmail/auto-post-rules', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rules = db
    .prepare(
      `SELECT r.*, a.name AS account_name
       FROM gmail_auto_post_rules r
       LEFT JOIN accounts a ON a.id = r.target_account_id
       WHERE r.user_id = ?
       ORDER BY r.is_active DESC, r.created_at DESC, r.id DESC`
    )
    .all(req.user!.id);
  res.json({ rules });
});

apiRouter.post('/gmail/auto-post-rules', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = autoPostRuleCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid auto-post rule payload.' });
    return;
  }

  const acct = db
    .prepare('SELECT id, name, status FROM accounts WHERE id = ? AND user_id = ?')
    .get(parsed.data.target_account_id, req.user!.id) as { id: number; name: string; status: string } | undefined;
  if (!acct) {
    res.status(404).json({ detail: 'Target account not found.' });
    return;
  }
  if (acct.status === 'closed') {
    res.status(400).json({ detail: `Account (${acct.name}) is closed.` });
    return;
  }

  const defaultCat =
    parsed.data.default_category || (parsed.data.flow_type === 'inflow' ? 'Client Retainer' : 'Operating Expense');

  const info = db
    .prepare(
      `INSERT INTO gmail_auto_post_rules (user_id, vendor_pattern, target_account_id, default_category, flow_type, max_amount_cents, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      parsed.data.vendor_pattern,
      acct.id,
      defaultCat,
      parsed.data.flow_type,
      parsed.data.max_amount_cents,
      parsed.data.is_active === false ? 0 : 1
    );

  const rule = db
    .prepare(
      `SELECT r.*, a.name AS account_name
       FROM gmail_auto_post_rules r
       LEFT JOIN accounts a ON a.id = r.target_account_id
       WHERE r.id = ?`
    )
    .get(Number(info.lastInsertRowid));

  res.status(201).json({ rule });
});

apiRouter.patch('/gmail/auto-post-rules/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid rule ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM gmail_auto_post_rules WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as
    | {
        id: number;
        vendor_pattern: string;
        target_account_id: number;
        default_category: string;
        flow_type: 'inflow' | 'outflow';
        max_amount_cents: number;
        is_active: number;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Auto-post rule not found.' });
    return;
  }
  const parsed = autoPostRulePatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid rule update.' });
    return;
  }

  const nextAccountId = parsed.data.target_account_id ?? existing.target_account_id;
  if (parsed.data.target_account_id !== undefined) {
    const acct = db
      .prepare('SELECT id, name, status FROM accounts WHERE id = ? AND user_id = ?')
      .get(nextAccountId, req.user!.id) as { id: number; name: string; status: string } | undefined;
    if (!acct) {
      res.status(404).json({ detail: 'Target account not found.' });
      return;
    }
    if (acct.status === 'closed') {
      res.status(400).json({ detail: `Account (${acct.name}) is closed.` });
      return;
    }
  }

  db.prepare(
    `UPDATE gmail_auto_post_rules
     SET vendor_pattern = ?, target_account_id = ?, default_category = ?, flow_type = ?, max_amount_cents = ?, is_active = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.vendor_pattern ?? existing.vendor_pattern,
    nextAccountId,
    parsed.data.default_category ?? existing.default_category,
    parsed.data.flow_type ?? existing.flow_type,
    parsed.data.max_amount_cents ?? existing.max_amount_cents,
    parsed.data.is_active !== undefined ? (parsed.data.is_active ? 1 : 0) : existing.is_active,
    id,
    req.user!.id
  );

  const rule = db
    .prepare(
      `SELECT r.*, a.name AS account_name
       FROM gmail_auto_post_rules r
       LEFT JOIN accounts a ON a.id = r.target_account_id
       WHERE r.id = ?`
    )
    .get(id);
  res.json({ rule });
});

apiRouter.delete('/gmail/auto-post-rules/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid rule ID.' });
    return;
  }
  const result = db
    .prepare('DELETE FROM gmail_auto_post_rules WHERE id = ? AND user_id = ?')
    .run(id, req.user!.id);
  res.json({ deleted: Number(result.changes) > 0, id });
});

// ---------------------------------------------------------------------------
// Receivables & Outbound Gmail Invoicing
// ---------------------------------------------------------------------------

const invoiceLineItemSchema = z.object({
  description: z.string().trim().min(1).max(160),
  quantity: z.number().positive().max(100_000),
  unit_price_cents: z.number().int().min(1).max(500_000_000),
});

const invoiceCreateSchema = z.object({
  client_id: z.number().int().positive().nullable().optional(),
  target_account_id: z.number().int().positive().nullable().optional(),
  invoice_number: z.string().trim().max(40).optional(),
  client_name: z.string().trim().min(1).max(120),
  client_email: z.string().trim().email().max(180),
  currency: z.enum(['USD', 'EUR', 'GBP', 'INR', 'CHF']).default('USD'),
  issue_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  line_items: z.array(invoiceLineItemSchema).min(1).max(50),
  tax_rate_bps: z.number().int().min(0).max(5000).default(0),
  notes: z.string().max(1500).optional(),
});

const invoiceUpdateSchema = z.object({
  client_id: z.number().int().positive().nullable().optional(),
  target_account_id: z.number().int().positive().nullable().optional(),
  client_name: z.string().trim().min(1).max(120).optional(),
  client_email: z.string().trim().email().max(180).optional(),
  currency: z.enum(['USD', 'EUR', 'GBP', 'INR', 'CHF']).optional(),
  issue_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  line_items: z.array(invoiceLineItemSchema).min(1).max(50).optional(),
  tax_rate_bps: z.number().int().min(0).max(5000).optional(),
  notes: z.string().max(1500).optional(),
  status: z.enum(['draft', 'sent', 'overdue', 'void']).optional(),
});

function computeInvoiceTotals(
  lineItems: Array<{ description: string; quantity: number; unit_price_cents: number }>,
  taxRateBps: number
) {
  const subtotal_cents = lineItems.reduce(
    (sum, item) => sum + Math.round(Number(item.quantity) * Number(item.unit_price_cents)),
    0
  );
  const tax_cents = Math.round((subtotal_cents * taxRateBps) / 10000);
  const total_cents = subtotal_cents + tax_cents;
  return { subtotal_cents, tax_cents, total_cents };
}

function hydrateInvoiceRow(row: Record<string, unknown>): Record<string, unknown> & {
  effective_status: string;
  line_items: Array<{ description: string; quantity: number; unit_price_cents: number }>;
} {
  const todayIso = new Date().toISOString().slice(0, 10);
  const rawStatus = String(row.status || 'draft');
  const dueDate = String(row.due_date || '');
  const effective_status = rawStatus === 'sent' && dueDate && dueDate < todayIso ? 'overdue' : rawStatus;
  let line_items: Array<{ description: string; quantity: number; unit_price_cents: number }> = [];
  try {
    const parsed = JSON.parse(String(row.line_items_json || '[]'));
    if (Array.isArray(parsed)) line_items = parsed;
  } catch {
    line_items = [];
  }
  return {
    ...row,
    effective_status,
    line_items,
  };
}

function generateInvoiceNumber(userId: number): string {
  const year = new Date().getUTCFullYear();
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM client_invoices WHERE user_id = ?')
    .get(userId) as { cnt: number };
  let seq = (countRow?.cnt ?? 0) + 1;
  while (seq < 100000) {
    const candidate = `INV-${year}-${String(seq).padStart(4, '0')}`;
    const exists = db
      .prepare('SELECT 1 FROM client_invoices WHERE user_id = ? AND invoice_number = ?')
      .get(userId, candidate);
    if (!exists) return candidate;
    seq += 1;
  }
  return `INV-${year}-${Math.floor(1000 + Math.random() * 8999)}`;
}

apiRouter.get('/invoices', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
  const rows = db
    .prepare(
      `SELECT i.*, a.name AS target_account_name
       FROM client_invoices i
       LEFT JOIN accounts a ON a.id = i.target_account_id
       WHERE i.user_id = ?
       ORDER BY i.created_at DESC, i.id DESC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const hydrated = rows.map(hydrateInvoiceRow);
  const summary = {
    total_outstanding_cents: 0,
    overdue_cents: 0,
    draft_cents: 0,
    collected_cents: 0,
    open_count: 0,
    overdue_count: 0,
    total_count: hydrated.length,
  };

  for (const inv of hydrated) {
    const total = Number(inv.total_cents || 0);
    const eff = String(inv.effective_status);
    if (eff === 'draft') {
      summary.draft_cents += total;
    } else if (eff === 'sent') {
      summary.total_outstanding_cents += total;
      summary.open_count += 1;
    } else if (eff === 'overdue') {
      summary.total_outstanding_cents += total;
      summary.overdue_cents += total;
      summary.open_count += 1;
      summary.overdue_count += 1;
    } else if (eff === 'paid') {
      summary.collected_cents += total;
    }
  }

  const filtered =
    statusFilter && statusFilter !== 'all'
      ? hydrated.filter((inv) => String(inv.effective_status) === statusFilter)
      : hydrated;

  res.json({ invoices: filtered, summary });
});

apiRouter.post('/invoices', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = invoiceCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid invoice payload.' });
    return;
  }

  if (parsed.data.client_id) {
    const ownedClient = db
      .prepare('SELECT id FROM clients WHERE id = ? AND user_id = ?')
      .get(parsed.data.client_id, req.user!.id);
    if (!ownedClient) {
      res.status(404).json({ detail: 'Selected client not found.' });
      return;
    }
  }

  if (parsed.data.target_account_id) {
    const ownedAcct = db
      .prepare('SELECT id, status FROM accounts WHERE id = ? AND user_id = ?')
      .get(parsed.data.target_account_id, req.user!.id) as { id: number; status: string } | undefined;
    if (!ownedAcct) {
      res.status(404).json({ detail: 'Selected deposit account not found.' });
      return;
    }
    if (ownedAcct.status === 'closed') {
      res.status(400).json({ detail: 'Selected deposit account is closed.' });
      return;
    }
  }

  const invoiceNumber = parsed.data.invoice_number?.trim() || generateInvoiceNumber(req.user!.id);
  const dup = db
    .prepare('SELECT id FROM client_invoices WHERE user_id = ? AND invoice_number = ?')
    .get(req.user!.id, invoiceNumber);
  if (dup) {
    res.status(409).json({ detail: `Invoice number ${invoiceNumber} already exists.` });
    return;
  }

  const { subtotal_cents, tax_cents, total_cents } = computeInvoiceTotals(
    parsed.data.line_items,
    parsed.data.tax_rate_bps
  );

  const info = db
    .prepare(
      `INSERT INTO client_invoices (
         user_id, client_id, target_account_id, invoice_number, client_name, client_email,
         currency, issue_date, due_date, status, line_items_json,
         subtotal_cents, tax_rate_bps, tax_cents, total_cents, notes
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      parsed.data.client_id ?? null,
      parsed.data.target_account_id ?? null,
      invoiceNumber,
      parsed.data.client_name,
      parsed.data.client_email,
      parsed.data.currency,
      parsed.data.issue_date,
      parsed.data.due_date,
      JSON.stringify(parsed.data.line_items),
      subtotal_cents,
      parsed.data.tax_rate_bps,
      tax_cents,
      total_cents,
      parsed.data.notes?.trim() ?? ''
    );

  const row = db
    .prepare(
      `SELECT i.*, a.name AS target_account_name
       FROM client_invoices i
       LEFT JOIN accounts a ON a.id = i.target_account_id
       WHERE i.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;

  res.status(201).json({ invoice: hydrateInvoiceRow(row) });
});

apiRouter.put('/invoices/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid invoice ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM client_invoices WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Invoice not found.' });
    return;
  }
  if (String(existing.status) === 'paid') {
    res.status(409).json({ detail: 'Paid invoices cannot be edited because they are already posted to the ledger.' });
    return;
  }

  const parsed = invoiceUpdateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid invoice update.' });
    return;
  }

  if (parsed.data.client_id) {
    const ownedClient = db
      .prepare('SELECT id FROM clients WHERE id = ? AND user_id = ?')
      .get(parsed.data.client_id, req.user!.id);
    if (!ownedClient) {
      res.status(404).json({ detail: 'Selected client not found.' });
      return;
    }
  }
  if (parsed.data.target_account_id) {
    const ownedAcct = db
      .prepare('SELECT id, status FROM accounts WHERE id = ? AND user_id = ?')
      .get(parsed.data.target_account_id, req.user!.id) as { id: number; status: string } | undefined;
    if (!ownedAcct) {
      res.status(404).json({ detail: 'Selected deposit account not found.' });
      return;
    }
    if (ownedAcct.status === 'closed') {
      res.status(400).json({ detail: 'Selected deposit account is closed.' });
      return;
    }
  }

  let lineItems: Array<{ description: string; quantity: number; unit_price_cents: number }> = [];
  if (parsed.data.line_items) {
    lineItems = parsed.data.line_items;
  } else {
    try {
      lineItems = JSON.parse(String(existing.line_items_json || '[]'));
    } catch {
      lineItems = [];
    }
  }
  const taxRateBps = parsed.data.tax_rate_bps ?? Number(existing.tax_rate_bps || 0);
  const { subtotal_cents, tax_cents, total_cents } = computeInvoiceTotals(lineItems, taxRateBps);

  db.prepare(
    `UPDATE client_invoices
     SET client_id = ?, target_account_id = ?, client_name = ?, client_email = ?,
         currency = ?, issue_date = ?, due_date = ?, status = ?,
         line_items_json = ?, subtotal_cents = ?, tax_rate_bps = ?, tax_cents = ?, total_cents = ?,
         notes = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.client_id !== undefined ? parsed.data.client_id : (existing.client_id as number | null),
    parsed.data.target_account_id !== undefined
      ? parsed.data.target_account_id
      : (existing.target_account_id as number | null),
    parsed.data.client_name ?? String(existing.client_name),
    parsed.data.client_email ?? String(existing.client_email),
    parsed.data.currency ?? String(existing.currency),
    parsed.data.issue_date ?? String(existing.issue_date),
    parsed.data.due_date ?? String(existing.due_date),
    parsed.data.status ?? String(existing.status),
    JSON.stringify(lineItems),
    subtotal_cents,
    taxRateBps,
    tax_cents,
    total_cents,
    parsed.data.notes !== undefined ? parsed.data.notes.trim() : String(existing.notes || ''),
    id,
    req.user!.id
  );

  const row = db
    .prepare(
      `SELECT i.*, a.name AS target_account_name
       FROM client_invoices i
       LEFT JOIN accounts a ON a.id = i.target_account_id
       WHERE i.id = ?`
    )
    .get(id) as Record<string, unknown>;
  res.json({ invoice: hydrateInvoiceRow(row) });
});

const invoiceMarkSentSchema = z.object({
  gmail_message_id: z.string().trim().max(200).optional(),
});

apiRouter.post('/invoices/:id/mark-sent', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid invoice ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT * FROM client_invoices WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as { id: number; status: string; invoice_number: string; client_email: string; total_cents: number } | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Invoice not found.' });
    return;
  }
  if (existing.status === 'paid') {
    res.status(409).json({ detail: 'Invoice is already marked paid.' });
    return;
  }
  const parsed = invoiceMarkSentSchema.safeParse(req.body ?? {});
  const gmailMsgId = parsed.success ? parsed.data.gmail_message_id || '' : '';

  db.prepare(
    `UPDATE client_invoices
     SET status = 'sent', gmail_message_id = CASE WHEN ? != '' THEN ? ELSE gmail_message_id END,
         sent_at = datetime('now'), updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(gmailMsgId, gmailMsgId, id, req.user!.id);

  createUserNotification(
    req.user!.id,
    'Invoice Sent via Gmail',
    `Invoice ${existing.invoice_number} (${formatCentsExact(existing.total_cents)}) sent to ${existing.client_email}.`,
    'payment'
  );

  const row = db
    .prepare(
      `SELECT i.*, a.name AS target_account_name
       FROM client_invoices i
       LEFT JOIN accounts a ON a.id = i.target_account_id
       WHERE i.id = ?`
    )
    .get(id) as Record<string, unknown>;
  res.json({ invoice: hydrateInvoiceRow(row) });
});

const invoiceMarkPaidSchema = z.object({
  account_id: z.number().int().positive().optional(),
  payment_method: z.string().trim().max(60).optional(),
});

apiRouter.post('/invoices/:id/mark-paid', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid invoice ID.' });
    return;
  }
  const parsed = invoiceMarkPaidSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid payment payload.' });
    return;
  }

  const inv = db
    .prepare('SELECT * FROM client_invoices WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as
    | {
        id: number;
        invoice_number: string;
        client_name: string;
        target_account_id: number | null;
        status: string;
        total_cents: number;
        paid_tx_id: number | null;
      }
    | undefined;
  if (!inv) {
    res.status(404).json({ detail: 'Invoice not found.' });
    return;
  }
  if (inv.status === 'paid' || inv.paid_tx_id) {
    res.status(409).json({ detail: `Invoice ${inv.invoice_number} has already been marked paid and posted to the ledger.` });
    return;
  }
  if (inv.total_cents <= 0) {
    res.status(422).json({ detail: 'Invoice total must be greater than zero to record payment.' });
    return;
  }

  const accountId = parsed.data.account_id ?? inv.target_account_id;
  if (!accountId) {
    res.status(422).json({ detail: 'Select a deposit account to post this invoice payment.' });
    return;
  }
  const acct = db
    .prepare('SELECT id, name, status FROM accounts WHERE id = ? AND user_id = ?')
    .get(accountId, req.user!.id) as { id: number; name: string; status: string } | undefined;
  if (!acct) {
    res.status(404).json({ detail: 'Target deposit account not found.' });
    return;
  }
  if (acct.status === 'closed') {
    res.status(400).json({ detail: `Account (${acct.name}) is closed.` });
    return;
  }

  const refCode = `INV-${inv.invoice_number.replace(/[^A-Z0-9]/gi, '').slice(-8).toUpperCase()}`;
  const paymentMethod = parsed.data.payment_method || 'Client Invoice Settlement';
  let newTxId = 0;

  db.exec('BEGIN');
  try {
    const resTx = db
      .prepare(
        `INSERT INTO transactions (user_id, account_id, reference_code, title, category, amount_cents, type, payment_method, status, description, occurred_at)
         VALUES (?, ?, ?, ?, 'Client Invoice', ?, 'income', ?, 'completed', ?, datetime('now'))`
      )
      .run(
        req.user!.id,
        acct.id,
        refCode,
        `${inv.invoice_number} — ${inv.client_name}`,
        inv.total_cents,
        paymentMethod,
        `Receivable settled for invoice ${inv.invoice_number} (${inv.client_name})`
      );
    newTxId = Number(resTx.lastInsertRowid);
    applyAccountDelta(acct.id, 'income', 'completed', inv.total_cents);
    db.prepare(
      `UPDATE client_invoices
       SET status = 'paid', target_account_id = ?, paid_tx_id = ?, paid_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(acct.id, newTxId, inv.id, req.user!.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const tx = db
    .prepare(
      `SELECT t.*, a.name as account_name
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.id = ?`
    )
    .get(newTxId);
  const updatedAccount = db.prepare('SELECT * FROM accounts WHERE id = ?').get(acct.id);
  const row = db
    .prepare(
      `SELECT i.*, a.name AS target_account_name
       FROM client_invoices i
       LEFT JOIN accounts a ON a.id = i.target_account_id
       WHERE i.id = ?`
    )
    .get(inv.id) as Record<string, unknown>;

  wsManager.broadcastToUser(req.user!.id, 'transaction.created', tx);
  wsManager.broadcastToUser(req.user!.id, 'account.balance_updated', updatedAccount);
  createUserNotification(
    req.user!.id,
    'Invoice Paid & Posted to Ledger',
    `${inv.invoice_number} from ${inv.client_name} (${formatCentsExact(inv.total_cents)}) deposited into ${acct.name}.`,
    'transaction'
  );

  res.status(201).json({ invoice: hydrateInvoiceRow(row), transaction: tx, account: updatedAccount });
});

apiRouter.delete('/invoices/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    res.status(400).json({ detail: 'Invalid invoice ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, status FROM client_invoices WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as { id: number; status: string } | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Invoice not found.' });
    return;
  }
  if (existing.status === 'paid') {
    res.status(409).json({ detail: 'Paid invoices are archived in the ledger and cannot be deleted.' });
    return;
  }
  const result = db.prepare('DELETE FROM client_invoices WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  res.json({ deleted: Number(result.changes) > 0, id });
});

// ---------------------------------------------------------------------------
// Counterparty Credit Risk, AR/AP Aging Report & Recurring Vendor Analytics
// ---------------------------------------------------------------------------

apiRouter.get('/analytics/credit-risk', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const invoices = db
    .prepare(
      `SELECT id, client_id, client_name, client_email, status, issue_date, due_date, paid_at, total_cents
       FROM client_invoices
       WHERE user_id = ?`
    )
    .all(userId) as unknown as CounterpartyInvoiceSample[];

  const clients = db
    .prepare(
      `SELECT id, name, company, email, managed_assets_cents
       FROM clients
       WHERE user_id = ?`
    )
    .all(userId) as Array<{
      id: number;
      name: string;
      company: string;
      email: string;
      managed_assets_cents: number;
    }>;

  const summary = buildReceivablesPortfolioRiskSummary({
    invoices,
    clients,
  });

  res.json(summary);
});

apiRouter.get('/analytics/aging-report', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;

  const invoices = db
    .prepare(
      `SELECT id, invoice_number, client_name, issue_date, due_date, status, total_cents
       FROM client_invoices
       WHERE user_id = ? AND status NOT IN ('paid', 'void')`
    )
    .all(userId) as Array<{
      id: number;
      invoice_number: string;
      client_name: string;
      issue_date: string;
      due_date: string;
      status: string;
      total_cents: number;
    }>;

  const gmailPayables = db
    .prepare(
      `SELECT id, vendor, title, document_kind, flow_type, amount_cents, occurred_at, imported_tx_id
       FROM gmail_synced_documents
       WHERE user_id = ? AND imported_tx_id IS NULL AND flow_type = 'outflow'`
    )
    .all(userId) as Array<{
      id: number;
      vendor: string;
      title: string;
      document_kind: string;
      flow_type: string;
      amount_cents: number;
      occurred_at: string;
      imported_tx_id: number | null;
    }>;

  const scheduledPayments = db
    .prepare(
      `SELECT id, recipient_name, recipient_reference, payment_type, amount_cents, scheduled_date, status, created_at
       FROM payments
       WHERE user_id = ? AND status IN ('scheduled', 'pending') AND payment_type NOT IN ('receive', 'internal_transfer')`
    )
    .all(userId) as Array<{
      id: number;
      recipient_name: string;
      recipient_reference: string;
      payment_type: string;
      amount_cents: number;
      scheduled_date: string;
      status: string;
      created_at: string;
    }>;

  const pendingExpenses = db
    .prepare(
      `SELECT id, reference_code, title, amount_cents, occurred_at, status, type
       FROM transactions
       WHERE user_id = ? AND status IN ('pending', 'processing') AND type IN ('expense', 'withdrawal')`
    )
    .all(userId) as Array<{
      id: number;
      reference_code: string;
      title: string;
      amount_cents: number;
      occurred_at: string;
      status: string;
      type: string;
    }>;

  const report = buildAgingReport({
    invoices,
    gmailPayables,
    scheduledPayments,
    pendingExpenses,
  });

  res.json(report);
});

apiRouter.get('/analytics/recurring-vendors', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;

  const transactions = db
    .prepare(
      `SELECT title, category, amount_cents, type, status, occurred_at
       FROM transactions
       WHERE user_id = ? AND status != 'failed' AND type IN ('expense', 'withdrawal')
       ORDER BY occurred_at DESC
       LIMIT 500`
    )
    .all(userId) as Array<{
      title: string;
      category: string;
      amount_cents: number;
      type: string;
      status: string;
      occurred_at: string;
    }>;

  const gmailDocs = db
    .prepare(
      `SELECT vendor, category, amount_cents, flow_type, occurred_at, imported_tx_id
       FROM gmail_synced_documents
       WHERE user_id = ? AND imported_tx_id IS NULL AND flow_type = 'outflow'`
    )
    .all(userId) as Array<{
      vendor: string;
      category: string;
      amount_cents: number;
      flow_type: string;
      occurred_at: string;
      imported_tx_id: number | null;
    }>;

  const activeRules = db
    .prepare(
      `SELECT vendor_pattern
       FROM gmail_auto_post_rules
       WHERE user_id = ? AND is_active = 1`
    )
    .all(userId) as Array<{ vendor_pattern: string }>;

  const breakdown = buildRecurringVendorBreakdown({
    transactions,
    gmailDocs,
    autoPostRulePatterns: activeRules.map((r) => r.vendor_pattern),
    maxVendors: 10,
  });

  res.json(breakdown);
});

// =========================================================================
// Bank Statement CSV Import, Auto-Match & Reconciliation Engine
// =========================================================================

interface ReconBatchRowRecord {
  id: number;
  user_id: number;
  account_id: number;
  account_name?: string;
  filename: string;
  currency: string;
  total_rows: number;
  matched_duplicates: number;
  auto_categorized: number;
  exceptions_count: number;
  posted_count: number;
  skipped_count: number;
  net_posted_cents: number;
  status: 'preview' | 'completed';
  created_at: string;
  completed_at: string | null;
}

interface ReconStagedRowRecord {
  id: number;
  batch_id: number;
  user_id: number;
  row_index: number;
  occurred_at: string;
  description: string;
  reference_code: string;
  amount_cents: number;
  flow_type: ReconFlowType;
  suggested_category: string;
  matched_tx_id: number | null;
  matched_ref_code: string;
  match_confidence: number;
  match_reason: string;
  applied_rule_id: number | null;
  applied_rule_label: string;
  action: ReconAction;
  is_exception: number;
  exception_reason: string;
  posted_tx_id: number | null;
}

const reconRuleCreateSchema = z.object({
  pattern: z.string().trim().min(2, 'Enter a keyword pattern (at least 2 characters).').max(80),
  category: z.string().trim().min(2, 'Enter a category name.').max(60),
  flow_type: z.enum(['any', 'inflow', 'outflow']).default('any'),
});

const reconRulePatchSchema = z.object({
  pattern: z.string().trim().min(2).max(80).optional(),
  category: z.string().trim().min(2).max(60).optional(),
  flow_type: z.enum(['any', 'inflow', 'outflow']).optional(),
  is_active: z.boolean().optional(),
});

const reconPreviewSchema = z.object({
  account_id: z.number().int().positive(),
  filename: z.string().trim().min(1).max(160).default('bank-statement.csv'),
  csv_text: z.string().min(1, 'CSV content is required.').max(260_000, 'CSV file exceeds the 250 KB limit.'),
});

const reconRowPatchSchema = z.object({
  action: z.enum(['post', 'skip_duplicate', 'skip']).optional(),
  suggested_category: z.string().trim().min(1).max(60).optional(),
});

function loadBatchRowsAndSummary(batchId: number, userId: number) {
  const rows = db
    .prepare(
      `SELECT * FROM reconciliation_rows
       WHERE batch_id = ? AND user_id = ?
       ORDER BY row_index ASC`
    )
    .all(batchId, userId) as unknown as ReconStagedRowRecord[];

  const summary = summarizeBatchRows(
    rows.map((r) => ({
      action: r.action,
      amount_cents: r.amount_cents,
      flow_type: r.flow_type,
      suggested_category: r.suggested_category,
      is_exception: r.is_exception === 1,
      applied_rule_label: r.applied_rule_label,
    }))
  );

  return { rows, summary };
}

apiRouter.get('/reconciliation/summary', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;

  const rules = db
    .prepare(
      `SELECT id, pattern, category, flow_type, is_active, match_count, created_at
       FROM reconciliation_rules
       WHERE user_id = ?
       ORDER BY is_active DESC, match_count DESC, id DESC`
    )
    .all(userId) as unknown as ReconRule[];

  const batches = db
    .prepare(
      `SELECT b.*, a.name as account_name
       FROM reconciliation_batches b
       JOIN accounts a ON a.id = b.account_id
       WHERE b.user_id = ?
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT 12`
    )
    .all(userId) as unknown as ReconBatchRowRecord[];

  const accounts = db
    .prepare(
      `SELECT id, name, account_type, currency, balance_cents, status
       FROM accounts
       WHERE user_id = ? AND status = 'active'
       ORDER BY id ASC`
    )
    .all(userId);

  res.json({ rules, batches, accounts });
});

apiRouter.post('/reconciliation/rules', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = reconRuleCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid rule payload.' });
    return;
  }
  const userId = req.user!.id;
  const result = db
    .prepare(
      `INSERT INTO reconciliation_rules (user_id, pattern, category, flow_type, is_active)
       VALUES (?, ?, ?, ?, 1)`
    )
    .run(userId, parsed.data.pattern, parsed.data.category, parsed.data.flow_type);

  const rule = db
    .prepare('SELECT id, pattern, category, flow_type, is_active, match_count, created_at FROM reconciliation_rules WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as unknown as ReconRule;
  res.status(201).json({ rule });
});

apiRouter.patch('/reconciliation/rules/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const ruleId = parsePositiveIntId(req.params.id);
  if (!ruleId) {
    res.status(400).json({ detail: 'Invalid rule ID.' });
    return;
  }
  const parsed = reconRulePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid update payload.' });
    return;
  }
  const userId = req.user!.id;
  const existing = db
    .prepare('SELECT id, pattern, category, flow_type, is_active FROM reconciliation_rules WHERE id = ? AND user_id = ?')
    .get(ruleId, userId) as unknown as ReconRule | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Rule not found.' });
    return;
  }

  db.prepare(
    `UPDATE reconciliation_rules
     SET pattern = ?, category = ?, flow_type = ?, is_active = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  ).run(
    parsed.data.pattern ?? existing.pattern,
    parsed.data.category ?? existing.category,
    (parsed.data.flow_type ?? existing.flow_type) as ReconRuleFlow,
    parsed.data.is_active === undefined ? existing.is_active : parsed.data.is_active ? 1 : 0,
    ruleId,
    userId
  );

  const rule = db
    .prepare('SELECT id, pattern, category, flow_type, is_active, match_count, created_at FROM reconciliation_rules WHERE id = ?')
    .get(ruleId) as unknown as ReconRule;
  res.json({ rule });
});

apiRouter.delete('/reconciliation/rules/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const ruleId = parsePositiveIntId(req.params.id);
  if (!ruleId) {
    res.status(400).json({ detail: 'Invalid rule ID.' });
    return;
  }
  const result = db
    .prepare('DELETE FROM reconciliation_rules WHERE id = ? AND user_id = ?')
    .run(ruleId, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ detail: 'Rule not found.' });
    return;
  }
  res.json({ deleted: true });
});

apiRouter.post('/reconciliation/preview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = reconPreviewSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid CSV upload payload.' });
    return;
  }
  const userId = req.user!.id;
  const account = db
    .prepare('SELECT id, name, currency, status FROM accounts WHERE id = ? AND user_id = ?')
    .get(parsed.data.account_id, userId) as unknown as
    | { id: number; name: string; currency: string; status: string }
    | undefined;
  if (!account) {
    res.status(404).json({ detail: 'Target ledger account not found.' });
    return;
  }

  const csvResult = parseBankCsv(parsed.data.csv_text);
  if (csvResult.error || csvResult.rows.length === 0) {
    res.status(422).json({ detail: csvResult.error || 'No valid statement rows detected.' });
    return;
  }

  const existingTransactions = db
    .prepare(
      `SELECT id, reference_code, title, category, amount_cents, type, status, occurred_at
       FROM transactions
       WHERE user_id = ?
       ORDER BY occurred_at DESC
       LIMIT 1000`
    )
    .all(userId) as unknown as ReconExistingTx[];

  const userRules = db
    .prepare(
      `SELECT id, pattern, category, flow_type, is_active
       FROM reconciliation_rules
       WHERE user_id = ? AND is_active = 1
       ORDER BY id DESC`
    )
    .all(userId) as unknown as ReconRule[];

  // Also include active Gmail trusted vendor rules as secondary hints (id 0 -> display label only)
  const gmailRules = db
    .prepare(
      `SELECT id, vendor_pattern as pattern, default_category as category, flow_type, is_active
       FROM gmail_auto_post_rules
       WHERE user_id = ? AND is_active = 1`
    )
    .all(userId) as unknown as ReconRule[];

  const combinedRules: ReconRule[] = [
    ...userRules,
    ...gmailRules.map((gr) => ({ ...gr, id: -gr.id })),
  ];

  const candidates = matchAndClassifyRows({
    rows: csvResult.rows,
    existingTransactions,
    rules: combinedRules,
  });

  const summary = summarizeBatchRows(candidates);
  const safeFilename = parsed.data.filename.replace(/[\\/\0<>:"|?*]/g, '_').slice(0, 120) || 'statement.csv';

  let batchId = 0;
  db.exec('BEGIN');
  try {
    const batchRes = db
      .prepare(
        `INSERT INTO reconciliation_batches (
           user_id, account_id, filename, currency, total_rows,
           matched_duplicates, auto_categorized, exceptions_count, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'preview')`
      )
      .run(
        userId,
        account.id,
        safeFilename,
        account.currency || 'USD',
        summary.total_rows,
        summary.duplicate_count,
        summary.auto_categorized_count,
        summary.exception_count
      );
    batchId = Number(batchRes.lastInsertRowid);

    const insertRow = db.prepare(
      `INSERT INTO reconciliation_rows (
         batch_id, user_id, row_index, occurred_at, description, reference_code,
         amount_cents, flow_type, suggested_category, matched_tx_id, matched_ref_code,
         match_confidence, match_reason, applied_rule_id, applied_rule_label,
         action, is_exception, exception_reason
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const c of candidates) {
      const validRuleId = c.applied_rule_id && c.applied_rule_id > 0 ? c.applied_rule_id : null;
      insertRow.run(
        batchId,
        userId,
        c.row_index,
        c.occurred_at,
        c.description,
        c.reference_code,
        c.amount_cents,
        c.flow_type,
        c.suggested_category,
        c.matched_tx_id,
        c.matched_ref_code,
        c.match_confidence,
        c.match_reason,
        validRuleId,
        c.applied_rule_label,
        c.action,
        c.is_exception ? 1 : 0,
        c.exception_reason
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const batch = db
    .prepare(
      `SELECT b.*, a.name as account_name
       FROM reconciliation_batches b
       JOIN accounts a ON a.id = b.account_id
       WHERE b.id = ?`
    )
    .get(batchId) as unknown as ReconBatchRowRecord;
  const loaded = loadBatchRowsAndSummary(batchId, userId);

  if (summary.exception_count > 0) {
    createUserNotification(
      userId,
      'Reconciliation Exceptions Flagged',
      `${safeFilename}: ${summary.exception_count} exception(s) and ${summary.duplicate_count} duplicate(s) detected across ${summary.total_rows} statement rows.`,
      'analytics',
      { severity: 'warning', action_url: '/analytics#bank-reconciliation' }
    );
  }

  res.status(201).json({
    batch,
    rows: loaded.rows,
    summary: loaded.summary,
  });
});

apiRouter.get('/reconciliation/batches/:batchId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const batchId = parsePositiveIntId(req.params.batchId);
  if (!batchId) {
    res.status(400).json({ detail: 'Invalid batch ID.' });
    return;
  }
  const userId = req.user!.id;
  const batch = db
    .prepare(
      `SELECT b.*, a.name as account_name
       FROM reconciliation_batches b
       JOIN accounts a ON a.id = b.account_id
       WHERE b.id = ? AND b.user_id = ?`
    )
    .get(batchId, userId) as unknown as ReconBatchRowRecord | undefined;
  if (!batch) {
    res.status(404).json({ detail: 'Reconciliation batch not found.' });
    return;
  }
  const loaded = loadBatchRowsAndSummary(batchId, userId);
  res.json({ batch, rows: loaded.rows, summary: loaded.summary });
});

apiRouter.patch('/reconciliation/batches/:batchId/rows/:rowId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const batchId = parsePositiveIntId(req.params.batchId);
  const rowId = parsePositiveIntId(req.params.rowId);
  if (!batchId || !rowId) {
    res.status(400).json({ detail: 'Invalid batch or row ID.' });
    return;
  }
  const parsed = reconRowPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid row update.' });
    return;
  }

  const userId = req.user!.id;
  const batch = db
    .prepare('SELECT id, status FROM reconciliation_batches WHERE id = ? AND user_id = ?')
    .get(batchId, userId) as unknown as { id: number; status: string } | undefined;
  if (!batch) {
    res.status(404).json({ detail: 'Reconciliation batch not found.' });
    return;
  }
  if (batch.status !== 'preview') {
    res.status(409).json({ detail: 'Completed reconciliation batches cannot be modified.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM reconciliation_rows WHERE id = ? AND batch_id = ? AND user_id = ?')
    .get(rowId, batchId, userId) as unknown as ReconStagedRowRecord | undefined;
  if (!row) {
    res.status(404).json({ detail: 'Statement row not found.' });
    return;
  }

  const nextAction = parsed.data.action ?? row.action;
  const nextCategory = parsed.data.suggested_category ?? row.suggested_category;
  const clearUncatException =
    nextCategory !== 'Uncategorized' &&
    row.exception_reason.includes('Uncategorized') &&
    row.exception_reason.split(' · ').filter((s) => !s.includes('Uncategorized')).length === 0;
  const nextException = clearUncatException ? 0 : row.is_exception;
  const nextExceptionReason = clearUncatException
    ? ''
    : nextCategory !== 'Uncategorized'
      ? row.exception_reason
          .split(' · ')
          .filter((s) => !s.includes('Uncategorized'))
          .join(' · ')
      : row.exception_reason;

  db.prepare(
    `UPDATE reconciliation_rows
     SET action = ?, suggested_category = ?, is_exception = ?, exception_reason = ?
     WHERE id = ? AND batch_id = ? AND user_id = ?`
  ).run(nextAction, nextCategory, nextException, nextExceptionReason, rowId, batchId, userId);

  const loaded = loadBatchRowsAndSummary(batchId, userId);
  const updatedRow = loaded.rows.find((r) => r.id === rowId);
  res.json({ row: updatedRow, summary: loaded.summary });
});

apiRouter.post('/reconciliation/batches/:batchId/commit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const batchId = parsePositiveIntId(req.params.batchId);
  if (!batchId) {
    res.status(400).json({ detail: 'Invalid batch ID.' });
    return;
  }
  const userId = req.user!.id;
  const batch = db
    .prepare(
      `SELECT b.*, a.name as account_name
       FROM reconciliation_batches b
       JOIN accounts a ON a.id = b.account_id
       WHERE b.id = ? AND b.user_id = ?`
    )
    .get(batchId, userId) as unknown as ReconBatchRowRecord | undefined;
  if (!batch) {
    res.status(404).json({ detail: 'Reconciliation batch not found.' });
    return;
  }
  if (batch.status === 'completed') {
    res.status(409).json({ detail: 'This reconciliation batch has already been committed.' });
    return;
  }

  const loaded = loadBatchRowsAndSummary(batchId, userId);
  const rowsToPost = loaded.rows.filter((r) => r.action === 'post');
  const duplicateRows = loaded.rows.filter((r) => r.action === 'skip_duplicate');
  const skippedRows = loaded.rows.filter((r) => r.action === 'skip');
  const exceptionRows = loaded.rows.filter((r) => r.is_exception === 1);

  const insertTx = db.prepare(
    `INSERT INTO transactions (
       user_id, account_id, reference_code, title, category,
       amount_cents, type, payment_method, status, description, occurred_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Bank CSV Import', 'completed', ?, ?)`
  );
  const updateRowTx = db.prepare(
    'UPDATE reconciliation_rows SET posted_tx_id = ? WHERE id = ? AND user_id = ?'
  );
  const bumpRuleCount = db.prepare(
    'UPDATE reconciliation_rules SET match_count = match_count + 1, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?'
  );

  let postedCount = 0;
  let netPostedCents = 0;

  db.exec('BEGIN');
  try {
    for (const r of rowsToPost) {
      const txType = r.flow_type === 'inflow' ? 'income' : 'expense';
      const refCode = r.reference_code || `CSV-${Math.floor(10000 + Math.random() * 89999)}`;
      const txRes = insertTx.run(
        userId,
        batch.account_id,
        refCode,
        r.description,
        r.suggested_category || 'Uncategorized',
        r.amount_cents,
        txType,
        `Reconciled from ${batch.filename}`,
        `${r.occurred_at.slice(0, 10)}T12:00:00Z`
      );
      const newTxId = Number(txRes.lastInsertRowid);
      applyAccountDelta(batch.account_id, txType, 'completed', r.amount_cents);
      updateRowTx.run(newTxId, r.id, userId);
      if (r.applied_rule_id && r.applied_rule_id > 0) {
        bumpRuleCount.run(r.applied_rule_id, userId);
      }
      postedCount += 1;
      netPostedCents += r.flow_type === 'inflow' ? r.amount_cents : -r.amount_cents;
    }

    db.prepare(
      `UPDATE reconciliation_batches
       SET status = 'completed',
           posted_count = ?,
           matched_duplicates = ?,
           skipped_count = ?,
           exceptions_count = ?,
           net_posted_cents = ?,
           completed_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(
      postedCount,
      duplicateRows.length,
      skippedRows.length,
      exceptionRows.length,
      netPostedCents,
      batchId,
      userId
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updatedAccount = db.prepare('SELECT * FROM accounts WHERE id = ?').get(batch.account_id);
  const completedBatch = db
    .prepare(
      `SELECT b.*, a.name as account_name
       FROM reconciliation_batches b
       JOIN accounts a ON a.id = b.account_id
       WHERE b.id = ?`
    )
    .get(batchId) as unknown as ReconBatchRowRecord;

  wsManager.broadcastToUser(userId, 'account.balance_updated', updatedAccount);
  wsManager.broadcastToUser(userId, 'transaction.created', { batch_id: batchId, posted_count: postedCount });

  const hasAlerts = exceptionRows.length > 0 || duplicateRows.length > 0;
  createUserNotification(
    userId,
    hasAlerts ? 'Reconciliation Complete (With Exceptions)' : 'Bank Reconciliation Complete',
    `Posted ${postedCount} entries to ${batch.account_name || 'ledger'} (${duplicateRows.length} duplicate(s) skipped, ${exceptionRows.length} exception(s) flagged).`,
    'analytics',
    {
      severity: exceptionRows.length > 0 ? 'warning' : 'success',
      action_url: '/analytics#bank-reconciliation',
    }
  );

  const finalLoaded = loadBatchRowsAndSummary(batchId, userId);
  res.json({
    batch: completedBatch,
    rows: finalLoaded.rows,
    summary: finalLoaded.summary,
    alert_summary: {
      has_exceptions: exceptionRows.length > 0 || duplicateRows.length > 0,
      exception_count: exceptionRows.length,
      duplicate_count: duplicateRows.length,
      posted_count: postedCount,
      account_name: batch.account_name || 'Ledger',
      filename: batch.filename,
      exception_lines: exceptionRows.slice(0, 8).map((e) => ({
        occurred_at: e.occurred_at,
        description: e.description,
        amount_cents: e.amount_cents,
        flow_type: e.flow_type,
        reason: e.exception_reason || 'Review required',
      })),
    },
  });
});

apiRouter.delete('/reconciliation/batches/:batchId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const batchId = parsePositiveIntId(req.params.batchId);
  if (!batchId) {
    res.status(400).json({ detail: 'Invalid batch ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, status FROM reconciliation_batches WHERE id = ? AND user_id = ?')
    .get(batchId, req.user!.id) as unknown as { id: number; status: string } | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Batch not found.' });
    return;
  }
  if (existing.status === 'completed') {
    res.status(409).json({ detail: 'Completed reconciliation batches cannot be deleted.' });
    return;
  }
  db.prepare('DELETE FROM reconciliation_batches WHERE id = ? AND user_id = ?').run(batchId, req.user!.id);
  res.json({ deleted: true });
});

/* -------------------------------------------------------------------------- */
/* Database Backups (Authorized Workspace Roles)                              */
/* -------------------------------------------------------------------------- */

apiRouter.get('/system/backups', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  if (!isAuthorizedGeoRole(workspace?.role_label || '')) {
    res.status(403).json({ detail: 'Only authorized workspace administrators can view database backups.' });
    return;
  }
  const backups = listDatabaseBackups();
  res.json({
    backups,
    retention_count: DEFAULT_BACKUP_RETENTION,
    schedule: 'Daily rolling online snapshot',
  });
});

apiRouter.post('/system/backups', authRateLimiter, requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  if (!isAuthorizedGeoRole(workspace?.role_label || '')) {
    res.status(403).json({ detail: 'Only authorized workspace administrators can trigger database backups.' });
    return;
  }
  try {
    const backup = createDatabaseBackup();
    logSecurityEvent({
      userId: req.user!.id,
      email: req.user!.email,
      eventType: 'database_backup_created',
      detail: `Verified SQLite snapshot ${backup.filename} (${backup.size_bytes} bytes).`,
      ipAddress: getClientIp(req),
    });
    res.status(201).json({
      backup,
      backups: listDatabaseBackups(),
      retention_count: DEFAULT_BACKUP_RETENTION,
      schedule: 'Daily rolling online snapshot',
    });
  } catch {
    res.status(500).json({ detail: 'Unable to create verified database backup snapshot.' });
  }
});

/* -------------------------------------------------------------------------- */
/* Transactional Email & OTP Delivery Diagnostics (Admin-Only, No Key UI)     */
/* -------------------------------------------------------------------------- */

function buildEmailDeliverySnapshot() {
  const otpCfg = getOtpConfig();
  const hasRedisUrl = Boolean(getConfiguredRedisUrl());
  const otpStore: 'redis' | 'sqlite' | 'memory' = hasRedisUrl
    ? 'redis'
    : process.env.NODE_ENV === 'production'
    ? 'sqlite'
    : 'memory';
  return getEmailDeliveryStatus({
    otpStore,
    redisRequired: isRedisRequired(),
    otpExpirySeconds: otpCfg.expirySeconds,
    otpMaxAttempts: otpCfg.maxAttempts,
    otpResendCooldownSeconds: otpCfg.resendCooldownSeconds,
  });
}

apiRouter.get('/system/email-status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  if (!isAuthorizedGeoRole(workspace?.role_label || '')) {
    res.status(403).json({ detail: 'Only authorized workspace administrators can view email delivery diagnostics.' });
    return;
  }

  const recentCounts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN event_type = 'test_email_dispatched' THEN 1 ELSE 0 END) AS test_sent_24h,
         SUM(CASE WHEN event_type = 'test_email_failed' OR event_type LIKE 'otp_delivery_failed_%' THEN 1 ELSE 0 END) AS failed_24h,
         SUM(CASE WHEN event_type LIKE 'otp_issued_%' THEN 1 ELSE 0 END) AS otp_issued_24h
       FROM security_events
       WHERE datetime(created_at) >= datetime('now', '-24 hours')`
    )
    .get() as { test_sent_24h: number | null; failed_24h: number | null; otp_issued_24h: number | null } | undefined;

  res.json({
    status: buildEmailDeliverySnapshot(),
    recipient_email: req.user!.email,
    metrics_24h: {
      otp_issued: Number(recentCounts?.otp_issued_24h || 0),
      test_sent: Number(recentCounts?.test_sent_24h || 0),
      failed: Number(recentCounts?.failed_24h || 0),
    },
  });
});

apiRouter.post('/system/email-test', otpRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  if (!isAuthorizedGeoRole(workspace?.role_label || '')) {
    res.status(403).json({ detail: 'Only authorized workspace administrators can dispatch test emails.' });
    return;
  }

  // Strictly dispatch only to the signed-in administrator's account email to prevent open-relay abuse
  const targetEmail = normalizeEmail(req.user!.email);
  const result = await sendTestTransactionalEmail({
    recipientEmail: targetEmail,
    recipientName: req.user!.full_name || 'Administrator',
    workspaceName: workspace?.name || 'Auvrenta Workspace',
  });

  const telemetryEvent = recordEmailDeliveryEvent({
    userId: req.user!.id,
    recipientEmail: targetEmail,
    purpose: 'diagnostic_test',
    provider: result.channel,
    providerMessageId: result.provider_message_id,
    status: result.ok
      ? result.channel === 'dev_mailbox'
        ? 'queued'
        : 'delivered'
      : 'failed',
    httpStatus: result.http_status ?? null,
    latencyMs: result.latency_ms,
    errorDetail: result.ok ? '' : result.notice,
    canRetry: !result.ok,
    isDiagnostic: true,
  });

  logSecurityEvent({
    userId: req.user!.id,
    email: targetEmail,
    eventType: result.ok ? 'test_email_dispatched' : 'test_email_failed',
    detail: result.ok
      ? `Diagnostic test email dispatched via ${result.channel} (${result.latency_ms}ms).`
      : `Diagnostic test email failed (${result.channel}, ${result.latency_ms}ms).`,
    ipAddress: getClientIp(req),
  });

  const statusSnapshot = buildEmailDeliverySnapshot();
  if (!result.ok) {
    res.status(503).json({
      ok: false,
      channel: result.channel,
      recipient: targetEmail,
      latency_ms: result.latency_ms,
      detail: result.notice,
      event: telemetryEvent,
      status: statusSnapshot,
    });
    return;
  }

  res.status(200).json({
    ok: true,
    channel: result.channel,
    recipient: targetEmail,
    latency_ms: result.latency_ms,
    notice: result.notice,
    event: telemetryEvent,
    status: statusSnapshot,
  });
});

apiRouter.get('/system/email-events', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  if (!isAuthorizedGeoRole(workspace?.role_label || '')) {
    res.status(403).json({ detail: 'Only authorized workspace administrators can inspect email delivery events.' });
    return;
  }

  const rawWindow = String(req.query.window || '24h').toLowerCase();
  const window: '24h' | '7d' = rawWindow === '7d' ? '7d' : '24h';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const parsedLimit = Number(req.query.limit || 50);
  const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(5, Math.round(parsedLimit))) : 50;

  const telemetry = listEmailDeliveryTelemetry({ window, statusFilter, limit });
  res.json({
    ...telemetry,
    webhook_signing_configured: Boolean((process.env.EMAIL_WEBHOOK_SIGNING_SECRET || '').trim()),
  });
});

apiRouter.post('/system/email-events/:id/retry', otpRateLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const workspace = getCurrentWorkspaceForUser(req.user!.id);
  if (!isAuthorizedGeoRole(workspace?.role_label || '')) {
    res.status(403).json({ detail: 'Only authorized workspace administrators can retry email dispatches.' });
    return;
  }

  const eventIdNum = Number(req.params.id);
  const existing = getRawEmailEventById(eventIdNum);
  if (!existing) {
    res.status(404).json({ detail: 'Email delivery event not found.' });
    return;
  }

  if (existing.status === 'delivered' || existing.status === 'sent' || existing.status === 'queued') {
    res.status(409).json({ detail: 'Only failed or bounced dispatches can be retried.' });
    return;
  }

  if (existing.can_retry !== 1 || !existing.is_diagnostic) {
    res.status(409).json({
      detail: 'OTP verification codes are never stored for security. Ask the user to request a fresh code.',
    });
    return;
  }

  // Strictly dispatch retry only to the signed-in administrator's account email (prevents open-relay abuse)
  const targetEmail = normalizeEmail(req.user!.email);
  const result = await sendTestTransactionalEmail({
    recipientEmail: targetEmail,
    recipientName: req.user!.full_name || 'Administrator',
    workspaceName: workspace?.name || 'Auvrenta Workspace',
  });

  markEmailEventRetried(existing.id);

  const retryEvent = recordEmailDeliveryEvent({
    userId: req.user!.id,
    recipientEmail: targetEmail,
    purpose: 'diagnostic_test',
    provider: result.channel,
    providerMessageId: result.provider_message_id,
    status: result.ok
      ? result.channel === 'dev_mailbox'
        ? 'queued'
        : 'delivered'
      : 'failed',
    httpStatus: result.http_status ?? null,
    latencyMs: result.latency_ms,
    errorDetail: result.ok ? '' : result.notice,
    canRetry: !result.ok,
    parentEventId: existing.event_id,
    isDiagnostic: true,
  });

  logSecurityEvent({
    userId: req.user!.id,
    email: targetEmail,
    eventType: result.ok ? 'email_retry_dispatched' : 'email_retry_failed',
    detail: `Retry for ${existing.event_id} finished via ${result.channel} (${result.latency_ms}ms).`,
    ipAddress: getClientIp(req),
  });

  if (!result.ok) {
    res.status(503).json({
      ok: false,
      detail: result.notice,
      event: retryEvent,
    });
    return;
  }

  res.status(200).json({
    ok: true,
    notice: `Retry dispatched via ${result.channel} to ${targetEmail} (${result.latency_ms} ms).`,
    event: retryEvent,
  });
});

const emailWebhookPayloadSchema = z.object({
  event_type: z.enum(['sent', 'delivered', 'deferred', 'bounced', 'failed']),
  provider_message_id: z.string().trim().min(1).max(128),
  http_status: z.number().int().min(100).max(599).optional(),
  error_detail: z.string().max(240).optional(),
});

apiRouter.post('/webhooks/email', authRateLimiter, (req: Request, res: Response) => {
  const secret = (process.env.EMAIL_WEBHOOK_SIGNING_SECRET || '').trim();
  if (!secret) {
    res.status(503).json({ detail: 'Email webhook signing secret is not configured.' });
    return;
  }

  const signature =
    typeof req.headers['x-auvrenta-signature'] === 'string'
      ? req.headers['x-auvrenta-signature']
      : '';
  const rawBody = JSON.stringify(req.body || {});
  if (!verifyEmailWebhookSignature(rawBody, signature, secret)) {
    res.status(401).json({ detail: 'Invalid webhook signature.' });
    return;
  }

  const parsed = emailWebhookPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ detail: 'Invalid email webhook payload.' });
    return;
  }

  const updated = applyWebhookEventUpdate({
    providerMessageId: parsed.data.provider_message_id,
    status: parsed.data.event_type,
    httpStatus: parsed.data.http_status ?? null,
    errorDetail: parsed.data.error_detail || '',
  });

  res.json({
    received: true,
    matched: Boolean(updated),
    event_id: updated?.event_id || null,
    status: updated?.status || parsed.data.event_type,
  });
});

/* -------------------------------------------------------------------------- */
/* Error Tracking (Redacted Client & Server Diagnostics)                      */
/* -------------------------------------------------------------------------- */

const errorReportSchema = z.object({
  source: z.enum(['client', 'api']).default('client'),
  severity: z.enum(['warning', 'error', 'fatal']).default('error'),
  message: z.string().trim().min(1).max(320),
  context: z.string().max(480).optional().default(''),
  route: z.string().max(180).optional().default('/'),
});

const errorStatusUpdateSchema = z.object({
  status: z.enum(['open', 'resolved']),
});

apiRouter.post('/errors/report', errorReportRateLimiter, (req: Request, res: Response) => {
  const parsed = errorReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ detail: 'Invalid error report payload.' });
    return;
  }

  let userId: number | null = null;
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const tokenPayload = verifyToken(authHeader.slice(7).trim());
    if (tokenPayload && tokenPayload.type === 'access' && Number.isSafeInteger(tokenPayload.sub)) {
      userId = tokenPayload.sub;
    }
  }

  const result = recordErrorLog({
    userId,
    source: parsed.data.source,
    severity: parsed.data.severity,
    message: parsed.data.message,
    context: parsed.data.context,
    route: parsed.data.route,
  });

  res.status(201).json({ tracked: true, id: result.id, deduplicated: result.deduplicated });
});

apiRouter.get('/errors', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const workspace = getCurrentWorkspaceForUser(userId);
  const canViewServer = isAuthorizedGeoRole(workspace?.role_label || '');
  const statusFilter =
    req.query.status === 'open' || req.query.status === 'resolved' ? req.query.status : 'all';

  const baseWhere = canViewServer ? `(user_id = ? OR source = 'server')` : `user_id = ?`;
  const whereClause = statusFilter === 'all' ? baseWhere : `${baseWhere} AND status = ?`;
  const params = statusFilter === 'all' ? [userId] : [userId, statusFilter];

  const errors = db
    .prepare(
      `SELECT id, user_id, source, severity, fingerprint, message, context, route, occurrence_count, status, created_at, last_seen_at
       FROM error_logs
       WHERE ${whereClause}
       ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, datetime(last_seen_at) DESC
       LIMIT 100`
    )
    .all(...params);

  const summary = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END), 0) AS open_count,
         COALESCE(SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END), 0) AS resolved_count,
         COALESCE(SUM(occurrence_count), 0) AS total_occurrences
       FROM error_logs
       WHERE ${baseWhere}`
    )
    .get(userId) as { open_count: number; resolved_count: number; total_occurrences: number };

  res.json({
    errors,
    summary,
    includes_server_errors: canViewServer,
  });
});

apiRouter.patch('/errors/:id/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const errorId = parsePositiveIntId(req.params.id);
  if (!errorId) {
    res.status(400).json({ detail: 'Invalid error log ID.' });
    return;
  }
  const parsed = errorStatusUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ detail: 'Invalid status value.' });
    return;
  }

  const userId = req.user!.id;
  const workspace = getCurrentWorkspaceForUser(userId);
  const canViewServer = isAuthorizedGeoRole(workspace?.role_label || '');

  const row = db
    .prepare('SELECT id, user_id, source FROM error_logs WHERE id = ?')
    .get(errorId) as { id: number; user_id: number | null; source: string } | undefined;

  if (!row) {
    res.status(404).json({ detail: 'Error log entry not found.' });
    return;
  }

  const isOwner = row.user_id === userId;
  const isAllowedServer = row.source === 'server' && canViewServer;
  if (!isOwner && !isAllowedServer) {
    res.status(403).json({ detail: 'You do not have permission to update this error entry.' });
    return;
  }

  db.prepare('UPDATE error_logs SET status = ? WHERE id = ?').run(parsed.data.status, errorId);
  const updated = db
    .prepare(
      `SELECT id, user_id, source, severity, fingerprint, message, context, route, occurrence_count, status, created_at, last_seen_at
       FROM error_logs WHERE id = ?`
    )
    .get(errorId);

  res.json({ error: updated });
});

/* -------------------------------------------------------------------------- */
/* Interactive Workspace Onboarding                                           */
/* -------------------------------------------------------------------------- */

const completeOnboardingSchema = z.object({
  display_name: z.string().trim().min(2).max(80).optional(),
  workspace_name: z.string().trim().min(2).max(80).optional(),
  workspace_type: z.enum(['personal', 'business', 'freelance', 'other']).optional(),
  currency_preference: z.enum(['USD', 'EUR', 'GBP', 'INR', 'AED', 'SGD', 'JPY']).optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
  date_format: z.enum(['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY']).optional(),
  default_period: z.enum(['7D', '30D', '90D', 'YTD', '1Y']).optional(),
  theme_preference: z.enum(['light', 'dark', 'system']).optional(),
  notifications_enabled: z.boolean().optional(),
  initial_account: z
    .object({
      name: z.string().trim().min(2).max(80),
      account_type: z.enum(['savings', 'current', 'investment', 'fixed_deposit', 'credit']),
      balance_cents: z.number().int().min(0).max(9_999_999_999_00).optional().default(0),
      institution: z.string().trim().max(80).optional(),
    })
    .optional()
    .nullable(),
});

function readUserOnboarding(userId: number, workspaceId?: number | null) {
  const row = db
    .prepare('SELECT onboarding_completed, onboarding_state_json FROM users WHERE id = ?')
    .get(userId) as { onboarding_completed: number; onboarding_state_json?: string } | undefined;
  const store = parseOnboardingStore(row?.onboarding_state_json);
  const wsKey = getWorkspaceKey(workspaceId);
  const state = sanitizeWorkspaceState(store.workspaces[wsKey], row?.onboarding_completed === 1);
  return { store, wsKey, state };
}

apiRouter.get('/users/onboarding/state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const workspace = getCurrentWorkspaceForUser(userId);
  const { state } = readUserOnboarding(userId, workspace?.id ?? null);
  res.json({
    workspace_id: workspace?.id ?? null,
    onboarding_completed: req.user!.onboarding_completed === 1,
    state,
  });
});

apiRouter.patch('/users/onboarding/state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = onboardingPatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ detail: 'Invalid onboarding state update.' });
    return;
  }

  const userId = req.user!.id;
  const workspace = getCurrentWorkspaceForUser(userId);
  const { store, wsKey, state } = readUserOnboarding(userId, workspace?.id ?? null);
  const nextState = mergeWorkspaceOnboardingState(state, parsed.data);
  store.workspaces[wsKey] = nextState;

  const markOnboardingDone =
    parsed.data.wizard_completed === true || parsed.data.welcome_seen === true;

  db.prepare(
    `UPDATE users
     SET onboarding_state_json = ?, onboarding_completed = CASE WHEN ? = 1 THEN 1 ELSE onboarding_completed END
     WHERE id = ?`
  ).run(JSON.stringify(store), markOnboardingDone ? 1 : 0, userId);

  res.json({
    workspace_id: workspace?.id ?? null,
    state: nextState,
  });
});

apiRouter.post('/users/onboarding/reset', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const workspace = getCurrentWorkspaceForUser(userId);
  const scope = (req.body as { scope?: string } | undefined)?.scope === 'full' ? 'full' : 'tour';
  const { store, wsKey, state } = readUserOnboarding(userId, workspace?.id ?? null);

  const nextState =
    scope === 'full'
      ? mergeWorkspaceOnboardingState(
          sanitizeWorkspaceState(undefined, false),
          { event: { type: 'onboarding_reset', ref: 'full' } }
        )
      : mergeWorkspaceOnboardingState(state, {
          tour_status: 'not_started',
          tour_step: 0,
          checklist_dismissed: false,
          checklist_collapsed: false,
          event: { type: 'onboarding_reset', ref: 'tour' },
        });

  store.workspaces[wsKey] = nextState;
  db.prepare('UPDATE users SET onboarding_state_json = ? WHERE id = ?').run(JSON.stringify(store), userId);

  res.json({
    workspace_id: workspace?.id ?? null,
    state: nextState,
  });
});

apiRouter.post('/users/onboarding/complete', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = completeOnboardingSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ detail: 'Please review your onboarding selections and try again.' });
    return;
  }

  const userId = req.user!.id;
  const data = parsed.data;
  const currentUser = db
    .prepare(
      'SELECT full_name, currency_preference, timezone, date_format, default_period, theme_preference, notifications_enabled, onboarding_state_json FROM users WHERE id = ?'
    )
    .get(userId) as {
    full_name: string;
    currency_preference: string;
    timezone: string;
    date_format: string;
    default_period: string;
    theme_preference: string;
    notifications_enabled: number;
    onboarding_state_json?: string;
  };

  const nextFullName = data.display_name ?? currentUser.full_name;
  const nextCurrency = data.currency_preference ?? currentUser.currency_preference;
  const nextTimezone = data.timezone ?? currentUser.timezone;
  const nextDateFormat = data.date_format ?? currentUser.date_format;
  const nextPeriod = data.default_period ?? currentUser.default_period;
  const nextTheme = data.theme_preference ?? currentUser.theme_preference;
  const nextNotif =
    data.notifications_enabled !== undefined
      ? data.notifications_enabled
        ? 1
        : 0
      : currentUser.notifications_enabled;

  const currentWorkspace = getCurrentWorkspaceForUser(userId);
  const store = parseOnboardingStore(currentUser.onboarding_state_json);
  const wsKey = getWorkspaceKey(currentWorkspace?.id ?? null);
  const currentState = sanitizeWorkspaceState(store.workspaces[wsKey], false);
  const nextState = mergeWorkspaceOnboardingState(currentState, {
    welcome_seen: true,
    wizard_completed: true,
    wizard_step: 5,
    workspace_type: data.workspace_type ?? currentState.workspace_type,
    event: { type: 'wizard_completed', ref: data.workspace_type ?? currentState.workspace_type },
  });
  store.workspaces[wsKey] = nextState;

  let createdAccount: unknown = null;
  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE users
       SET full_name = ?, currency_preference = ?, timezone = ?, date_format = ?, default_period = ?,
           theme_preference = ?, notifications_enabled = ?, onboarding_completed = 1, onboarding_state_json = ?
       WHERE id = ?`
    ).run(
      nextFullName,
      nextCurrency,
      nextTimezone,
      nextDateFormat,
      nextPeriod,
      nextTheme,
      nextNotif,
      JSON.stringify(store),
      userId
    );

    if (data.workspace_name && currentWorkspace?.id) {
      db.prepare('UPDATE workspaces SET name = ?, currency = ? WHERE id = ? AND user_id = ?').run(
        data.workspace_name,
        nextCurrency,
        currentWorkspace.id,
        userId
      );
    }

    if (data.initial_account) {
      const existingCountRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM accounts WHERE user_id = ?')
        .get(userId) as { cnt: number };
      const last4 = String(1000 + ((userId * 37 + existingCountRow.cnt * 131 + Date.now()) % 9000)).slice(-4);
      const acctNumber = `•••• ${last4}`;
      const institution = data.initial_account.institution?.trim() || 'Auvrenta Treasury Vault';
      const ins = db
        .prepare(
          `INSERT INTO accounts (user_id, name, account_number, account_type, currency, balance_cents, status, institution)
           VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
        )
        .run(
          userId,
          data.initial_account.name,
          acctNumber,
          data.initial_account.account_type,
          nextCurrency,
          data.initial_account.balance_cents ?? 0,
          institution
        );
      createdAccount = db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(ins.lastInsertRowid));
    }

    db.exec('COMMIT');
  } catch {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback if not active
    }
    res.status(500).json({ detail: 'Unable to save onboarding settings right now.' });
    return;
  }

  const updatedUser = db
    .prepare(`SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE id = ?`)
    .get(userId);
  const workspace = getCurrentWorkspaceForUser(userId);

  if (createdAccount) {
    wsManager.broadcastToUser(userId, 'account.balance_updated', createdAccount);
  }

  res.json({
    user: updatedUser,
    workspace,
    created_account: createdAccount,
    onboarding_state: nextState,
  });
});

/* -------------------------------------------------------------------------- */
/* Feature Flags & RBAC-Protected Operations Metrics                          */
/* -------------------------------------------------------------------------- */

const featureFlagToggleSchema = z.object({
  enabled: z.boolean(),
});

apiRouter.get('/feature-flags', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ flags: evaluateAllFeatureFlags() });
});

apiRouter.get(
  '/ops/feature-flags',
  requireAuth,
  requirePermission('ops:feature_flags'),
  (_req: AuthenticatedRequest, res: Response) => {
    res.json({ flags: listFeatureFlags() });
  }
);

apiRouter.put(
  '/ops/feature-flags/:key',
  authRateLimiter,
  requireAuth,
  requirePermission('ops:feature_flags'),
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = featureFlagToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: 'A boolean "enabled" field is required.' });
      return;
    }
    const key = String(req.params.key || '').trim().toLowerCase();
    const updated = setFeatureFlag(key, parsed.data.enabled, req.user!.id);
    if (!updated) {
      res.status(404).json({ detail: 'Unknown feature flag key.' });
      return;
    }
    logSecurityEvent({
      userId: req.user!.id,
      email: req.user!.email,
      eventType: 'feature_flag_updated',
      detail: `Feature flag "${updated.key}" set to ${updated.enabled ? 'enabled' : 'disabled'}.`,
      ipAddress: getClientIp(req),
    });
    res.json({ flag: updated, flags: listFeatureFlags() });
  }
);

apiRouter.get(
  '/ops/metrics',
  requireAuth,
  requirePermission('ops:metrics'),
  (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      latency: apiLatencyTracker.getSummary(),
      cache: appCache.getStats(),
      circuit_breakers: listCircuitBreakerSnapshots(),
      job_queue: backgroundJobQueue.getStats(),
      feature_flags: evaluateAllFeatureFlags(),
      backups_count: listDatabaseBackups().length,
      timestamp: new Date().toISOString(),
    });
  }
);

// ---------- CUSTOMIZABLE PORTFOLIO DRAWDOWN & LIQUIDITY RISK ALERT THRESHOLDS ----------
const riskAlertRulesUpdateSchema = z.object({
  in_app_enabled: z.boolean().optional(),
  email_enabled: z.boolean().optional(),
  recipient_email: z.string().trim().max(160).optional(),
  cooldown_minutes: z.number().int().min(5).max(1440).optional(),
  max_drawdown_pct: z.number().min(0).max(95).optional(),
  var_95_limit_pct: z.number().min(0).max(95).optional(),
  portfolio_floor_cents: z.number().int().min(0).max(50_000_000_000).optional(),
  cash_reserve_floor_cents: z.number().int().min(0).max(50_000_000_000).optional(),
  min_runway_months: z.number().min(0).max(120).optional(),
  monthly_net_burn_limit_cents: z.number().int().min(0).max(50_000_000_000).optional(),
});

const riskAlertEvaluateSchema = z.object({
  force_test: z.boolean().optional(),
  bypass_cooldown: z.boolean().optional(),
});

function getOrCreateRiskAlertRules(userId: number, fallbackEmail: string): RiskAlertSettings {
  let row = db
    .prepare('SELECT * FROM risk_alert_rules WHERE user_id = ?')
    .get(userId) as unknown as RiskAlertSettings | undefined;
  if (!row) {
    const forecastRow = db
      .prepare('SELECT safety_threshold_cents, alert_recipient_email FROM forecast_alert_settings WHERE user_id = ?')
      .get(userId) as { safety_threshold_cents: number; alert_recipient_email: string } | undefined;
    const defaultReserveFloor = forecastRow?.safety_threshold_cents ?? 0;
    const defaultEmail = (forecastRow?.alert_recipient_email || fallbackEmail || '').trim();
    db.prepare(
      `INSERT INTO risk_alert_rules
       (user_id, in_app_enabled, email_enabled, recipient_email, cooldown_minutes, max_drawdown_pct, var_95_limit_pct, portfolio_floor_cents, cash_reserve_floor_cents, min_runway_months, monthly_net_burn_limit_cents)
       VALUES (?, 1, 1, ?, 60, 10, 4, 0, ?, 6, 0)`
    ).run(userId, defaultEmail, defaultReserveFloor);
    row = db.prepare('SELECT * FROM risk_alert_rules WHERE user_id = ?').get(userId) as unknown as RiskAlertSettings;
  }
  return row;
}

function computePeakToTroughDrawdownPct(series: Array<{ portfolio: number }>): number {
  let peak = 0;
  let maxDd = 0;
  for (const pt of series) {
    const val = Number(pt.portfolio) || 0;
    if (val > peak) peak = val;
    if (peak > 0 && val < peak) {
      const dd = ((peak - val) / peak) * 100;
      if (dd > maxDd) maxDd = dd;
    }
  }
  return Math.round(maxDd * 100) / 100;
}

function computeLiveRiskMetrics(userId: number, currency: string): LiveRiskMetrics {
  const holdings = db
    .prepare('SELECT * FROM investments WHERE user_id = ? ORDER BY id ASC')
    .all(userId) as Array<{
    id: number;
    user_id: number;
    symbol: string;
    name: string;
    category: 'equities' | 'mutual_funds' | 'etfs' | 'bonds' | 'fixed_income' | 'other';
    quantity: number;
    avg_cost_cents: number;
    current_price_cents: number;
    day_change_pct: number;
    is_demo: number;
    created_at: string;
  }>;

  const invComputed = buildInvestmentsSummary({ holdings });
  const riskAnalytics = buildPortfolioRiskAnalytics({
    holdings: invComputed.holdings as unknown as Parameters<typeof buildPortfolioRiskAnalytics>[0]['holdings'],
    historicalSeries: invComputed.historical_performance,
    confidence: 95,
    horizonDays: 1,
  });

  const analyticsSnap = computeAnalyticsSnapshot(userId, 180, 'all');
  const liquidReserveCents = analyticsSnap.kpis.total_assets_cents;
  const recentMonths = (analyticsSnap.monthly_series || []).slice(-6);
  const hasCashHistory = recentMonths.some((m) => (m.cash_in || 0) > 0 || (m.cash_out || 0) > 0);
  const count = Math.max(1, recentMonths.length);
  const avgInflowMajor = recentMonths.reduce((s, m) => s + (m.cash_in || 0), 0) / count;
  const avgOutflowMajor = recentMonths.reduce((s, m) => s + (m.cash_out || 0), 0) / count;
  const netBurnMajor = Math.max(0, avgOutflowMajor - avgInflowMajor);

  const avgMonthlyInflowCents = Math.round(avgInflowMajor * 100);
  const avgMonthlyOutflowCents = Math.round(avgOutflowMajor * 100);
  const avgMonthlyNetBurnCents = Math.round(netBurnMajor * 100);

  let runwayMonths: number | null = null;
  if (avgMonthlyNetBurnCents > 0) {
    runwayMonths = Math.max(0, Math.round((liquidReserveCents / avgMonthlyNetBurnCents) * 10) / 10);
  }

  return {
    portfolio_value_cents: invComputed.summary.total_value_cents,
    portfolio_drawdown_pct: computePeakToTroughDrawdownPct(invComputed.historical_performance),
    var_95_1d_pct: Math.round((riskAnalytics.summary.var95Pct || 0) * 100) / 100,
    cash_reserve_cents: liquidReserveCents,
    avg_monthly_inflow_cents: avgMonthlyInflowCents,
    avg_monthly_outflow_cents: avgMonthlyOutflowCents,
    avg_monthly_net_burn_cents: avgMonthlyNetBurnCents,
    runway_months: runwayMonths,
    has_holdings: holdings.length > 0,
    has_cash_history: hasCashHistory,
    currency: (currency || 'USD').toUpperCase(),
  };
}

apiRouter.get('/alerts/thresholds', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const settings = getOrCreateRiskAlertRules(req.user!.id, req.user!.email);
  const metrics = computeLiveRiskMetrics(req.user!.id, 'USD');
  const triggered = evaluateRiskThresholds(settings, metrics);
  const recentEvents = db
    .prepare('SELECT * FROM risk_alert_events WHERE user_id = ? ORDER BY id DESC LIMIT 15')
    .all(req.user!.id) as unknown as RiskAlertEventLog[];

  res.json({
    settings,
    metrics,
    triggered_alerts: triggered,
    recent_events: recentEvents,
  });
});

apiRouter.put('/alerts/thresholds', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = riskAlertRulesUpdateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.issues[0]?.message || 'Invalid alert threshold settings.' });
    return;
  }

  const current = getOrCreateRiskAlertRules(req.user!.id, req.user!.email);
  const nextRecipient =
    parsed.data.recipient_email !== undefined ? parsed.data.recipient_email : current.recipient_email;
  if (
    parsed.data.email_enabled !== false &&
    nextRecipient &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextRecipient)
  ) {
    res.status(422).json({ detail: 'Enter a valid recipient email address for alert notifications.' });
    return;
  }

  const nextInApp =
    parsed.data.in_app_enabled !== undefined ? (parsed.data.in_app_enabled ? 1 : 0) : current.in_app_enabled;
  const nextEmail =
    parsed.data.email_enabled !== undefined ? (parsed.data.email_enabled ? 1 : 0) : current.email_enabled;
  const nextCooldown = parsed.data.cooldown_minutes ?? current.cooldown_minutes;
  const nextDrawdown = parsed.data.max_drawdown_pct ?? current.max_drawdown_pct;
  const nextVarLimit = parsed.data.var_95_limit_pct ?? current.var_95_limit_pct;
  const nextPortfolioFloor = parsed.data.portfolio_floor_cents ?? current.portfolio_floor_cents;
  const nextReserveFloor = parsed.data.cash_reserve_floor_cents ?? current.cash_reserve_floor_cents;
  const nextRunway = parsed.data.min_runway_months ?? current.min_runway_months;
  const nextBurnLimit = parsed.data.monthly_net_burn_limit_cents ?? current.monthly_net_burn_limit_cents;

  db.prepare(
    `UPDATE risk_alert_rules
     SET in_app_enabled = ?, email_enabled = ?, recipient_email = ?, cooldown_minutes = ?,
         max_drawdown_pct = ?, var_95_limit_pct = ?, portfolio_floor_cents = ?,
         cash_reserve_floor_cents = ?, min_runway_months = ?, monthly_net_burn_limit_cents = ?,
         updated_at = datetime('now')
     WHERE user_id = ?`
  ).run(
    nextInApp,
    nextEmail,
    nextRecipient,
    nextCooldown,
    nextDrawdown,
    nextVarLimit,
    nextPortfolioFloor,
    nextReserveFloor,
    nextRunway,
    nextBurnLimit,
    req.user!.id
  );

  // Keep forecast chart reserve floor synchronized
  if (parsed.data.cash_reserve_floor_cents !== undefined) {
    const forecastRow = db
      .prepare('SELECT user_id FROM forecast_alert_settings WHERE user_id = ?')
      .get(req.user!.id);
    if (forecastRow) {
      db.prepare(
        'UPDATE forecast_alert_settings SET safety_threshold_cents = ?, alert_recipient_email = ? WHERE user_id = ?'
      ).run(nextReserveFloor, nextRecipient || req.user!.email, req.user!.id);
    } else {
      db.prepare(
        `INSERT INTO forecast_alert_settings (user_id, safety_threshold_cents, alert_recipient_email, auto_alert_armed, last_alert_fingerprint, last_alert_sent_at)
         VALUES (?, ?, ?, 0, '', '')`
      ).run(req.user!.id, nextReserveFloor, nextRecipient || req.user!.email);
    }
  }

  const settings = getOrCreateRiskAlertRules(req.user!.id, req.user!.email);
  const metrics = computeLiveRiskMetrics(req.user!.id, 'USD');
  const triggered = evaluateRiskThresholds(settings, metrics);

  res.json({ settings, metrics, triggered_alerts: triggered });
});

apiRouter.post('/alerts/thresholds/evaluate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = riskAlertEvaluateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: 'Invalid alert evaluation request.' });
    return;
  }

  const forceTest = Boolean(parsed.data.force_test);
  const bypassCooldown = Boolean(parsed.data.bypass_cooldown) || forceTest;
  const userId = req.user!.id;
  const settings = getOrCreateRiskAlertRules(userId, req.user!.email);
  const metrics = computeLiveRiskMetrics(userId, 'USD');
  const triggered = evaluateRiskThresholds(settings, metrics);
  const nowIso = new Date().toISOString();

  db.prepare('UPDATE risk_alert_rules SET last_evaluated_at = ? WHERE user_id = ?').run(nowIso, userId);

  if (!forceTest && triggered.length === 0) {
    res.json({
      dispatched: false,
      reason: 'no_breaches',
      email_channel: 'skipped',
      email_notice: 'All configured portfolio drawdown and liquidity thresholds are currently healthy.',
      triggered_alerts: [],
      metrics,
    });
    return;
  }

  const fingerprint = forceTest ? `test:${nowIso}` : buildRiskAlertFingerprint(triggered);
  const lastMs = settings.last_triggered_at ? Date.parse(settings.last_triggered_at) : 0;
  const cooldownMs = Math.max(5, settings.cooldown_minutes) * 60_000;
  if (!bypassCooldown && settings.last_triggered_fingerprint === fingerprint && Date.now() - lastMs < cooldownMs) {
    res.json({
      dispatched: false,
      reason: 'cooldown_active',
      email_channel: 'skipped',
      email_notice: `Identical alert already dispatched within the ${settings.cooldown_minutes}m cooldown window.`,
      triggered_alerts: triggered,
      metrics,
    });
    return;
  }

  const channelsUsed: string[] = [];
  if (settings.in_app_enabled === 1) {
    channelsUsed.push('in_app');
    if (forceTest && triggered.length === 0) {
      createUserNotification(
        userId,
        'Risk Alert Test Active',
        'In-app alerts for portfolio drawdowns and liquidity risks are active and connected to your notification bell.',
        'investments',
        { severity: 'info', action_url: '/investments' }
      );
    } else {
      for (const alert of triggered) {
        createUserNotification(
          userId,
          alert.title,
          alert.message,
          alert.domain === 'portfolio' ? 'investments' : 'accounts',
          { severity: alert.severity, action_url: alert.actionUrl }
        );
      }
    }
  }

  let emailChannel = 'skipped';
  let emailNotice = 'Email delivery disabled in alert settings.';
  const targetEmail = (settings.recipient_email || req.user!.email || '').trim();
  if (settings.email_enabled === 1 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
    const emailPayload = buildRiskAlertEmailContent({
      recipientName: req.user!.full_name || 'Workspace Owner',
      alerts: triggered,
      metrics,
      isTest: forceTest && triggered.length === 0,
    });
    const sendRes = await sendRiskAlertEmail({
      recipientEmail: targetEmail,
      subject: emailPayload.subject,
      text: emailPayload.text,
      workspaceName: req.user!.company_name || 'AUVRENTA',
    });
    emailChannel = sendRes.channel;
    emailNotice = sendRes.notice;
    if (sendRes.ok) channelsUsed.push('email');
  }

  const channelsStr = channelsUsed.length > 0 ? channelsUsed.join(',') : 'none';
  if (forceTest && triggered.length === 0) {
    db.prepare(
      `INSERT INTO risk_alert_events (user_id, rule_key, domain, severity, title, message, channels, email_status)
       VALUES (?, 'test_alert', 'test', 'info', ?, ?, ?, ?)`
    ).run(
      userId,
      'Test Risk Alert Dispatched',
      `Verified alert delivery channels (${channelsStr}) to ${targetEmail || 'workspace bell'}.`,
      channelsStr,
      emailChannel
    );
  } else {
    for (const alert of triggered) {
      db.prepare(
        `INSERT INTO risk_alert_events (user_id, rule_key, domain, severity, title, message, channels, email_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(userId, alert.ruleKey, alert.domain, alert.severity, alert.title, alert.message, channelsStr, emailChannel);
    }
  }

  db.prepare(
    'UPDATE risk_alert_rules SET last_triggered_at = ?, last_triggered_fingerprint = ? WHERE user_id = ?'
  ).run(nowIso, fingerprint, userId);

  const recentEvents = db
    .prepare('SELECT * FROM risk_alert_events WHERE user_id = ? ORDER BY id DESC LIMIT 15')
    .all(userId) as unknown as RiskAlertEventLog[];

  res.json({
    dispatched: true,
    channels: channelsUsed,
    email_channel: emailChannel,
    email_notice: emailNotice,
    triggered_alerts: triggered,
    recent_events: recentEvents,
    metrics,
  });
});

apiRouter.get('/alerts/thresholds/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const recentEvents = db
    .prepare('SELECT * FROM risk_alert_events WHERE user_id = ? ORDER BY id DESC LIMIT 25')
    .all(req.user!.id) as unknown as RiskAlertEventLog[];
  const settings = getOrCreateRiskAlertRules(req.user!.id, req.user!.email);
  const targetEmail = (settings.recipient_email || req.user!.email || '').trim().toLowerCase();
  const outboxPreview = targetEmail
    ? listDevOutboxMessages(targetEmail).filter((m) => m.purpose === 'risk_alert').slice(0, 8)
    : [];
  res.json({
    events: recentEvents,
    email_previews: outboxPreview,
  });
});

interface CachedExecutiveBriefRow {
  fingerprint: string;
  model: string;
  headline: string;
  executive_summary: string;
  posture: ExecutivePosture;
  variance_highlight: string;
  drawdown_highlight: string;
  priority_actions_json: string;
  generated_at: string;
}

function buildExecutiveSnapshot(
  userId: number,
  userEmail: string,
  rangeDays: number,
  scope: string
): { snapshot: ExecutiveRiskSnapshot; posture: ExecutivePosture; fingerprint: string } {
  const safeDays = [7, 30, 90, 365].includes(rangeDays) ? rangeDays : 30;
  const safeScope = scope || 'all';
  const overview = computeAnalyticsSnapshot(userId, safeDays, safeScope);
  const { accounts, transactions } = loadUserAnalyticsInputs(userId);
  const anomalyReport = analyzeMonthlyCashflowAnomalies({
    accounts,
    transactions,
    months: safeDays >= 365 ? 12 : safeDays >= 90 ? 6 : 6,
    scope: safeScope,
  });

  const riskMetrics = computeLiveRiskMetrics(userId, 'USD');
  const alertRules = getOrCreateRiskAlertRules(userId, userEmail);
  const breachedAlerts = evaluateRiskThresholds(alertRules, riskMetrics);

  const var95AmountCents = Math.round(
    (riskMetrics.portfolio_value_cents * (riskMetrics.var_95_1d_pct || 0)) / 100
  );

  const snapshot: ExecutiveRiskSnapshot = {
    scope: safeScope,
    rangeDays: safeDays,
    currency: 'USD',
    revenueDeltaPct: overview.kpis.revenue_delta_pct || 0,
    expensesDeltaPct: overview.kpis.expenses_delta_pct || 0,
    netCashflowCents: overview.kpis.net_cashflow_cents || 0,
    avgMonthlyInflowCents: anomalyReport.baseline.avgInflowCents,
    avgMonthlyOutflowCents: anomalyReport.baseline.avgOutflowCents,
    avgMonthlyNetCents: anomalyReport.baseline.avgNetCents,
    topVariances: anomalyReport.anomalies.slice(0, 3).map((a) => ({
      id: a.id,
      monthKey: a.monthKey,
      label: a.label,
      title: a.title,
      kind: a.kind,
      severity: a.severity,
      variancePct: a.variancePct,
      zScore: a.zScore,
      impactCents: a.metricImpactCents,
      category: a.category,
    })),
    anomalyCount: anomalyReport.anomalies.length,
    portfolioValueCents: riskMetrics.portfolio_value_cents,
    portfolioDrawdownPct: riskMetrics.portfolio_drawdown_pct,
    var95Pct: riskMetrics.var_95_1d_pct,
    var95AmountCents,
    cashReserveCents: riskMetrics.cash_reserve_cents,
    runwayMonths: riskMetrics.runway_months,
    breachedAlertCount: breachedAlerts.length,
    breachedAlertTitles: breachedAlerts.slice(0, 3).map((b) => b.title),
    hasHoldings: riskMetrics.has_holdings,
    hasLedgerActivity: anomalyReport.hasRecords,
  };

  const posture = deriveExecutivePosture(snapshot);
  const fingerprint = [
    safeScope,
    safeDays,
    Math.round(snapshot.revenueDeltaPct * 10),
    Math.round(snapshot.expensesDeltaPct * 10),
    snapshot.anomalyCount,
    snapshot.topVariances.map((v) => `${v.id}:${v.variancePct}`).join(','),
    snapshot.portfolioValueCents,
    Math.round(snapshot.portfolioDrawdownPct * 100),
    Math.round(snapshot.var95Pct * 100),
    snapshot.cashReserveCents,
    snapshot.breachedAlertCount,
  ].join('|');

  return { snapshot, posture, fingerprint };
}

function parseCachedExecutiveBrief(
  row: CachedExecutiveBriefRow | undefined,
  currentFingerprint: string
): ExecutiveAiBrief | null {
  if (!row) return null;
  let actions: string[] = [];
  try {
    const parsed = JSON.parse(row.priority_actions_json);
    if (Array.isArray(parsed)) {
      actions = parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 3);
    }
  } catch {
    actions = [];
  }
  return {
    headline: row.headline,
    executive_summary: row.executive_summary,
    posture: row.posture,
    variance_highlight: row.variance_highlight,
    drawdown_highlight: row.drawdown_highlight,
    priority_actions: actions,
    model: row.model,
    generated_at: row.generated_at,
    fingerprint: row.fingerprint,
    is_stale: row.fingerprint !== currentFingerprint,
  };
}

apiRouter.get('/dashboard/executive-summary', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawDays = Number(req.query.days || 30);
  const rangeDays = [7, 30, 90, 365].includes(rawDays) ? rawDays : 30;
  const scope = typeof req.query.scope === 'string' && req.query.scope.trim()
    ? req.query.scope.trim().slice(0, 40)
    : 'all';

  const { snapshot, posture, fingerprint } = buildExecutiveSnapshot(
    req.user!.id,
    req.user!.email,
    rangeDays,
    scope
  );

  const cached = db
    .prepare(
      `SELECT fingerprint, model, headline, executive_summary, posture,
              variance_highlight, drawdown_highlight, priority_actions_json, generated_at
       FROM ai_executive_briefs WHERE user_id = ? AND scope = ? AND range_days = ?`
    )
    .get(req.user!.id, scope, rangeDays) as CachedExecutiveBriefRow | undefined;

  res.json({
    snapshot,
    posture,
    gemini_configured: isGeminiConfigured(),
    ai_consent_enabled: req.user!.ai_consent_enabled === 1,
    ai_brief: parseCachedExecutiveBrief(cached, fingerprint),
  });
});

const executiveSummaryPostSchema = z.object({
  days: z.number().int().optional(),
  scope: z.string().max(40).optional(),
});

apiRouter.post(
  '/dashboard/executive-summary',
  assistantRateLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = executiveSummaryPostSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(422).json({ detail: 'Invalid executive summary parameters.' });
      return;
    }

    if (req.user!.ai_consent_enabled !== 1) {
      res.status(403).json({
        code: 'AI_CONSENT_REQUIRED',
        detail: 'Enable AI Assistant sharing in Privacy Controls to generate an AI executive summary.',
      });
      return;
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        code: 'GEMINI_NOT_CONFIGURED',
        detail: 'Gemini API key is not configured on the server.',
      });
      return;
    }

    const rangeDays = parsed.data.days && [7, 30, 90, 365].includes(parsed.data.days) ? parsed.data.days : 30;
    const scope = (parsed.data.scope || 'all').trim() || 'all';
    const { snapshot, posture, fingerprint } = buildExecutiveSnapshot(
      req.user!.id,
      req.user!.email,
      rangeDays,
      scope
    );

    const promptPayload = {
      currency: 'USD',
      scope,
      range_days: rangeDays,
      computed_posture: posture,
      financial_variances: {
        revenue_delta_pct: snapshot.revenueDeltaPct,
        expenses_delta_pct: snapshot.expensesDeltaPct,
        net_cashflow_usd: (snapshot.netCashflowCents / 100).toFixed(2),
        avg_monthly_inflow_usd: (snapshot.avgMonthlyInflowCents / 100).toFixed(2),
        avg_monthly_outflow_usd: (snapshot.avgMonthlyOutflowCents / 100).toFixed(2),
        anomaly_count: snapshot.anomalyCount,
        top_variances: snapshot.topVariances.map((v) => ({
          month: v.label,
          title: v.title,
          severity: v.severity,
          variance_pct: v.variancePct,
          z_score: v.zScore,
          impact_usd: (v.impactCents / 100).toFixed(2),
        })),
      },
      drawdown_and_liquidity_risks: {
        portfolio_value_usd: (snapshot.portfolioValueCents / 100).toFixed(2),
        peak_to_trough_drawdown_pct: snapshot.portfolioDrawdownPct,
        var_95_1d_pct: snapshot.var95Pct,
        var_95_1d_usd: (snapshot.var95AmountCents / 100).toFixed(2),
        cash_reserve_usd: (snapshot.cashReserveCents / 100).toFixed(2),
        runway_months: snapshot.runwayMonths,
        breached_alert_count: snapshot.breachedAlertCount,
        breached_alert_titles: snapshot.breachedAlertTitles,
      },
    };

    try {
      const result = await runGeminiInteraction({
        systemInstruction:
          'You are the Auvrenta CFO briefing engine. Summarize key financial variances and portfolio drawdown/liquidity risks concisely in USD using ONLY numbers from the input JSON. Keep headline under 10 words, executive_summary to exactly 2 crisp sentences, highlights to 1 sentence each, and 2-3 short actionable priority_actions.',
        input: `Produce an executive risk & variance briefing for this workspace snapshot:\n\n${JSON.stringify(
          promptPayload
        )}`,
        thinkingLevel: 'minimal',
        timeoutMs: 14_000,
        jsonSchema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            executive_summary: { type: 'string' },
            posture: { type: 'string', enum: ['healthy', 'watch', 'elevated'] },
            variance_highlight: { type: 'string' },
            drawdown_highlight: { type: 'string' },
            priority_actions: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: [
            'headline',
            'executive_summary',
            'posture',
            'variance_highlight',
            'drawdown_highlight',
            'priority_actions',
          ],
        },
      });

      const parsedOut = JSON.parse(result.text) as {
        headline?: string;
        executive_summary?: string;
        posture?: string;
        variance_highlight?: string;
        drawdown_highlight?: string;
        priority_actions?: string[];
      };

      const safePosture: ExecutivePosture =
        parsedOut.posture === 'elevated' || parsedOut.posture === 'watch' || parsedOut.posture === 'healthy'
          ? parsedOut.posture
          : posture;
      const headline = (parsedOut.headline || 'Executive Variance & Risk Summary').trim().slice(0, 140);
      const summary = (parsedOut.executive_summary || '').trim().slice(0, 600);
      const varianceHighlight = (parsedOut.variance_highlight || '').trim().slice(0, 260);
      const drawdownHighlight = (parsedOut.drawdown_highlight || '').trim().slice(0, 260);
      const priorityActions = Array.isArray(parsedOut.priority_actions)
        ? parsedOut.priority_actions.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 3)
        : [];
      const nowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO ai_executive_briefs (
          user_id, scope, range_days, fingerprint, model, headline,
          executive_summary, posture, variance_highlight, drawdown_highlight, priority_actions_json, generated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, scope, range_days) DO UPDATE SET
          fingerprint = excluded.fingerprint,
          model = excluded.model,
          headline = excluded.headline,
          executive_summary = excluded.executive_summary,
          posture = excluded.posture,
          variance_highlight = excluded.variance_highlight,
          drawdown_highlight = excluded.drawdown_highlight,
          priority_actions_json = excluded.priority_actions_json,
          generated_at = excluded.generated_at`
      ).run(
        req.user!.id,
        scope,
        rangeDays,
        fingerprint,
        result.model,
        headline,
        summary,
        safePosture,
        varianceHighlight,
        drawdownHighlight,
        JSON.stringify(priorityActions),
        nowIso
      );

      res.json({
        snapshot,
        posture: safePosture,
        gemini_configured: true,
        ai_consent_enabled: true,
        ai_brief: {
          headline,
          executive_summary: summary,
          posture: safePosture,
          variance_highlight: varianceHighlight,
          drawdown_highlight: drawdownHighlight,
          priority_actions: priorityActions,
          model: result.model,
          generated_at: nowIso,
          fingerprint,
          is_stale: false,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate executive summary.';
      res.status(502).json({ detail: msg });
    }
  }
);

const VALID_VARIANCE_KINDS = new Set<VarianceDrillKind>([
  'outflow_spike',
  'inflow_drop',
  'negative_net',
  'category_spike',
  'revenue_delta',
  'expenses_delta',
  'net_cashflow',
]);

const BREAKDOWN_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseBreakdownTimestampMs(raw: string | undefined): number {
  if (!raw) return NaN;
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T') + (raw.endsWith('Z') ? '' : 'Z');
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : Date.parse(raw);
}

apiRouter.get('/dashboard/variance-breakdown', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rawKind = typeof req.query.kind === 'string' ? req.query.kind.trim() : 'outflow_spike';
  const kind: VarianceDrillKind = VALID_VARIANCE_KINDS.has(rawKind as VarianceDrillKind)
    ? (rawKind as VarianceDrillKind)
    : 'outflow_spike';

  const rawMonth = typeof req.query.month === 'string' ? req.query.month.trim() : '';
  const monthMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(rawMonth);
  const rawDays = Number(req.query.days || 30);
  const rangeDays = [7, 30, 90, 365].includes(rawDays) ? rawDays : 30;
  const scope =
    typeof req.query.scope === 'string' && req.query.scope.trim()
      ? req.query.scope.trim().slice(0, 40)
      : 'all';
  const categoryParam =
    typeof req.query.category === 'string' && req.query.category.trim()
      ? req.query.category.trim().slice(0, 80)
      : '';

  const rows = db
    .prepare(
      `SELECT t.id, t.reference_code, t.title, t.category, t.amount_cents, t.type,
              t.payment_method, t.status, t.description, t.occurred_at,
              t.account_id, a.name as account_name, a.account_type
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE t.user_id = ? AND t.status != 'failed'
       ORDER BY t.occurred_at DESC, t.id DESC`
    )
    .all(req.user!.id) as Array<{
    id: number;
    reference_code: string;
    title: string;
    category: string;
    amount_cents: number;
    type: VarianceLineItem['type'];
    payment_method: string;
    status: string;
    description: string;
    occurred_at: string;
    account_id: number;
    account_name: string;
    account_type: string;
  }>;

  const scopedRows = rows.filter(
    (r) => scope === 'all' || r.account_type === scope || String(r.account_id) === scope
  );

  const isInflow = (t: string) =>
    kind === 'revenue_delta' ? t === 'income' : t === 'income' || t === 'deposit';
  const isOutflow = (t: string) => t === 'expense' || t === 'withdrawal';

  let mode: 'month' | 'period' = 'period';
  let monthKey: string | null = null;
  let periodLabel = `${rangeDays === 365 ? '12M' : `${rangeDays}D`} window`;
  let comparisonLabel = `vs prior ${rangeDays === 365 ? '12M' : `${rangeDays}D`}`;
  let windowStartMs = 0;
  let windowEndMs = 0;
  let baseStartMs = 0;
  let baseEndMs = 0;
  let peerMonthsCount = 1;

  if (monthMatch) {
    mode = 'month';
    const year = Number(monthMatch[1]);
    const monthIdx = Number(monthMatch[2]) - 1;
    monthKey = `${year}-${monthMatch[2]}`;
    periodLabel = `${BREAKDOWN_MONTH_NAMES[monthIdx]} '${String(year).slice(2)}`;
    windowStartMs = Date.UTC(year, monthIdx, 1, 0, 0, 0, 0);
    windowEndMs = Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0);
    // Use trailing 6 months (excluding target month) as active peer baseline
    baseStartMs = Date.UTC(year, monthIdx - 5, 1, 0, 0, 0, 0);
    baseEndMs = windowStartMs;
    comparisonLabel = 'vs peer active months';
  } else {
    const nowMs = Date.now();
    windowEndMs = nowMs + 86400_000;
    windowStartMs = nowMs - rangeDays * 86400_000;
    baseEndMs = windowStartMs;
    baseStartMs = windowStartMs - rangeDays * 86400_000;
  }

  const directionFilter: 'inflow' | 'outflow' | 'all' =
    kind === 'outflow_spike' || kind === 'category_spike' || kind === 'expenses_delta'
      ? 'outflow'
      : kind === 'inflow_drop' || kind === 'revenue_delta'
        ? 'inflow'
        : 'all';

  const currentRows = scopedRows.filter((r) => {
    if (!isInflow(r.type) && !isOutflow(r.type)) return false;
    const ms = parseBreakdownTimestampMs(r.occurred_at);
    return Number.isFinite(ms) && ms >= windowStartMs && ms < windowEndMs;
  });

  const baselineRows = scopedRows.filter((r) => {
    if (!isInflow(r.type) && !isOutflow(r.type)) return false;
    const ms = parseBreakdownTimestampMs(r.occurred_at);
    if (!Number.isFinite(ms)) return false;
    if (mode === 'month') {
      return ms >= baseStartMs && ms < windowEndMs && !(ms >= windowStartMs && ms < windowEndMs);
    }
    return ms >= baseStartMs && ms < baseEndMs;
  });

  if (mode === 'month') {
    const activePeerMonths = new Set<string>();
    for (const r of baselineRows) {
      const ms = parseBreakdownTimestampMs(r.occurred_at);
      if (Number.isFinite(ms)) {
        const d = new Date(ms);
        activePeerMonths.add(`${d.getUTCFullYear()}-${d.getUTCMonth()}`);
      }
    }
    peerMonthsCount = Math.max(1, activePeerMonths.size);
  }

  const totalInflowCents = currentRows
    .filter((r) => isInflow(r.type))
    .reduce((s, r) => s + r.amount_cents, 0);
  const totalOutflowCents = currentRows
    .filter((r) => isOutflow(r.type))
    .reduce((s, r) => s + r.amount_cents, 0);
  const inflowCount = currentRows.filter((r) => isInflow(r.type)).length;
  const outflowCount = currentRows.filter((r) => isOutflow(r.type)).length;
  const netCents = totalInflowCents - totalOutflowCents;

  const baseInflowTotal = baselineRows
    .filter((r) => isInflow(r.type))
    .reduce((s, r) => s + r.amount_cents, 0);
  const baseOutflowTotal = baselineRows
    .filter((r) => isOutflow(r.type))
    .reduce((s, r) => s + r.amount_cents, 0);
  const baseAvgInflow = Math.round(baseInflowTotal / peerMonthsCount);
  const baseAvgOutflow = Math.round(baseOutflowTotal / peerMonthsCount);
  const baseAvgNet = baseAvgInflow - baseAvgOutflow;

  const categoryNorm = categoryParam.toLowerCase();
  const focusRows =
    kind === 'category_spike' && categoryNorm
      ? currentRows.filter(
          (r) => isOutflow(r.type) && (r.category || 'Operations').trim().toLowerCase() === categoryNorm
        )
      : directionFilter === 'outflow'
        ? currentRows.filter((r) => isOutflow(r.type))
        : directionFilter === 'inflow'
          ? currentRows.filter((r) => isInflow(r.type))
          : currentRows;

  const baseFocusRows =
    kind === 'category_spike' && categoryNorm
      ? baselineRows.filter(
          (r) => isOutflow(r.type) && (r.category || 'Operations').trim().toLowerCase() === categoryNorm
        )
      : directionFilter === 'outflow'
        ? baselineRows.filter((r) => isOutflow(r.type))
        : directionFilter === 'inflow'
          ? baselineRows.filter((r) => isInflow(r.type))
          : baselineRows;

  const selectedTotalCents =
    directionFilter === 'all'
      ? netCents
      : focusRows.reduce((s, r) => s + r.amount_cents, 0);

  const baselineAvgCents =
    directionFilter === 'all'
      ? baseAvgNet
      : directionFilter === 'inflow'
        ? kind === 'category_spike' && categoryNorm
          ? Math.round(baseFocusRows.reduce((s, r) => s + r.amount_cents, 0) / peerMonthsCount)
          : baseAvgInflow
        : kind === 'category_spike' && categoryNorm
          ? Math.round(baseFocusRows.reduce((s, r) => s + r.amount_cents, 0) / peerMonthsCount)
          : baseAvgOutflow;

  const deltaCents = selectedTotalCents - baselineAvgCents;
  const variancePct =
    baselineAvgCents !== 0
      ? Math.round(((selectedTotalCents - baselineAvgCents) / Math.abs(baselineAvgCents)) * 1000) / 10
      : selectedTotalCents !== 0
        ? 100
        : 0;

  // Build category drivers for active focus direction (or both directions when viewing net cashflow)
  const catBaseMap = new Map<string, number>();
  for (const r of baselineRows) {
    const dir: 'inflow' | 'outflow' = isInflow(r.type) ? 'inflow' : 'outflow';
    if (directionFilter !== 'all' && dir !== directionFilter) continue;
    const cat = (r.category || 'Operations').trim() || 'Operations';
    const key = `${dir}::${cat.toLowerCase()}`;
    catBaseMap.set(key, (catBaseMap.get(key) || 0) + r.amount_cents);
  }

  const catCurMap = new Map<string, { category: string; direction: 'inflow' | 'outflow'; totalCents: number; txCount: number }>();
  for (const r of currentRows) {
    const dir: 'inflow' | 'outflow' = isInflow(r.type) ? 'inflow' : 'outflow';
    if (directionFilter !== 'all' && dir !== directionFilter) continue;
    const cat = (r.category || 'Operations').trim() || 'Operations';
    const key = `${dir}::${cat.toLowerCase()}`;
    const existing = catCurMap.get(key);
    if (existing) {
      existing.totalCents += r.amount_cents;
      existing.txCount += 1;
    } else {
      catCurMap.set(key, { category: cat, direction: dir, totalCents: r.amount_cents, txCount: 1 });
    }
  }

  const grossDirTotal =
    directionFilter === 'outflow'
      ? totalOutflowCents
      : directionFilter === 'inflow'
        ? totalInflowCents
        : totalInflowCents + totalOutflowCents;

  const categories: VarianceCategoryDriver[] = Array.from(catCurMap.entries())
    .map(([key, c]) => {
      const baseAvg = Math.round((catBaseMap.get(key) || 0) / peerMonthsCount);
      return {
        category: c.category,
        direction: c.direction,
        totalCents: c.totalCents,
        txCount: c.txCount,
        sharePct: grossDirTotal > 0 ? Math.round((c.totalCents / grossDirTotal) * 1000) / 10 : 0,
        baselineAvgCents: baseAvg,
        deltaCents: c.totalCents - baseAvg,
      };
    })
    .sort((a, b) => b.totalCents - a.totalCents)
    .slice(0, 8);

  const items: VarianceLineItem[] = currentRows
    .map((r) => {
      const dir: 'inflow' | 'outflow' = isInflow(r.type) ? 'inflow' : 'outflow';
      const dirTotal = dir === 'inflow' ? totalInflowCents : totalOutflowCents;
      return {
        id: r.id,
        referenceCode: r.reference_code,
        title: r.title,
        category: (r.category || 'Operations').trim() || 'Operations',
        accountName: r.account_name,
        accountType: r.account_type,
        type: r.type,
        direction: dir,
        amountCents: r.amount_cents,
        signedAmountCents: dir === 'inflow' ? r.amount_cents : -r.amount_cents,
        paymentMethod: r.payment_method,
        status: r.status,
        description: r.description || '',
        occurredAt: r.occurred_at,
        sharePct: dirTotal > 0 ? Math.round((r.amount_cents / dirTotal) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.amountCents - a.amountCents || b.occurredAt.localeCompare(a.occurredAt));

  const payload: VarianceBreakdownResponse = {
    currency: 'USD',
    scope,
    mode,
    periodLabel,
    monthKey,
    kind,
    directionFilter,
    windowStart: new Date(windowStartMs).toISOString(),
    windowEnd: new Date(windowEndMs).toISOString(),
    comparisonLabel,
    summary: {
      selectedTotalCents,
      baselineAvgCents,
      deltaCents,
      variancePct,
      totalInflowCents,
      totalOutflowCents,
      netCents,
      transactionCount: currentRows.length,
      inflowCount,
      outflowCount,
    },
    categories,
    items,
  };

  res.json(payload);
});
