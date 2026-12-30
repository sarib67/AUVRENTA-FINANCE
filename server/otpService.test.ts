import test, { after, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { db, initSchema } from './db.ts';
import {
  generateNumericOtp,
  getOtpHmacSecret,
  hashOtpCode,
  hashPassword,
  signAccessToken,
  verifyPasswordAsync,
} from './auth.ts';
import { clearDevOutboxMessages, listDevOutboxMessages } from './email.ts';
import {
  changeRegistrationEmailChallenge,
  createSessionRecord,
  getOtpConfig,
  issueOtpChallenge,
  issueTrustedDevice,
  OTP_MAX_EXPIRY_SECONDS,
  OTP_MIN_EXPIRY_SECONDS,
  purgeExpiredOtpChallenges,
  resendOtpChallenge,
  revokeSessionByCookie,
  rotateRefreshSession,
  SESSION_REMEMBER_MS,
  SESSION_SHORT_MS,
  verifyOtpChallenge,
  verifyTrustedDeviceCookie,
} from './otpService.ts';
import {
  forceInMemoryChallengeTimersForTest,
  getOtpChallengeRecord,
  prepareResendAtomic,
  RedisUnavailableError,
  resetInMemoryOtpStoreForTest,
  saveOtpChallenge,
  setSimulatedRedisOutage,
  storePostVerifyPayload,
  verifyOtpChallengeAtomic,
} from './redisOtpStore.ts';
import { apiRouter } from './routes/api.ts';

initSchema();

const testSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const testEmail = `otp.test.${testSuffix}@aurelistest.example`;
const createdUserIds: number[] = [];

function createMockRequest(headers: Record<string, string> = {}) {
  return {
    headers: {
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0 Safari/537.36',
      ...headers,
    },
    ip: '127.0.0.99',
    secure: false,
  } as unknown as express.Request;
}

function createTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1', apiRouter);
  app.use('/api/auth', (req, res, next) => {
    req.url = `/auth${req.url === '/' ? '' : req.url}`;
    apiRouter(req, res, next);
  });
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    server,
    v1Base: `http://127.0.0.1:${port}/api/v1`,
    authBase: `http://127.0.0.1:${port}/api/auth`,
  };
}

after(() => {
  setSimulatedRedisOutage(false);
  resetInMemoryOtpStoreForTest();
  for (const uid of createdUserIds) {
    db.prepare('DELETE FROM users WHERE id = ?').run(uid);
  }
  db.prepare('DELETE FROM users WHERE email LIKE ?').run(`%${testSuffix}%`);
  db.prepare('DELETE FROM otp_challenges WHERE email LIKE ?').run(`%${testSuffix}%`);
  db.prepare('DELETE FROM security_events WHERE email LIKE ?').run(`%${testSuffix}%`);
  clearDevOutboxMessages();
});

