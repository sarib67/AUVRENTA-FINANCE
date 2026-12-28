# AUVRENTA FINANCIAL — Security, Privacy & Production Hardening Guide

**Brand Tagline:** Clarity in Finance. Confidence in Every Decision.

> Notice: Operational policies, vendor data-processing terms, and statutory retention schedules in this document should be reviewed by qualified legal counsel before regulated production launch.

## 1. Environment Configuration (Development vs. Production)

All runtime secrets belong strictly in server-side environment variables or your hosting provider's secret manager. Never expose secrets via `VITE_*` variables or commit `.env` files to source control.

| Variable | Development Default | Production Requirement | Purpose |
|---|---|---|---|
| `JWT_SECRET_KEY` | Ephemeral dev fallback when unset | **Required** >= 32 random bytes | Signs access tokens & verifies session/device MACs |
| `ALLOWED_ORIGINS` | `http://localhost:3000` | Explicit comma-separated HTTPS origins | Strict CORS and WebSocket `Origin` allowlist |
| `FORCE_HTTPS` | `false` | `true` (behind TLS proxy) | Redirects plain HTTP traffic to HTTPS & sets HSTS |
| `ENABLE_DEMO_ACCESS` | `true` | `false` (unless public sandbox intended) | Controls `/api/v1/auth/demo` demonstration login |
| `GEMINI_API_KEY` | Empty (local ledger analysis) | Server secret only if AI opt-in enabled | External Gemini groundings after explicit user consent |
| `EMAIL_PROVIDER` | `console` (dev outbox) | `resend` or `webhook` + `EMAIL_PROVIDER_API_KEY` | Transactional OTP and security alert delivery |
| `OTP_EXPIRY_SECONDS` | `300` (5 minutes) | `300` to `600` seconds | Single-use OTP time-to-live (hashed with HMAC-SHA256) |
| `DATABASE_URL` | `sqlite:///./app.db` | Managed PostgreSQL / encrypted connection | Application database persistence |

### Production Deployment Asset Strategy
- Vite outputs content-hashed JavaScript and stylesheet bundles under `/assets/*` served with `Cache-Control: public, max-age=31536000, immutable`.
- Entry HTML documents (`index.html` and SPA fallback routes) are served with `Cache-Control: no-cache, no-store, must-revalidate` so browsers always resolve the active release manifest.
- During deployments, retaining the prior release's `/assets/*` directory for a short transition window (or deploying behind atomic CDN edge origins) prevents stale-tab 404s; the client chunk recovery handler (`src/utils/chunkRecovery.ts`) additionally handles any missed dynamic import with a 10-second timestamp cooldown (`sessionStorage`) and a manual fallback screen.

## 2. Google Firebase & Google Maps Key Architecture

- **Firebase Web API Key (`VITE_FIREBASE_API_KEY`, gitignored `firebase-applet-config.json`)**: Browser SDK identifier restricted to Firebase Authentication, Cloud Firestore, Firebase Storage, and Firebase App Check. `firebase-applet-config.json` is excluded from Git tracking via `.gitignore` so no Google API key literals are committed. Firebase security relies on **Firebase Security Rules** (`firestore.rules`, `storage.rules`), **verified email enforcement** (`email_verified == true`), and **App Check**.
- **Google Maps API Key (`VITE_GOOGLE_MAPS_API_KEY`)**: Dedicated key strictly isolated from the Firebase Web API key (the client loader refuses shared-key reuse). Restrict in Google Cloud Console by **HTTP Referrers** and **API Restrictions** limited strictly to **Maps JavaScript API** and **Places API (New)**.
- **Firebase App Check (`VITE_FIREBASE_APP_CHECK_SITE_KEY`)**: Wired via `ReCaptchaEnterpriseProvider` with auto-refresh enabled when configured. Roll out in **Monitoring mode** before switching Firestore, Storage, and Auth to **Enforced** in Firebase Console.
- **Server-Only Secrets**: `GEMINI_API_KEY`, `JWT_SECRET_KEY`, `OTP_HMAC_SECRET`, `EMAIL_API_KEY`, `PAYMENT_WEBHOOK_SECRET`, and any Google Service Account credentials MUST remain strictly server-side and excluded from `VITE_*` variables and Git history.

## 3. Secret Rotation & Exposed Credential Remediation

If an API key, signing secret, database credential, or `.env` file is flagged by secret scanning or exposed in logs:

1. **Zero-Downtime Key Separation & Rotation**:
   - Create and restrict the replacement key in Google Cloud Console (separate restricted Maps key vs. restricted Firebase Web key).
   - Deploy `VITE_GOOGLE_MAPS_API_KEY` and optional `VITE_FIREBASE_API_KEY` overrides via your secret/env manager, verify live traffic, then disable/delete the legacy key after confirming zero active usage.
   - Rotate compromised server secrets (`GEMINI_API_KEY`, `EMAIL_API_KEY`, `PAYMENT_WEBHOOK_SECRET`, `JWT_SECRET_KEY`); rotating `JWT_SECRET_KEY` and revoking `auth_sessions` forces immediate re-authentication.
2. **Scrub repository history** using `git-filter-repo` or BFG Repo-Cleaner before force-pushing if private credentials were committed:
   ```bash
   git filter-repo --path .env --invert-paths
   # or replace leaked literal strings:
   git filter-repo --replace-text expressions.txt
   git push --force --all
   git push --force --tags
   ```
3. **Verify clean history** with automated secret scanning (`gitleaks detect --source . --verbose`), enable GitHub Push Protection, and ensure `.gitignore` excludes `.env`, `*.db`, `*.pem`, `*.key`, and `*service-account*.json`.

