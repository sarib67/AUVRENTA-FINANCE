import React from 'react';
import { Check, ArrowLeft } from 'lucide-react';

export interface StepItem {
  id: string;
  label: string;
  description?: string;
}

interface StepProgressProps {
  steps: StepItem[];
  currentIndex: number;
  onBack?: () => void;
  backLabel?: string;
  className?: string;
}

export function StepProgress({
  steps,
  currentIndex,
  onBack,
  backLabel = 'Back',
  className = '',
}: StepProgressProps) {
  const currentStep = steps[currentIndex];
  return (
    <div
      data-testid="step-progress"
      aria-label={`Step ${currentIndex + 1} of ${steps.length}: ${currentStep?.label || ''}`}
      className={`rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222]/85 border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-3 space-y-2.5 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && currentIndex > 0 && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-2.5 py-1 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#EAEAE6] dark:hover:bg-[#2A2A2A] transition-colors min-h-[28px]"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>{backLabel}</span>
            </button>
          )}
          <span className="text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]">
            Step {currentIndex + 1} of {steps.length}
          </span>
        </div>
        <span className="text-[11px] font-medium text-[#186F50] dark:text-[#54C99A] truncate">
          {currentStep?.label}
        </span>
      </div>

      <ol className="flex items-center gap-1.5">
        {steps.map((step, idx) => {
          const isComplete = idx < currentIndex;
          const isCurrent = idx === currentIndex;
          return (
            <li key={step.id} className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center text-[10px] font-semibold border transition-colors ${
                    isComplete
                      ? 'bg-[#186F50] border-[#186F50] text-white dark:bg-[#54C99A] dark:border-[#54C99A] dark:text-[#101010]'
                      : isCurrent
                      ? 'bg-[#171717] border-[#171717] text-white ring-2 ring-[#171717]/20 dark:bg-[#F5F5F5] dark:border-[#F5F5F5] dark:text-[#171717] dark:ring-white/20'
                      : 'bg-white dark:bg-[#191919] border-[#D6D6D2] dark:border-[#383838] text-[#636363] dark:text-[#A3A3A3]'
                  }`}
                >
                  {isComplete ? <Check className="w-3 h-3" /> : idx + 1}
                </span>
                <span
                  className={`text-[11px] truncate ${
                    isCurrent
                      ? 'font-semibold text-[#171717] dark:text-[#F5F5F5]'
                      : isComplete
                      ? 'font-medium text-[#186F50] dark:text-[#54C99A]'
                      : 'text-[#636363] dark:text-[#A3A3A3]'
                  }`}
                >
                  {step.label}
                </span>
              </div>
              <div
                className={`mt-1.5 h-1 rounded-full transition-colors ${
                  isComplete
                    ? 'bg-[#186F50] dark:bg-[#54C99A]'
                    : isCurrent
                    ? 'bg-[#171717] dark:bg-[#F5F5F5]'
                    : 'bg-[#E2E2DE] dark:bg-[#303030]'
                }`}
              />
            </li>
          );
        })}
      </ol>

      {currentStep?.description && (
        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] leading-relaxed max-w-prose">
          {currentStep.description}
        </p>
      )}
    </div>
  );
}
