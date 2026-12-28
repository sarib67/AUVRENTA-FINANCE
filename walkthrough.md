# Security Summary

**Reviewed Files**: 42
**Issues Resolved**: 26

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Raw-Body Webhook Signature Verification | `server.ts`, `server/routes/paymentsRoutes.ts` | 80, 1639 | Payment webhooks verified HMAC-SHA256 against re-serialized `JSON.stringify(req.body)` instead of exact raw request bytes, risking false rejections or canonicalization mismatches. | High | Fixed | Captured exact UTF-8 request bytes in `req.rawBody` via `express.json({ verify })` and verified HMAC-SHA256 directly against `req.rawBody`, with `webhook_signature_rejected` audit logging. |
| Role Self-Escalation via Profile Update | `server/routes/api.ts` | 1074, 4125 | `PUT /api/v1/users/profile` allowed editing the `role` field freely, and Geo-BI authorization checks fell back to `req.user.role` when workspace `role_label` was absent. | High | Fixed | Blocked unauthorized transitions to privileged roles in `PUT /api/v1/users/profile` (403 + `role_escalation_blocked` audit event) and enforced workspace-scoped `workspace?.role_label` only on all `/locations*` gates. |
| Missing Suspicious Login Detection & Alerts | `server/routes/api.ts` | 491, 690 | Failed logins were logged, but repeated failed attempts and logins from new devices/IPs did not trigger an alert notification or email. | High | Fixed | Added brute-force detection (5 failed attempts within 15 minutes logs `suspicious_login_attempts`, creates a security notification, and sends an alert email) and new-device/IP login detection after OTP verification (`suspicious_login_detected` + alert email & notification). |
| Missing Global API Rate Limit & Refresh/Webhook Limits | `server/routes/api.ts`, `server/routes/paymentsRoutes.ts` | 193, 980, 1623 | Auth/OTP/AI routes were rate-limited, but general `/api/v1/*` routes, `/auth/refresh`, `/auth/logout`, and `/webhooks/payments/:provider` had no dedicated limiter. | Medium | Fixed | Added a global API limiter (`240 req/min/IP`, excluding `/health`), applied `authRateLimiter` to `/auth/refresh` and `/auth/logout`, and applied `webhookRateLimiter` (`60 req/min/IP`) to provider webhooks. |
| PDF Upload Content & Filename Validation | `server/routes/api.ts` | 5663 | `POST /api/v1/gmail/parse-documents` checked only max string length on `pdf_base64` with no base64, decoded byte size, `%PDF-` magic-byte, or filename sanitization checks. | Medium | Fixed | Enforced strict base64 syntax, 3.3 MB decoded byte limit (`413`), `%PDF-` magic-byte validation (`422`), and sanitized attachment filenames to strip path separators and control characters. |
| Unhandled Error & Stack Trace Exposure | `server.ts`, `server/routes/api.ts` | 171, 3000, 5600 | Express lacked a final JSON error handler (exposing default HTML errors on malformed JSON), and three AI catch blocks echoed raw upstream SDK error strings to clients. | Medium | Fixed | Added a final error handler returning clean JSON (`400` malformed JSON, `413` oversized payload, generic `500` with no stack trace), blocked direct dotfile/DB paths (`404`), and sanitized all AI upstream error messages. |
| Optional `X-Frame-Options` & Hardening Header | `server/middleware/security.ts` | 92 | Standalone production deployments had CSP `frame-ancestors` without an optional `X-Frame-Options` toggle or `X-Permitted-Cross-Domain-Policies`. | Low | Fixed | Added `X-Permitted-Cross-Domain-Policies: none` globally and `X-Frame-Options: SAMEORIGIN` when `ENFORCE_X_FRAME_OPTIONS=true` (keeping embedded preview iframes working by default via CSP `frame-ancestors`). |
| Payment Creation Amount Bound | `server/routes/api.ts` | 1764 | `paymentCreateSchema.amount_cents` checked positive integers without an upper bound matching the payment lifecycle schema. | Low | Fixed | Added `.max(100_000_000_000)` matching `server/routes/paymentsRoutes.ts`. |
| Unused Package Cleanup | `package.json`, `vite.config.ts` | 20, 30, 61 | Legacy `leaflet` and `@types/leaflet` remained installed with a dead Vite manual chunk rule after migrating maps to Google Maps. | Low | Fixed | Removed `leaflet`, `@types/leaflet`, and the dead `vendor-leaflet` chunk rule. |
| Cross-Account Transaction Access | `server/routes/api.ts` | 1341 | Transaction updates accepted cross-tenant account references and lacked strict positive-integer identifier validation. | High | Fixed | Added strict `parsePositiveIntId` checks and verified both the existing transaction and target `account_id` belong to `req.user.id` inside a rollback-protected transaction. |
| Insufficient Balance Disbursement | `server/routes/api.ts` | 1533 | Outbound payments and transfers could proceed against frozen/closed accounts or when source funds were lower than the transfer amount. | High | Fixed | Enforced `status === 'active'` on source accounts, blocked closed/identical destination accounts, and rejected immediate disbursements when `balance_cents < amount_cents`. |
| Multi-Tenant Analytics Isolation | `server/routes/api.ts` | 3005 | Platform telemetry queries needed strict user scoping and consent checks before returning route metrics. | High | Fixed | Scoped telemetry aggregations to `req.user.id` and required explicit analytics consent before recording browser route events. |
| Consent Bypass via Profile Update | `server/routes/api.ts` | 789 | Accepting AI sharing preferences directly in the general profile update payload risked bypassing privacy audit trails. | Medium | Fixed | Removed `ai_consent_enabled` from `updateProfileSchema` so consent toggles flow solely through `/api/v1/privacy/consent` with timestamped audit entries. |
| Cross-Origin Response Caching & CORS Ordering | `server.ts` | 115 | Rejected cross-origin requests could bypass no-store response headers if CORS ran prior to cache-control enforcement. | Medium | Fixed | Mounted `apiNoStoreMiddleware` ahead of `corsMiddleware` on `/api/v1` and restricted cross-origin requests via `isAllowedRequestOrigin`. |
| Unauthenticated / Deactivated WebSocket Access | `server/ws.ts` | 34 | WebSocket handshakes needed origin validation alongside real-time user status verification. | High | Fixed | Validated handshake `Origin` headers against `isAllowedRequestOrigin` and closed connections (`4001`) if the user record is missing or deactivated. |
| XML Sitemap & Host Redirect Injection | `server.ts` | 85 | Public `Host` headers and XML sitemap strings needed canonical sanitization before building redirect or `<loc>` URLs. | Medium | Fixed | Added `sanitizeHostHeader` for HTTPS redirects and `sitemap.xml`/`robots.txt` URLs, and XML-escaped `<loc>` output with `escapeXml`. |
| Spreadsheet CSV Formula Injection | `src/utils/finance.ts` | 212 | Exported transaction descriptions starting with `=`, `+`, `-`, or `@` could execute as formulas in desktop spreadsheet tools. | Medium | Fixed | Prefixed non-numeric formula-leading CSV cells with a single apostrophe (`'`) while preserving signed negative currency amounts. |
| Legacy Secret Key Default | `backend/app/core/config.py` | 24 | Reference FastAPI configuration shipped with a static placeholder secret string in source defaults. | High | Fixed | Replaced static runtime fallback with an ephemeral cryptographic dev secret and raised a startup error if `ENVIRONMENT=production` uses a weak or missing `JWT_SECRET_KEY`. |
| Stale Chunk Reload Loop Risk | `src/utils/chunkRecovery.ts` | 156 | Missing or restricted `sessionStorage` could allow automatic reloads without persisting a 10-second cooldown timestamp. | Medium | Fixed | Required readable/writable `sessionStorage` before triggering an automatic reload; otherwise suppresses reload and displays the manual recovery UI. |
| Unconsented Telemetry & AI Ledger Leakage | `src/utils/analytics.ts` | 48 | Telemetry and external AI assistant requests needed hard opt-in gates so unconsented sessions emit zero optional traffic. | High | Fixed | Defaulted analytics and external AI assistant sharing to opt-in off, blocked `/api/v1/analytics/events` calls until consented, and added PII redaction + Local Ledger Mode when AI consent is off. |
| Password Change Session Persistence | `server/routes/api.ts` | 918 | Changing an account password needed strict complexity validation and revocation of sibling refresh sessions. | High | Fixed | Enforced password complexity rules during updates and invalidated existing refresh tokens across other devices upon password change or account closure. |
| Firebase & Maps Key Separation Guard | `src/lib/mapsSecurity.ts`, `src/pages/NetworkMapPage.tsx`, `src/lib/firebase.ts` | 8, 102, 113 | Client configuration needed strict key isolation preventing Maps from reusing the Firebase Web API key plus env-based loading without committed key literals. | High | Fixed | Removed committed `firebase-applet-config.json`, loaded Firebase config safely via `VITE_FIREBASE_*` env vars (`isFirebaseConfigured()` guard), and enforced `resolveDedicatedMapsApiKey` separation. |
| Missing Firebase App Check & CSP Directives | `src/lib/firebase.ts`, `server/middleware/security.ts` | 132, 77 | App Check (`ReCaptchaEnterpriseProvider`) was uninitialized and CSP lacked explicit reCAPTCHA Enterprise and App Check endpoints. | Medium | Fixed | Added guarded singleton `initializeAppCheck` (activates automatically when `VITE_FIREBASE_APP_CHECK_SITE_KEY` is set; dev debug token gated behind `import.meta.env.DEV`) and updated `AURELIS_CSP_DIRECTIVES`. |
| Missing Firebase Storage Rules & Unverified Auth Gate | `storage.rules`, `src/lib/firebase.ts` | 1, 232 | Storage bucket `inbound-origin-blhpf.firebasestorage.app` lacked an explicit default-deny `storage.rules` policy and Google auth sync did not reject `emailVerified === false`. | High | Fixed | Created default-deny `storage.rules` enforcing `email_verified == true`, owner UID matching, safe filenames, allowed MIME types, and 2 MB / 5 MB size caps; enforced `emailVerified !== false` in `googleSignIn` and `syncUserPrivateProfile`. |
| Firestore Array Tag Validation Gap | `firestore.rules` | 38 | `isValidTags` only checked `tags[0]` instead of all allowed indices `0..5`. | Medium | Fixed | Added `isValidTagElement` checks across all 6 possible tag positions (`0..5`) in `firestore.rules` and verified with unit tests. |
| Repository Secret Hygiene & CI Security Workflows | `.gitignore`, `.env.example`, `SECURITY.md`, `.github/` | 1, 36, 24 | Committed `firebase-applet-config.json` triggered GitHub secret scanning, `.gitignore` lacked key/DB exclusions, `.github/` lacked Dependabot/CI security checks, and a duplicate `codeql.yml` conflicted with GitHub default CodeQL setup. | Medium | Fixed | Deleted `firebase-applet-config.json` and duplicate `codeql.yml` (keeping GitHub default CodeQL setup), hardened `.gitignore`, added `firebase-applet-config.example.json`, updated `.env.example` & `SECURITY.md`, and extended `ci-security.yml` to block tracked Google API key literals. |

