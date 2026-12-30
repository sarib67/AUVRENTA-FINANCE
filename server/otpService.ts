import type { Request } from 'express';
import { db } from './db.ts';
import {
  generateNumericOtp,
  generateOpaqueToken,
  hashOtpCode,
  hashSecretToken,
  maskEmailAddress,
  normalizeEmail,
  parseDeviceLabel,
  verifySecretToken,
} from './auth.ts';
import {
  purgeExpiredDevOutboxMessages,
  sendOtpEmail,
  supersedeDevOutboxOtp,
  type OtpEmailPurpose,
} from './email.ts';
import { recordEmailDeliveryEvent } from './emailTelemetry.ts';
import {
  getOtpChallengeRecord,
  invalidateOtpChallenge,
  prepareResendAtomic,
  purgeInMemoryExpiredChallenges,
  RedisUnavailableError,
  saveOtpChallenge,
  storePostVerifyPayload,
  verifyOtpChallengeAtomic,
  type StoredOtpChallenge,
} from './redisOtpStore.ts';

export const OTP_MIN_EXPIRY_SECONDS = 300; // 5 minutes
export const OTP_MAX_EXPIRY_SECONDS = 600; // 10 minutes

export function getOtpConfig() {
  const requestedExpiry = Number(process.env.OTP_EXPIRY_SECONDS || OTP_MIN_EXPIRY_SECONDS) || OTP_MIN_EXPIRY_SECONDS;
  const expirySeconds = Math.min(OTP_MAX_EXPIRY_SECONDS, Math.max(OTP_MIN_EXPIRY_SECONDS, Math.round(requestedExpiry)));
  const maxAttempts = Math.min(10, Math.max(3, Number(process.env.OTP_MAX_ATTEMPTS || 5) || 5));
  const resendCooldownSeconds = Math.min(
    300,
    Math.max(5, Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 60) || 60)
  );
  const maxResends = Math.min(20, Math.max(1, Number(process.env.OTP_MAX_RESENDS || 5) || 5));
  const rateLimit = Math.min(50, Math.max(3, Number(process.env.OTP_RATE_LIMIT || 10) || 10));
  return { expirySeconds, maxAttempts, resendCooldownSeconds, maxResends, rateLimit };
}

export function purgeExpiredOtpChallenges(nowMs = Date.now()): number {
  const nowIso = new Date(nowMs).toISOString();
  const res = db.prepare('DELETE FROM otp_challenges WHERE expires_at <= ?').run(nowIso);
  const memPurged = purgeInMemoryExpiredChallenges(nowMs);
  purgeExpiredDevOutboxMessages(nowMs);
  return Number(res.changes || 0) + memPurged;
}

export function getClientIp(req: Request): string {
  const xff =
    typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : '';
  return xff || req.ip || 'unknown';
}

export function isSameOriginCookieMutation(req: Request): boolean {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost =
      typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'].split(',')[0].trim() : '';
    const hostHeader = forwardedHost || (typeof req.headers.host === 'string' ? req.headers.host.trim() : '');
    if (!hostHeader) return true;
    return parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase();
  } catch {
    return false;
  }
}

export function logSecurityEvent(params: {
  userId?: number | null;
  email?: string;
  eventType: string;
  detail: string;
  ipAddress?: string;
}): void {
  db.prepare(
    'INSERT INTO security_events (user_id, email, event_type, detail, ip_address) VALUES (?, ?, ?, ?, ?)'
  ).run(
    params.userId ?? null,
    normalizeEmail(params.email || ''),
    params.eventType,
    params.detail.slice(0, 300),
    (params.ipAddress || '').slice(0, 64)
  );
}

export interface IssuedChallengePublic {
  success: true;
  otp_required: true;
  purpose: OtpEmailPurpose;
  challenge_id: string;
  challenge_token: string;
  email_masked: string;
  masked_email: string;
  expires_in: number;
  expires_in_seconds: number;
  resend_available_in: number;
  resend_cooldown_seconds: number;
  max_attempts: number;
  resends_remaining: number;
  delivery_channel: 'resend' | 'brevo' | 'sendgrid' | 'webhook' | 'dev_mailbox' | 'unconfigured';
  delivery_notice: string;
  message: string;
  email_sent: boolean;
  email_error?: string;
}

