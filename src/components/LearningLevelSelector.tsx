import React from 'react';
import type { LearningLevel } from '../data/onboardingContent';

interface LearningLevelSelectorProps {
  value: LearningLevel;
  onChange: (level: LearningLevel) => void;
  compact?: boolean;
}

const LEVELS: { id: LearningLevel; label: string }[] = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'intermediate', label: 'Intermediate' },
  { id: 'advanced', label: 'Advanced' },
];

export function LearningLevelSelector({
  value,
  onChange,
  compact = false,
}: LearningLevelSelectorProps) {
  return (
    <div
      role="group"
      aria-label="Learning guidance level"
      className={`inline-flex items-center rounded-full bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-0.5 ${
        compact ? 'w-full' : ''
      }`}
    >
      {LEVELS.map((lvl) => {
        const active = value === lvl.id;
        return (
          <button
            key={lvl.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(lvl.id)}
            className={`${compact ? 'flex-1 py-1 text-[11px]' : 'px-3 py-1 text-xs'} rounded-full font-medium transition-colors ${
              active
                ? 'bg-[#171717] text-white dark:bg-[#B69B70] dark:text-[#101010]'
                : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
            }`}
          >
            {lvl.label}
          </button>
        );
      })}
    </div>
  );
}
