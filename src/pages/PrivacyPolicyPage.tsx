import React from 'react';
import { Link } from 'react-router';
import { ArrowLeft, ArrowRight, Cookie, Lock, ShieldCheck } from 'lucide-react';
import { Logo } from '../components/Logo';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';
import { useAuth } from '../context/AuthContext';
import { openCookiePreferences } from '../components/CookieConsentBanner';
import { trackCtaClick } from '../utils/analytics';

const SECTIONS = [
  {
    title: '1. Data Fiduciary / Controller Contact (Legal Review Required)',
    body: '[Organization Legal Name & Registered Address Placeholder — Legal Review Required]. Privacy inquiries, consent withdrawals, grievance redressal, and data subject requests can be routed to your designated Privacy & Grievance Officer before regulated production rollout.',
  },
  {
    title: '2. Personal & Financial Information We Collect',
    body: 'Auvrenta collects registration and profile fields (name, work email, organization name, optional phone number, and scrypt credential hashes) alongside workspace ledger records (accounts, transactions, payment schedules, investments, client directories, support tickets, and Kanban tasks) required to provide the platform.',
  },
  {
    title: '3. Purposes & Applicable Legal Bases (GDPR & India DPDP Readiness)',
    body: 'Depending on user, operator, and client jurisdictions (including the EU GDPR and India Digital Personal Data Protection framework), data processing relies on contractual necessity (delivering workspace accounting & treasury features), legitimate security interests (fraud prevention, rate limits, and audit logs), or explicit user consent (optional analytics, personalization, and optional external AI summaries).',
  },
  {
    title: '4. Cookies, Session Security & Consent Controls',
    body: 'One essential HttpOnly refresh cookie (aurelis_refresh) and optional trusted-device verification cookie maintain authenticated sessions safely over HTTPS. Short-lived access tokens stay in browser memory only. Non-essential first-party route analytics remain disabled until you opt in via Cookie & Privacy Controls or Settings -> Data Management, and consent decisions are logged with policy version metadata.',
  },
  {
    title: '5. AI Assistant Data Minimization & Third-Party Vendors',
    body: 'Financial ledger data is never silently transmitted to external AI models. By default, AUVRENTA AI executes authoritative local ledger analysis. Only if you explicitly enable External AI Summary Opt-In (and a server Gemini key is configured) are redacted aggregate metrics (with account/workspace names stripped) sent via the backend with storage disabled. Transactional email OTPs use the configured backend email provider (or local console outbox in development), and map/font UI assets connect solely to allowlisted OpenStreetMap/CARTO and Google Fonts endpoints.',
  },
  {
    title: '6. Data Retention Windows',
    body: 'Expired OTP challenges are automatically purged within 60 seconds after their 5-minute TTL. Revoked or expired refresh sessions and trusted devices are purged after 30 days. Consent-gated telemetry events are retained up to 90 days. Anonymized consent proofs and required statutory accounting/audit records follow documented legal and accounting retention obligations rather than indiscriminate erasure.',
  },
  {
    title: '7. Your Rights: Access, Export, Deactivation & Permanent Deletion',
    body: 'Authenticated users can export their complete workspace JSON archive or CSV ledger anytime in Settings -> Data Management, update preferences, withdraw optional consent, temporarily deactivate their account (revoking all sessions while keeping records recoverable), or trigger password-verified permanent account deletion (removing active workspace tables, sessions, and OTP challenges, subject to rolling infrastructure backup expiry schedules).',
  },
  {
    title: '8. Security Incident & Breach Notification Process',
    body: 'Auvrenta logs security-relevant authentication, access, export, and lifecycle events without recording plaintext passwords, OTPs, or secrets. In a confirmed personal data incident, operators evaluate affected records and notify relevant supervisory authorities and impacted users strictly according to applicable jurisdictional laws and incident severity.',
  },
];