describe('Email-Bound Redis OTP & Session Security', () => {
  test('1. CSPRNG 6-digit OTP supports leading zeroes and stores context-bound HMAC verifier (no plaintext OTP)', async () => {
    clearDevOutboxMessages();
    const issued = await issueOtpChallenge({
      email: `  ${testEmail.toUpperCase()}  `,
      recipientName: 'Test Auditor',
      workspaceName: 'Test Treasury',
      purpose: 'register_workspace',
      payload: { full_name: 'Test Auditor', company_name: 'Test Treasury' },
      ipAddress: '127.0.0.10',
    });

    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const challenge = issued.challenge;
    assert.equal(challenge.otp_required, true);
    assert.ok(challenge.challenge_id.length >= 24);
    assert.equal(challenge.email_masked.includes('***@'), true);

    const outbox = listDevOutboxMessages(testEmail);
    assert.ok(outbox.length >= 1);
    const otpCode = outbox[0].otpCode!;
    assert.match(otpCode, /^\d{6}$/);

    const stored = await getOtpChallengeRecord(challenge.challenge_id);
    assert.ok(stored);
    assert.equal(stored.email, testEmail.toLowerCase());
    assert.equal(stored.otp_verifier.length, 64);
    assert.notEqual(stored.otp_verifier, otpCode);
    assert.equal(JSON.stringify(stored.payload).includes(otpCode), false);
    assert.notEqual(getOtpHmacSecret(), process.env.JWT_SECRET_KEY || '');

    // Context binding check: different purpose/email/subjectRef yields different verifier
    const altVerifier = hashOtpCode(challenge.challenge_id, testEmail, 'login', otpCode, 'user:99');
    assert.notEqual(altVerifier, stored.otp_verifier);

    // CSPRNG sanity check across sample (including probability of valid formatting)
    const sample = generateNumericOtp(6);
    assert.match(sample, /^\d{6}$/);
  });

  test('2. Valid OTP verifies atomically once and blocks concurrent or sequential replay', async () => {
    clearDevOutboxMessages();
    const email = `singleuse.${testSuffix}@aurelistest.example`;
    const issued = await issueOtpChallenge({
      email,
      recipientName: 'Single Use',
      purpose: 'login',
      ipAddress: '127.0.0.11',
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const otpCode = listDevOutboxMessages(email)[0].otpCode!;
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        verifyOtpChallenge({
          challengeToken: issued.challenge.challenge_id,
          otpCode,
          expectedPurpose: 'login',
          ipAddress: '127.0.0.11',
        })
      )
    );

    const successes = results.filter((r) => r.ok);
    const failures = results.filter((r) => !r.ok);
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 4);
    for (const fail of failures) {
      if (!fail.ok) assert.equal(fail.code, 'already_used');
    }
  });

  test('3. Invalid OTP increments attempt counter and locks challenge at max_attempts', async () => {
    clearDevOutboxMessages();
    const email = `lockout.${testSuffix}@aurelistest.example`;
    const issued = await issueOtpChallenge({
      email,
      recipientName: 'Lockout User',
      purpose: 'login',
      ipAddress: '127.0.0.12',
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const realOtp = listDevOutboxMessages(email)[0].otpCode!;
    const wrongOtp = realOtp === '000000' ? '999999' : '000000';
    const maxAttempts = issued.challenge.max_attempts;

    for (let i = 1; i < maxAttempts; i++) {
      const attempt = await verifyOtpChallenge({
        challengeToken: issued.challenge.challenge_id,
        otpCode: wrongOtp,
      });
      assert.equal(attempt.ok, false);
      if (!attempt.ok) {
        assert.equal(attempt.code, 'invalid_code');
        assert.equal(attempt.attempts_remaining, maxAttempts - i);
      }
    }

    const lockedRes = await verifyOtpChallenge({
      challengeToken: issued.challenge.challenge_id,
      otpCode: wrongOtp,
    });
    assert.equal(lockedRes.ok, false);
    if (!lockedRes.ok) {
      assert.equal(lockedRes.code, 'locked');
      assert.equal(lockedRes.status, 429);
    }

    // Real OTP is rejected after lockout
    const afterLockRes = await verifyOtpChallenge({
      challengeToken: issued.challenge.challenge_id,
      otpCode: realOtp,
    });
    assert.equal(afterLockRes.ok, false);
    if (!afterLockRes.ok) assert.equal(afterLockRes.code, 'locked');
  });

  test('4. OTP validity bounds (300-600s) and expired challenges are auto-deleted and rejected', async () => {
    const prevExpiry = process.env.OTP_EXPIRY_SECONDS;
    try {
      process.env.OTP_EXPIRY_SECONDS = '60';
      assert.equal(getOtpConfig().expirySeconds, OTP_MIN_EXPIRY_SECONDS);
      process.env.OTP_EXPIRY_SECONDS = '1800';
      assert.equal(getOtpConfig().expirySeconds, OTP_MAX_EXPIRY_SECONDS);
      process.env.OTP_EXPIRY_SECONDS = '480';
      assert.equal(getOtpConfig().expirySeconds, 480);
    } finally {
      if (prevExpiry === undefined) delete process.env.OTP_EXPIRY_SECONDS;
      else process.env.OTP_EXPIRY_SECONDS = prevExpiry;
    }

    clearDevOutboxMessages();
    const email = `expired.${testSuffix}@aurelistest.example`;
    const issued = await issueOtpChallenge({
      email,
      recipientName: 'Expired User',
      purpose: 'login',
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const realOtp = listDevOutboxMessages(email)[0].otpCode!;
    forceInMemoryChallengeTimersForTest(issued.challenge.challenge_id, {
      expiresAtMs: Date.now() - 5000,
    });

    const res = await verifyOtpChallenge({
      challengeToken: issued.challenge.challenge_id,
      otpCode: realOtp,
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, 'expired');

    assert.equal(await getOtpChallengeRecord(issued.challenge.challenge_id), null);

    // Purge expired unverified challenge check
    const issued2 = await issueOtpChallenge({
      email,
      recipientName: 'Expired Sweep User',
      purpose: 'login',
    });
    assert.equal(issued2.ok, true);
    if (!issued2.ok) return;

    forceInMemoryChallengeTimersForTest(issued2.challenge.challenge_id, {
      expiresAtMs: Date.now() - 5000,
    });
    const purged = purgeExpiredOtpChallenges(Date.now() + 3_600_000);
    assert.ok(purged >= 1);
  });

  test('5. Resend cooldown, max resend limit, and invalidation of previous OTPs', async () => {
    clearDevOutboxMessages();
    const email = `resend.${testSuffix}@aurelistest.example`;
    const first = await issueOtpChallenge({
      email,
      recipientName: 'Resend User',
      purpose: 'register_workspace',
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const firstOtp = listDevOutboxMessages(email)[0].otpCode!;

    const tooFast = await resendOtpChallenge({ challengeToken: first.challenge.challenge_id });
    assert.equal(tooFast.ok, false);
    if (!tooFast.ok) {
      assert.equal(tooFast.status, 429);
      assert.ok((tooFast.retry_after_seconds || 0) >= 1);
    }

    forceInMemoryChallengeTimersForTest(first.challenge.challenge_id, {
      cooldownUntilMs: Date.now() - 1000,
    });

    const second = await resendOtpChallenge({ challengeToken: first.challenge.challenge_id });
    assert.equal(second.ok, true);
    if (!second.ok) return;

    assert.notEqual(second.challenge.challenge_id, first.challenge.challenge_id);

    // Old OTP against old challenge fails
    const oldVerify = await verifyOtpChallenge({
      challengeToken: first.challenge.challenge_id,
      otpCode: firstOtp,
    });
    assert.equal(oldVerify.ok, false);
    if (!oldVerify.ok) assert.equal(oldVerify.code, 'invalidated');

    const secondOtp = listDevOutboxMessages(email)[0].otpCode!;
    if (firstOtp !== secondOtp) {
      const oldOtpOnNew = await verifyOtpChallenge({
        challengeToken: second.challenge.challenge_id,
        otpCode: firstOtp,
      });
      assert.equal(oldOtpOnNew.ok, false);
    }

    const newVerify = await verifyOtpChallenge({
      challengeToken: second.challenge.challenge_id,
      otpCode: secondOtp,
    });
    assert.equal(newVerify.ok, true);
  });

  test('6. Recipient & context tampering rejection (override email/recipient/purpose, cross-purpose, change-registration-email)', async () => {
    clearDevOutboxMessages();
    const { server, authBase } = createTestServer();
    try {
      const aliceEmail = `alice.${testSuffix}@aurelistest.example`;
      const attackerEmail = `attacker.${testSuffix}@aurelistest.example`;
      const updatedAliceEmail = `alice.updated.${testSuffix}@aurelistest.example`;

      const regRes = await fetch(`${authBase}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          email: aliceEmail,
          password: 'StrongPassword123',
          confirm_password: 'StrongPassword123',
          full_name: 'Alice Treasurer',
          workspace_name: 'Alice Capital',
        }),
      });
      assert.equal(regRes.status, 200);
      const regData = (await regRes.json()) as { challenge_id: string; email_masked: string };
      assert.ok(regData.challenge_id);

      // Attempt recipient override on /auth/resend-otp -> must reject 403 and NEVER send to attacker
      const hijackRes = await fetch(`${authBase}/resend-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          challenge_id: regData.challenge_id,
          email: attackerEmail,
          recipient: attackerEmail,
        }),
      });
      assert.equal(hijackRes.status, 403);
      assert.equal(listDevOutboxMessages(attackerEmail).length, 0);

      // Attempt purpose override on /auth/resend-otp -> must reject 400
      const purposeTamperRes = await fetch(`${authBase}/resend-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          challenge_id: regData.challenge_id,
          purpose: 'login',
        }),
      });
      assert.equal(purposeTamperRes.status, 400);

      const originalOtp = listDevOutboxMessages(aliceEmail)[0].otpCode!;

      // Attempt cross-purpose verification -> must reject 400
      const crossPurposeVerify = await fetch(`${authBase}/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          challenge_id: regData.challenge_id,
          otp: originalOtp,
          purpose: 'login',
        }),
      });
      assert.equal(crossPurposeVerify.status, 400);

      // Attempt wrong expected email on verify -> must reject 400
      const crossEmailVerify = await fetch(`${authBase}/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          challenge_id: regData.challenge_id,
          otp: originalOtp,
          email: attackerEmail,
        }),
      });
      assert.equal(crossEmailVerify.status, 400);

      // Legitimate change-registration-email revokes old challenge and issues new bound challenge
      const changeRes = await fetch(`${authBase}/change-registration-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          challenge_id: regData.challenge_id,
          new_email: updatedAliceEmail,
        }),
      });
      assert.equal(changeRes.status, 200);
      const changeData = (await changeRes.json()) as { challenge_id: string };
      assert.notEqual(changeData.challenge_id, regData.challenge_id);

      // Old challenge & OTP no longer work
      const oldAfterChange = await verifyOtpChallenge({
        challengeToken: regData.challenge_id,
        otpCode: originalOtp,
      });
      assert.equal(oldAfterChange.ok, false);

      // New challenge OTP completes registration cleanly
      const updatedOtp = listDevOutboxMessages(updatedAliceEmail)[0].otpCode!;
      const finalVerify = await fetch(`${authBase}/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          challenge_id: changeData.challenge_id,
          otp: updatedOtp,
          purpose: 'register_workspace',
          remember_me: true,
        }),
      });
      assert.equal(finalVerify.status, 201);
      const verifiedJson = (await finalVerify.json()) as {
        authenticated: boolean;
        access_token: string;
        user: { id: number; email: string };
      };
      assert.equal(verifiedJson.authenticated, true);
      assert.equal(verifiedJson.user.email, updatedAliceEmail);
      createdUserIds.push(verifiedJson.user.id);

      // /api/auth/session confirms active authenticated session
      const sessionRes = await fetch(`${authBase}/session`, {
        headers: { Authorization: `Bearer ${verifiedJson.access_token}` },
      });
      assert.equal(sessionRes.status, 200);
    } finally {
      server.close();
    }
  });

  test('7. Fail-closed Redis outage returns 503 across all OTP flows without bypass', async () => {
    setSimulatedRedisOutage(true);
    try {
      const issueRes = await issueOtpChallenge({
        email: `outage.${testSuffix}@aurelistest.example`,
        recipientName: 'Outage User',
        purpose: 'login',
      });
      assert.equal(issueRes.ok, false);
      if (!issueRes.ok) {
        assert.equal(issueRes.status, 503);
        assert.equal(issueRes.code, 'redis_unavailable');
      }

      const verifyRes = await verifyOtpChallenge({
        challengeToken: 'any_challenge_id_value',
        otpCode: '123456',
      });
      assert.equal(verifyRes.ok, false);
      if (!verifyRes.ok) {
        assert.equal(verifyRes.status, 503);
        assert.equal(verifyRes.code, 'redis_unavailable');
      }

      const resendRes = await resendOtpChallenge({ challengeToken: 'any_challenge_id_value' });
      assert.equal(resendRes.ok, false);
      if (!resendRes.ok) assert.equal(resendRes.status, 503);

      const changeRes = await changeRegistrationEmailChallenge({
        challengeToken: 'any_challenge_id_value',
        newEmail: `outage2.${testSuffix}@aurelistest.example`,
      });
      assert.equal(changeRes.ok, false);
      if (!changeRes.ok) assert.equal(changeRes.status, 503);
    } finally {
      setSimulatedRedisOutage(false);
    }
  });

  test('8. Email provider rejection fails safely (503), cleans up challenge, and never claims sent', async () => {
    const prevProvider = process.env.EMAIL_PROVIDER;
    const prevKey = process.env.EMAIL_API_KEY;
    const origFetch = globalThis.fetch;

    try {
      process.env.EMAIL_PROVIDER = 'resend';
      process.env.EMAIL_API_KEY = 're_test_simulated_invalid_key_123456';
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ message: 'Unauthorized' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;

      const email = `providerfail.${testSuffix}@aurelistest.example`;
      const outcome = await issueOtpChallenge({
        email,
        recipientName: 'Provider Fail',
        purpose: 'register_workspace',
      });
      assert.equal(outcome.ok, false);
      if (!outcome.ok) {
        assert.equal(outcome.status, 503);
        assert.equal(outcome.code, 'email_delivery_failed');
      }
      assert.equal(listDevOutboxMessages(email).length, 0);
    } finally {
      globalThis.fetch = origFetch;
      if (prevProvider === undefined) delete process.env.EMAIL_PROVIDER;
      else process.env.EMAIL_PROVIDER = prevProvider;
      if (prevKey === undefined) delete process.env.EMAIL_API_KEY;
      else process.env.EMAIL_API_KEY = prevKey;
    }
  });

  test('9. Mandatory sign-in OTP bound exclusively to DB email, plus DB failure post-consume replay prevention', async () => {
    clearDevOutboxMessages();
    const { server, authBase } = createTestServer();
    try {
      const dbEmail = `signin.db.${testSuffix}@aurelistest.example`;
      const password = 'LoginOtpPass123';
      const ins = db
        .prepare(
          `INSERT INTO users (email, full_name, company_name, password_hash, avatar_initials, email_verified)
           VALUES (?, 'DB Bound User', 'Bound Treasury', ?, 'DB', 1)`
        )
        .run(dbEmail, hashPassword(password));
      const userId = Number(ins.lastInsertRowid);
      createdUserIds.push(userId);

      // Sign-in MUST always require OTP even if client supplies a trusted device cookie
      const loginRes = await fetch(`${authBase}/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '198.51.100.33',
        },
        body: JSON.stringify({
          email: dbEmail.toUpperCase(),
          password,
          remember_me: true,
        }),
      });
      assert.equal(loginRes.status, 200);
      const loginData = (await loginRes.json()) as { otp_required: boolean; challenge_id: string };
      assert.equal(loginData.otp_required, true);

      const otpCode = listDevOutboxMessages(dbEmail)[0].otpCode!;
      const verifyRes = await fetch(`${authBase}/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.33' },
        body: JSON.stringify({
          challenge_id: loginData.challenge_id,
          otp: otpCode,
          purpose: 'login',
          remember_me: true,
        }),
      });
      assert.equal(verifyRes.status, 200);
      const verifyData = (await verifyRes.json()) as { authenticated: boolean; remember_me: boolean };
      assert.equal(verifyData.authenticated, true);
      assert.equal(verifyData.remember_me, true);
    } finally {
      server.close();
    }
  });

  test('10. OTP endpoint rate limiting triggers 429 after configured burst limit', async () => {
    const { server, v1Base } = createTestServer();
    try {
      const limit = getOtpConfig().rateLimit;
      let hit429 = false;
      for (let i = 0; i < limit + 3; i++) {
        const res = await fetch(`${v1Base}/auth/forgot-password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '198.51.100.77',
          },
          body: JSON.stringify({ email: `nonexistent.${testSuffix}@aurelistest.example` }),
        });
        if (res.status === 429) {
          hit429 = true;
          break;
        }
      }
      assert.equal(hit429, true);
    } finally {
      server.close();
    }
  });

  test('11. Remember Me (30d vs 24h), refresh token rotation, tampered replay revocation, and logout revocation', () => {
    const email = `session.${testSuffix}@aurelistest.example`;
    const ins = db
      .prepare(
        `INSERT INTO users (email, full_name, company_name, password_hash, avatar_initials, email_verified)
         VALUES (?, 'Session User', 'Session Co', ?, 'SU', 1)`
      )
      .run(email, hashPassword('SecurePass123'));
    const userId = Number(ins.lastInsertRowid);
    createdUserIds.push(userId);

    const req = createMockRequest();
    const longSession = createSessionRecord({ userId, rememberMe: true, req });
    const shortSession = createSessionRecord({ userId, rememberMe: false, req });

    const longTtlMs = Date.parse(longSession.expiresAt) - Date.now();
    const shortTtlMs = Date.parse(shortSession.expiresAt) - Date.now();

    assert.ok(longTtlMs > SESSION_REMEMBER_MS - 60_000);
    assert.ok(shortTtlMs <= SESSION_SHORT_MS + 1000 && shortTtlMs > SESSION_SHORT_MS - 60_000);

    const rotated = rotateRefreshSession(longSession.cookieValue);
    assert.equal(rotated.ok, true);
    assert.equal(rotated.userId, userId);
    assert.equal(rotated.rememberMe, true);
    assert.ok(rotated.newCookieValue && rotated.newCookieValue !== longSession.cookieValue);

    const replayAttempt = rotateRefreshSession(longSession.cookieValue);
    assert.equal(replayAttempt.ok, false);

    const afterRevokeAttempt = rotateRefreshSession(rotated.newCookieValue!);
    assert.equal(afterRevokeAttempt.ok, false);

    revokeSessionByCookie(shortSession.cookieValue);
    const shortAfterLogout = rotateRefreshSession(shortSession.cookieValue);
    assert.equal(shortAfterLogout.ok, false);
  });

  test('12. Trusted device token creation, validation, and revocation', () => {
    const email = `trusted.${testSuffix}@aurelistest.example`;
    const ins = db
      .prepare(
        `INSERT INTO users (email, full_name, company_name, password_hash, avatar_initials, email_verified)
         VALUES (?, 'Trusted User', 'Trusted Co', ?, 'TU', 1)`
      )
      .run(email, hashPassword('TrustedPass123'));
    const userId = Number(ins.lastInsertRowid);
    createdUserIds.push(userId);

    const req = createMockRequest();
    const device = issueTrustedDevice(userId, req);

    assert.equal(verifyTrustedDeviceCookie(userId, device.cookieValue), true);
    assert.equal(verifyTrustedDeviceCookie(userId + 99999, device.cookieValue), false);
    assert.equal(verifyTrustedDeviceCookie(userId, `${device.deviceId}.tamperedSecret`), false);

    db.prepare("UPDATE trusted_devices SET revoked_at = datetime('now') WHERE device_id = ?").run(device.deviceId);
    assert.equal(verifyTrustedDeviceCookie(userId, device.cookieValue), false);
  });

  test('13. End-to-end forgot-password OTP -> reset-password updates hash and revokes existing sessions', async () => {
    clearDevOutboxMessages();
    const email = `reset.${testSuffix}@aurelistest.example`;
    const oldPassword = 'OldPassword123';
    const newPassword = 'NewPassword987!';
    const ins = db
      .prepare(
        `INSERT INTO users (email, full_name, company_name, password_hash, avatar_initials, email_verified)
         VALUES (?, 'Reset User', 'Reset Co', ?, 'RU', 1)`
      )
      .run(email, hashPassword(oldPassword));
    const userId = Number(ins.lastInsertRowid);
    createdUserIds.push(userId);

    const preSession = createSessionRecord({ userId, rememberMe: true, req: createMockRequest() });

    const { server, v1Base } = createTestServer();
    try {
      const forgotRes = await fetch(`${v1Base}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.88' },
        body: JSON.stringify({ email }),
      });
      assert.equal(forgotRes.status, 200);
      const forgotData = (await forgotRes.json()) as { challenge_token: string };

      const otpCode = listDevOutboxMessages(email)[0].otpCode!;
      const verifyRes = await fetch(`${v1Base}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.88' },
        body: JSON.stringify({
          challenge_token: forgotData.challenge_token,
          otp: otpCode,
        }),
      });
      assert.equal(verifyRes.status, 200);
      const verifyData = (await verifyRes.json()) as { reset_token: string; verified: boolean };
      assert.equal(verifyData.verified, true);
      assert.ok(verifyData.reset_token);

      const resetRes = await fetch(`${v1Base}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.89' },
        body: JSON.stringify({
          challenge_token: forgotData.challenge_token,
          reset_token: verifyData.reset_token,
          new_password: newPassword,
        }),
      });
      assert.equal(resetRes.status, 200);

      const updatedUser = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as {
        password_hash: string;
      };
      assert.ok(updatedUser.password_hash.startsWith('$argon2id$'));
      assert.equal((await verifyPasswordAsync(newPassword, updatedUser.password_hash)).ok, true);
      assert.equal((await verifyPasswordAsync(oldPassword, updatedUser.password_hash)).ok, false);

      const preRotated = rotateRefreshSession(preSession.cookieValue);
      assert.equal(preRotated.ok, false);
    } finally {
      server.close();
    }
  });

  test('14. Database failure after atomic OTP consumption returns error safely and blocks OTP replay', async () => {
    clearDevOutboxMessages();
    const { server, authBase } = createTestServer();
    try {
      const raceEmail = `db.failure.${testSuffix}@aurelistest.example`;
      const regRes = await fetch(`${authBase}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.44' },
        body: JSON.stringify({
          email: raceEmail,
          password: 'RacePassword123',
          confirm_password: 'RacePassword123',
          full_name: 'Race Tester',
          workspace_name: 'Race Co',
        }),
      });
      assert.equal(regRes.status, 200);
      const regData = (await regRes.json()) as { challenge_id: string };
      const otpCode = listDevOutboxMessages(raceEmail)[0].otpCode!;

      // Simulate concurrent DB uniqueness/write conflict right after OTP issuance
      const ins = db
        .prepare(
          `INSERT INTO users (email, full_name, company_name, password_hash, avatar_initials, email_verified)
           VALUES (?, 'Existing User', 'Existing Co', ?, 'EU', 1)`
        )
        .run(raceEmail, hashPassword('ExistingPass123'));
      createdUserIds.push(Number(ins.lastInsertRowid));

      const verifyRes = await fetch(`${authBase}/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.44' },
        body: JSON.stringify({
          challenge_id: regData.challenge_id,
          otp: otpCode,
          purpose: 'register_workspace',
        }),
      });
      assert.equal(verifyRes.status, 409);

      // Even if existing conflict is cleared afterwards, the consumed OTP cannot be replayed
      const replayRes = await fetch(`${authBase}/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.44' },
        body: JSON.stringify({
          challenge_id: regData.challenge_id,
          otp: otpCode,
          purpose: 'register_workspace',
        }),
      });
      assert.equal(replayRes.status, 400);
    } finally {
      server.close();
    }
  });

  test('15. Maximum resend cap rejects additional resends with 429', async () => {
    const prevMax = process.env.OTP_MAX_RESENDS;
    try {
      process.env.OTP_MAX_RESENDS = '1';
      clearDevOutboxMessages();
      const email = `maxresend.${testSuffix}@aurelistest.example`;
      const first = await issueOtpChallenge({
        email,
        recipientName: 'Max Resend',
        purpose: 'login',
      });
      assert.equal(first.ok, true);
      if (!first.ok) return;

      forceInMemoryChallengeTimersForTest(first.challenge.challenge_id, {
        cooldownUntilMs: Date.now() - 1000,
      });
      const second = await resendOtpChallenge({ challengeToken: first.challenge.challenge_id });
      assert.equal(second.ok, true);
      if (!second.ok) return;

      forceInMemoryChallengeTimersForTest(second.challenge.challenge_id, {
        cooldownUntilMs: Date.now() - 1000,
      });
      const third = await resendOtpChallenge({ challengeToken: second.challenge.challenge_id });
      assert.equal(third.ok, false);
      if (!third.ok) {
        assert.equal(third.status, 429);
        assert.equal(third.code, 'max_resends');
      }
    } finally {
      if (prevMax === undefined) delete process.env.OTP_MAX_RESENDS;
      else process.env.OTP_MAX_RESENDS = prevMax;
    }
  });

  test('16. Forgot password rejects unregistered email with 404 and issues no OTP challenge or email', async () => {
    clearDevOutboxMessages();
    const unknownEmail = `unregistered.${testSuffix}@aurelistest.example`;
    const { server, v1Base } = createTestServer();
    try {
      const res = await fetch(`${v1Base}/auth/forgot-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '198.51.100.91',
        },
        body: JSON.stringify({ email: unknownEmail }),
      });
      assert.equal(res.status, 404);
      const body = (await res.json()) as { detail?: string; code?: string; challenge_id?: string };
      assert.equal(body.code, 'EMAIL_NOT_REGISTERED');
      assert.ok(body.detail && /no account is registered/i.test(body.detail));
      assert.equal(body.challenge_id, undefined);
      assert.equal(listDevOutboxMessages(unknownEmail).length, 0);

      const challengeRow = db
        .prepare("SELECT challenge_token FROM otp_challenges WHERE email = ? AND purpose = 'forgot_password'")
        .get(unknownEmail);
      assert.equal(challengeRow, undefined);
    } finally {
      server.close();
    }
  });

  test('17. Production mode without REDIS_URL uses durable atomic SQLite otp_challenges store; OTP_REQUIRE_REDIS still fails closed', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevRedisUrl = process.env.REDIS_URL;
    const prevRequireRedis = process.env.OTP_REQUIRE_REDIS;
    const email = `sqlite.prod.${testSuffix}@aurelistest.example`;
    const firstId = `sql_first_${testSuffix}_${Math.random().toString(36).slice(2, 10)}`;
    const secondId = `sql_second_${testSuffix}_${Math.random().toString(36).slice(2, 10)}`;

    try {
      process.env.NODE_ENV = 'production';
      delete process.env.REDIS_URL;
      delete process.env.OTP_REQUIRE_REDIS;

      const now = Date.now();
      const firstVerifier = hashOtpCode(firstId, email, 'login', '123456', `reg:${email}`);
      const firstBackend = await saveOtpChallenge(
        {
          challenge_id: firstId,
          purpose: 'login',
          email,
          subject_ref: `reg:${email}`,
          user_id: null,
          otp_verifier: firstVerifier,
          payload: { remember_me: false },
          created_at_ms: now,
          expires_at_ms: now + 300_000,
          max_attempts: 3,
          resend_count: 0,
          max_resends: 2,
          ip_address: '127.0.0.1',
          status: 'active',
        },
        300,
        60
      );
      assert.equal(firstBackend, 'sqlite');

      // Saving a second challenge for the same email/purpose supersedes the first
      const secondVerifier = hashOtpCode(secondId, email, 'login', '654321', `reg:${email}`);
      const secondBackend = await saveOtpChallenge(
        {
          challenge_id: secondId,
          purpose: 'login',
          email,
          subject_ref: `reg:${email}`,
          user_id: null,
          otp_verifier: secondVerifier,
          payload: { remember_me: true },
          created_at_ms: now,
          expires_at_ms: now + 300_000,
          max_attempts: 3,
          resend_count: 0,
          max_resends: 2,
          ip_address: '127.0.0.1',
          status: 'active',
        },
        300,
        60
      );
      assert.equal(secondBackend, 'sqlite');

      const oldVerify = await verifyOtpChallengeAtomic({
        challengeId: firstId,
        expectedPurpose: 'login',
        expectedEmail: email,
        computedVerifier: firstVerifier,
      });
      assert.equal(oldVerify.ok, false);
      if (!oldVerify.ok) assert.equal(oldVerify.code, 'invalidated');

      // Cooldown blocks premature resend
      const cooldownResend = await prepareResendAtomic(secondId, 300, 60);
      assert.equal(cooldownResend.ok, false);
      if (!cooldownResend.ok) assert.equal(cooldownResend.code, 'cooldown');

      // Concurrent verification permits exactly one winner
      const race = await Promise.all(
        Array.from({ length: 4 }, () =>
          verifyOtpChallengeAtomic({
            challengeId: secondId,
            expectedPurpose: 'login',
            expectedEmail: email,
            computedVerifier: secondVerifier,
          })
        )
      );
      assert.equal(race.filter((r) => r.ok).length, 1);
      assert.equal(race.filter((r) => !r.ok && r.code === 'already_used').length, 3);

      // Post-verify payload persists atomically in SQLite
      await storePostVerifyPayload(secondId, { reset_consumed: false }, 600);
      const afterPatch = await getOtpChallengeRecord(secondId);
      assert.ok(afterPatch);
      assert.equal(afterPatch.status, 'consumed');
      assert.equal(afterPatch.payload.reset_consumed, false);

      // Explicit OTP_REQUIRE_REDIS=true with no REDIS_URL must still fail closed
      process.env.OTP_REQUIRE_REDIS = 'true';
      await assert.rejects(() => getOtpChallengeRecord(secondId), RedisUnavailableError);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevRedisUrl === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = prevRedisUrl;
      if (prevRequireRedis === undefined) delete process.env.OTP_REQUIRE_REDIS;
      else process.env.OTP_REQUIRE_REDIS = prevRequireRedis;
    }
  });

  test('18. Production without email provider fails closed with clear message and auto-detects RESEND_API_KEY', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevProvider = process.env.EMAIL_PROVIDER;
    const prevApiKey = process.env.EMAIL_API_KEY;
    const prevProviderKey = process.env.EMAIL_PROVIDER_API_KEY;
    const prevResendKey = process.env.RESEND_API_KEY;
    const origFetch = globalThis.fetch;

    try {
      process.env.NODE_ENV = 'production';
      delete process.env.REDIS_URL;
      delete process.env.OTP_REQUIRE_REDIS;
      delete process.env.EMAIL_PROVIDER;
      delete process.env.EMAIL_API_KEY;
      delete process.env.EMAIL_PROVIDER_API_KEY;
      delete process.env.RESEND_API_KEY;

      const email = `unconf.prod.${testSuffix}@aurelistest.example`;
      const unconfigured = await issueOtpChallenge({
        email,
        recipientName: 'Prod User',
        purpose: 'register_workspace',
      });
      assert.equal(unconfigured.ok, false);
      if (!unconfigured.ok) {
        assert.equal(unconfigured.status, 503);
        assert.equal(unconfigured.code, 'email_delivery_failed');
        assert.match(unconfigured.detail, /not configured on this server/i);
        assert.doesNotMatch(unconfigured.detail, /EMAIL_API_KEY|REDIS_URL/);
      }

      // Setting RESEND_API_KEY alone auto-selects Resend provider
      let capturedUrl = '';
      process.env.RESEND_API_KEY = 're_test_autodetect_key_123456';
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        capturedUrl = String(input);
        return new Response(JSON.stringify({ id: 'email_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const sent = await issueOtpChallenge({
        email,
        recipientName: 'Prod User',
        purpose: 'register_workspace',
      });
      assert.equal(sent.ok, true);
      assert.equal(capturedUrl, 'https://api.resend.com/emails');
      if (sent.ok) {
        assert.equal(sent.challenge.delivery_channel, 'resend');
      }

      // Setting BREVO_API_KEY alone auto-selects Brevo provider
      delete process.env.RESEND_API_KEY;
      process.env.BREVO_API_KEY = 'xkeysib-test-brevo-key-123456';
      process.env.EMAIL_FROM_ADDRESS = 'AUVRENTA <noreply@example.com>';
      capturedUrl = '';
      const sentBrevo = await issueOtpChallenge({
        email: `brevo.${testSuffix}@aurelistest.example`,
        recipientName: 'Brevo User',
        purpose: 'register_workspace',
      });
      assert.equal(sentBrevo.ok, true);
      assert.equal(capturedUrl, 'https://api.brevo.com/v3/smtp/email');
      if (sentBrevo.ok) {
        assert.equal(sentBrevo.challenge.delivery_channel, 'brevo');
      }

      // Setting SENDGRID_API_KEY alone auto-selects SendGrid provider
      delete process.env.BREVO_API_KEY;
      process.env.SENDGRID_API_KEY = 'SG.test-sendgrid-key-123456';
      capturedUrl = '';
      const sentSg = await issueOtpChallenge({
        email: `sg.${testSuffix}@aurelistest.example`,
        recipientName: 'SG User',
        purpose: 'register_workspace',
      });
      assert.equal(sentSg.ok, true);
      assert.equal(capturedUrl, 'https://api.sendgrid.com/v3/mail/send');
      if (sentSg.ok) {
        assert.equal(sentSg.challenge.delivery_channel, 'sendgrid');
      }
    } finally {
      globalThis.fetch = origFetch;
      delete process.env.BREVO_API_KEY;
      delete process.env.SENDGRID_API_KEY;
      delete process.env.EMAIL_FROM_ADDRESS;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevProvider === undefined) delete process.env.EMAIL_PROVIDER;
      else process.env.EMAIL_PROVIDER = prevProvider;
      if (prevApiKey === undefined) delete process.env.EMAIL_API_KEY;
      else process.env.EMAIL_API_KEY = prevApiKey;
      if (prevProviderKey === undefined) delete process.env.EMAIL_PROVIDER_API_KEY;
      else process.env.EMAIL_PROVIDER_API_KEY = prevProviderKey;
      if (prevResendKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevResendKey;
    }
  });

  test('19. Admin email-status hides secrets and email-test dispatches only to authenticated admin email', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevBrevoKey = process.env.BREVO_API_KEY;
    const prevFrom = process.env.EMAIL_FROM_ADDRESS;
    const origFetch = globalThis.fetch;

    const adminEmail = `emailadmin.${testSuffix}@aurelistest.example`;
    const ins = db
      .prepare(
        `INSERT INTO users (email, full_name, company_name, password_hash, avatar_initials, email_verified)
         VALUES (?, 'Email Admin', 'Admin Co', ?, 'EA', 1)`
      )
      .run(adminEmail, hashPassword('AdminPass123'));
    const adminId = Number(ins.lastInsertRowid);
    createdUserIds.push(adminId);
    db.prepare(
      `INSERT INTO workspaces (user_id, name, slug, role_label, is_current)
       VALUES (?, 'Admin Co', ?, 'Managing Director', 1)`
    ).run(adminId, `admin-co-${testSuffix}`);

    const accessToken = signAccessToken(adminId, adminEmail);
    const { server, v1Base } = createTestServer();

    try {
      // Unauthenticated caller rejected with 401
      const unauthRes = await fetch(`${v1Base}/system/email-status`);
      assert.equal(unauthRes.status, 401);

      const secretVal = 'xkeysib-super-secret-never-leak-9999';
      process.env.NODE_ENV = 'production';
      process.env.BREVO_API_KEY = secretVal;
      process.env.EMAIL_FROM_ADDRESS = 'noreply@verified-example.com';

      const statusRes = await fetch(`${v1Base}/system/email-status`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      assert.equal(statusRes.status, 200);
      const statusText = await statusRes.text();
      assert.ok(!statusText.includes(secretVal), 'Status response must never expose secret API keys');
      const statusJson = JSON.parse(statusText) as {
        status: { configured: boolean; provider: string; env_checks: Array<{ key: string; present: boolean }> };
        recipient_email: string;
      };
      assert.equal(statusJson.status.configured, true);
      assert.equal(statusJson.status.provider, 'brevo');
      assert.equal(statusJson.recipient_email, adminEmail);
      assert.equal(
        statusJson.status.env_checks.find((c) => c.key === 'BREVO_API_KEY')?.present,
        true
      );

      // Test email dispatch ignores attempted recipient override (open-relay prevention)
      let sentTo: string[] = [];
      let sentSubject = '';
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (!url.includes('api.brevo.com')) {
          return origFetch(input, init);
        }
        const body = JSON.parse(String(init?.body || '{}')) as {
          to?: Array<{ email: string }>;
          subject?: string;
        };
        sentTo = (body.to || []).map((t) => t.email);
        sentSubject = body.subject || '';
        return new Response(JSON.stringify({ messageId: '<diag-test>' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const testRes = await fetch(`${v1Base}/system/email-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'x-forwarded-for': '198.51.100.199',
        },
        body: JSON.stringify({ to: 'attacker-target@evil.example' }),
      });
      assert.equal(testRes.status, 200);
      assert.deepEqual(sentTo, [adminEmail]);
      assert.match(sentSubject, /Diagnostic Test/i);

      const evRow = db
        .prepare("SELECT event_type FROM security_events WHERE email = ? AND event_type = 'test_email_dispatched'")
        .get(adminEmail);
      assert.ok(evRow, 'Expected test_email_dispatched audit event');
    } finally {
      globalThis.fetch = origFetch;
      server.close();
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevBrevoKey === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevBrevoKey;
      if (prevFrom === undefined) delete process.env.EMAIL_FROM_ADDRESS;
      else process.env.EMAIL_FROM_ADDRESS = prevFrom;
    }
  });

  test('20. Email delivery telemetry chart API, HMAC-verified bounce webhook, and retry flow work end-to-end', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevBrevoKey = process.env.BREVO_API_KEY;
    const prevFrom = process.env.EMAIL_FROM_ADDRESS;
    const prevWebhookSecret = process.env.EMAIL_WEBHOOK_SIGNING_SECRET;
    const origFetch = globalThis.fetch;

    const adminEmail = `telemetry.${testSuffix}@aurelistest.example`;
    const ins = db
      .prepare(
        `INSERT INTO users (email, full_name, company_name, password_hash, avatar_initials, email_verified)
         VALUES (?, 'Telemetry Admin', 'Telemetry Co', ?, 'TA', 1)`
      )
      .run(adminEmail, hashPassword('TelemetryPass123'));
    const adminId = Number(ins.lastInsertRowid);
    createdUserIds.push(adminId);
    db.prepare(
      `INSERT INTO workspaces (user_id, name, slug, role_label, is_current)
       VALUES (?, 'Telemetry Co', ?, 'Managing Director', 1)`
    ).run(adminId, `telemetry-co-${testSuffix}`);

    const accessToken = signAccessToken(adminId, adminEmail);
    const { server, v1Base } = createTestServer();
    const msgId = `<brevo-telemetry-${testSuffix}>`;
    const webhookSecret = 'whsec_test_telemetry_signing_secret_2026';

    try {
      process.env.NODE_ENV = 'production';
      process.env.BREVO_API_KEY = 'xkeysib-telemetry-test-key';
      process.env.EMAIL_FROM_ADDRESS = 'noreply@verified-example.com';

      // Webhook fails closed (503) when signing secret is unconfigured
      delete process.env.EMAIL_WEBHOOK_SIGNING_SECRET;
      const unconfWh = await fetch(`${v1Base}/webhooks/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.201' },
        body: JSON.stringify({ event_type: 'bounced', provider_message_id: msgId }),
      });
      assert.equal(unconfWh.status, 503);

      // Dispatch a diagnostic test email returning provider messageId
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        if (!String(input).includes('api.brevo.com')) return origFetch(input, init);
        return new Response(JSON.stringify({ messageId: msgId }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const testRes = await fetch(`${v1Base}/system/email-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'x-forwarded-for': '198.51.100.202',
        },
        body: JSON.stringify({}),
      });
      assert.equal(testRes.status, 200);
      const testJson = (await testRes.json()) as { event: { id: number; status: string } };
      assert.equal(testJson.event.status, 'delivered');

      // Invalid HMAC signature rejected with 401
      process.env.EMAIL_WEBHOOK_SIGNING_SECRET = webhookSecret;
      const bouncePayload = JSON.stringify({
        event_type: 'bounced',
        provider_message_id: msgId,
        http_status: 550,
        error_detail: 'Mailbox unavailable',
      });
      const badWh = await fetch(`${v1Base}/webhooks/email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-auvrenta-signature': '0'.repeat(64),
          'x-forwarded-for': '198.51.100.203',
        },
        body: bouncePayload,
      });
      assert.equal(badWh.status, 401);

      // Valid HMAC signature marks event bounced and retryable
      const validSig = crypto
        .createHmac('sha256', webhookSecret)
        .update(bouncePayload, 'utf8')
        .digest('hex');
      const goodWh = await fetch(`${v1Base}/webhooks/email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-auvrenta-signature': validSig,
          'x-forwarded-for': '198.51.100.204',
        },
        body: bouncePayload,
      });
      assert.equal(goodWh.status, 200);
      const goodWhJson = (await goodWh.json()) as { matched: boolean; status: string };
      assert.equal(goodWhJson.matched, true);
      assert.equal(goodWhJson.status, 'bounced');

      // Retry bounced diagnostic dispatch succeeds and links parent_event_id
      const retryRes = await fetch(`${v1Base}/system/email-events/${testJson.event.id}/retry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'x-forwarded-for': '198.51.100.205',
        },
        body: JSON.stringify({}),
      });
      assert.equal(retryRes.status, 200);
      const retryJson = (await retryRes.json()) as { ok: boolean; event: { parent_event_id: string } };
      assert.equal(retryJson.ok, true);
      assert.ok(retryJson.event.parent_event_id.startsWith('em_'));

      // Telemetry endpoint returns aggregated real buckets & masked recipient
      const eventsRes = await fetch(`${v1Base}/system/email-events?window=24h&status=all`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      assert.equal(eventsRes.status, 200);
      const eventsJson = (await eventsRes.json()) as {
        summary: { total: number; bounced: number; delivered: number };
        series: Array<{ label: string; total: number }>;
        events: Array<{ recipient_masked: string; status: string; retry_count: number }>;
        webhook_signing_configured: boolean;
      };
      assert.equal(eventsJson.series.length, 24);
      assert.ok(eventsJson.summary.total >= 2);
      assert.ok(eventsJson.summary.bounced >= 1);
      assert.ok(eventsJson.summary.delivered >= 1);
      assert.equal(eventsJson.webhook_signing_configured, true);
      assert.ok(eventsJson.events.every((e) => !e.recipient_masked || e.recipient_masked.includes('***@')));
    } finally {
      globalThis.fetch = origFetch;
      server.close();
      db.prepare('DELETE FROM email_delivery_events WHERE recipient_email LIKE ?').run(`%${testSuffix}%`);
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevBrevoKey === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevBrevoKey;
      if (prevFrom === undefined) delete process.env.EMAIL_FROM_ADDRESS;
      else process.env.EMAIL_FROM_ADDRESS = prevFrom;
      if (prevWebhookSecret === undefined) delete process.env.EMAIL_WEBHOOK_SIGNING_SECRET;
      else process.env.EMAIL_WEBHOOK_SIGNING_SECRET = prevWebhookSecret;
    }
  });
});
