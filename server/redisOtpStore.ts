import Redis from 'ioredis';
import { db } from './db.ts';
import type { OtpEmailPurpose } from './email.ts';

export class RedisUnavailableError extends Error {
  constructor(message = 'Email verification is temporarily unavailable.') {
    super(message);
    this.name = 'RedisUnavailableError';
  }
}

export interface StoredOtpChallenge {
  challenge_id: string;
  purpose: OtpEmailPurpose;
  email: string;
  subject_ref: string;
  user_id: number | null;
  otp_verifier: string;
  payload: Record<string, unknown>;
  created_at_ms: number;
  expires_at_ms: number;
  max_attempts: number;
  resend_count: number;
  max_resends: number;
  ip_address: string;
  status: 'active' | 'consumed' | 'locked' | 'superseded';
}

export type AtomicVerifyStoreResult =
  | { ok: true; challenge: StoredOtpChallenge }
  | {
      ok: false;
      code:
        | 'not_found'
        | 'expired'
        | 'already_used'
        | 'invalidated'
        | 'locked'
        | 'context_mismatch'
        | 'invalid_code';
      attempts_remaining?: number;
    };

export type AtomicResendCheckResult =
  | { ok: true; challenge: StoredOtpChallenge; updatedResendCount: number }
  | {
      ok: false;
      code: 'not_found' | 'expired' | 'already_used' | 'invalidated' | 'cooldown' | 'max_resends';
      retry_after_seconds?: number;
    };

const KEY_PREFIX = 'aurelis:otp';

export function otpChallengeKey(challengeId: string): string {
  return `${KEY_PREFIX}:challenge:${challengeId}`;
}

export function otpAttemptsKey(challengeId: string): string {
  return `${KEY_PREFIX}:attempts:${challengeId}`;
}

export function otpResendCooldownKey(challengeId: string): string {
  return `${KEY_PREFIX}:resend:${challengeId}`;
}

export function otpActivePointerKey(email: string, purpose: OtpEmailPurpose): string {
  return `${KEY_PREFIX}:active:${purpose}:${email.trim().toLowerCase()}`;
}

/**
 * Atomic single-use Redis Lua verification script:
 * KEYS[1] = aurelis:otp:challenge:{challenge_id}
 * KEYS[2] = aurelis:otp:attempts:{challenge_id}
 * KEYS[3] = aurelis:otp:resend:{challenge_id}
 * ARGV[1] = nowMs
 * ARGV[2] = expectedPurpose
 * ARGV[3] = expectedEmail (empty to skip override check, or exact normalized email)
 * ARGV[4] = expectedSubjectRef (empty to skip, or bound user:/reg: ref)
 * ARGV[5] = computedHmacVerifier
 */
const VERIFY_OTP_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return {'NOT_FOUND'}
end

local data = cjson.decode(raw)
local nowMs = tonumber(ARGV[1])

if data.status == 'consumed' then
  return {'ALREADY_USED'}
elseif data.status == 'locked' then
  return {'LOCKED', 0}
elseif data.status == 'superseded' then
  return {'INVALIDATED'}
end

if nowMs >= tonumber(data.expires_at_ms) then
  redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
  return {'EXPIRED'}
end

if ARGV[2] ~= '' and data.purpose ~= ARGV[2] then
  return {'CONTEXT_MISMATCH'}
end
if ARGV[3] ~= '' and data.email ~= ARGV[3] then
  return {'CONTEXT_MISMATCH'}
end
if ARGV[4] ~= '' and data.subject_ref ~= ARGV[4] then
  return {'CONTEXT_MISMATCH'}
end

local attempts = tonumber(redis.call('GET', KEYS[2]) or '0')
local maxAttempts = tonumber(data.max_attempts or 5)
if attempts >= maxAttempts then
  data.status = 'locked'
  redis.call('SET', KEYS[1], cjson.encode(data), 'KEEPTTL')
  return {'LOCKED', 0}
end

if data.otp_verifier ~= ARGV[5] then
  attempts = redis.call('INCR', KEYS[2])
  local ttl = redis.call('TTL', KEYS[1])
  if ttl > 0 then
    redis.call('EXPIRE', KEYS[2], ttl)
  end
  local remaining = math.max(0, maxAttempts - attempts)
  if attempts >= maxAttempts then
    data.status = 'locked'
    redis.call('SET', KEYS[1], cjson.encode(data), 'KEEPTTL')
    return {'LOCKED', 0}
  end
  return {'INVALID_CODE', remaining}
end

