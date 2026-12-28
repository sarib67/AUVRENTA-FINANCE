import React from 'react';
import { Link } from 'react-router';
import { ArrowLeft, ArrowRight, FileCheck2, Scale } from 'lucide-react';
import { Logo } from '../components/Logo';
import { MotionCard, MotionSection } from '../components/MotionPrimitives';
import { useAuth } from '../context/AuthContext';
import { trackCtaClick } from '../utils/analytics';

const CLAUSES = [
  {
    title: '1. Platform Scope & Demonstration Disclosures',
    body: 'Auvrenta provides treasury analytics, simulated payment workflows, portfolio modeling, financial calculators, and collaborative close boards. Simulated transfers, FX reference rates, and tax estimates are designed for operational planning and do not execute live external bank wires or substitute for licensed tax or legal advice.',
  },
  {
    title: '2. Authorized Accounts & Security',
    body: 'You are responsible for safeguarding access credentials and keeping account records accurate. Automated scraping, brute-force requests, or circumventing rate limits and bot shields are strictly prohibited and subject to automatic request throttling.',
  },
  {
    title: '3. Acceptable Use & Integrity',
    body: 'Users agree not to submit malicious payloads, spoof identity headers, or interfere with WebSocket and REST service availability for other workspaces.',
  },
  {
    title: '4. Intellectual Property & Exports',
    body: 'The Auvrenta interface, analytical models, visual identity, and software components remain proprietary platform assets. You retain full ownership over ledger records and CSV/JSON exports created within your workspace.',
  },
  {
    title: '5. Service Availability & Updates',
    body: 'We continuously refine security headers, transport encryption (HTTPS), performance caching, and analytical accuracy. Continued use of Auvrenta constitutes acceptance of updated terms.',
  },
  {
    title: '6. Mapping & Google Workspace Integrations',
    body: 'Interactive Network Map views incorporate Google Maps Platform features and are subject to the Google Maps/Google Earth Additional Terms of Service and Google Privacy Policy. Connecting Google Workspace or Gmail operates strictly with explicit end-user authorization.',
  },
];

export function TermsPage() {
  const { user } = useAuth();
  const primaryTarget = user ? '/' : '/register';
  const primaryLabel = user ? 'Open Dashboard' : 'Create Workspace';

  return (
    <div className="min-h-screen bg-[#F5F5F3] dark:bg-[#101010] text-[#171717] dark:text-[#F5F5F5] py-8 px-4 sm:px-8 theme-surface">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <Logo />
          <div className="flex items-center gap-3 text-xs">
            <Link
              to="/privacy"
              className="font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors"
            >
              Privacy Policy
            </Link>
            <Link
              to={user ? '/' : '/login'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-4 py-2 font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#222222] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{user ? 'Dashboard' : 'Sign In'}</span>
            </Link>
          </div>
        </header>

        <MotionSection className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 sm:p-9 space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#186F50] dark:text-[#54C99A]">
            <Scale className="w-4 h-4" />
            <span>Governance &amp; Usage Terms · Effective December 2026</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight">Terms &amp; Conditions</h1>
          <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
            These terms govern access to the Auvrenta financial management workspace, simulated planning utilities, and analytical reporting tools.
          </p>
        </MotionSection>

        <div className="space-y-4">
          {CLAUSES.map((clause, idx) => (
            <MotionCard
              key={clause.title}
              index={idx}
              className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-2"
            >
              <h2 className="text-base font-semibold tracking-tight">{clause.title}</h2>
              <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">{clause.body}</p>
            </MotionCard>
          ))}
        </div>

        <MotionCard className="rounded-[18px] bg-[#171717] text-white dark:bg-[#191919] border border-[#262626] dark:border-[#303030] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <FileCheck2 className="w-4 h-4 text-[#54C99A]" />
              <span>Ready to manage your treasury?</span>
            </div>
            <p className="text-xs text-[#A3A3A3]">
              Review our Privacy Policy or launch your Auvrenta workspace.
            </p>
          </div>
          <Link
            to={primaryTarget}
            onClick={() => trackCtaClick('terms_primary_cta', '/terms')}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white text-[#171717] px-5 py-2.5 text-xs font-semibold hover:opacity-90 transition-opacity shrink-0"
          >
            <span>{primaryLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </MotionCard>
      </div>
    </div>
  );
}