export type IssueChallengeOutcome =
  | { ok: true; challenge: IssuedChallengePublic }
  | {
      ok: false;
      status: number;
      code: 'redis_unavailable' | 'email_delivery_failed';
      detail: string;
    };

export async function issueOtpChallenge(params: {
  userId?: number | null;
  email: string;
  recipientName: string;
  workspaceName?: string;
  purpose: OtpEmailPurpose;
  payload?: Record<string, unknown>;
  ipAddress?: string;
  resendCount?: number;
}): Promise<IssueChallengeOutcome> {
  const email = normalizeEmail(params.email);
  const subjectRef = params.userId ? `user:${params.userId}` : `reg:${email}`;
  const cfg = getOtpConfig();
  const nowMs = Date.now();
  const challengeId = generateOpaqueToken(24);
  const otpCode = generateNumericOtp(6);
  const otpVerifier = hashOtpCode(challengeId, email, params.purpose, otpCode, subjectRef);
  const expiresAtMs = nowMs + cfg.expirySeconds * 1000;
  const expiresAtIso = new Date(expiresAtMs).toISOString();
  const resendCount = params.resendCount ?? 0;

  const storedChallenge: StoredOtpChallenge = {
    challenge_id: challengeId,
    purpose: params.purpose,
    email,
    subject_ref: subjectRef,
    user_id: params.userId ?? null,
    otp_verifier: otpVerifier,
    payload: { ...(params.payload || {}) },
    created_at_ms: nowMs,
    expires_at_ms: expiresAtMs,
    max_attempts: cfg.maxAttempts,
    resend_count: resendCount,
    max_resends: cfg.maxResends,
    ip_address: params.ipAddress || '',
    status: 'active',
  };

  try {
    await saveOtpChallenge(storedChallenge, cfg.expirySeconds, cfg.resendCooldownSeconds);
  } catch (err) {
    if (err instanceof RedisUnavailableError) {
      logSecurityEvent({
        userId: params.userId,
        email,
        eventType: `otp_redis_unavailable_${params.purpose}`,
        detail: 'OTP challenge aborted (fail-closed): Redis verification store unavailable.',
        ipAddress: params.ipAddress,
      });
      return {
        ok: false,
        status: 503,
        code: 'redis_unavailable',
        detail: 'Email verification is temporarily unavailable.',
      };
    }
    throw err;
  }

  supersedeDevOutboxOtp(email, params.purpose);

  const emailSendStartedAt = Date.now();
  const emailResult = await sendOtpEmail({
    recipientName: params.recipientName,
    recipientEmail: email,
    otpCode,
    purpose: params.purpose,
    workspaceName: params.workspaceName,
    expirySeconds: cfg.expirySeconds,
    expiresAtIso,
  });
  const emailLatencyMs = Math.max(1, Date.now() - emailSendStartedAt);

  try {
    recordEmailDeliveryEvent({
      userId: params.userId ?? null,
      recipientEmail: email,
      purpose: params.purpose,
      provider: emailResult.channel,
      providerMessageId: emailResult.provider_message_id,
      status: emailResult.ok
        ? emailResult.channel === 'dev_mailbox'
          ? 'queued'
          : 'sent'
        : 'failed',
      httpStatus: emailResult.http_status ?? null,
      latencyMs: emailLatencyMs,
      errorDetail: emailResult.ok
        ? ''
        : emailResult.channel === 'unconfigured'
        ? 'No transactional email provider configured.'
        : 'Provider rejected verification email dispatch.',
      canRetry: false, // OTP codes are never persisted; users must request a fresh code
      isDiagnostic: false,
    });
  } catch {
    // Telemetry write failure must never block OTP verification flow
  }

  if (!emailResult.ok) {
    // Do not leave an undelivered active challenge open; clean up safely
    try {
      await invalidateOtpChallenge(challengeId);
    } catch {
      // ignore cleanup error
    }
    logSecurityEvent({
      userId: params.userId,
      email,
      eventType: `otp_delivery_failed_${params.purpose}`,
      detail: `Email provider delivery failed (${emailResult.channel}); challenge revoked.`,
      ipAddress: params.ipAddress,
    });
    return {
      ok: false,
      status: 503,
      code: 'email_delivery_failed',
      detail:
        emailResult.channel === 'unconfigured'
          ? emailResult.notice
          : "We couldn't send your verification code. Please try again.",
    };
  }

  logSecurityEvent({
    userId: params.userId,
    email,
    eventType: `otp_issued_${params.purpose}`,
    detail: `Verification challenge issued via ${emailResult.channel}.`,
    ipAddress: params.ipAddress,
  });

  const masked = maskEmailAddress(email);
  return {
    ok: true,
    challenge: {
      success: true,
      otp_required: true,
      purpose: params.purpose,
      challenge_id: challengeId,
      challenge_token: challengeId,
      email_masked: masked,
      masked_email: masked,
      expires_in: cfg.expirySeconds,
      expires_in_seconds: cfg.expirySeconds,
      resend_available_in: cfg.resendCooldownSeconds,
      resend_cooldown_seconds: cfg.resendCooldownSeconds,
      max_attempts: cfg.maxAttempts,
      resends_remaining: Math.max(0, cfg.maxResends - resendCount),
      delivery_channel: emailResult.channel,
      delivery_notice: emailResult.notice,
      message: 'Verification code sent to your email address.',
      email_sent: true,
    },
  };
}