const VENDORS = [
  { name: 'Google Gemini API (Optional)', role: 'AI brief synthesis (opt-in only)', data: 'Redacted numeric aggregates only' },
  { name: 'Resend / Webhook Mailer', role: 'Transactional OTP & security alerts', data: 'Email address, name, one-time code' },
  { name: 'OpenStreetMap / CARTO', role: 'Network Map tile delivery', data: 'Standard HTTP request metadata (no ledger data)' },
  { name: 'Google Fonts CDN', role: 'Typography stylesheet & font files', data: 'Standard HTTP request metadata (no cookies)' },
];

export function PrivacyPolicyPage() {
  const { user } = useAuth();
  const primaryTarget = user ? '/' : '/login';
  const primaryLabel = user ? 'Return to Dashboard' : 'Sign In to Auvrenta';

  return (
    <div className="min-h-screen bg-[#F5F5F3] dark:bg-[#101010] text-[#171717] dark:text-[#F5F5F5] py-8 px-4 sm:px-8 theme-surface">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <Logo />
          <div className="flex items-center gap-3 text-xs">
            <Link
              to="/terms"
              className="font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors"
            >
              Terms &amp; Conditions
            </Link>
            <Link
              to={primaryTarget}
              onClick={() => trackCtaClick('privacy_primary_cta', '/privacy')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 font-medium hover:opacity-90 transition-opacity"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{primaryLabel}</span>
            </Link>
          </div>
        </header>

        <MotionSection className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 sm:p-9 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#186F50] dark:text-[#54C99A]">
              <ShieldCheck className="w-4 h-4" />
              <span>Version 2026-12-v1 · December 2026</span>
            </div>
            <span className="rounded-lg border border-[#8F610C]/40 bg-[#8F610C]/10 px-2.5 py-1 text-[11px] font-semibold text-[#8F610C] dark:text-[#E6BD72]">
              DRAFT — Legal Review Required Before Production
            </span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy &amp; Data Protection Notice</h1>
          <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
            Auvrenta designs privacy controls directly into authentication, telemetry, AI processing, exports, and account closure. Technical controls do not substitute for independent legal compliance certification.
          </p>
        </MotionSection>

        <div className="space-y-4">
          {SECTIONS.map((sec, idx) => (
            <MotionCard
              key={sec.title}
              index={idx}
              className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-2"
            >
              <h2 className="text-base font-semibold tracking-tight">{sec.title}</h2>
              <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">{sec.body}</p>
            </MotionCard>
          ))}
        </div>

        <MotionCard className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3">
          <h2 className="text-base font-semibold tracking-tight">Third-Party Infrastructure &amp; Service Inventory</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]">
                  <th className="py-2 pr-4 font-semibold">Provider</th>
                  <th className="py-2 pr-4 font-semibold">Purpose</th>
                  <th className="py-2 font-semibold">Information Processed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                {VENDORS.map((v) => (
                  <tr key={v.name}>
                    <td className="py-2.5 pr-4 font-medium">{v.name}</td>
                    <td className="py-2.5 pr-4 text-[#636363] dark:text-[#A3A3A3]">{v.role}</td>
                    <td className="py-2.5 text-[#636363] dark:text-[#A3A3A3]">{v.data}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </MotionCard>

        <MotionCard className="rounded-[18px] bg-[#171717] text-white dark:bg-[#191919] border border-[#262626] dark:border-[#303030] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Lock className="w-4 h-4 text-[#54C99A]" />
              <span>Manage Consent, Exports &amp; Account Closure</span>
            </div>
            <p className="text-xs text-[#A3A3A3]">
              Update analytics or AI opt-in preferences now, or open Settings &rarr; Data Management when signed in.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={openCookiePreferences}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 px-4 py-2 text-xs font-medium text-white hover:bg-white/10 transition-colors"
            >
              <Cookie className="w-3.5 h-3.5" />
              <span>Privacy Controls</span>
            </button>
            <Link
              to={primaryTarget}
              onClick={() => trackCtaClick('privacy_footer_cta', '/privacy')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-[#171717] px-5 py-2 text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              <span>{primaryLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </MotionCard>
      </div>
    </div>
  );
}
