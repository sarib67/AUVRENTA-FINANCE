import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Loader2, RotateCcw } from 'lucide-react';
import { AURELIS_EASE, CrossfadeBlurIcon } from './MotionPrimitives';

interface StickyActionBarProps {
  visible: boolean;
  statusText: string;
  primaryLabel: string;
  savedLabel?: string;
  saving?: boolean;
  saved?: boolean;
  disabled?: boolean;
  disabledReason?: string | null;
  onPrimary: () => void;
  onReset?: () => void;
  resetLabel?: string;
  shortcutLabel?: string;
}

export function StickyActionBar({
  visible,
  statusText,
  primaryLabel,
  savedLabel = 'Saved',
  saving = false,
  saved = false,
  disabled = false,
  disabledReason,
  onPrimary,
  onReset,
  resetLabel = 'Discard',
  shortcutLabel = 'Ctrl + S',
}: StickyActionBarProps) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          data-testid="sticky-action-bar"
          initial={{ opacity: 0.96, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.16, ease: AURELIS_EASE }}
          className="sticky bottom-[144px] md:bottom-4 lg:pr-44 z-30 mt-4"
        >
          <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] shadow-[0_14px_36px_rgba(0,0,0,0.16)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.55)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5] truncate">
                {statusText}
              </p>
              {disabled && disabledReason ? (
                <p className="text-[11px] text-[#B83232] dark:text-[#F07878] mt-0.5 truncate">
                  {disabledReason}
                </p>
              ) : (
                <p className="hidden sm:block text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                  Review preview above or save directly ({shortcutLabel})
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onReset && (
                <button
                  type="button"
                  onClick={onReset}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 min-h-[40px] text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{resetLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onPrimary}
                disabled={saving || disabled}
                aria-describedby={disabled && disabledReason ? 'sticky-action-disabled-hint' : undefined}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2 min-h-[42px] text-xs font-medium transition-all btn-tactile ${
                  saved
                    ? 'bg-[#186F50] text-white dark:bg-[#54C99A] dark:text-[#101010]'
                    : 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] hover:opacity-90 disabled:opacity-45'
                }`}
              >
                <CrossfadeBlurIcon
                  stateKey={saving ? 'saving' : saved ? 'saved' : 'idle'}
                  icon={
                    saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : saved ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-current" />
                    )
                  }
                />
                <span>{saving ? 'Saving...' : saved ? savedLabel : primaryLabel}</span>
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