export type VerifyChallengeResult =
  | {
      ok: true;
      challenge: StoredOtpChallenge;
      payload: Record<string, unknown>;
    }
  | {
      ok: false;
      status: number;
      code:
        | 'not_found'
        | 'already_used'
        | 'invalidated'
        | 'expired'
        | 'locked'
        | 'invalid_code'
        | 'context_mismatch'
        | 'redis_unavailable';
      detail: string;
      attempts_remaining?: number;
    };

export async function verifyOtpChallenge(params: {
  challengeToken: string;
  otpCode: string;
  expectedPurpose?: OtpEmailPurpose;
  expectedEmail?: string;
  ipAddress?: string;
}): Promise<VerifyChallengeResult> {
  const challengeId = params.challengeToken.trim();
  const cleanedOtp = params.otpCode.replace(/\s+/g, '').trim();
  if (!challengeId || !/^\d{6}$/.test(cleanedOtp)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_code',
      detail: 'Incorrect verification code. Please try again.',
    };
  }

  let existing: StoredOtpChallenge | null = null;
  try {
    existing = await getOtpChallengeRecord(challengeId);
  } catch (err) {
    if (err instanceof RedisUnavailableError) {
      return {
        ok: false,
        status: 503,
        code: 'redis_unavailable',
        detail: 'Email verification is temporarily unavailable.',
      };
    }
    throw err;
  }

  if (!existing) {
    return {
      ok: false,
      status: 400,
      code: 'not_found',
      detail: 'This verification session is no longer valid. Restart the process.',
    };
  }

  const normalizedExpectedEmail = params.expectedEmail ? normalizeEmail(params.expectedEmail) : '';
  if (
    (params.expectedPurpose && existing.purpose !== params.expectedPurpose) ||
    (normalizedExpectedEmail && existing.email !== normalizedExpectedEmail)
  ) {
    logSecurityEvent({
      userId: existing.user_id,
      email: existing.email,
      eventType: 'otp_context_tamper_blocked',
      detail: `Rejected OTP verify with mismatched purpose/email against challenge (${existing.purpose}).`,
      ipAddress: params.ipAddress,
    });
    return {
      ok: false,
      status: 400,
      code: 'context_mismatch',
      detail: 'This verification session is no longer valid. Restart the process.',
    };
  }

  // For sign-in / password reset, re-confirm authoritative email from permanent database user record
  let expectedSubjectRef = existing.subject_ref;
  if (existing.user_id) {
    const dbUser = db
      .prepare('SELECT id, email, account_status FROM users WHERE id = ?')
      .get(existing.user_id) as { id: number; email: string; account_status?: string } | undefined;

    if (!dbUser || dbUser.account_status === 'deactivated') {
      return {
        ok: false,
        status: 400,
        code: 'not_found',
        detail: 'This verification session is no longer valid. Restart the process.',
      };
    }
    if (normalizeEmail(dbUser.email) !== existing.email) {
      logSecurityEvent({
        userId: existing.user_id,
        email: existing.email,
        eventType: 'otp_recipient_binding_mismatch',
        detail: 'Database email mismatch detected during OTP verification; challenge rejected.',
        ipAddress: params.ipAddress,
      });
      return {
        ok: false,
        status: 400,
        code: 'context_mismatch',
        detail: 'This verification session is no longer valid. Restart the process.',
      };
    }
    expectedSubjectRef = `user:${dbUser.id}`;
  }

  const computedVerifier = hashOtpCode(
    existing.challenge_id,
    existing.email,
    existing.purpose,
    cleanedOtp,
    expectedSubjectRef
  );

  let atomicRes;
  try {
    atomicRes = await verifyOtpChallengeAtomic({
      challengeId: existing.challenge_id,
      expectedPurpose: params.expectedPurpose || existing.purpose,
      expectedEmail: existing.email,
      expectedSubjectRef,
      computedVerifier,
    });
  } catch (err) {
    if (err instanceof RedisUnavailableError) {
      return {
        ok: false,
        status: 503,
        code: 'redis_unavailable',
        detail: 'Email verification is temporarily unavailable.',
      };
    }
    throw err;
  }

  if (!atomicRes.ok) {
    if (atomicRes.code === 'expired') {
      logSecurityEvent({
        userId: existing.user_id,
        email: existing.email,
        eventType: 'otp_expired_deleted',
        detail: 'Expired OTP challenge auto-expired and rejected.',
        ipAddress: params.ipAddress,
      });
      return {
        ok: false,
        status: 400,
        code: 'expired',
        detail: 'This code has expired. Request a new one.',
      };
    }

    if (atomicRes.code === 'locked') {
      logSecurityEvent({
        userId: existing.user_id,
        email: existing.email,
        eventType: 'otp_locked',
        detail: `OTP challenge locked after ${existing.max_attempts} failed attempts.`,
        ipAddress: params.ipAddress,
      });
      return {
        ok: false,
        status: 429,
        code: 'locked',
        detail: 'Too many incorrect attempts. Request a new code.',
        attempts_remaining: 0,
      };
    }

    if (atomicRes.code === 'invalid_code') {
      logSecurityEvent({
        userId: existing.user_id,
        email: existing.email,
        eventType: 'otp_failed_attempt',
        detail: `Incorrect OTP attempt (${atomicRes.attempts_remaining ?? 0} remaining).`,
        ipAddress: params.ipAddress,
      });
      return {
        ok: false,
        status: 400,
        code: 'invalid_code',
        detail: 'Incorrect verification code. Please try again.',
        attempts_remaining: atomicRes.attempts_remaining,
      };
    }

    if (atomicRes.code === 'already_used') {
      return {
        ok: false,
        status: 400,
        code: 'already_used',
        detail: 'This verification session is no longer valid. Restart the process.',
      };
    }

    if (atomicRes.code === 'invalidated') {
      return {
        ok: false,
        status: 400,
        code: 'invalidated',
        detail: 'This verification session is no longer valid. Restart the process.',
      };
    }

    return {
      ok: false,
      status: 400,
      code: atomicRes.code,
      detail: 'This verification session is no longer valid. Restart the process.',
    };
  }

  return {
    ok: true,
    challenge: atomicRes.challenge,
    payload: atomicRes.challenge.payload || {},
  };
}

