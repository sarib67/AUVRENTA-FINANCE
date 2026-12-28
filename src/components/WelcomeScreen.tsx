import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Compass, ShieldCheck, Sparkles, X } from 'lucide-react';
import { AuvrentaSymbol } from './Logo';
import { useOnboarding } from '../context/OnboardingContext';

export function WelcomeScreen() {
  const { welcomeOpen, closeWelcome, openWizard, startTour } = useOnboarding();

  useEffect(() => {
    if (!welcomeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeWelcome(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [welcomeOpen, closeWelcome]);

  return (
    <AnimatePresence>
      {welcomeOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-screen-heading"
          data-testid="welcome-screen"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-2xl rounded-[18px] bg-[#171717] dark:bg-[#191919] border border-[#303030] shadow-2xl overflow-hidden text-[#F5F5F5]"
          >
            {/* Subtle champagne-gold ambient halo */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[520px] h-[260px] rounded-full bg-[#B69B70]/15 blur-3xl"
            />

            <button
              type="button"
              onClick={() => closeWelcome(true)}
              aria-label="Close welcome screen"
              className="absolute top-4 right-4 z-10 w-9 h-9 rounded-lg inline-flex items-center justify-center text-[#A3A3A3] hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="relative p-7 sm:p-10 flex flex-col items-center text-center space-y-6">
              {/* Brand Emblem */}
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                className="w-16 h-16 rounded-xl bg-[#222222] border border-[#B69B70]/35 flex items-center justify-center text-[#F5F5F5] shadow-[0_12px_36px_-12px_rgba(182,155,112,0.4)]"
              >
                <AuvrentaSymbol className="w-11 h-8" />
              </motion.div>

              <div className="space-y-2.5 max-w-xl">
                <p className="text-xs font-semibold text-[#B69B70]">
                  Auvrenta Financial · Personal Guidance
                </p>
                <h1
                  id="welcome-screen-heading"
                  className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] leading-[1.1]"
                >
                  Welcome to AUVRENTA.
                </h1>
                <p className="text-base sm:text-lg font-medium text-[#E5E5E5]">
                  Your financial world, organised in one intelligent workspace.
                </p>
                <p className="text-sm text-[#A3A3A3] leading-relaxed max-w-md mx-auto pt-1">
                  AUVRENTA brings your financial information, transactions, payments, accounts, and insights together in one place. Let&apos;s take a few minutes to help you get started.
                </p>
              </div>

              {/* Concise feature highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full text-left pt-1">
                <div className="rounded-xl bg-[#222222] border border-[#303030] p-3.5 space-y-1">
                  <Sparkles className="w-4 h-4 text-[#B69B70]" />
                  <p className="text-xs font-semibold text-[#F5F5F5]">Guided Setup</p>
                  <p className="text-[11px] text-[#A3A3A3] leading-snug">
                    Configure preferences and accounts in minutes.
                  </p>
                </div>
                <div className="rounded-xl bg-[#222222] border border-[#303030] p-3.5 space-y-1">
                  <Compass className="w-4 h-4 text-[#B69B70]" />
                  <p className="text-xs font-semibold text-[#F5F5F5]">Interactive Tour</p>
                  <p className="text-[11px] text-[#A3A3A3] leading-snug">
                    Spotlight walkthroughs pointing to real controls.
                  </p>
                </div>
                <div className="rounded-xl bg-[#222222] border border-[#303030] p-3.5 space-y-1">
                  <ShieldCheck className="w-4 h-4 text-[#B69B70]" />
                  <p className="text-xs font-semibold text-[#F5F5F5]">At Your Own Pace</p>
                  <p className="text-[11px] text-[#A3A3A3] leading-snug">
                    Pause, skip, or reopen help anytime with &ldquo;?&rdquo;.
                  </p>
                </div>
              </div>

              {/* Primary CTAs */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 w-full pt-2">
                <button
                  type="button"
                  data-testid="welcome-get-started-btn"
                  onClick={openWizard}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#B69B70] text-[#101010] px-6 py-3 text-sm font-semibold hover:bg-[#C6AC82] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B69B70] focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717]"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="welcome-quick-tour-btn"
                  onClick={() => startTour(0)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#222222] text-[#F5F5F5] border border-[#303030] px-5 py-3 text-sm font-medium hover:bg-[#2A2A2A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B69B70]"
                >
                  <Compass className="w-4 h-4 text-[#B69B70]" />
                  <span>Take a Quick Tour</span>
                </button>
                <button
                  type="button"
                  data-testid="welcome-explore-btn"
                  onClick={() => closeWelcome(true)}
                  className="inline-flex items-center justify-center rounded-xl px-4 py-3 text-sm text-[#A3A3A3] hover:text-white transition-colors"
                >
                  Explore on My Own
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
