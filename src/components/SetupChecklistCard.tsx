import React, { useMemo } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Compass,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import type { Account, AnalyticsOverview } from '../types';
import { useAuth } from '../context/AuthContext';
import { useOnboarding, OPEN_ONBOARDING_EVENT } from '../context/OnboardingContext';

interface SetupChecklistCardProps {
  accounts: Account[];
  overview: AnalyticsOverview | null;
}

interface ChecklistStepItem {
  id: string;
  title: string;
  detail: string;
  minutes: number;
  done: boolean;
  optional?: boolean;
  to?: string;
  action?: () => void;
  cta: string;
}

export function SetupChecklistCard({ accounts, overview }: SetupChecklistCardProps) {
  const { user } = useAuth();
  const {
    state,
    startTour,
    resumeTour,
    openTutorial,
    openWizard,
    dismissChecklistItem,
    toggleChecklistCollapsed,
    dismissChecklist,
  } = useOnboarding();

  const steps = useMemo<ChecklistStepItem[]>(() => {
    const hasProfile = Boolean(user?.full_name && user.full_name.trim().length >= 2);
    const hasPrefs = Boolean(user?.currency_preference && user?.timezone);
    const hasTheme = Boolean(user?.theme_preference);
    const hasAccount = accounts.length > 0;
    const hasTx =
      (overview?.transactions_count ?? 0) > 0 ||
      (overview?.recent_activity?.length ?? 0) > 0 ||
      (overview?.kpis.total_revenue_cents ?? 0) > 0 ||
      (overview?.kpis.total_expenses_cents ?? 0) > 0;

    return [
      {
        id: 'profile',
        title: 'Complete your profile',
        detail: 'Confirm your display name and workspace setup.',
        minutes: 1,
        done: hasProfile && state.wizard_completed,
        action: openWizard,
        cta: 'Open setup',
      },
      {
        id: 'preferences',
        title: 'Configure workspace preferences',
        detail: 'Pick reporting currency, timezone, and date format.',
        minutes: 1,
        done: hasPrefs && state.wizard_completed,
        to: '/settings',
        cta: 'Review',
      },
      {
        id: 'appearance',
        title: 'Choose your preferred appearance',
        detail: 'Light, dark, or system theme matching your space.',
        minutes: 1,
        done: hasTheme && state.wizard_completed,
        to: '/settings',
        cta: 'Appearance',
      },
      {
        id: 'dashboard_tutorial',
        title: 'Learn your dashboard',
        detail: 'Complete the Dashboard walkthrough tutorial.',
        minutes: 2,
        done: state.completed_tutorials.includes('dashboard'),
        action: () => openTutorial('dashboard'),
        cta: 'Tutorial',
      },
      {
        id: 'account',
        title: 'Add your first account',
        detail: 'Track operating cash, savings, or investments.',
        minutes: 2,
        done: hasAccount,
        to: '/accounts',
        cta: 'Add account',
      },
      {
        id: 'transactions',
        title: 'Review your transactions',
        detail: 'Record or review entries, filters, and statuses.',
        minutes: 2,
        done: hasTx && state.completed_tutorials.includes('transactions'),
        action: () => openTutorial('transactions'),
        cta: 'Learn',
      },
      {
        id: 'payments',
        title: 'Explore Payments safely',
        detail: 'Walk through the guided DEMO MODE payment flow.',
        minutes: 3,
        done: state.completed_tutorials.includes('payments'),
        optional: true,
        action: () => openTutorial('payments'),
        cta: 'Walkthrough',
      },
      {
        id: 'analytics',
        title: 'Discover Analytics',
        detail: 'Learn how to interpret cash flow charts and forecasts.',
        minutes: 2,
        done: state.completed_tutorials.includes('analytics'),
        optional: true,
        action: () => openTutorial('analytics'),
        cta: 'Learn',
      },
      {
        id: 'assistant',
        title: 'Try the AI Assistant',
        detail: 'Learn what AUVRENTA AI can answer and verify.',
        minutes: 2,
        done: state.completed_tutorials.includes('assistant'),
        optional: true,
        action: () => openTutorial('assistant'),
        cta: 'Tutorial',
      },
      {
        id: 'tour',
        title: 'Complete the application tour',
        detail: 'Take the 8-step interactive spotlight tour.',
        minutes: 2,
        done: state.tour_status === 'completed',
        action: () => (state.tour_status === 'paused' ? resumeTour() : startTour(0)),
        cta: state.tour_status === 'paused' ? 'Resume tour' : 'Start tour',
      },
    ];
  }, [
    user,
    accounts.length,
    overview,
    state.wizard_completed,
    state.completed_tutorials,
    state.tour_status,
    openWizard,
    openTutorial,
    resumeTour,
    startTour,
  ]);

  const visibleSteps = steps.filter(
    (s) => !state.dismissed_checklist_items.includes(s.id)
  );
  const completedCount = visibleSteps.filter((s) => s.done).length;
  const totalCount = visibleSteps.length || 1;
  const pct = Math.round((completedCount / totalCount) * 100);
  const minutesLeft = visibleSteps
    .filter((s) => !s.done)
    .reduce((sum, s) => sum + s.minutes, 0);

  if (!user || state.checklist_dismissed || completedCount === totalCount) {
    return null;
  }

  return (
    <section
      data-testid="setup-checklist-card"
      aria-label="Your AUVRENTA Setup checklist"
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#8E744B] dark:text-[#D5BE97] font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Your AUVRENTA Setup</span>
            <span className="font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] font-medium">
              · {completedCount} of {totalCount} steps completed — {pct}%
            </span>
            {minutesLeft > 0 && (
              <span className="text-[11px] font-normal text-[#636363] dark:text-[#A3A3A3]">
                (~{minutesLeft} min left)
              </span>
            )}
          </div>
          <h2 className="text-base font-semibold tracking-[-0.015em]">
            Get comfortable with your workspace at your own pace
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="checklist-start-tour-btn"
            onClick={() => (state.tour_status === 'paused' ? resumeTour() : startTour(0))}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#8E744B] text-white dark:bg-[#B69B70] dark:text-[#101010] px-3 py-1.5 text-[11px] font-semibold hover:opacity-90"
          >
            {state.tour_status === 'paused' ? (
              <>
                <Play className="w-3 h-3" />
                <span>Resume Tour</span>
              </>
            ) : (
              <>
                <Compass className="w-3 h-3" />
                <span>Quick Tour</span>
              </>
            )}
          </button>
          <button
            type="button"
            data-testid="launch-guided-setup-btn"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_ONBOARDING_EVENT))}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-1.5 text-[11px] font-semibold hover:opacity-90"
          >
            <Sparkles className="w-3 h-3" />
            <span>Setup Wizard</span>
          </button>
          <button
            type="button"
            onClick={toggleChecklistCollapsed}
            aria-expanded={!state.checklist_collapsed}
            aria-label={state.checklist_collapsed ? 'Expand checklist' : 'Collapse checklist'}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-[11px] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
          >
            {state.checklist_collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
            <span>{state.checklist_collapsed ? 'Expand' : 'Collapse'}</span>
          </button>
          <button
            type="button"
            data-testid="dismiss-setup-checklist-btn"
            onClick={dismissChecklist}
            aria-label="Hide setup checklist"
            className="inline-flex items-center gap-1 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-[11px] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
          >
            <X className="w-3 h-3" />
            <span>Hide</span>
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div
        className="h-1.5 w-full rounded-full bg-[#F5F5F3] dark:bg-[#222222] overflow-hidden"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Onboarding checklist progress"
      >
        <div
          className="h-full rounded-full bg-[#8E744B] dark:bg-[#B69B70] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      {!state.checklist_collapsed && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {visibleSteps.map((step) => (
            <div
              key={step.id}
              data-testid={`setup-step-${step.id}`}
              className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                step.done
                  ? 'border-[#8E744B]/30 bg-[#8E744B]/6 dark:bg-[#B69B70]/8'
                  : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/50 dark:bg-[#222222]/50'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-1.5">
                  <div className="flex items-start gap-2 min-w-0">
                    {step.done ? (
                      <CheckCircle2 className="w-4 h-4 text-[#8E744B] dark:text-[#B69B70] shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#A3A3A3] shrink-0 mt-0.5" />
                    )}
                    <p
                      className={`text-xs font-semibold leading-snug ${
                        step.done
                          ? 'line-through text-[#636363] dark:text-[#A3A3A3]'
                          : 'text-[#171717] dark:text-[#F5F5F5]'
                      }`}
                    >
                      {step.title}
                    </p>
                  </div>
                  {step.optional && !step.done && (
                    <button
                      type="button"
                      onClick={() => dismissChecklistItem(step.id)}
                      aria-label={`Dismiss optional step: ${step.title}`}
                      className="text-[#858585] hover:text-[#171717] dark:hover:text-white shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] pl-6 leading-snug">
                  {step.detail}
                </p>
              </div>

              {!step.done && (
                <div className="pl-6 flex items-center justify-between gap-2">
                  {step.action ? (
                    <button
                      type="button"
                      onClick={step.action}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4"
                    >
                      <span>{step.cta}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ) : (
                    <Link
                      to={step.to || '/'}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4"
                    >
                      <span>{step.cta}</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
