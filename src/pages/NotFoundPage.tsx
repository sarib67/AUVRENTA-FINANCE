import React from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Compass, FileText, HelpCircle, ShieldCheck } from 'lucide-react';
import { MotionCard } from '../components/MotionPrimitives';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';
import { trackCtaClick } from '../utils/analytics';

export function NotFoundPage() {
  const { user } = useAuth();
  const primaryHref = user ? '/' : '/login';
  const primaryLabel = user ? 'Return to Dashboard' : 'Go to Sign In';

  return (
    <div className="min-h-screen bg-[#F5F5F3] dark:bg-[#101010] text-[#171717] dark:text-[#F5F5F5] flex flex-col justify-between p-6 theme-surface">
      <div className="max-w-5xl w-full mx-auto">
        <Logo />
      </div>

      <MotionCard className="max-w-lg w-full mx-auto rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-8 sm:p-10 text-center space-y-5 shadow-sm">
        <div className="w-12 h-12 rounded-xl bg-[#E9E9E5] dark:bg-[#222222] flex items-center justify-center mx-auto">
          <Compass className="w-5 h-5 text-[#171717] dark:text-[#F5F5F5]" />
        </div>
        <p className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">
          404 · Page Not Found
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">We couldn&rsquo;t find that page</h1>
        <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
          The requested Auvrenta route does not exist or may have moved. Use the primary button or quick destinations below to get back on track.
        </p>

        <div className="pt-1">
          <Link
            to={primaryHref}
            onClick={() => trackCtaClick('404_primary_cta', '/404')}
            className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-6 py-2.5 text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{primaryLabel}</span>
          </Link>
        </div>

        <div className="pt-4 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-center gap-4 text-xs text-[#636363] dark:text-[#A3A3A3]">
          {user && (
            <Link to="/help" className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-white">
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Help Centre</span>
            </Link>
          )}
          <Link to="/privacy" className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-white">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Privacy Policy</span>
          </Link>
          <Link to="/terms" className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-white">
            <FileText className="w-3.5 h-3.5" />
            <span>Terms &amp; Conditions</span>
          </Link>
        </div>
      </MotionCard>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
        AUVRENTA · Financial Management Platform · Clarity in Finance. Confidence in Every Decision.
      </footer>
    </div>
  );
}