export async function saveForgotPasswordResetToken(
  challengeId: string,
  payloadPatch: Record<string, unknown>
): Promise<void> {
  await storePostVerifyPayload(challengeId, payloadPatch, 600);
}

export async function getPostVerifyResetState(challengeId: string): Promise<StoredOtpChallenge | null> {
  return getOtpChallengeRecord(challengeId);
}

export async function invalidatePostVerifyChallenge(challengeId: string): Promise<void> {
  await invalidateOtpChallenge(challengeId);
}

export async function resendOtpChallenge(params: {
  challengeToken: string;
  attemptedRecipientOverride?: string;
  attemptedPurposeOverride?: string;
  ipAddress?: string;
}): Promise<
  | { ok: true; challenge: IssuedChallengePublic }
  | { ok: false; status: number; code: string; detail: string; retry_after_seconds?: number }
> {
  const challengeId = params.challengeToken.trim();
  const cfg = getOtpConfig();

  let current: StoredOtpChallenge | null = null;
  try {
    current = await getOtpChallengeRecord(challengeId);
  } catch (err) {
    if (err instanceof RedisUnavailableError) {
      return {
        ok: false,
        status: 503,
        code: 'redis_unavailable',
        detail: 'Email verification is temporarily unavailable.',
      };
    }
    throw err;
  }

  if (!current) {
    return {
      ok: false,
      status: 404,
      code: 'not_found',
      detail: 'This verification session is no longer valid. Restart the process.',
    };
  }

  // Strictly block any attempt to override recipient email or purpose on resend
  if (
    params.attemptedRecipientOverride &&
    normalizeEmail(params.attemptedRecipientOverride) !== current.email
  ) {
    logSecurityEvent({
      userId: current.user_id,
      email: current.email,
      eventType: 'otp_recipient_tamper_blocked',
      detail: 'Blocked attempt to alter recipient email on resend-otp request.',
      ipAddress: params.ipAddress,
    });
    return {
      ok: false,
      status: 403,
      code: 'recipient_mismatch',
      detail: 'Email recipient cannot be changed for an existing verification challenge.',
    };
  }

  if (params.attemptedPurposeOverride && params.attemptedPurposeOverride !== current.purpose) {
    logSecurityEvent({
      userId: current.user_id,
      email: current.email,
      eventType: 'otp_purpose_tamper_blocked',
      detail: 'Blocked attempt to alter authentication purpose on resend-otp request.',
      ipAddress: params.ipAddress,
    });
    return {
      ok: false,
      status: 400,
      code: 'context_mismatch',
      detail: 'This verification session is no longer valid. Restart the process.',
    };
  }

  // Resolve authoritative recipient
  let authoritativeEmail = current.email;
  let recipientName =
    typeof current.payload.full_name === 'string' ? current.payload.full_name : 'Auvrenta Member';
  let workspaceName =
    typeof current.payload.company_name === 'string' ? current.payload.company_name : 'Auvrenta';

  if (current.user_id) {
    const user = db
      .prepare('SELECT id, email, full_name, company_name, account_status FROM users WHERE id = ?')
      .get(current.user_id) as
      | { id: number; email: string; full_name: string; company_name: string; account_status?: string }
      | undefined;

    if (!user || user.account_status === 'deactivated') {
      return {
        ok: false,
        status: 400,
        code: 'invalid_challenge',
        detail: 'This verification session is no longer valid. Restart the process.',
      };
    }

    const dbEmail = normalizeEmail(user.email);
    if (dbEmail !== current.email) {
      logSecurityEvent({
        userId: user.id,
        email: dbEmail,
        eventType: 'otp_recipient_binding_mismatch',
        detail: 'Resend rejected because user account email no longer matches bound challenge.',
        ipAddress: params.ipAddress,
      });
      return {
        ok: false,
        status: 400,
        code: 'recipient_mismatch',
        detail: 'This verification session is no longer valid. Restart the process.',
      };
    }

    authoritativeEmail = dbEmail;
    recipientName = user.full_name;
    workspaceName = user.company_name;
  }

  let prep;
  try {
    prep = await prepareResendAtomic(challengeId, cfg.expirySeconds, cfg.resendCooldownSeconds);
  } catch (err) {
    if (err instanceof RedisUnavailableError) {
      return {
        ok: false,
        status: 503,
        code: 'redis_unavailable',
        detail: 'Email verification is temporarily unavailable.',
      };
    }
    throw err;
  }

  if (!prep.ok) {
    if (prep.code === 'cooldown') {
      return {
        ok: false,
        status: 429,
        code: 'resend_cooldown',
        detail: 'Please wait before requesting another code.',
        retry_after_seconds: prep.retry_after_seconds,
      };
    }
    if (prep.code === 'max_resends') {
      return {
        ok: false,
        status: 429,
        code: 'max_resends',
        detail: 'Maximum verification code resend limit reached. Restart the process.',
      };
    }
    if (prep.code === 'expired') {
      return {
        ok: false,
        status: 400,
        code: 'expired',
        detail: 'This code has expired. Request a new one.',
      };
    }
    return {
      ok: false,
      status: 400,
      code: prep.code,
      detail: 'This verification session is no longer valid. Restart the process.',
    };
  }

  const issued = await issueOtpChallenge({
    userId: prep.challenge.user_id,
    email: authoritativeEmail,
    recipientName,
    workspaceName,
    purpose: prep.challenge.purpose,
    payload: prep.challenge.payload,
    ipAddress: params.ipAddress,
    resendCount: prep.updatedResendCount,
  });

  if (!issued.ok) {
    return {
      ok: false,
      status: issued.status,
      code: issued.code,
      detail: issued.detail,
    };
  }

  return { ok: true, challenge: issued.challenge };
}

