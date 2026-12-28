import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  Bookmark,
  Check,
  CheckCircle2,
  Download,
  Flag,
  Lock,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { usePrefersReducedMotion, useSupportsFinePointer } from '../hooks/usePerceivedPerf';
import { AppSelect } from './AppSelect';

// ---------------------------------------------------------------------------
// 01. OTP FUSION — 6 Smoked-Glass Cells + SVG smin/Gooey Focus & Verify Lock
// ---------------------------------------------------------------------------
export interface OtpFusionInputProps {
  value: string;
  onChange: (nextOtp: string) => void;
  onComplete?: (otp: string) => void;
  status?: 'idle' | 'verifying' | 'verified' | 'error';
  disabled?: boolean;
  autoFocus?: boolean;
}

export function OtpFusionInput({
  value,
  onChange,
  onComplete,
  status = 'idle',
  disabled = false,
  autoFocus = true,
}: OtpFusionInputProps) {
  const reduced = usePrefersReducedMotion();
  const filterId = useId().replace(/:/g, '');
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);

  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  useEffect(() => {
    if (autoFocus && !disabled) {
      const timer = window.setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [autoFocus, disabled]);

  const emitChange = useCallback(
    (nextArray: string[]) => {
      const joined = nextArray.join('').slice(0, 6);
      onChange(joined);
      if (/^\d{6}$/.test(joined) && onComplete) {
        onComplete(joined);
      }
    },
    [onChange, onComplete]
  );

  const handleDigitInput = (index: number, raw: string) => {
    if (disabled || status === 'verified') return;
    const onlyDigits = raw.replace(/\D/g, '');
    if (!onlyDigits) {
      const next = [...digits];
      next[index] = '';
      emitChange(next);
      return;
    }

    if (onlyDigits.length > 1) {
      // Handle multi-digit / OTP autofill / paste
      const next = [...digits];
      for (let offset = 0; offset < 6 && offset < onlyDigits.length; offset++) {
        const targetIdx = index + offset;
        if (targetIdx < 6) next[targetIdx] = onlyDigits[offset];
      }
      emitChange(next);
      const jump = Math.min(5, index + onlyDigits.length);
      inputRefs.current[jump]?.focus();
      return;
    }

    if (status === 'error') {
      const fresh = ['', '', '', '', '', ''];
      fresh[0] = onlyDigits;
      emitChange(fresh);
      inputRefs.current[1]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = onlyDigits;
    emitChange(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        emitChange(next);
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        emitChange(next);
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
      e.preventDefault();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (disabled || status === 'verified') return;
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = Array.from({ length: 6 }, (_, i) => pasted[i] || '');
    emitChange(next);
    const focusIdx = Math.min(5, pasted.length - 1);
    if (focusIdx >= 0) inputRefs.current[focusIdx]?.focus();
  };

  const activeStepRatio = (focusedIndex + 0.5) / 6;

  return (
    <div className="relative select-none" data-testid="otp-fusion-group">
      {/* Hidden SVG Smooth-Minimum Metaball Filter for Liquid Bridge */}
      <svg className="sr-only" aria-hidden="true">
        <defs>
          <filter id={`smin-${filterId}`}>
            <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
              result="goo"
            />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>

      {/* Ambient Liquid Fusion Bridge Track */}
      {!reduced && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-1 top-1/2 -translate-y-1/2 h-14 flex items-center justify-center opacity-70"
          style={{ filter: `url(#smin-${filterId})` }}
        >
          <div className="relative w-full h-10 flex items-center justify-between px-3">
            {digits.map((d, idx) => (
              <div
                key={idx}
                className={`w-7 h-7 rounded-full transition-all duration-300 ${
                  status === 'verified'
                    ? 'bg-[#186F50]/35 dark:bg-[#54C99A]/30 scale-125'
                    : d || focusedIndex === idx
                    ? 'bg-[#171717]/12 dark:bg-white/15 scale-105'
                    : 'bg-transparent scale-75'
                }`}
              />
            ))}
            {status === 'verified' && (
              <motion.div
                initial={{ scaleX: 0.2, opacity: 0 }}
                animate={{ scaleX: 1, opacity: 1 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-x-4 h-7 rounded-full bg-[#186F50]/25 dark:bg-[#54C99A]/25"
              />
            )}
          </div>
        </div>
      )}

      {/* Subtle horizontal focus rail */}
      {!reduced && status !== 'verified' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#E6E6E3]/60 dark:bg-[#303030]/70 overflow-hidden"
        >
          <motion.div
            className="h-full w-1/6 rounded-full bg-[#171717] dark:bg-white"
            animate={{ x: `${focusedIndex * 100}%` }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          />
        </div>
      )}

      <div
        className={`relative z-10 flex items-center justify-center gap-1.5 sm:gap-2 pb-2 ${
          status === 'error' ? 'otp-shake' : ''
        }`}
      >
        {digits.map((digit, idx) => {
          const isFocused = focusedIndex === idx;
          const isVerified = status === 'verified';
          const isError = status === 'error';
          return (
            <React.Fragment key={idx}>
              {idx === 3 && (
                <span
                  aria-hidden="true"
                  className="text-sm font-semibold text-[#636363] dark:text-[#A3A3A3] px-0.5 select-none"
                >
                  —
                </span>
              )}
              <motion.div
                animate={
                  isVerified
                    ? { scale: [1, 1.04, 1], transition: { delay: idx * 0.03, duration: 0.28 } }
                    : digit
                    ? { scale: [0.95, 1.03, 1], transition: { duration: 0.16 } }
                    : { scale: 1 }
                }
                className="relative"
              >
                <input
                  ref={(el) => {
                    inputRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                  maxLength={6}
                  disabled={disabled || isVerified}
                  value={digit}
                  aria-label={`Verification digit ${idx + 1} of 6`}
                  onFocus={(e) => {
                    setFocusedIndex(idx);
                    e.currentTarget.select();
                  }}
                  onChange={(e) => handleDigitInput(idx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  onPaste={handlePaste}
                  className={`w-9 h-11 sm:w-11 sm:h-13 text-center font-mono-num tabular-nums text-lg sm:text-xl font-semibold rounded-xl optical-glass transition-all duration-200 focus:outline-none ${
                    isVerified
                      ? 'border-[#186F50] dark:border-[#54C99A] text-[#186F50] dark:text-[#54C99A] ring-2 ring-[#186F50]/25 dark:ring-[#54C99A]/25'
                      : isError
                      ? 'border-[#B83232] dark:border-[#F07878] text-[#B83232] dark:text-[#F07878] ring-2 ring-[#B83232]/20'
                      : isFocused
                      ? 'border-[#171717] dark:border-white ring-2 ring-[#171717]/20 dark:ring-white/25 text-[#171717] dark:text-white'
                      : digit
                      ? 'border-[#171717]/40 dark:border-white/35 text-[#171717] dark:text-white'
                      : 'text-[#171717] dark:text-[#F5F5F5]'
                  }`}
                />
              </motion.div>
            </React.Fragment>
          );
        })}

        {status === 'verified' && (
          <motion.span
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            className="ml-1 inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#186F50]/15 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]"
            title="Verification confirmed"
          >
            <Lock className="w-4 h-4" />
          </motion.span>
        )}
      </div>

      {/* Subtle ambient glow indicator position */}
      <span className="sr-only" data-focus-ratio={activeStepRatio.toFixed(2)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 02. LIQUID TABS — Smoked Optical-Glass Sliding Capsule
// ---------------------------------------------------------------------------
export interface LiquidTabOption {
  id: string;
  label: string;
  badge?: string | number;
  icon?: React.ReactNode;
}

export function LiquidTabs({
  tabs,
  value,
  onChange,
  layoutId = 'liquid-tab-pill',
  size = 'md',
  variant = 'segmented',
  gridColsClass = 'grid-cols-2 sm:grid-cols-4',
  className = '',
}: {
  tabs: LiquidTabOption[];
  value: string;
  onChange: (id: string) => void;
  layoutId?: string;
  size?: 'sm' | 'md';
  variant?: 'segmented' | 'grid';
  gridColsClass?: string;
  className?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const isGrid = variant === 'grid';

  return (
    <div
      role="tablist"
      className={
        isGrid
          ? `grid ${gridColsClass} gap-2 p-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] w-full ${className}`
          : `inline-flex flex-wrap items-center gap-2 p-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] max-w-full ${className}`
      }
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`relative z-10 inline-flex rounded-[8px] tracking-[-0.01em] transition-colors btn-tactile ${
              isGrid
                ? 'flex-col items-start justify-center sm:flex-row sm:items-center sm:justify-center gap-1.5 sm:gap-2 min-h-[52px] sm:min-h-[42px] px-3.5 py-2 text-xs font-medium text-left sm:text-center min-w-0'
                : size === 'sm'
                ? 'items-center justify-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0'
                : 'items-center justify-center gap-2 min-h-[38px] px-4 py-2 text-xs sm:text-[13px] font-medium whitespace-nowrap shrink-0'
            } ${
              active
                ? 'text-white dark:text-[#171717]'
                : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={
                  reduced
                    ? { duration: 0.01 }
                    : { type: 'spring', stiffness: 440, damping: 34, mass: 0.85 }
                }
                className="absolute inset-0 -z-10 rounded-[8px] bg-[#171717] dark:bg-[#F5F5F5] shadow-[0_4px_12px_-3px_rgba(0,0,0,0.25)] dark:shadow-[0_4px_12px_-3px_rgba(0,0,0,0.5)]"
              />
            )}
            {tab.icon && (
              <span className="shrink-0 flex items-center justify-center">{tab.icon}</span>
            )}
            <span className={isGrid ? 'leading-snug' : ''}>{tab.label}</span>
            {tab.badge !== undefined && (
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md tabular-nums shrink-0 ${
                  active
                    ? 'bg-white/20 text-white dark:bg-[#171717]/15 dark:text-[#171717]'
                    : 'bg-[#E9E9E5] dark:bg-[#2A2A2A] text-[#636363] dark:text-[#A3A3A3]'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 03. REACTION DOCK — Optimistic Smoked-Glass Micro-Reactions
// ---------------------------------------------------------------------------
export type ReactionType = 'helpful' | 'bookmark' | 'acknowledge' | 'flag';

const REACTION_META: Record<ReactionType, { label: string; icon: React.ReactNode }> = {
  helpful: { label: 'Helpful', icon: <ThumbsUp className="w-3.5 h-3.5" /> },
  bookmark: { label: 'Save', icon: <Bookmark className="w-3.5 h-3.5" /> },
  acknowledge: { label: 'Reviewed', icon: <Check className="w-3.5 h-3.5" /> },
  flag: { label: 'Follow-up', icon: <Flag className="w-3.5 h-3.5" /> },
};

export function ReactionDock({
  targetType,
  targetId,
  activeReactions,
  onToggle,
  options = ['helpful', 'bookmark', 'acknowledge'],
  compact = false,
}: {
  targetType: 'ai_message' | 'task' | 'notification' | 'watchlist';
  targetId: string;
  activeReactions: Set<ReactionType>;
  onToggle: (targetType: 'ai_message' | 'task' | 'notification' | 'watchlist', targetId: string, reaction: ReactionType) => Promise<void>;
  options?: ReactionType[];
  compact?: boolean;
}) {
  return (
    <div
      className={`inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-1 ${
        compact ? 'py-0.5' : 'py-1'
      }`}
      data-testid={`reaction-dock-${targetType}-${targetId}`}
    >
      {options.map((reaction) => {
        const meta = REACTION_META[reaction];
        const isActive = activeReactions.has(reaction);
        return (
          <button
            key={reaction}
            type="button"
            onClick={() => void onToggle(targetType, targetId, reaction)}
            aria-pressed={isActive}
            aria-label={`${meta.label} (${targetType})`}
            title={meta.label}
            className={`inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[11px] font-medium transition-all btn-tactile ${
              isActive
                ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
                : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            {meta.icon}
            {!compact && <span>{meta.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 04. FACE ID UNLOCK — Post-OTP Visual Verification Transition (Zero Fake Bio)
// ---------------------------------------------------------------------------
export function FaceIdUnlockOverlay({
  open,
  label = 'Identity & Email Verified',
  sublabel = 'Establishing encrypted Auvrenta workspace session…',
  onComplete,
}: {
  open: boolean;
  label?: string;
  sublabel?: string;
  onComplete: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const [phase, setPhase] = useState<'scanning' | 'complete'>('scanning');
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!open) return;
    setPhase('scanning');
    const t1 = window.setTimeout(() => setPhase('complete'), reduced ? 120 : 620);
    const t2 = window.setTimeout(() => onCompleteRef.current(), reduced ? 240 : 1080);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [open, reduced]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/45 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-xs rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-2xl p-6 text-center"
          >
            <div className="relative mx-auto w-24 h-24 rounded-full flex items-center justify-center border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/70 dark:bg-[#222222]/80 overflow-hidden">
              {/* Optical wireframe shield geometry */}
              <svg viewBox="0 0 100 100" className="w-16 h-16" aria-hidden="true">
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.18"
                  strokeWidth="2"
                />
                <motion.circle
                  cx="50"
                  cy="50"
                  r="42"
                  fill="none"
                  stroke={phase === 'complete' ? '#186F50' : 'currentColor'}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray="264"
                  initial={{ strokeDashoffset: 264 }}
                  animate={{ strokeDashoffset: phase === 'complete' ? 0 : 75 }}
                  transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                />
                {/* Optical corner reticle */}
                <path
                  d="M32 40 V32 H40 M60 32 H68 V40 M32 60 V68 H40 M60 68 H68 V60"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity={phase === 'complete' ? 0 : 0.65}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>

              {/* Horizontal optical scan sweep during scanning phase */}
              {phase === 'scanning' && !reduced && (
                <motion.div
                  aria-hidden="true"
                  initial={{ y: -32 }}
                  animate={{ y: 32 }}
                  transition={{ repeat: Infinity, repeatType: 'reverse', duration: 0.65, ease: 'easeInOut' }}
                  className="absolute inset-x-3 h-[2px] bg-gradient-to-r from-transparent via-[#171717] dark:via-white to-transparent opacity-80"
                />
              )}

              {/* Completion icon */}
              <AnimatePresence>
                {phase === 'complete' && (
                  <motion.div
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                    className="absolute inset-0 flex items-center justify-center text-[#186F50] dark:text-[#54C99A]"
                  >
                    <CheckCircle2 className="w-10 h-10" />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <p className="mt-5 text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
              {phase === 'complete' ? label : 'Verifying Security Session…'}
            </p>
            <p className="mt-1 text-xs text-[#636363] dark:text-[#A3A3A3]">
              {phase === 'complete' ? 'Server token confirmed. Entering workspace.' : sublabel}
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// 05. LIQUID RATING — 1-to-5 Smoked-Glass Selector Bar (Help / Feedback)
// ---------------------------------------------------------------------------
const RATING_LABELS = ['Needs work', 'Fair', 'Good', 'Very good', 'Exceptional'];

export function LiquidRating({
  value,
  onChange,
  disabled = false,
}: {
  value: number;
  onChange: (rating: number) => void;
  disabled?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const reduced = usePrefersReducedMotion();
  const activeRating = hoverIdx ?? value;

  return (
    <div className="space-y-2">
      <div
        role="radiogroup"
        aria-label="Rate Auvrenta Help Centre experience"
        onMouseLeave={() => setHoverIdx(null)}
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030]"
      >
        {[1, 2, 3, 4, 5].map((num) => {
          const isSelected = activeRating === num;
          const isFilled = activeRating >= num;
          return (
            <button
              key={num}
              type="button"
              role="radio"
              aria-checked={value === num}
              aria-label={`Rate ${num} out of 5: ${RATING_LABELS[num - 1]}`}
              disabled={disabled}
              onMouseEnter={() => setHoverIdx(num)}
              onClick={() => onChange(num)}
              className={`relative z-10 w-10 h-9 rounded-[8px] text-xs font-semibold tabular-nums transition-colors btn-tactile ${
                isSelected
                  ? 'text-white dark:text-[#171717]'
                  : isFilled
                  ? 'text-[#171717] dark:text-[#F5F5F5]'
                  : 'text-[#636363] dark:text-[#A3A3A3]'
              }`}
            >
              {isSelected && (
                <motion.span
                  layoutId="liquid-rating-capsule"
                  transition={reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 420, damping: 30 }}
                  className="absolute inset-0 -z-10 rounded-[8px] bg-[#171717] dark:bg-[#F5F5F5]"
                />
              )}
              {num}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-[#636363] dark:text-[#A3A3A3] min-h-[16px]">
        {activeRating >= 1 ? `${activeRating}/5 · ${RATING_LABELS[activeRating - 1]}` : 'Select a rating (1 to 5)'}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 06. SPLIT CONFIRM — Two-Stage Glass Confirmation for Destructive Actions
// ---------------------------------------------------------------------------
export function SplitConfirmButton({
  label,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  pendingLabel = 'Processing…',
  icon,
  variant = 'danger',
  disabled = false,
  onConfirm,
}: {
  label: string;
  confirmLabel?: string;
  cancelLabel?: string;
  pendingLabel?: string;
  icon?: React.ReactNode;
  variant?: 'danger' | 'neutral';
  disabled?: boolean;
  onConfirm: () => Promise<void> | void;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!armed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setArmed(false);
    };
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setArmed(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onOutside);
    };
  }, [armed]);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
      setArmed(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={containerRef} className="inline-flex items-center">
      <AnimatePresence mode="wait" initial={false}>
        {!armed ? (
          <motion.button
            key="trigger"
            type="button"
            initial={{ opacity: 0.7, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.16 }}
            disabled={disabled || busy}
            onClick={() => setArmed(true)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all btn-tactile disabled:opacity-50 ${
              variant === 'danger'
                ? 'border border-[#B83232]/35 bg-[#B83232]/8 text-[#B83232] dark:text-[#F07878] hover:bg-[#B83232]/15'
                : 'border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#222222]'
            }`}
          >
            {icon}
            <span>{label}</span>
          </motion.button>
        ) : (
          <motion.div
            key="split"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030]"
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => setArmed(false)}
              className="inline-flex items-center gap-1 rounded-[8px] px-3 py-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] btn-tactile"
            >
              <X className="w-3.5 h-3.5" />
              <span>{cancelLabel}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-xs font-semibold bg-[#B83232] text-white dark:bg-[#F07878] dark:text-[#171717] hover:opacity-90 disabled:opacity-60 btn-tactile"
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>{busy ? pendingLabel : confirmLabel}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 07. LIVE DOWNLOAD — Real Stream Progress / Indeterminate Shimmer
// ---------------------------------------------------------------------------
export function LiveDownloadButton({
  endpoint,
  filename,
  label = 'Export Report',
  className = '',
  variant = 'glass',
}: {
  endpoint: string;
  filename: string;
  label?: string;
  className?: string;
  variant?: 'glass' | 'solid';
}) {
  const [state, setState] = useState<'idle' | 'downloading' | 'complete' | 'error'>('idle');
  const [percent, setPercent] = useState<number | null>(null);
  const [bytesLoaded, setBytesLoaded] = useState(0);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const triggerDownload = async () => {
    if (state === 'downloading') return;
    setState('downloading');
    setPercent(null);
    setBytesLoaded(0);

    try {
      let token = apiClient.getToken();
      if (!token) {
        token = await apiClient.refreshAccessToken();
      }
      const apiBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';
      const url = endpoint.startsWith('http') || endpoint.startsWith('/api') ? endpoint : `${apiBase}${endpoint}`;

      const res = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentLengthHeader = res.headers.get('Content-Length');
      const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;

      const chunks: Uint8Array[] = [];
      let received = 0;

      if (res.body) {
        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            setBytesLoaded(received);
            if (totalBytes > 0) {
              setPercent(Math.min(100, Math.round((received / totalBytes) * 100)));
            }
          }
        }
      } else {
        const buf = new Uint8Array(await res.arrayBuffer());
        chunks.push(buf);
        received = buf.byteLength;
        setBytesLoaded(received);
      }

      const contentType = res.headers.get('Content-Type') || 'application/octet-stream';
      const blob = new Blob(chunks as BlobPart[], { type: contentType });
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

      setPercent(100);
      setState('complete');
      resetTimerRef.current = window.setTimeout(() => {
        setState('idle');
        setPercent(null);
      }, 2400);
    } catch {
      setState('error');
    }
  };

  const formattedKb = bytesLoaded > 0 ? `${Math.max(1, Math.round(bytesLoaded / 1024))} KB` : '';

  return (
    <button
      type="button"
      onClick={() => void triggerDownload()}
      disabled={state === 'downloading'}
      className={`relative overflow-hidden inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold btn-tactile ${
        variant === 'solid'
          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
          : 'border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#222222]'
      } ${className}`}
    >
      {/* Progress Track */}
      {state === 'downloading' && (
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-black/10 dark:bg-white/15 overflow-hidden">
          {percent !== null ? (
            <span
              className="block h-full bg-[#186F50] dark:bg-[#54C99A] progress-bar-linear"
              style={{ width: `${percent}%` }}
            />
          ) : (
            <span className="block h-full w-1/2 bg-[#186F50] dark:bg-[#54C99A] stream-indeterminate" />
          )}
        </span>
      )}

      {state === 'downloading' ? (
        <>
          <Download className="w-3.5 h-3.5 animate-pulse" />
          <span className="tabular-nums">
            {percent !== null ? `Downloading ${percent}%` : formattedKb ? `Streaming ${formattedKb}` : 'Downloading…'}
          </span>
        </>
      ) : state === 'complete' ? (
        <>
          <CheckCircle2 className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
          <span>Exported</span>
        </>
      ) : state === 'error' ? (
        <>
          <RefreshCw className="w-3.5 h-3.5 text-[#B83232] dark:text-[#F07878]" />
          <span>Retry Export</span>
        </>
      ) : (
        <>
          <Download className="w-3.5 h-3.5" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// 08. MAGNETIC SAVE — Pointer-Tracking Optical Glass CTA (Touch/Motion Safe)
// ---------------------------------------------------------------------------
export function MagneticSaveButton({
  children,
  saving = false,
  saved = false,
  savedLabel = 'Saved',
  disabled = false,
  type = 'button',
  onClick,
  className = '',
  variant = 'solid',
}: {
  children: React.ReactNode;
  saving?: boolean;
  saved?: boolean;
  savedLabel?: string;
  disabled?: boolean;
  type?: 'button' | 'submit';
  onClick?: () => void;
  className?: string;
  variant?: 'solid' | 'glass';
}) {
  const reduced = usePrefersReducedMotion();
  const finePointer = useSupportsFinePointer();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0, gx: 50, gy: 50 });

  const enableMagnetic = finePointer && !reduced && !disabled && !saving;

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!enableMagnetic || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const maxShift = 5;
    setOffset({
      x: (relX - 0.5) * maxShift * 2,
      y: (relY - 0.5) * maxShift * 2,
      gx: Math.round(relX * 100),
      gy: Math.round(relY * 100),
    });
  };

  const resetOffset = () => {
    if (offset.x !== 0 || offset.y !== 0) {
      setOffset({ x: 0, y: 0, gx: 50, gy: 50 });
    }
  };

  return (
    <motion.button
      ref={btnRef}
      type={type}
      disabled={disabled || saving}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={resetOffset}
      animate={{ x: offset.x, y: offset.y }}
      transition={reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 320, damping: 22, mass: 0.5 }}
      className={`relative overflow-hidden inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-semibold btn-tactile disabled:opacity-60 ${
        variant === 'solid'
          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-sm'
          : 'border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#222222]'
      } ${className}`}
    >
      {enableMagnetic && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20 transition-opacity duration-200"
          style={{
            background: `radial-gradient(circle 64px at ${offset.gx}% ${offset.gy}%, rgba(255,255,255,0.65), transparent 70%)`,
          }}
        />
      )}
      {saved ? (
        <>
          <Check className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
          <span>{savedLabel}</span>
        </>
      ) : (
        children
      )}
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// 09. DYNAMIC CALL — Expanding Glass Wave Card for Advisor Callback Request
// ---------------------------------------------------------------------------
export function DynamicCallCard({
  defaultPhone = '',
  onScheduled,
}: {
  defaultPhone?: string;
  onScheduled?: (ticket: { ticket_code: string; callback_phone: string; preferred_window: string }) => void;
}) {
  const reduced = usePrefersReducedMotion();
  const [stage, setStage] = useState<'collapsed' | 'expanded' | 'submitting' | 'scheduled'>('collapsed');
  const [phone, setPhone] = useState(defaultPhone);
  const [windowChoice, setWindowChoice] = useState('Within 30 minutes');
  const [topic, setTopic] = useState('Treasury Liquidity & Account Review');
  const [error, setError] = useState('');
  const [scheduledInfo, setScheduledInfo] = useState<{
    ticket_code: string;
    callback_phone: string;
    preferred_window: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) {
      setError('Enter a valid direct or office callback number (at least 7 digits).');
      return;
    }

    setStage('submitting');
    try {
      const res = await apiClient.post<{
        ticket: { ticket_code: string; callback_phone: string; preferred_window: string };
      }>('/support/callback', {
        phone: phone.trim(),
        preferred_window: windowChoice,
        topic: topic.trim() || 'Treasury Advisory Desk Callback',
      });
      setScheduledInfo(res.ticket);
      setStage('scheduled');
      onScheduled?.(res.ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue callback request.');
      setStage('expanded');
    }
  };

  return (
    <motion.div
      layout
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 overflow-hidden relative"
      data-testid="dynamic-call-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="relative w-12 h-12 rounded-xl flex items-center justify-center bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shrink-0">
            {stage === 'submitting' && !reduced && (
              <motion.span
                aria-hidden="true"
                initial={{ scale: 1, opacity: 0.5 }}
                animate={{ scale: 1.5, opacity: 0 }}
                transition={{ repeat: Infinity, duration: 1.2, ease: 'easeOut' }}
                className="absolute inset-0 rounded-xl border border-[#171717] dark:border-white"
              />
            )}
            <PhoneCall className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
                Treasury Advisory Desk
              </h2>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]">
                {stage === 'scheduled' ? 'Request Scheduled' : 'Asynchronous Callback'}
              </span>
            </div>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
              {stage === 'scheduled' && scheduledInfo
                ? `Reference ${scheduledInfo.ticket_code} queued for ${scheduledInfo.callback_phone} (${scheduledInfo.preferred_window}).`
                : 'Request an authenticated callback window from our specialist treasury operations team.'}
            </p>
          </div>
        </div>

        {stage === 'collapsed' && (
          <button
            type="button"
            onClick={() => setStage('expanded')}
            className="inline-flex items-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 btn-tactile"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Request Advisor Callback</span>
          </button>
        )}

        {stage === 'scheduled' && (
          <button
            type="button"
            onClick={() => setStage('expanded')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-1.5 text-xs font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#222222] btn-tactile"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
            <span>New Request</span>
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {(stage === 'expanded' || stage === 'submitting') && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={handleSubmit}
            className="mt-4 pt-4 border-t border-[#E6E6E3] dark:border-[#303030] space-y-3 overflow-hidden"
          >
            {error && (
              <p role="alert" className="text-xs font-medium text-[#B83232] dark:text-[#F07878]">
                {error}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="cb-phone" className="block text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] mb-1">
                  Callback Phone
                </label>
                <input
                  id="cb-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 (212) 555-0148"
                  className="w-full rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                />
              </div>
              <div>
                <label htmlFor="cb-window" className="block text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] mb-1">
                  Preferred Window
                </label>
                <AppSelect
                  id="cb-window"
                  value={windowChoice}
                  onChange={(e) => setWindowChoice(e.target.value)}
                  className="w-full rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                >
                  <option value="Within 30 minutes">Within 30 minutes</option>
                  <option value="Today · 14:00 – 16:00">Today · 14:00 – 16:00</option>
                  <option value="Tomorrow Morning">Tomorrow Morning</option>
                </AppSelect>
              </div>
              <div>
                <label htmlFor="cb-topic" className="block text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] mb-1">
                  Discussion Focus
                </label>
                <input
                  id="cb-topic"
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setStage('collapsed')}
                className="rounded-xl px-3.5 py-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={stage === 'submitting'}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-60 btn-tactile"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>{stage === 'submitting' ? 'Scheduling…' : 'Confirm Callback Request'}</span>
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