## 4. Data Retention & Purge Schedule

The server runs `purgeStalePrivacyRecords()` and `purgeExpiredOtpChallenges()` at startup and on scheduled intervals, and exposes an authenticated manual trigger via `POST /api/v1/privacy/purge-stale`:

- **OTP Verification Challenges (`otp_challenges`)**: Deleted automatically upon expiry (`OTP_EXPIRY_SECONDS`, default 5 minutes) or single-use consumption / resend invalidation.
- **Revoked & Expired Refresh Sessions (`auth_sessions`) & Trusted Devices (`trusted_devices`)**: Retained up to 30 days after expiry/revocation for security auditing, then purged.
- **Consent Audit Records (`privacy_consents`)**: Retained for the lifetime of the account; anonymized (`user_id = NULL`, hashed subject) rather than erased on account deletion so proof of prior consent remains verifiable without retaining PII.
- **First-Party Route Analytics (`analytics_events`)**: Collected only after explicit user consent (`analytics = true`) and automatically purged after 90 days.
- **Financial Ledger & Payment Records (`accounts`, `transactions`, `payments`)**: Retained while the workspace is active; before waiving retention on permanent closure in regulated production environments, confirm applicable statutory tax/bookkeeping obligations.

## 5. Account Deactivation vs. Permanent Deletion

- **Deactivation (`POST /api/v1/privacy/account/deactivate`)**: Requires current password verification; marks `users.account_status = 'deactivated'`, revokes all refresh sessions (`auth_sessions`) and trusted devices (`trusted_devices`), blocks API/WebSocket/login access, and preserves workspace records for future password-verified reactivation (`POST /api/v1/auth/reactivate`).
- **Permanent Deletion (`POST /api/v1/privacy/account/delete`)**: Requires current password verification plus explicit `"DELETE"` confirmation; deletes analytics rows, OTP challenges, and cascades across owned user/workspace tables, leaving only an anonymized security completion log and anonymized consent audit trail. Note: rolling database snapshots/backups expire according to your infrastructure provider's snapshot lifecycle rather than instantaneously.

## 6. Third-Party Processor Inventory

| Provider | Purpose | Data Shared | Personal Data? | Safeguards |
|---|---|---|---|---|
| Google Gemini API | Optional AI financial brief synthesis | Redacted aggregate portfolio/cashflow ratios (`Account 1..N`) | No (PII/names stripped) | Disabled by default (`ai_consent_enabled = 0`); requires explicit opt-in; server-side key; `store=false` |
| Resend / Webhook Email | Transactional 6-digit OTPs & security alerts | Recipient email, name, workspace name, time-limited OTP | Yes | TLS transport; DPA required in production |
| Google Maps Platform | Interactive Global Network Geo-BI map & hub autocomplete | Standard HTTP headers, client IP, and requested hub coordinates/search queries | Technical metadata only | Dedicated referrer- and API-restricted `VITE_GOOGLE_MAPS_API_KEY`; strict CSP allowlist; zero financial ledger data sent |
| Google Firebase (Auth / Firestore / App Check) | Optional Gmail Workspace OAuth sign-in & owner-scoped treasury notes | Verified Google UID/email, owner-authored notes, App Check attestation | Yes (owner-isolated) | Strict `firestore.rules` & `storage.rules` (`email_verified == true`, owner-only, default-deny); zero PII cross-user reads |
| Google Fonts CDN | UI typography (`Manrope`, `Plus Jakarta Sans`, `JetBrains Mono`) | Browser font stylesheet request | Technical metadata only | Explicit CSP allowlist; cookieless requests |

## 7. Security Incident & Data Breach Response Process

1. **Detection & Telemetry**: Automated rate-limiter rejections, failed OTP/login bursts, unauthorized access probes, session revocations, exports, and account lifecycle events are recorded in `security_events` with IP context and never store plaintext passwords, OTPs, cookies, or API secrets.
2. **Containment & Evidence Preservation**:
   - Escalate immediately to the designated Security Lead / Privacy Contact (`[Security & Privacy Contact Placeholder — Assign Before Launch]`).
   - Snapshot database records (`security_events`, `auth_sessions`, `privacy_consents`) and proxy access logs before modifying state.
   - Rotate compromised secrets, revoke affected user sessions via `auth_sessions`, and disable affected accounts (`account_status = 'deactivated'`).
3. **Scope & Impact Assessment**: Identify affected `user_id`s, record categories (credentials, PII, financial ledgers), timestamps, and root cause.
4. **Notification & Remediation**: Determine notification duties (supervisory authorities, CERT/CSIRT bodies, and affected individuals) based on the governing jurisdiction (such as GDPR Articles 33–34 or India's Digital Personal Data Protection Act / CERT-In rules in force) and the assessed risk of the incident—never rely on a fabricated universal notification timeline. Document root-cause fixes, verification tests, and post-incident review notes.

## 8. Vulnerability Reporting & Responsible Disclosure

- **Private Reporting**: Please report suspected security vulnerabilities privately via GitHub Private Vulnerability Reporting (Security Advisories) or your assigned organizational security contact (`[security@auvrenta.example — Replace With Monitored Production Mailbox]`) before publishing details publicly.
- **What to Include**: Affected endpoint or file, reproduction steps or proof-of-concept request, potential business impact, and any suggested mitigation.
- **Target Response Targets**: Initial triage acknowledgement within 2 business days; remediation plan and severity prioritization within 5 business days for confirmed high-impact issues.
- **Safe Harbor**: Good-faith security testing limited to non-destructive validation of your own test accounts and without accessing, altering, or exfiltrating third-party customer data will not result in adverse action.
