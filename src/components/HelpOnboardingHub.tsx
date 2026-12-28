import React, { useMemo } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  GLOSSARY_TERMS,
  HELP_CENTER_CATEGORIES,
  MODULE_TUTORIALS,
} from '../data/onboardingContent';
import { useOnboarding } from '../context/OnboardingContext';
import { LearningLevelSelector } from './LearningLevelSelector';
import { matchesForgivingSearch } from '../utils/search';

interface HelpOnboardingHubProps {
  searchQuery: string;
}

export function HelpOnboardingHub({ searchQuery }: HelpOnboardingHubProps) {
  const {
    state,
    openWelcome,
    openWizard,
    startTour,
    resumeTour,
    openTutorial,
    setLearningLevel,
    restoreChecklist,
    resetOnboarding,
  } = useOnboarding();

  const filteredTutorials = useMemo(() => {
    if (!searchQuery) return MODULE_TUTORIALS;
    return MODULE_TUTORIALS.filter((t) =>
      matchesForgivingSearch(searchQuery, [
        t.title,
        t.category,
        t.whatItIs,
        t.whyUseIt,
        t.practicalExample,
        ...t.howToSteps.map((s) => `${s.title} ${s.detail}`),
      ])
    );
  }, [searchQuery]);

  const filteredGlossary = useMemo(() => {
    const list = Object.values(GLOSSARY_TERMS);
    if (!searchQuery) return list;
    return list.filter((g) => matchesForgivingSearch(searchQuery, [g.term, g.definition]));
  }, [searchQuery]);

  const completedCount = state.completed_tutorials.length;
  const pct = Math.round((completedCount / MODULE_TUTORIALS.length) * 100);

  return (
    <div className="space-y-6">
      {/* Guided Learning Launch Strip */}
      <section
        aria-label="Interactive onboarding and tutorials hub"
        className="rounded-[18px] bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] p-6 text-[#F5F5F5] space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-medium text-[#D5BE97]">
              Interactive Learning Centre
            </p>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight">
              Learn AUVRENTA step by step
            </h2>
            <p className="text-xs sm:text-sm text-[#A3A3A3] leading-relaxed">
              Replay the welcome experience, launch the workspace setup wizard, walk through the 8-step spotlight tour, or pick any module tutorial below.
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-2">
            <span className="text-[11px] font-mono-num text-[#B69B70]">
              {completedCount} of {MODULE_TUTORIALS.length} tutorials completed — {pct}%
            </span>
            <LearningLevelSelector value={state.learning_level} onChange={setLearningLevel} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => (state.tour_status === 'paused' ? resumeTour() : startTour(0))}
            className="inline-flex items-center gap-2 rounded-xl bg-[#B69B70] text-[#101010] px-4 py-2 text-xs font-semibold hover:bg-[#C6AC82]"
          >
            {state.tour_status === 'paused' ? (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Resume Tour (Step {state.tour_step + 1})</span>
              </>
            ) : (
              <>
                <Compass className="w-3.5 h-3.5" />
                <span>{state.tour_status === 'completed' ? 'Restart Quick Tour' : 'Start Quick Tour'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={openWizard}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#222222] border border-[#303030] text-[#F5F5F5] px-4 py-2 text-xs font-medium hover:bg-[#2A2A2A]"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#B69B70]" />
            <span>Open Setup Wizard</span>
          </button>

          <button
            type="button"
            onClick={openWelcome}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] text-[#A3A3A3] px-4 py-2 text-xs hover:text-white hover:border-[#636363]"
          >
            <span>Welcome Screen</span>
          </button>

          <button
            type="button"
            onClick={() => {
              restoreChecklist();
              void resetOnboarding('tour');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs text-[#A3A3A3] hover:text-white"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Tour Progress</span>
          </button>
        </div>

        {/* 15 Structured Categories Quick Pills */}
        <div className="pt-3 border-t border-[#262626] flex flex-wrap gap-1.5">
          {HELP_CENTER_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => openTutorial(cat.moduleId)}
              className="rounded-lg bg-[#222222] border border-[#303030] px-3 py-1 text-[11px] text-[#A3A3A3] hover:border-[#B69B70] hover:text-white transition-colors"
            >
              {cat.title}
            </button>
          ))}
        </div>
      </section>

      {/* 14 Interactive Module Tutorials */}
      <section aria-labelledby="module-tutorials-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="module-tutorials-heading" className="text-base font-semibold tracking-tight">
              Interactive Module Tutorials ({filteredTutorials.length})
            </h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              Step-by-step walkthroughs covering every Auvrenta module with practical examples.
            </p>
          </div>
        </div>

        {filteredTutorials.length === 0 ? (
          <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
            No interactive tutorials matched your search query.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {filteredTutorials.map((tut) => {
              const done = state.completed_tutorials.includes(tut.id);
              const isLast = state.last_visited_tutorial === tut.id;
              return (
                <button
                  key={tut.id}
                  type="button"
                  onClick={() => openTutorial(tut.id)}
                  className={`text-left rounded-[18px] bg-white dark:bg-[#191919] border p-5 flex flex-col justify-between gap-3 transition-all hover:border-[#8E744B] dark:hover:border-[#B69B70] ${
                    done
                      ? 'border-[#186F50]/35 dark:border-[#54C99A]/30'
                      : isLast
                        ? 'border-[#8E744B]/60 dark:border-[#B69B70]/60'
                        : 'border-[#E6E6E3] dark:border-[#303030]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8E744B] dark:text-[#B69B70]">
                        <BookOpen className="w-3 h-3" />
                        {tut.estimatedMinutes} min
                      </span>
                      {done ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#186F50] dark:text-[#54C99A]">
                          <CheckCircle2 className="w-3 h-3" />
                          Done
                        </span>
                      ) : isLast ? (
                        <span className="text-[11px] font-semibold text-[#8E744B] dark:text-[#B69B70]">
                          Last viewed
                        </span>
                      ) : null}
                    </div>
                    <h3 className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      {tut.title}
                    </h3>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] line-clamp-2 leading-relaxed">
                      {tut.whatItIs}
                    </p>
                    {tut.simulationNotice && (
                      <p className="inline-flex items-center gap-1 text-[10px] font-medium text-[#8F610C] dark:text-[#E6BD72]">
                        <ShieldAlert className="w-3 h-3 shrink-0" />
                        Demo Mode — no real money
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#E6E6E3]/70 dark:border-[#303030] text-[11px] font-semibold">
                    <span>{done ? 'Review Tutorial' : 'Start Tutorial'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Financial Terms Glossary */}
      {filteredGlossary.length > 0 && (
        <section
          aria-labelledby="glossary-heading"
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-3"
        >
          <div>
            <h2 id="glossary-heading" className="text-base font-semibold tracking-[-0.015em]">
              Plain-English Financial Glossary ({filteredGlossary.length})
            </h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
              Quick definitions for common terms you will see across Auvrenta.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {filteredGlossary.map((g) => (
              <div
                key={g.id}
                className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3]/70 dark:border-[#303030] p-3.5 space-y-1"
              >
                <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">{g.term}</p>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                  {g.definition}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