local snapshot = raw
data.status = 'consumed'
data.otp_verifier = ''
data.payload = cjson.empty_array
redis.call('SET', KEYS[1], cjson.encode(data), 'EX', 120)
redis.call('DEL', KEYS[2], KEYS[3])
return {'OK', snapshot}
`;

const ROTATE_FOR_RESEND_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return {'NOT_FOUND'}
end

local data = cjson.decode(raw)
local nowMs = tonumber(ARGV[1])
local cooldownSec = tonumber(ARGV[2])
local expirySec = tonumber(ARGV[3])
local nextVerifier = ARGV[4]
local nextChallengeId = ARGV[5]

if data.status == 'consumed' then
  return {'ALREADY_USED'}
elseif data.status == 'superseded' then
  return {'INVALIDATED'}
end

if nowMs >= tonumber(data.expires_at_ms) then
  redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
  return {'EXPIRED'}
end

local cdTtl = redis.call('TTL', KEYS[3])
if cdTtl and cdTtl > 0 then
  return {'COOLDOWN', cdTtl}
end

local resendCount = tonumber(data.resend_count or 0)
local maxResends = tonumber(data.max_resends or 5)
if resendCount >= maxResends then
  return {'MAX_RESENDS', 0}
end

local snapshot = raw
data.status = 'superseded'
data.otp_verifier = ''
redis.call('SET', KEYS[1], cjson.encode(data), 'EX', 120)
redis.call('DEL', KEYS[2], KEYS[3])
return {'OK', snapshot, resendCount + 1}
`;

interface InMemoryEntry {
  challenge: StoredOtpChallenge;
  attempts: number;
  cooldownUntilMs: number;
  expireAtMs: number;
}

/**
 * In-process synchronous atomic simulator mirroring the exact Redis keyspace & Lua script semantics.
 * Used ONLY when REDIS_URL is unconfigured in local non-production development/test mode.
 */
class EphemeralAtomicStore {
  private challenges = new Map<string, InMemoryEntry>();
  private activeBySubject = new Map<string, string>();
  private rateBuckets = new Map<string, { count: number; resetAtMs: number }>();

  purgeExpired(nowMs = Date.now()): number {
    let purged = 0;
    for (const [id, entry] of this.challenges.entries()) {
      if (entry.expireAtMs <= nowMs) {
        this.challenges.delete(id);
        purged += 1;
      }
    }
    for (const [k, b] of this.rateBuckets.entries()) {
      if (b.resetAtMs <= nowMs) this.rateBuckets.delete(k);
    }
    return purged;
  }

  saveChallenge(challenge: StoredOtpChallenge, expirySeconds: number, resendCooldownSeconds: number): void {
    const nowMs = Date.now();
    this.purgeExpired(nowMs);

    const activeKey = otpActivePointerKey(challenge.email, challenge.purpose);
    const prevId = this.activeBySubject.get(activeKey);
    if (prevId) {
      const prev = this.challenges.get(prevId);
      if (prev && prev.challenge.status === 'active') {
        prev.challenge.status = 'superseded';
        prev.challenge.otp_verifier = '';
        prev.expireAtMs = Math.min(prev.expireAtMs, nowMs + 120_000);
      }
    }

    this.challenges.set(challenge.challenge_id, {
      challenge: { ...challenge, payload: { ...challenge.payload } },
      attempts: 0,
      cooldownUntilMs: nowMs + resendCooldownSeconds * 1000,
      expireAtMs: nowMs + expirySeconds * 1000,
    });
    this.activeBySubject.set(activeKey, challenge.challenge_id);
  }

  getChallenge(challengeId: string, nowMs = Date.now()): StoredOtpChallenge | null {
    const entry = this.challenges.get(challengeId);
    if (!entry) return null;
    if (entry.expireAtMs <= nowMs) {
      this.challenges.delete(challengeId);
      return null;
    }
    return { ...entry.challenge, payload: { ...entry.challenge.payload } };
  }

  invalidateChallenge(challengeId: string): void {
    this.challenges.delete(challengeId);
  }