export async function changeRegistrationEmailChallenge(params: {
  challengeToken: string;
  newEmail: string;
  ipAddress?: string;
}): Promise<
  | { ok: true; challenge: IssuedChallengePublic }
  | { ok: false; status: number; code: string; detail: string }
> {
  const challengeId = params.challengeToken.trim();
  const normalizedNewEmail = normalizeEmail(params.newEmail);

  let existing: StoredOtpChallenge | null = null;
  try {
    existing = await getOtpChallengeRecord(challengeId);
  } catch (err) {
    if (err instanceof RedisUnavailableError) {
      return {
        ok: false,
        status: 503,
        code: 'redis_unavailable',
        detail: 'Email verification is temporarily unavailable.',
      };
    }
    throw err;
  }

  if (!existing || existing.purpose !== 'register_workspace' || existing.status !== 'active') {
    return {
      ok: false,
      status: 400,
      code: 'invalid_challenge',
      detail: 'This verification session is no longer valid. Restart the process.',
    };
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedNewEmail);
  if (existingUser) {
    return {
      ok: false,
      status: 409,
      code: 'email_exists',
      detail: 'An account with this email already exists. Please sign in instead.',
    };
  }

  try {
    await invalidateOtpChallenge(challengeId);
  } catch (err) {
    if (err instanceof RedisUnavailableError) {
      return {
        ok: false,
        status: 503,
        code: 'redis_unavailable',
        detail: 'Email verification is temporarily unavailable.',
      };
    }
    throw err;
  }

  const recipientName =
    typeof existing.payload.full_name === 'string' ? existing.payload.full_name : 'Auvrenta Member';
  const workspaceName =
    typeof existing.payload.company_name === 'string'
      ? existing.payload.company_name
      : 'Auvrenta Workspace';

  logSecurityEvent({
    email: normalizedNewEmail,
    eventType: 'registration_email_changed',
    detail: 'Prior registration challenge invalidated; issuing new challenge for updated email.',
    ipAddress: params.ipAddress,
  });

  const reissued = await issueOtpChallenge({
    email: normalizedNewEmail,
    recipientName,
    workspaceName,
    purpose: 'register_workspace',
    payload: existing.payload,
    ipAddress: params.ipAddress,
    resendCount: 0,
  });

  if (!reissued.ok) {
    return {
      ok: false,
      status: reissued.status,
      code: reissued.code,
      detail: reissued.detail,
    };
  }

  return { ok: true, challenge: reissued.challenge };
}

