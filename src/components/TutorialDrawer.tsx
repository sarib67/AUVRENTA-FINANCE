import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Lightbulb,
  MapPin,
  ShieldAlert,
  X,
} from 'lucide-react';
import { MODULE_TUTORIAL_BY_ID } from '../data/onboardingContent';
import { useOnboarding } from '../context/OnboardingContext';
import { LearningLevelSelector } from './LearningLevelSelector';

export function TutorialDrawer() {
  const {
    state,
    activeTutorialId,
    closeTutorial,
    completeTutorial,
    skipTutorial,
    setLearningLevel,
  } = useOnboarding();

  const [justCompleted, setJustCompleted] = useState(false);

  const tutorial = activeTutorialId ? MODULE_TUTORIAL_BY_ID[activeTutorialId] : null;
  const alreadyCompleted = tutorial ? state.completed_tutorials.includes(tutorial.id) : false;

  useEffect(() => {
    setJustCompleted(false);
  }, [activeTutorialId]);

  useEffect(() => {
    if (!tutorial) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTutorial();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tutorial, closeTutorial]);

  const handleComplete = () => {
    if (!tutorial) return;
    completeTutorial(tutorial.id);
    setJustCompleted(true);
  };

  return (
    <AnimatePresence>
      {tutorial && (
        <div
          className="fixed inset-0 z-[94] flex justify-end bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tutorial-drawer-title"
          data-testid="tutorial-drawer"
        >
          <div className="flex-1" onClick={closeTutorial} aria-hidden="true" />
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg h-full bg-white dark:bg-[#191919] border-l border-[#E6E6E3] dark:border-[#303030] shadow-2xl flex flex-col text-[#171717] dark:text-[#F5F5F5]"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#E6E6E3] dark:border-[#303030] flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[#8E744B] dark:text-[#B69B70]">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>{tutorial.category} · {tutorial.estimatedMinutes} min</span>
                  {(alreadyCompleted || justCompleted) && (
                    <span className="inline-flex items-center gap-1 text-[#186F50] dark:text-[#54C99A]">
                      <CheckCircle2 className="w-3 h-3" /> Completed
                    </span>
                  )}
                </div>
                <h2 id="tutorial-drawer-title" className="text-lg font-semibold tracking-tight">
                  {tutorial.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeTutorial}
                aria-label="Close tutorial"
                className="p-1.5 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {justCompleted ? (
                <div className="py-10 text-center space-y-4">
                  <div className="w-14 h-14 rounded-xl bg-[#186F50]/12 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A] flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xl font-semibold">Tutorial Complete</h3>
                    <p className="text-sm text-[#636363] dark:text-[#A3A3A3] max-w-sm mx-auto leading-relaxed">
                      {tutorial.completionMessage}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <Link
                      to={tutorial.route}
                      onClick={closeTutorial}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#B69B70] dark:text-[#101010] px-5 py-2.5 text-xs font-semibold hover:opacity-90"
                    >
                      <span>{tutorial.routeLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={closeTutorial}
                      className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2.5 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Level Switcher */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#636363] dark:text-[#A3A3A3]">
                        Guidance Level
                      </span>
                    </div>
                    <LearningLevelSelector
                      value={state.learning_level}
                      onChange={setLearningLevel}
                      compact
                    />
                    <p className="text-xs text-[#6E5938] dark:text-[#DFC89F] bg-[#8E744B]/10 dark:bg-[#B69B70]/12 border border-[#8E744B]/25 dark:border-[#B69B70]/25 rounded-xl px-3.5 py-2.5 leading-relaxed">
                      <Lightbulb className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
                      {tutorial.levelNotes[state.learning_level]}
                    </p>
                  </div>

                  {/* DEMO MODE safety notice */}
                  {tutorial.simulationNotice && (
                    <div className="rounded-xl bg-[#8F610C]/8 dark:bg-[#E6BD72]/10 border border-[#8F610C]/25 dark:border-[#E6BD72]/25 p-3.5 flex items-start gap-2.5 text-xs text-[#8F610C] dark:text-[#E6BD72]">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="font-medium leading-relaxed">{tutorial.simulationNotice}</span>
                    </div>
                  )}

                  {/* 1. What is this feature? */}
                  <section className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-[#8E744B] dark:text-[#B69B70]">
                      1. What is this feature?
                    </h3>
                    <p className="text-sm text-[#333333] dark:text-[#DCDCDC] leading-relaxed">
                      {tutorial.whatItIs}
                    </p>
                  </section>

                  {/* 2. Why would I use it? */}
                  <section className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-[#8E744B] dark:text-[#B69B70]">
                      2. Why would I use it?
                    </h3>
                    <p className="text-sm text-[#333333] dark:text-[#DCDCDC] leading-relaxed">
                      {tutorial.whyUseIt}
                    </p>
                  </section>

                  {/* 3. Where can I find it? */}
                  <section className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-[#8E744B] dark:text-[#B69B70]">
                      3. Where can I find it?
                    </h3>
                    <div className="flex items-start gap-2 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3 text-xs leading-relaxed">
                      <MapPin className="w-4 h-4 text-[#8E744B] dark:text-[#B69B70] shrink-0 mt-0.5" />
                      <span>{tutorial.whereToFind}</span>
                    </div>
                  </section>

                  {/* 4. How do I use it? */}
                  <section className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-[#8E744B] dark:text-[#B69B70]">
                      4. How do I use it?
                    </h3>
                    <ol className="space-y-2">
                      {tutorial.howToSteps.map((s, idx) => (
                        <li
                          key={s.title}
                          className="flex items-start gap-3 rounded-xl bg-[#F5F5F3]/80 dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3 text-xs"
                        >
                          <span className="w-5 h-5 rounded-full bg-[#171717] text-white dark:bg-[#B69B70] dark:text-[#101010] font-mono-num tabular-nums text-[11px] font-semibold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="space-y-0.5">
                            <p className="font-semibold text-[#171717] dark:text-[#F5F5F5]">{s.title}</p>
                            <p className="text-[#636363] dark:text-[#A3A3A3] leading-relaxed">{s.detail}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </section>

                  {/* 5. Practical example */}
                  <section className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-[#8E744B] dark:text-[#B69B70]">
                      5. Practical example
                    </h3>
                    <p className="text-xs text-[#444444] dark:text-[#A3A3A3] bg-[#F5F5F3] dark:bg-[#222222] rounded-xl p-3.5 leading-relaxed">
                      {tutorial.practicalExample}
                    </p>
                  </section>

                  {/* 6. Important things to remember */}
                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold text-[#8E744B] dark:text-[#B69B70]">
                      6. Important things to remember
                    </h3>
                    <ul className="space-y-1.5">
                      {tutorial.rememberPoints.map((pt) => (
                        <li key={pt} className="flex items-start gap-2 text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#8E744B] dark:text-[#B69B70] shrink-0 mt-0.5" />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </>
              )}
            </div>

            {/* Footer */}
            {!justCompleted && (
              <div className="px-6 py-4 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => skipTutorial(tutorial.id)}
                    className="text-xs text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                  >
                    Skip for now
                  </button>
                  <Link
                    to={tutorial.route}
                    onClick={closeTutorial}
                    className="text-xs font-medium text-[#8E744B] dark:text-[#B69B70] hover:underline underline-offset-4"
                  >
                    {tutorial.routeLabel} →
                  </Link>
                </div>

                <button
                  type="button"
                  data-testid="tutorial-mark-complete-btn"
                  onClick={handleComplete}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#B69B70] dark:text-[#101010] px-5 py-2 text-xs font-semibold hover:opacity-90"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{alreadyCompleted ? 'Review Complete' : 'Mark Complete'}</span>
                </button>
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