  verifyAtomic(params: {
    challengeId: string;
    nowMs: number;
    expectedPurpose?: string;
    expectedEmail?: string;
    expectedSubjectRef?: string;
    computedVerifier: string;
  }): AtomicVerifyStoreResult {
    const entry = this.challenges.get(params.challengeId);
    if (!entry) return { ok: false, code: 'not_found' };

    const c = entry.challenge;
    if (c.status === 'consumed') return { ok: false, code: 'already_used' };
    if (c.status === 'locked') return { ok: false, code: 'locked', attempts_remaining: 0 };
    if (c.status === 'superseded') return { ok: false, code: 'invalidated' };

    if (params.nowMs >= c.expires_at_ms || params.nowMs >= entry.expireAtMs) {
      this.challenges.delete(params.challengeId);
      return { ok: false, code: 'expired' };
    }

    if (params.expectedPurpose && c.purpose !== params.expectedPurpose) {
      return { ok: false, code: 'context_mismatch' };
    }
    if (params.expectedEmail && c.email !== params.expectedEmail) {
      return { ok: false, code: 'context_mismatch' };
    }
    if (params.expectedSubjectRef && c.subject_ref !== params.expectedSubjectRef) {
      return { ok: false, code: 'context_mismatch' };
    }

    if (entry.attempts >= c.max_attempts) {
      c.status = 'locked';
      return { ok: false, code: 'locked', attempts_remaining: 0 };
    }

    if (c.otp_verifier !== params.computedVerifier) {
      entry.attempts += 1;
      const remaining = Math.max(0, c.max_attempts - entry.attempts);
      if (entry.attempts >= c.max_attempts) {
        c.status = 'locked';
        return { ok: false, code: 'locked', attempts_remaining: 0 };
      }
      return { ok: false, code: 'invalid_code', attempts_remaining: remaining };
    }

    const snapshot: StoredOtpChallenge = { ...c, payload: { ...c.payload } };
    c.status = 'consumed';
    c.otp_verifier = '';
    c.payload = {};
    entry.expireAtMs = params.nowMs + 120_000;
    return { ok: true, challenge: snapshot };
  }

  prepareResend(challengeId: string, nowMs = Date.now()): AtomicResendCheckResult {
    const entry = this.challenges.get(challengeId);
    if (!entry) return { ok: false, code: 'not_found' };
    const c = entry.challenge;
    if (c.status === 'consumed') return { ok: false, code: 'already_used' };
    if (c.status === 'superseded') return { ok: false, code: 'invalidated' };
    if (nowMs >= c.expires_at_ms || nowMs >= entry.expireAtMs) {
      this.challenges.delete(challengeId);
      return { ok: false, code: 'expired' };
    }
    if (entry.cooldownUntilMs > nowMs) {
      return {
        ok: false,
        code: 'cooldown',
        retry_after_seconds: Math.max(1, Math.ceil((entry.cooldownUntilMs - nowMs) / 1000)),
      };
    }
    if (c.resend_count >= c.max_resends) {
      return { ok: false, code: 'max_resends' };
    }

    const snapshot: StoredOtpChallenge = { ...c, payload: { ...c.payload } };
    c.status = 'superseded';
    c.otp_verifier = '';
    entry.expireAtMs = nowMs + 120_000;
    return { ok: true, challenge: snapshot, updatedResendCount: c.resend_count + 1 };
  }

  updateStoredPayload(challengeId: string, payloadPatch: Record<string, unknown>, ttlSeconds = 600): void {
    const entry = this.challenges.get(challengeId);
    if (!entry) return;
    entry.challenge.payload = { ...entry.challenge.payload, ...payloadPatch };
    entry.expireAtMs = Date.now() + ttlSeconds * 1000;
  }

  forceSetChallengeTimers(
    challengeId: string,
    opts: { expiresAtMs?: number; cooldownUntilMs?: number }
  ): void {
    const entry = this.challenges.get(challengeId);
    if (!entry) return;
    if (typeof opts.expiresAtMs === 'number') {
      entry.challenge.expires_at_ms = opts.expiresAtMs;
      entry.expireAtMs = Math.max(opts.expiresAtMs, entry.expireAtMs);
    }
    if (typeof opts.cooldownUntilMs === 'number') {
      entry.cooldownUntilMs = opts.cooldownUntilMs;
    }
  }

  clearAll(): void {
    this.challenges.clear();
    this.activeBySubject.clear();
    this.rateBuckets.clear();
  }
}

interface SqliteOtpEnvelope {
  subject_ref: string;
  resend_count: number;
  max_resends: number;
  created_at_ms: number;
  expires_at_ms: number;
  status: 'active' | 'consumed' | 'locked' | 'superseded';
  payload: Record<string, unknown>;
}

interface SqliteOtpRow {
  challenge_token: string;
  user_id: number | null;
  email: string;
  purpose: OtpEmailPurpose;
  otp_hash: string;
  payload_json: string;
  attempt_count: number;
  max_attempts: number;
  expires_at: string;
  resend_available_at: string;
  verified_at: string | null;
  invalidated_at: string | null;
  ip_address: string;
}

function runSqliteImmediate<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  }
}

