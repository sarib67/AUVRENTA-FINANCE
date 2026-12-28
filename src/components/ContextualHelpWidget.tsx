import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  HelpCircle,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { getContextualHelpForPath, GLOSSARY_TERMS } from '../data/onboardingContent';
import { useOnboarding } from '../context/OnboardingContext';
import { LearningLevelSelector } from './LearningLevelSelector';

export function ContextualHelpWidget() {
  const location = useLocation();
  const {
    state,
    helpOpen,
    toggleHelp,
    closeHelp,
    startTour,
    resumeTour,
    openWizard,
    openTutorial,
    restoreChecklist,
    setLearningLevel,
  } = useOnboarding();

  const ctx = getContextualHelpForPath(location.pathname);

  useEffect(() => {
    if (!helpOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeHelp();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [helpOpen, closeHelp]);

  return (
    <>
      {/* Permanent "?" Help & Guidance Button — positioned cleanly without overlapping FloatingQuickActions */}
      <button
        type="button"
        data-tour="contextual-help-trigger"
        data-testid="permanent-help-btn"
        aria-label="Open Help & Guidance"
        aria-expanded={helpOpen}
        title="Help & Guidance"
        onClick={toggleHelp}
        className="fixed bottom-[88px] left-4 lg:bottom-6 lg:left-auto lg:right-[188px] z-40 h-11 px-3.5 rounded-xl bg-[#171717] text-[#F5F5F5] dark:bg-[#191919] border border-[#B69B70]/45 shadow-lg hover:bg-[#2A2A2A] hover:border-[#B69B70] inline-flex items-center gap-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B69B70]"
      >
        <HelpCircle className="w-4 h-4 text-[#B69B70]" />
        <span className="hidden sm:inline">Help</span>
      </button>

      {/* Context-Aware Help Popover / Mobile Sheet */}
      <AnimatePresence>
        {helpOpen && (
          <div className="fixed inset-0 z-[93] flex items-end justify-center sm:items-end sm:justify-end p-3 sm:p-6 pointer-events-none">
            <div
              className="fixed inset-0 bg-black/25 pointer-events-auto lg:bg-transparent"
              onClick={closeHelp}
              aria-hidden="true"
            />
            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              role="dialog"
              aria-label="Contextual help and guidance"
              data-testid="contextual-help-panel"
              className="relative pointer-events-auto w-full max-w-sm lg:mb-14 lg:mr-40 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-2xl overflow-hidden text-[#171717] dark:text-[#F5F5F5] max-h-[82vh] flex flex-col"
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-[#E6E6E3] dark:border-[#303030] flex items-start justify-between gap-2 bg-[#F5F5F3]/60 dark:bg-[#222222]">
                <div className="space-y-0.5">
                  <p className="text-[11px] font-semibold text-[#8E744B] dark:text-[#B69B70]">
                    Help &amp; Guidance
                  </p>
                  <h2 className="text-base font-semibold tracking-[-0.015em] leading-snug">{ctx.heading}</h2>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] leading-snug">
                    {ctx.subheading}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeHelp}
                  aria-label="Close help panel"
                  className="p-1.5 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-4 overflow-y-auto">
                {/* Primary contextual actions */}
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => openTutorial(ctx.moduleId)}
                    className="w-full flex items-center justify-between gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#B69B70] dark:text-[#101010] px-3.5 py-2.5 text-xs font-semibold hover:opacity-90"
                  >
                    <span className="inline-flex items-center gap-2">
                      <BookOpen className="w-3.5 h-3.5" />
                      View Step-by-Step Tutorial
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        state.tour_status === 'paused' ? resumeTour() : startTour(0)
                      }
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-[11px] font-semibold hover:border-[#8E744B]"
                    >
                      {state.tour_status === 'paused' ? (
                        <>
                          <Play className="w-3 h-3 text-[#8E744B] dark:text-[#B69B70]" />
                          <span>Resume Tour</span>
                        </>
                      ) : (
                        <>
                          <Compass className="w-3 h-3 text-[#8E744B] dark:text-[#B69B70]" />
                          <span>Quick Tour</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={openWizard}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-[11px] font-semibold hover:border-[#8E744B]"
                    >
                      <Sparkles className="w-3 h-3 text-[#8E744B] dark:text-[#B69B70]" />
                      <span>Setup Wizard</span>
                    </button>
                  </div>
                </div>

                {/* Learning Level */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#636363] dark:text-[#A3A3A3]">
                    Learning Level
                  </p>
                  <LearningLevelSelector
                    value={state.learning_level}
                    onChange={setLearningLevel}
                    compact
                  />
                </div>

                {/* Quick Glossary Terms */}
                {ctx.glossaryKeys.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#636363] dark:text-[#A3A3A3]">
                      Key Terms on This Page
                    </p>
                    <div className="space-y-1.5">
                      {ctx.glossaryKeys.map((key) => {
                        const item = GLOSSARY_TERMS[key];
                        if (!item) return null;
                        return (
                          <div
                            key={item.id}
                            className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-3 py-2 text-[11px] leading-snug"
                          >
                            <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                              {item.term}:{' '}
                            </span>
                            <span className="text-[#636363] dark:text-[#A3A3A3]">
                              {item.definition}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Common Questions */}
                {ctx.faqs.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#636363] dark:text-[#A3A3A3]">
                      Common Questions
                    </p>
                    <div className="space-y-1.5">
                      {ctx.faqs.map((faq) => (
                        <div
                          key={faq.q}
                          className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-[11px] space-y-0.5"
                        >
                          <p className="font-semibold">{faq.q}</p>
                          <p className="text-[#636363] dark:text-[#A3A3A3] leading-snug">{faq.a}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-4 py-3 border-t border-[#E6E6E3] dark:border-[#303030] flex items-center justify-between gap-2 text-[11px]">
                {state.checklist_dismissed ? (
                  <button
                    type="button"
                    onClick={() => {
                      restoreChecklist();
                      closeHelp();
                    }}
                    className="inline-flex items-center gap-1 text-[#8E744B] dark:text-[#B69B70] font-medium hover:underline"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Show Checklist
                  </button>
                ) : (
                  <span className="text-[#636363] dark:text-[#A3A3A3]">
                    {state.completed_tutorials.length}/14 tutorials done
                  </span>
                )}
                <Link
                  to="/help"
                  onClick={closeHelp}
                  className="inline-flex items-center gap-1 font-semibold hover:underline"
                >
                  Open Help Centre
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