export function getAuthCookieOptions(req: Request, maxAgeMs?: number) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return {
    httpOnly: true,
    path: '/api',
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    secure: isHttps,
    ...(isHttps ? { partitioned: true } : {}),
    ...(typeof maxAgeMs === 'number' ? { maxAge: maxAgeMs } : {}),
  };
}

export const SESSION_SHORT_MS = 24 * 60 * 60 * 1000;
export const SESSION_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
export const TRUSTED_DEVICE_MS = 30 * 24 * 60 * 60 * 1000;

export function createSessionRecord(params: {
  userId: number;
  rememberMe: boolean;
  req: Request;
}): { sessionId: string; cookieValue: string; rememberMe: boolean; expiresAt: string } {
  const sessionId = `ses_${generateOpaqueToken(12)}`;
  const rawSecret = generateOpaqueToken(32);
  const hash = hashSecretToken(rawSecret);
  const ttlMs = params.rememberMe ? SESSION_REMEMBER_MS : SESSION_SHORT_MS;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  const userAgent = parseDeviceLabel(
    typeof params.req.headers['user-agent'] === 'string' ? params.req.headers['user-agent'] : undefined
  );
  const ipAddress = getClientIp(params.req);

  db.prepare(
    `INSERT INTO auth_sessions (session_id, user_id, refresh_token_hash, remember_me, user_agent, ip_address, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(sessionId, params.userId, hash, params.rememberMe ? 1 : 0, userAgent, ipAddress, expiresAt);

  return {
    sessionId,
    cookieValue: `${sessionId}.${rawSecret}`,
    rememberMe: params.rememberMe,
    expiresAt,
  };
}

export function rotateRefreshSession(cookieValue: string): {
  ok: boolean;
  userId?: number;
  sessionId?: string;
  rememberMe?: boolean;
  newCookieValue?: string;
} {
  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0) return { ok: false };
  const sessionId = cookieValue.slice(0, dotIdx);
  const rawSecret = cookieValue.slice(dotIdx + 1);
  if (!sessionId || !rawSecret) return { ok: false };

  const row = db
    .prepare('SELECT * FROM auth_sessions WHERE session_id = ?')
    .get(sessionId) as
    | {
        id: number;
        session_id: string;
        user_id: number;
        refresh_token_hash: string;
        remember_me: number;
        expires_at: string;
        revoked_at: string | null;
      }
    | undefined;

  if (!row || row.revoked_at) return { ok: false };
  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    return { ok: false };
  }

  if (!verifySecretToken(rawSecret, row.refresh_token_hash)) {
    db.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    logSecurityEvent({
      userId: row.user_id,
      eventType: 'session_replay_revoked',
      detail: `Session ${row.session_id} revoked due to refresh token mismatch.`,
    });
    return { ok: false };
  }

  const nextSecret = generateOpaqueToken(32);
  const nextHash = hashSecretToken(nextSecret);
  const nowIso = new Date().toISOString();
  db.prepare('UPDATE auth_sessions SET refresh_token_hash = ?, last_used_at = ? WHERE id = ?').run(
    nextHash,
    nowIso,
    row.id
  );

  return {
    ok: true,
    userId: row.user_id,
    sessionId: row.session_id,
    rememberMe: row.remember_me === 1,
    newCookieValue: `${row.session_id}.${nextSecret}`,
  };
}

export function revokeSessionByCookie(cookieValue: string | undefined): void {
  if (!cookieValue) return;
  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0) return;
  const sessionId = cookieValue.slice(0, dotIdx);
  db.prepare("UPDATE auth_sessions SET revoked_at = datetime('now') WHERE session_id = ? AND revoked_at IS NULL").run(
    sessionId
  );
}

export function issueTrustedDevice(userId: number, req: Request): { deviceId: string; cookieValue: string } {
  const deviceId = `dev_${generateOpaqueToken(12)}`;
  const rawSecret = generateOpaqueToken(32);
  const hash = hashSecretToken(rawSecret);
  const label = parseDeviceLabel(
    typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
  );
  const expiresAt = new Date(Date.now() + TRUSTED_DEVICE_MS).toISOString();

  db.prepare(
    `INSERT INTO trusted_devices (device_id, user_id, device_token_hash, device_label, expires_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(deviceId, userId, hash, label, expiresAt);

  return { deviceId, cookieValue: `${deviceId}.${rawSecret}` };
}

export function verifyTrustedDeviceCookie(userId: number, cookieValue: string | undefined): boolean {
  if (!cookieValue) return false;
  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0) return false;
  const deviceId = cookieValue.slice(0, dotIdx);
  const rawSecret = cookieValue.slice(dotIdx + 1);
  if (!deviceId || !rawSecret) return false;

  const row = db
    .prepare('SELECT * FROM trusted_devices WHERE device_id = ? AND user_id = ?')
    .get(deviceId, userId) as
    | { id: number; device_token_hash: string; expires_at: string; revoked_at: string | null }
    | undefined;

  if (!row || row.revoked_at) return false;
  if (Date.parse(row.expires_at) <= Date.now()) return false;
  if (!verifySecretToken(rawSecret, row.device_token_hash)) return false;

  db.prepare('UPDATE trusted_devices SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
  return true;
}
