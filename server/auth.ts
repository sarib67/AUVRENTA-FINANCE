import crypto from 'node:crypto';
import { argon2id } from 'hash-wasm';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const RUNTIME_FALLBACK_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const RUNTIME_FALLBACK_OTP_HMAC_SECRET = crypto.randomBytes(32).toString('hex');

const PLACEHOLDER_SECRETS = new Set([
  'replace_with_independent_secure_secret',
  'replace_with_real_provider_key',
  'replace_with_secure_random_secret',
  'change-me-in-production-min-32-chars',
]);

function isUsableSecret(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  return trimmed.length >= 16 && !PLACEHOLDER_SECRETS.has(trimmed);
}

function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET_KEY;
  return isUsableSecret(configured) ? configured.trim() : RUNTIME_FALLBACK_JWT_SECRET;
}

export function getOtpHmacSecret(): string {
  const configured = process.env.OTP_HMAC_SECRET;
  return isUsableSecret(configured) ? configured.trim() : RUNTIME_FALLBACK_OTP_HMAC_SECRET;
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

const ARGON2ID_MEMORY_KB = 65536;
const ARGON2ID_ITERATIONS = 2;
const ARGON2ID_PARALLELISM = 1;
const ARGON2ID_HASH_LENGTH = 32;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export async function hashPasswordArgon2id(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hashHex = await argon2id({
    password,
    salt,
    parallelism: ARGON2ID_PARALLELISM,
    iterations: ARGON2ID_ITERATIONS,
    memorySize: ARGON2ID_MEMORY_KB,
    hashLength: ARGON2ID_HASH_LENGTH,
    outputType: 'hex',
  });
  const saltB64 = salt.toString('base64').replace(/=+$/, '');
  const hashB64 = Buffer.from(hashHex, 'hex').toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=${ARGON2ID_MEMORY_KB},t=${ARGON2ID_ITERATIONS},p=${ARGON2ID_PARALLELISM}$${saltB64}$${hashB64}`;
}

export async function verifyPasswordAsync(
  password: string,
  storedHash: string
): Promise<{ ok: boolean; needsRehash: boolean }> {
  if (!storedHash || typeof storedHash !== 'string') {
    return { ok: false, needsRehash: false };
  }

  if (storedHash.startsWith('$argon2id$')) {
    const parts = storedHash.split('$');
    // ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', saltB64, hashB64]
    if (parts.length !== 6) return { ok: false, needsRehash: false };
    const paramPairs = Object.fromEntries(parts[3].split(',').map((kv) => kv.split('=')));
    const memorySize = Number(paramPairs.m);
    const iterations = Number(paramPairs.t);
    const parallelism = Number(paramPairs.p);
    if (
      !Number.isFinite(memorySize) ||
      !Number.isFinite(iterations) ||
      !Number.isFinite(parallelism) ||
      memorySize < 8192 ||
      iterations < 1 ||
      parallelism < 1
    ) {
      return { ok: false, needsRehash: false };
    }
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (salt.length < 8 || expected.length < 16) return { ok: false, needsRehash: false };

    const derivedHex = await argon2id({
      password,
      salt,
      parallelism,
      iterations,
      memorySize,
      hashLength: expected.length,
      outputType: 'hex',
    });
    const derived = Buffer.from(derivedHex, 'hex');
    if (derived.length !== expected.length) return { ok: false, needsRehash: false };
    const ok = crypto.timingSafeEqual(derived, expected);
    const needsRehash =
      ok &&
      (memorySize < ARGON2ID_MEMORY_KB ||
        iterations < ARGON2ID_ITERATIONS ||
        parallelism < ARGON2ID_PARALLELISM);
    return { ok, needsRehash };
  }

  const ok = verifyPassword(password, storedHash);
  return { ok, needsRehash: ok };
}

export type AppRole = 'owner' | 'admin' | 'finance_manager' | 'analyst' | 'viewer';

export type AppPermission =
  | 'ops:metrics'
  | 'ops:backups'
  | 'ops:feature_flags'
  | 'payments:write'
  | 'payments:approve'
  | 'payments:refund'
  | 'payments:security'
  | 'accounts:write'
  | 'settings:admin'
  | 'data:read';

export const ROLE_PERMISSIONS: Record<AppRole, readonly AppPermission[]> = {
  owner: [
    'ops:metrics',
    'ops:backups',
    'ops:feature_flags',
    'payments:write',
    'payments:approve',
    'payments:refund',
    'payments:security',
    'accounts:write',
    'settings:admin',
    'data:read',
  ],
  admin: [
    'ops:metrics',
    'ops:backups',
    'ops:feature_flags',
    'payments:write',
    'payments:approve',
    'payments:refund',
    'payments:security',
    'accounts:write',
    'settings:admin',
    'data:read',
  ],
  finance_manager: ['payments:write', 'payments:approve', 'payments:refund', 'payments:security', 'accounts:write', 'data:read'],
  analyst: ['data:read'],
  viewer: ['data:read'],
};

export function normalizeAppRole(rawRole: string | undefined | null): AppRole {
  const normalized = (rawRole || '').trim().toLowerCase();
  if (
    !normalized ||
    /owner|founder|chief executive|ceo|managing director|president|principal|treasury head/.test(normalized)
  ) {
    return 'owner';
  }
  if (/admin|cfo|chief financial|controller|vp finance|treasury director/.test(normalized)) {
    return 'admin';
  }
  if (/viewer|read[- ]?only|guest|auditor|intern/.test(normalized)) {
    return 'viewer';
  }
  if (/analyst|accountant|associate|advisor/.test(normalized)) {
    return 'analyst';
  }
  if (/manager|director|lead|treasury|operations/.test(normalized)) {
    return 'finance_manager';
  }
  return 'viewer';
}

export function hasPermission(role: string | undefined | null, permission: AppPermission): boolean {
  const normalized = normalizeAppRole(role);
  return ROLE_PERMISSIONS[normalized].includes(permission);
}

export function requireRole(...allowedRoles: AppRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ detail: 'Authentication required.' });
      return;
    }
    const resolved = normalizeAppRole(req.user.role);
    if (!allowedRoles.includes(resolved)) {
      res.status(403).json({ detail: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

export function requirePermission(permission: AppPermission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ detail: 'Authentication required.' });
      return;
    }
    if (!hasPermission(req.user.role, permission)) {
      res.status(403).json({ detail: 'Insufficient role permissions for this resource.' });
      return;
    }
    next();
  };
}

export interface TokenPayload {
  sub: number;
  email: string;
  type: 'access' | 'refresh';
}

export function signAccessToken(userId: number, email: string): string {
  return jwt.sign({ sub: userId, email: normalizeEmail(email), type: 'access' }, getJwtSecret(), { expiresIn: '30m' });
}

export function signRefreshToken(userId: number, email: string): string {
  return jwt.sign({ sub: userId, email: normalizeEmail(email), type: 'refresh' }, getJwtSecret(), { expiresIn: '7d' });
}

export interface GeoClearancePayload {
  sub: number;
  ws: number;
  role: string;
  type: 'geo_clearance';
}

export function signGeoClearanceToken(userId: number, workspaceId: number, roleLabel: string): string {
  return jwt.sign(
    { sub: userId, ws: workspaceId, role: roleLabel.trim(), type: 'geo_clearance' },
    getJwtSecret(),
    { expiresIn: '10m' }
  );
}

export function verifyGeoClearanceToken(token: string): GeoClearancePayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as unknown as GeoClearancePayload;
    if (
      !decoded ||
      decoded.type !== 'geo_clearance' ||
      typeof decoded.sub !== 'number' ||
      typeof decoded.ws !== 'number' ||
      typeof decoded.role !== 'string'
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as unknown as TokenPayload;
    if (!decoded || typeof decoded.sub !== 'number') return null;
    return decoded;
  } catch {
    return null;
  }
}

export interface AuthenticatedUser {
  id: number;
  email: string;
  full_name: string;
  company_name: string;
  role: string;
  avatar_initials: string;
  theme_preference: string;
  currency_preference: string;
  timezone: string;
  notifications_enabled: number;
  email_verified: number;
  phone: string;
  company_email: string;
  company_phone: string;
  company_address: string;
  date_format: string;
  number_format: string;
  default_period: string;
  language: string;
  animation_enabled: number;
  notification_prefs_json: string;
  account_status: string;
  deactivated_at: string | null;
  ai_consent_enabled: number;
  dashboard_layout_json: string;
  onboarding_completed: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export const USER_PUBLIC_COLUMNS =
  'id, email, full_name, company_name, role, avatar_initials, theme_preference, currency_preference, timezone, notifications_enabled, email_verified, phone, company_email, company_phone, company_address, date_format, number_format, default_period, language, animation_enabled, notification_prefs_json, account_status, deactivated_at, ai_consent_enabled, dashboard_layout_json, onboarding_completed';

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ detail: 'Missing or invalid authorization token.' });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload || payload.type !== 'access') {
    res.status(401).json({ detail: 'Session expired or invalid token.' });
    return;
  }

  const user = db
    .prepare(`SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE id = ?`)
    .get(payload.sub) as AuthenticatedUser | undefined;

  if (!user) {
    res.status(401).json({ detail: 'User account not found.' });
    return;
  }

  if (user.account_status === 'deactivated') {
    res.status(403).json({ detail: 'This account is currently deactivated. Reactivate it to continue.' });
    return;
  }

  req.user = user;
  next();
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = decodeURIComponent(part.slice(idx + 1).trim());
      result[key] = val;
    }
  }
  return result;
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  return String(crypto.randomInt(0, max)).padStart(digits, '0');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashOtpCode(
  challengeToken: string,
  email: string,
  purpose: string,
  otpCode: string,
  subjectRef = ''
): string {
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`${challengeToken.trim()}:${purpose.trim()}:${subjectRef.trim()}:${normalizeEmail(email)}:${otpCode.trim()}`)
    .digest('hex');
}

export function verifyOtpHash(
  expectedHash: string,
  challengeToken: string,
  email: string,
  purpose: string,
  otpCode: string,
  subjectRef = ''
): boolean {
  const actualHex = hashOtpCode(challengeToken, email, purpose, otpCode, subjectRef);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  const actualBuf = Buffer.from(actualHex, 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function hashSecretToken(rawToken: string): string {
  return crypto.createHmac('sha256', getJwtSecret()).update(rawToken).digest('hex');
}

export function verifySecretToken(rawToken: string, storedHash: string): boolean {
  const actualHex = hashSecretToken(rawToken);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(storedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function maskEmailAddress(email: string): string {
  const trimmed = normalizeEmail(email);
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 1) return trimmed;
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const visiblePrefix = local.slice(0, Math.min(2, local.length));
  return `${visiblePrefix}${'*'.repeat(Math.max(3, Math.min(5, local.length - 1)))}@${domain}`;
}

export function parseDeviceLabel(userAgent: string | undefined): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Browser Session';
  const browser =
    ua.includes('Edg/') ? 'Edge' :
    ua.includes('Chrome/') ? 'Chrome' :
    ua.includes('Firefox/') ? 'Firefox' :
    ua.includes('Safari/') ? 'Safari' : 'Web Browser';
  const os =
    ua.includes('Mac OS X') || ua.includes('Macintosh') ? 'macOS' :
    ua.includes('Windows') ? 'Windows' :
    ua.includes('Linux') ? 'Linux' :
    ua.includes('iPhone') || ua.includes('iPad') ? 'iOS' :
    ua.includes('Android') ? 'Android' : 'Desktop';
  return `${browser} on ${os}`;
}