### Safeguards Verified (23-Item Pre-Launch Checklist)
| # | Check | Status | How It's Protected |
|---|---|---|---|
| 1 | Secure login | Verified | Email-bound 6-digit OTP verification on sign-in, single-use HMAC-SHA256 challenges, rotating refresh sessions, and bot-shield checks. |
| 2 | No API keys in browser | Verified | `GEMINI_API_KEY`, `JWT_SECRET_KEY`, `OTP_HMAC_SECRET`, and `PAYMENT_WEBHOOK_SECRET` stay strictly server-side; only public client URLs/Maps key use `VITE_`. |
| 3 | Database locked down per user | Verified | All SQLite queries use parameterized `?` bindings and scope reads/writes to `req.user.id`. |
| 4 | HTTPS enforced | Verified | `forceHttpsMiddleware` redirects non-loopback HTTP requests (`301`) and emits `Strict-Transport-Security`. Set `FORCE_HTTPS=true` on non-proxy hosts. |
| 5 | Passwords hashed only | Verified | Uses `crypto.scryptSync` with per-user 16-byte random salt and `timingSafeEqual` verification (`server/auth.ts`). |
| 6 | Forms validated on server | Verified | Every API route validates payloads via `zod` schemas and `parsePositiveIntId` checks. |
| 7 | XSS protection | Verified | Zero DOM HTML sinks (`dangerouslySetInnerHTML`/`innerHTML`/`eval`) in `src/`; strict CSP and CSV formula neutralization enforced. |
| 8 | Suspicious logins recorded & alerted | Fixed | Logs `suspicious_login_attempts` (5 failures / 15m) and `suspicious_login_detected` (new device/IP or post-failure login), creating in-app security alerts and sending email notifications. |
| 9 | Admin / privileged area locked by role | Fixed | Geo-BI sensitive access enforces `workspace.role_label` authorization + password re-auth clearance token; self-escalation via profile update is blocked (`403`). |
| 10 | Rate limits on login & API | Fixed | Dedicated limiters on auth (`30/min`), OTP (`10/min`), AI (`25/min`), support (`12/min`), analytics (`120/min`), webhooks (`60/min`), plus global API limiter (`240/min`). |
| 11 | CORS open only to domain | Verified | Strict origin allowlist (`ALLOWED_ORIGINS` + `APP_URL` + same-host); disallowed origins rejected with `403`, never `*` with credentials. |
| 12 | Security headers | Fixed | Emits `Content-Security-Policy`, `Strict-Transport-Security` (HTTPS), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies`, and optional `X-Frame-Options: SAMEORIGIN` (`ENFORCE_X_FRAME_OPTIONS=true`). |
| 13 | Session cookie attributes | Verified | Refresh and trusted-device cookies set `HttpOnly`, `Path=/api`, `Secure` (on HTTPS), and `SameSite=None` on HTTPS (for embedded iframe support) / `SameSite=Lax` locally. |
| 14 | CSRF protection | Verified | `isSameOriginCookieMutation` checks `Origin` against host on cookie mutations (`/auth/refresh`, `/auth/logout`), and API mutations require Bearer tokens. |
| 15 | Expiring password reset links/codes | Verified | OTP challenges expire in 5–10 minutes and post-verify reset tokens expire after 10 minutes and are single-use (`reset_consumed`). |
| 16 | Uploads limited by type & size | Fixed | Express JSON body capped at `1 MB`, PDF uploads verified for valid base64, 3.3 MB decoded limit, `%PDF-` magic bytes, and sanitized filenames. |
| 17 | Price & payment checked server-side | Fixed | Fees computed via `computePaymentFeeCents`, balance/account status checked in DB transaction, refunds bounded server-side, and `amount_cents` capped cleanly. |
| 18 | Payment webhooks signed & verified | Fixed | Verified via constant-time HMAC-SHA256 against exact `req.rawBody` bytes with 5-minute replay window and event idempotency table. |
| 19 | Debug mode off in production | Verified | `/api/v1/auth/dev-outbox` returns `404` in production, dev console mailbox is disabled, and `app.disable('x-powered-by')` is set. Set `ENABLE_DEMO_ACCESS=false` for real customer launch. |
| 20 | Env vars checked (no secret with public prefix) | Verified | Only `VITE_API_BASE_URL`, `VITE_WS_URL`, and `VITE_GOOGLE_MAPS_API_KEY` use `VITE_`. |
| 21 | Vulnerable dependencies updated | Verified | `bun audit` checked 506 packages and reported **0 vulnerabilities**. |
| 22 | Unused packages removed | Fixed | Removed unused `leaflet` and `@types/leaflet` from `package.json` and cleaned dead `vite.config.ts` chunk rule. |
| 23 | No exposed stack traces/internal files | Fixed | Global error handler hides stack traces and raw errors; dotfile/DB routes (`.env`, `.git`, `.db`, `.sqlite`, `.pem`, `.key`) return `404`. *(Note: item 23 in prompt was truncated after "No exp".)* |

---

## PoC Verification

### Raw-Body Webhook Signature Verification
#### Summary
| Field | Value |
|---|---|
| Issue Type | Webhook HMAC Canonicalization Mismatch |
| Impact | High |
| Affected File | `server.ts:80`, `server/routes/paymentsRoutes.ts:1639` |
| Test Scenario | Send `POST /api/v1/webhooks/payments/stripe` with an invalid signature, then with a valid HMAC-SHA256 computed over `timestamp.rawBody`. |

#### How It Was Fixed
`express.json`'s `verify` hook saves exact UTF-8 bytes to `req.rawBody`, and the webhook route verifies the HMAC-SHA256 digest and timestamp replay window against `req.rawBody` while logging rejected attempts.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Incoming request hits `express.json({ verify })` in `server.ts` | Exact wire bytes stored on `req.rawBody`. |
| 2 | Request with invalid `x-webhook-signature` hits `paymentsRoutes.ts` | `verifyWebhookSignature` fails, logs `webhook_signature_rejected`, returns `401`. |
| 3 | Request with valid HMAC over `${ts}.${rawPayload}` arrives | Digest matches via constant-time compare, event recorded once in `payment_webhook_events`, returns `200`. |

#### Conclusion
**Fix Verified** - Webhook verification uses exact raw bytes, rejects forged signatures, and logs invalid attempts.

---

### Role Self-Escalation via Profile Update
#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege Escalation via Editable Role Field |
| Impact | High |
| Affected File | `server/routes/api.ts:1074`, `server/routes/api.ts:4111-4292` |
| Test Scenario | Authenticated `Analyst` sends `PUT /api/v1/users/profile` with `{ "role": "Managing Director" }`. |

#### How It Was Fixed
The profile update handler blocks unauthorized transitions to privileged Geo-BI roles with `403` and logs `role_escalation_blocked`. All `/locations*` access gates now read strictly from `workspace.role_label` rather than falling back to the editable user profile field.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `PUT /api/v1/users/profile` checks `isAuthorizedGeoRole(requestedRole) && !isAuthorizedGeoRole(u.role)` | Escalation detected for `Analyst` -> `Managing Director`. |
| 2 | Security event `role_escalation_blocked` recorded | Request rejected with `403 Forbidden`; database role remains `'Analyst'`. |
| 3 | Subsequent requests to `/locations*` | Evaluated strictly against `workspace?.role_label || ''`. |

#### Conclusion
**Fix Verified** - Standard users cannot elevate themselves to privileged roles via profile edits.

---

### PDF Upload Validation & Filename Sanitization
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Base64 Upload Content & Unsafe Filename |
| Impact | Medium |
| Affected File | `server/routes/api.ts:5663` |
| Test Scenario | Submit base64-encoded `<script>alert(1)</script>` as `attachment_filename: "../../evil.pdf"`, then submit a valid `%PDF-1.4` payload. |

#### How It Was Fixed
Attachments are sanitized to remove directory separators/control characters, validated as strict base64, capped at 3.3 MB decoded, and verified to begin with the `%PDF-` magic header.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Disguised HTML/script base64 arrives at `/gmail/parse-documents` | `pdfBytes.subarray(0, 5).toString('ascii') !== '%PDF-'` rejects with `422`. |
| 2 | Valid `%PDF-1.4` payload arrives | Passes validation and returns `200`. |

#### Conclusion
**Fix Verified** - Non-PDF payloads are rejected before parsing or AI submission.

---

### Suspicious Login Recording & Alerting
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unalerted Brute-Force & New-Device Sign-In Activity |
| Impact | High |
| Affected File | `server/routes/api.ts:491`, `server/routes/api.ts:690` |
| Test Scenario | Submit 5 incorrect passwords for `analyst@aurelis.test` within 15 minutes. |

#### How It Was Fixed
The login route counts recent `login_failed` events and on the 5th failure logs `suspicious_login_attempts`, emits an in-app security notification, and dispatches a security alert email. Successful OTP logins from a new device/IP or after >=3 recent failures similarly record `suspicious_login_detected` and notify the user.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Failures 1–4 log `login_failed` | Each returns `401 Invalid email or password.` |
| 2 | Failure 5 reaches `recentFailuresRow.cnt === 5` | Logs `suspicious_login_attempts`, creates warning notification in `notifications`, dispatches alert email. |

#### Conclusion
**Fix Verified** - Repeated failed logins and unusual sign-ins are recorded and trigger security alerts.

---

### Database & Row-Level Isolation Audit (Firestore & SQLite)
- **Supabase Presence**: Confirmed **0** Supabase packages, clients, or tables exist in the workspace.
- **Cloud Firestore (`firestore.rules`, `firebase-blueprint.json`)**:
  - Global catch-all default deny (`match /{document=**} { allow read, write: if false; }`).
  - `/users/{userId}/private/profile`: `get`, `create`, `update`, `delete` restricted strictly to `isVerifiedOwner(userId)` (`request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId`); `list` disabled (`false`).
  - `/users/{userId}/workspaceNotes/{noteId}`: `get`, `list`, `create`, `update`, `delete` restricted to `isVerifiedOwner(userId)` and matching `ownerUid == request.auth.uid`, with full 0..5 index validation on `tags`.
  - Validated with `npx eslint firestore.rules` (0 errors) and `firestore.rules.test.ts`.
- **Cloud Storage (`storage.rules`)**:
  - Global catch-all default deny (`match /{allPaths=**} { allow read, write: if false; }`).
  - Owner-isolated `/users/{userId}/documents/{docCategory}/{fileName}` (max 5 MB PDF/image, `ownerUid` metadata binding, `email_verified == true`) and `/users/{userId}/profile/{fileName}` (max 2 MB image), validated via `storage.rules.test.ts`.
- **Server-Side SQLite (`app.db`, 46 tables)**:
  - Direct `.db` / `.sqlite` HTTP downloads return `404` (`server.ts`).
  - 43 user/session/financial/telemetry tables isolate reads and writes by `req.user.id` (`user_id = ?` or `id = ?`) behind JWT Bearer authentication (`requireAuth`), with parameterized queries and active account checks.
  - 3 non-user-scoped tables (`locations` demonstration hubs, `feature_flags`, and signed-webhook idempotency table `payment_webhook_events`) contain no user PII and require `requireAuth` (or HMAC-SHA256 raw-body signature verification for webhooks).
  - **Issues Resolved in This Audit**: 0 (no exposed tables or unauthenticated row reads found).

---

### Firebase & Google Maps Key Separation + Storage Rules Verification
#### Summary
| Field | Value |
|---|---|
| Issue Type | Shared Key Risk, Uninitialized App Check & Missing Storage Policy |
| Impact | High |
| Affected File | `src/lib/mapsSecurity.ts`, `src/pages/NetworkMapPage.tsx`, `src/lib/firebase.ts`, `storage.rules` |
| Test Scenario | Attempt to pass Firebase Web API key into `resolveDedicatedMapsApiKey`, run `storage.rules.test.ts` unauthorized/oversized/XSS payload checks, and verify Express dotfile/CORS/role-escalation rejections. |

#### How It Was Fixed
`firebase-applet-config.json` was removed and added to `.gitignore`, `src/lib/firebase.ts` loads config safely from `VITE_FIREBASE_*` env vars with null-safe App Check and `emailVerified` enforcement, `resolveDedicatedMapsApiKey` explicitly blocks `VITE_GOOGLE_MAPS_API_KEY` from matching `VITE_FIREBASE_API_KEY`, duplicate `codeql.yml` was removed in favor of GitHub default CodeQL setup, and `storage.rules` + `firestore.rules` enforce verified owner isolation and strict payload limits.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `resolveDedicatedMapsApiKey(mockKey, mockKey)` runs and `configSecurity.test.ts` scans repo | Shared key rejected (`sharedKeyRejected: true`), `firebase-applet-config.json` and `codeql.yml` confirmed absent, and zero `AIza...` literals exist in repo. |
| 2 | `storage.rules.test.ts` tests unverified, cross-user, `>5MB`, and `text/html` uploads | All blocked; valid owner PDF invoice create and profile avatar writes pass. |
| 3 | `server/securityAudit.test.ts` requests `/.env`, `/app.db`, disallowed `Origin`, and `Analyst` -> `Managing Director` escalation | Blocked with `404` / `403` and `role_escalation_blocked` audit record. |

#### Conclusion
**Fix Verified** - Key isolation, Storage/Firestore rules, App Check readiness, CSP directives, and Express security controls are verified by automated tests.