function parseSqliteEnvelope(raw: string): SqliteOtpEnvelope | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SqliteOtpEnvelope>;
    if (!parsed || typeof parsed !== 'object') return null;
    const status =
      parsed.status === 'consumed' || parsed.status === 'locked' || parsed.status === 'superseded'
        ? parsed.status
        : 'active';
    return {
      subject_ref: typeof parsed.subject_ref === 'string' ? parsed.subject_ref : '',
      resend_count: Number(parsed.resend_count || 0),
      max_resends: Number(parsed.max_resends || 5),
      created_at_ms: Number(parsed.created_at_ms || 0),
      expires_at_ms: Number(parsed.expires_at_ms || 0),
      status,
      payload:
        parsed.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload)
          ? (parsed.payload as Record<string, unknown>)
          : {},
    };
  } catch {
    return null;
  }
}

function rowToStoredChallenge(row: SqliteOtpRow): StoredOtpChallenge | null {
  const env = parseSqliteEnvelope(row.payload_json);
  if (!env) return null;
  const fallbackExpiresMs = Date.parse(row.expires_at) || 0;
  let status = env.status;
  if (row.verified_at && status === 'active') status = 'consumed';
  if (row.invalidated_at && status === 'active') status = 'superseded';
  return {
    challenge_id: row.challenge_token,
    purpose: row.purpose,
    email: row.email,
    subject_ref: env.subject_ref,
    user_id: row.user_id,
    otp_verifier: row.otp_hash,
    payload: { ...env.payload },
    created_at_ms: env.created_at_ms || fallbackExpiresMs,
    expires_at_ms: env.expires_at_ms || fallbackExpiresMs,
    max_attempts: row.max_attempts,
    resend_count: env.resend_count,
    max_resends: env.max_resends,
    ip_address: row.ip_address,
    status,
  };
}

/**
 * Durable single-instance transactional OTP store backed by the existing SQLite `otp_challenges` table.
 * Used in production ONLY when REDIS_URL is not configured and OTP_REQUIRE_REDIS is not 'true'.
 * Mirrors the exact single-use, HMAC verifier, expiry, lockout, resend cooldown, and superseding semantics of Redis.
 */
class SqliteAtomicOtpStore {
  saveChallenge(challenge: StoredOtpChallenge, expirySeconds: number, resendCooldownSeconds: number): void {
    const nowMs = Date.now();
    const expiresAtIso = new Date(nowMs + expirySeconds * 1000).toISOString();
    const resendAvailableIso = new Date(nowMs + resendCooldownSeconds * 1000).toISOString();
    const supersededExpiresIso = new Date(nowMs + 120_000).toISOString();

    runSqliteImmediate(() => {
      db.prepare('DELETE FROM otp_challenges WHERE expires_at <= ?').run(new Date(nowMs).toISOString());

      const prevRows = db
        .prepare(
          `SELECT challenge_token, payload_json
           FROM otp_challenges
           WHERE email = ? AND purpose = ? AND verified_at IS NULL AND invalidated_at IS NULL`
        )
        .all(challenge.email, challenge.purpose) as Array<{ challenge_token: string; payload_json: string }>;

      for (const prev of prevRows) {
        if (prev.challenge_token === challenge.challenge_id) continue;
        const prevEnv = parseSqliteEnvelope(prev.payload_json);
        if (prevEnv && prevEnv.status === 'active') {
          prevEnv.status = 'superseded';
          db.prepare(
            `UPDATE otp_challenges
             SET otp_hash = '', payload_json = ?, invalidated_at = ?, expires_at = ?
             WHERE challenge_token = ?`
          ).run(JSON.stringify(prevEnv), new Date(nowMs).toISOString(), supersededExpiresIso, prev.challenge_token);
        }
      }

      const envelope: SqliteOtpEnvelope = {
        subject_ref: challenge.subject_ref,
        resend_count: challenge.resend_count,
        max_resends: challenge.max_resends,
        created_at_ms: challenge.created_at_ms,
        expires_at_ms: challenge.expires_at_ms,
        status: challenge.status,
        payload: { ...challenge.payload },
      };

      db.prepare(
        `INSERT INTO otp_challenges (
          challenge_token, user_id, email, purpose, otp_hash, payload_json,
          attempt_count, max_attempts, expires_at, resend_available_at, ip_address
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      ).run(
        challenge.challenge_id,
        challenge.user_id ?? null,
        challenge.email,
        challenge.purpose,
        challenge.otp_verifier,
        JSON.stringify(envelope),
        challenge.max_attempts,
        expiresAtIso,
        resendAvailableIso,
        challenge.ip_address || ''
      );
    });
  }

  getChallenge(challengeId: string, nowMs = Date.now()): StoredOtpChallenge | null {
    const row = db
      .prepare('SELECT * FROM otp_challenges WHERE challenge_token = ?')
      .get(challengeId) as SqliteOtpRow | undefined;
    if (!row) return null;
    const stored = rowToStoredChallenge(row);
    if (!stored) return null;
    const rowExpiresMs = Date.parse(row.expires_at) || stored.expires_at_ms;
    if (nowMs >= rowExpiresMs && stored.status === 'active') {
      db.prepare('DELETE FROM otp_challenges WHERE challenge_token = ?').run(challengeId);
      return null;
    }
    return stored;
  }

  invalidateChallenge(challengeId: string): void {
    db.prepare('DELETE FROM otp_challenges WHERE challenge_token = ?').run(challengeId);
  }

  verifyAtomic(params: {
    challengeId: string;
    nowMs: number;
    expectedPurpose?: string;
    expectedEmail?: string;
    expectedSubjectRef?: string;
    computedVerifier: string;
  }): AtomicVerifyStoreResult {
    return runSqliteImmediate<AtomicVerifyStoreResult>(() => {
      const row = db
        .prepare('SELECT * FROM otp_challenges WHERE challenge_token = ?')
        .get(params.challengeId) as SqliteOtpRow | undefined;
      if (!row) return { ok: false, code: 'not_found' };

      const env = parseSqliteEnvelope(row.payload_json);
      if (!env) return { ok: false, code: 'not_found' };
      const stored = rowToStoredChallenge(row);
      if (!stored) return { ok: false, code: 'not_found' };

      if (stored.status === 'consumed') return { ok: false, code: 'already_used' };
      if (stored.status === 'locked') return { ok: false, code: 'locked', attempts_remaining: 0 };
      if (stored.status === 'superseded') return { ok: false, code: 'invalidated' };

      const rowExpiresMs = Date.parse(row.expires_at) || stored.expires_at_ms;
      if (params.nowMs >= stored.expires_at_ms || params.nowMs >= rowExpiresMs) {
        db.prepare('DELETE FROM otp_challenges WHERE challenge_token = ?').run(params.challengeId);
        return { ok: false, code: 'expired' };
      }

      if (params.expectedPurpose && stored.purpose !== params.expectedPurpose) {
        return { ok: false, code: 'context_mismatch' };
      }
      if (params.expectedEmail && stored.email !== params.expectedEmail) {
        return { ok: false, code: 'context_mismatch' };
      }
      if (params.expectedSubjectRef && stored.subject_ref !== params.expectedSubjectRef) {
        return { ok: false, code: 'context_mismatch' };
      }

      if (row.attempt_count >= row.max_attempts) {
        env.status = 'locked';
        db.prepare('UPDATE otp_challenges SET payload_json = ? WHERE challenge_token = ?').run(
          JSON.stringify(env),
          params.challengeId
        );
        return { ok: false, code: 'locked', attempts_remaining: 0 };
      }

      if (stored.otp_verifier !== params.computedVerifier) {
        const nextAttempts = row.attempt_count + 1;
        const remaining = Math.max(0, row.max_attempts - nextAttempts);
        if (nextAttempts >= row.max_attempts) {
          env.status = 'locked';
          db.prepare('UPDATE otp_challenges SET attempt_count = ?, payload_json = ? WHERE challenge_token = ?').run(
            nextAttempts,
            JSON.stringify(env),
            params.challengeId
          );
          return { ok: false, code: 'locked', attempts_remaining: 0 };
        }
        db.prepare('UPDATE otp_challenges SET attempt_count = ? WHERE challenge_token = ?').run(
          nextAttempts,
          params.challengeId
        );
        return { ok: false, code: 'invalid_code', attempts_remaining: remaining };
      }

      const snapshot: StoredOtpChallenge = { ...stored, payload: { ...stored.payload } };
      env.status = 'consumed';
      env.payload = {};
      const consumedTtlIso = new Date(params.nowMs + 120_000).toISOString();
      db.prepare(
        `UPDATE otp_challenges
         SET otp_hash = '', payload_json = ?, verified_at = ?, expires_at = ?
         WHERE challenge_token = ?`
      ).run(JSON.stringify(env), new Date(params.nowMs).toISOString(), consumedTtlIso, params.challengeId);
      return { ok: true, challenge: snapshot };
    });
  }

  prepareResend(challengeId: string, nowMs = Date.now()): AtomicResendCheckResult {
    return runSqliteImmediate<AtomicResendCheckResult>(() => {
      const row = db
        .prepare('SELECT * FROM otp_challenges WHERE challenge_token = ?')
        .get(challengeId) as SqliteOtpRow | undefined;
      if (!row) return { ok: false, code: 'not_found' };

      const env = parseSqliteEnvelope(row.payload_json);
      if (!env) return { ok: false, code: 'not_found' };
      const stored = rowToStoredChallenge(row);
      if (!stored) return { ok: false, code: 'not_found' };

      if (stored.status === 'consumed') return { ok: false, code: 'already_used' };
      if (stored.status === 'superseded') return { ok: false, code: 'invalidated' };

      const rowExpiresMs = Date.parse(row.expires_at) || stored.expires_at_ms;
      if (nowMs >= stored.expires_at_ms || nowMs >= rowExpiresMs) {
        db.prepare('DELETE FROM otp_challenges WHERE challenge_token = ?').run(challengeId);
        return { ok: false, code: 'expired' };
      }

      const cooldownUntilMs = Date.parse(row.resend_available_at) || 0;
      if (cooldownUntilMs > nowMs) {
        return {
          ok: false,
          code: 'cooldown',
          retry_after_seconds: Math.max(1, Math.ceil((cooldownUntilMs - nowMs) / 1000)),
        };
      }

      if (env.resend_count >= env.max_resends) {
        return { ok: false, code: 'max_resends' };
      }

      const snapshot: StoredOtpChallenge = { ...stored, payload: { ...stored.payload } };
      env.status = 'superseded';
      const supersededTtlIso = new Date(nowMs + 120_000).toISOString();
      db.prepare(
        `UPDATE otp_challenges
         SET otp_hash = '', payload_json = ?, invalidated_at = ?, expires_at = ?
         WHERE challenge_token = ?`
      ).run(JSON.stringify(env), new Date(nowMs).toISOString(), supersededTtlIso, challengeId);
      return { ok: true, challenge: snapshot, updatedResendCount: env.resend_count + 1 };
    });
  }

  updateStoredPayload(challengeId: string, payloadPatch: Record<string, unknown>, ttlSeconds = 600): void {
    runSqliteImmediate(() => {
      const row = db
        .prepare('SELECT payload_json FROM otp_challenges WHERE challenge_token = ?')
        .get(challengeId) as { payload_json: string } | undefined;
      if (!row) return;
      const env = parseSqliteEnvelope(row.payload_json);
      if (!env) return;
      env.payload = { ...env.payload, ...payloadPatch };
      const nextExpiresIso = new Date(Date.now() + ttlSeconds * 1000).toISOString();
      db.prepare('UPDATE otp_challenges SET payload_json = ?, expires_at = ? WHERE challenge_token = ?').run(
        JSON.stringify(env),
        nextExpiresIso,
        challengeId
      );
    });
  }
}

const VALID_REDIS_URL_PREFIXES = ['redis://', 'rediss://'];

export function getConfiguredRedisUrl(): string {
  const raw = (process.env.REDIS_URL || '').trim();
  if (!raw) return '';
  if (!VALID_REDIS_URL_PREFIXES.some((p) => raw.toLowerCase().startsWith(p))) return '';
  return raw;
}

export function isRedisRequired(): boolean {
  if (process.env.OTP_REQUIRE_REDIS === 'true') return true;
  return Boolean(getConfiguredRedisUrl());
}

const memoryStore = new EphemeralAtomicStore();
const sqliteStore = new SqliteAtomicOtpStore();
let redisClient: Redis | null = null;
let redisClientUrl = '';
let simulatedOutage = false;
let loggedSqliteFallbackWarning = false;

function shouldUseSqliteFallback(): boolean {
  return process.env.NODE_ENV === 'production';
}

function noteSqliteFallbackOnce(): void {
  if (!loggedSqliteFallbackWarning) {
    loggedSqliteFallbackWarning = true;
    console.warn(
      '[Auvrenta OTP] REDIS_URL is not configured; using transactional SQLite otp_challenges store (single-instance mode). Set REDIS_URL and OTP_REQUIRE_REDIS=true for multi-instance deployments.'
    );
  }
}

export function setSimulatedRedisOutage(unavailable: boolean): void {
  if (process.env.NODE_ENV === 'production') return;
  simulatedOutage = unavailable;
}

async function getRedisClient(): Promise<Redis | null> {
  if (simulatedOutage) {
    throw new RedisUnavailableError();
  }
  const url = getConfiguredRedisUrl();
  if (!url) {
    if (isRedisRequired()) {
      throw new RedisUnavailableError();
    }
    return null;
  }

  if (!redisClient || redisClientUrl !== url) {
    if (redisClient) {
      try {
        redisClient.disconnect();
      } catch {
        // ignore disconnect errors
      }
    }
    redisClientUrl = url;
    redisClient = new Redis(url, {
      lazyConnect: true,
      connectTimeout: 2000,
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      retryStrategy: (times) => (times > 2 ? null : Math.min(times * 100, 500)),
    });
    redisClient.on('error', () => {
      // Handled fail-closed on command execution without leaking Redis internals
    });
  }

  try {
    if (redisClient.status !== 'ready') {
      await redisClient.connect();
    }
    return redisClient;
  } catch {
    throw new RedisUnavailableError();
  }
}

export async function saveOtpChallenge(
  challenge: StoredOtpChallenge,
  expirySeconds: number,
  resendCooldownSeconds: number
): Promise<'redis' | 'sqlite' | 'memory'> {
  const client = await getRedisClient();
  if (!client) {
    if (shouldUseSqliteFallback()) {
      noteSqliteFallbackOnce();
      sqliteStore.saveChallenge(challenge, expirySeconds, resendCooldownSeconds);
      return 'sqlite';
    }
    memoryStore.saveChallenge(challenge, expirySeconds, resendCooldownSeconds);
    return 'memory';
  }

  try {
    const activeKey = otpActivePointerKey(challenge.email, challenge.purpose);
    const prevId = await client.get(activeKey);
    const pipeline = client.multi();
    if (prevId && prevId !== challenge.challenge_id) {
      const prevRaw = await client.get(otpChallengeKey(prevId));
      if (prevRaw) {
        try {
          const prevParsed = JSON.parse(prevRaw) as StoredOtpChallenge;
          if (prevParsed.status === 'active') {
            prevParsed.status = 'superseded';
            prevParsed.otp_verifier = '';
            pipeline.set(otpChallengeKey(prevId), JSON.stringify(prevParsed), 'EX', 120);
          }
        } catch {
          pipeline.del(otpChallengeKey(prevId));
        }
      }
      pipeline.del(otpAttemptsKey(prevId), otpResendCooldownKey(prevId));
    }

    pipeline.set(otpChallengeKey(challenge.challenge_id), JSON.stringify(challenge), 'EX', expirySeconds);
    pipeline.set(otpAttemptsKey(challenge.challenge_id), '0', 'EX', expirySeconds);
    pipeline.set(otpResendCooldownKey(challenge.challenge_id), '1', 'EX', resendCooldownSeconds);
    pipeline.set(activeKey, challenge.challenge_id, 'EX', expirySeconds);
    await pipeline.exec();
    return 'redis';
  } catch {
    throw new RedisUnavailableError();
  }
}

export async function getOtpChallengeRecord(challengeId: string): Promise<StoredOtpChallenge | null> {
  const client = await getRedisClient();
  if (!client) {
    if (shouldUseSqliteFallback()) {
      return sqliteStore.getChallenge(challengeId);
    }
    return memoryStore.getChallenge(challengeId);
  }
  try {
    const raw = await client.get(otpChallengeKey(challengeId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredOtpChallenge;
    if (Date.now() >= parsed.expires_at_ms && parsed.status === 'active') {
      await client.del(
        otpChallengeKey(challengeId),
        otpAttemptsKey(challengeId),
        otpResendCooldownKey(challengeId)
      );
      return null;
    }
    return parsed;
  } catch {
    throw new RedisUnavailableError();
  }
}

export async function invalidateOtpChallenge(challengeId: string): Promise<void> {
  const client = await getRedisClient();
  if (!client) {
    if (shouldUseSqliteFallback()) {
      sqliteStore.invalidateChallenge(challengeId);
      return;
    }
    memoryStore.invalidateChallenge(challengeId);
    return;
  }
  try {
    await client.del(otpChallengeKey(challengeId), otpAttemptsKey(challengeId), otpResendCooldownKey(challengeId));
  } catch {
    throw new RedisUnavailableError();
  }
}

export async function verifyOtpChallengeAtomic(params: {
  challengeId: string;
  expectedPurpose?: string;
  expectedEmail?: string;
  expectedSubjectRef?: string;
  computedVerifier: string;
}): Promise<AtomicVerifyStoreResult> {
  const nowMs = Date.now();
  const client = await getRedisClient();
  if (!client) {
    if (shouldUseSqliteFallback()) {
      return sqliteStore.verifyAtomic({ ...params, nowMs });
    }
    return memoryStore.verifyAtomic({ ...params, nowMs });
  }

  try {
    const res = (await client.eval(
      VERIFY_OTP_LUA,
      3,
      otpChallengeKey(params.challengeId),
      otpAttemptsKey(params.challengeId),
      otpResendCooldownKey(params.challengeId),
      String(nowMs),
      params.expectedPurpose || '',
      params.expectedEmail || '',
      params.expectedSubjectRef || '',
      params.computedVerifier
    )) as [string, string | number | undefined];

    const status = res?.[0];
    if (status === 'OK' && typeof res[1] === 'string') {
      return { ok: true, challenge: JSON.parse(res[1]) as StoredOtpChallenge };
    }
    if (status === 'EXPIRED') return { ok: false, code: 'expired' };
    if (status === 'ALREADY_USED') return { ok: false, code: 'already_used' };
    if (status === 'INVALIDATED') return { ok: false, code: 'invalidated' };
    if (status === 'CONTEXT_MISMATCH') return { ok: false, code: 'context_mismatch' };
    if (status === 'LOCKED') return { ok: false, code: 'locked', attempts_remaining: 0 };
    if (status === 'INVALID_CODE') {
      return {
        ok: false,
        code: 'invalid_code',
        attempts_remaining: typeof res[1] === 'number' ? res[1] : Number(res[1] || 0),
      };
    }
    return { ok: false, code: 'not_found' };
  } catch {
    throw new RedisUnavailableError();
  }
}

export async function prepareResendAtomic(
  challengeId: string,
  expirySeconds: number,
  cooldownSeconds: number
): Promise<AtomicResendCheckResult> {
  const nowMs = Date.now();
  const client = await getRedisClient();
  if (!client) {
    if (shouldUseSqliteFallback()) {
      return sqliteStore.prepareResend(challengeId, nowMs);
    }
    return memoryStore.prepareResend(challengeId, nowMs);
  }

  try {
    const res = (await client.eval(
      ROTATE_FOR_RESEND_LUA,
      3,
      otpChallengeKey(challengeId),
      otpAttemptsKey(challengeId),
      otpResendCooldownKey(challengeId),
      String(nowMs),
      String(cooldownSeconds),
      String(expirySeconds),
      '',
      ''
    )) as [string, string | number | undefined, number | undefined];

    const code = res?.[0];
    if (code === 'OK' && typeof res[1] === 'string') {
      return {
        ok: true,
        challenge: JSON.parse(res[1]) as StoredOtpChallenge,
        updatedResendCount: Number(res[2] || 1),
      };
    }
    if (code === 'COOLDOWN') {
      return {
        ok: false,
        code: 'cooldown',
        retry_after_seconds: Math.max(1, Number(res[1] || cooldownSeconds)),
      };
    }
    if (code === 'MAX_RESENDS') return { ok: false, code: 'max_resends' };
    if (code === 'ALREADY_USED') return { ok: false, code: 'already_used' };
    if (code === 'INVALIDATED') return { ok: false, code: 'invalidated' };
    if (code === 'EXPIRED') return { ok: false, code: 'expired' };
    return { ok: false, code: 'not_found' };
  } catch {
    throw new RedisUnavailableError();
  }
}

export async function storePostVerifyPayload(
  challengeId: string,
  payloadPatch: Record<string, unknown>,
  ttlSeconds = 600
): Promise<void> {
  const client = await getRedisClient();
  if (!client) {
    if (shouldUseSqliteFallback()) {
      sqliteStore.updateStoredPayload(challengeId, payloadPatch, ttlSeconds);
      return;
    }
    memoryStore.updateStoredPayload(challengeId, payloadPatch, ttlSeconds);
    return;
  }
  try {
    const raw = await client.get(otpChallengeKey(challengeId));
    if (!raw) return;
    const parsed = JSON.parse(raw) as StoredOtpChallenge;
    const basePayload = Array.isArray(parsed.payload) || !parsed.payload ? {} : parsed.payload;
    parsed.payload = { ...basePayload, ...payloadPatch };
    await client.set(otpChallengeKey(challengeId), JSON.stringify(parsed), 'EX', ttlSeconds);
  } catch {
    throw new RedisUnavailableError();
  }
}

export function purgeInMemoryExpiredChallenges(nowMs = Date.now()): number {
  return memoryStore.purgeExpired(nowMs);
}

export function forceInMemoryChallengeTimersForTest(
  challengeId: string,
  opts: { expiresAtMs?: number; cooldownUntilMs?: number }
): void {
  if (process.env.NODE_ENV === 'production') return;
  memoryStore.forceSetChallengeTimers(challengeId, opts);
}

export function resetInMemoryOtpStoreForTest(): void {
  if (process.env.NODE_ENV === 'production') return;
  memoryStore.clearAll();
}
