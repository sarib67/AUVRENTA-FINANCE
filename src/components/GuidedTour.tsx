import React, { useEffect, useLayoutEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Pause, X } from 'lucide-react';
import { TOUR_STEPS } from '../data/onboardingContent';
import { useOnboarding } from '../context/OnboardingContext';

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findVisibleTarget(selector: string, fallbackSelector?: string): HTMLElement | null {
  const pick = (sel?: string): HTMLElement | null => {
    if (!sel) return null;
    const nodes = document.querySelectorAll<HTMLElement>(sel);
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) return el;
    }
    return null;
  };
  return pick(selector) || pick(fallbackSelector);
}

export function GuidedTour() {
  const {
    state,
    tourActive,
    nextTourStep,
    prevTourStep,
    pauseTour,
    skipTour,
    completeTour,
    openTutorial,
  } = useOnboarding();

  const stepIndex = Math.max(0, Math.min(TOUR_STEPS.length - 1, state.tour_step));
  const step = TOUR_STEPS[stepIndex];

  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useLayoutEffect(() => {
    if (!tourActive) return;

    const measure = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      const el = findVisibleTarget(step.selector, step.fallbackSelector);
      if (!el) {
        setTargetRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      const pad = 6;
      setTargetRect({
        top: Math.max(4, r.top - pad),
        left: Math.max(4, r.left - pad),
        width: r.width + pad * 2,
        height: r.height + pad * 2,
      });
    };

    const el = findVisibleTarget(step.selector, step.fallbackSelector);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }
    }

    measure();
    const t = window.setTimeout(measure, 220);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [tourActive, step.selector, step.fallbackSelector]);

  useEffect(() => {
    if (!tourActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pauseTour();
      } else if (e.key === 'ArrowRight') {
        nextTourStep();
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        prevTourStep();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tourActive, pauseTour, nextTourStep, prevTourStep, stepIndex]);

  const isMobile = viewport.w < 768;

  // Smart card placement on desktop so it never covers target or overflows viewport
  const cardStyle: React.CSSProperties = (() => {
    if (isMobile) {
      return {
        position: 'fixed',
        left: 12,
        right: 12,
        bottom: 76,
      };
    }
    const cardW = 360;
    const cardH = 260;
    if (!targetRect) {
      return {
        position: 'fixed',
        top: Math.max(80, (viewport.h - cardH) / 2),
        left: Math.max(16, (viewport.w - cardW) / 2),
        width: cardW,
      };
    }

    // Prefer right side if narrow tall dock
    if (targetRect.left < 140 && targetRect.height > 200) {
      return {
        position: 'fixed',
        top: Math.max(24, Math.min(viewport.h - cardH - 24, targetRect.top + 40)),
        left: Math.min(viewport.w - cardW - 20, targetRect.left + targetRect.width + 18),
        width: cardW,
      };
    }

    // Prefer below target if room
    const spaceBelow = viewport.h - (targetRect.top + targetRect.height);
    if (spaceBelow >= cardH + 24) {
      return {
        position: 'fixed',
        top: targetRect.top + targetRect.height + 14,
        left: Math.max(16, Math.min(viewport.w - cardW - 16, targetRect.left + targetRect.width / 2 - cardW / 2)),
        width: cardW,
      };
    }

    // Otherwise place above target
    return {
      position: 'fixed',
      top: Math.max(16, targetRect.top - cardH - 18),
      left: Math.max(16, Math.min(viewport.w - cardW - 16, targetRect.left + targetRect.width / 2 - cardW / 2)),
      width: cardW,
    };
  })();

  const progressPct = Math.round(((stepIndex + 1) / TOUR_STEPS.length) * 100);
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <AnimatePresence>
      {tourActive && (
        <div
          className="fixed inset-0 z-[96] pointer-events-auto"
          role="dialog"
          aria-modal="false"
          aria-labelledby="guided-tour-title"
          data-testid="guided-tour-overlay"
        >
          {/* Backdrop dim or spotlight cutout */}
          {targetRect ? (
            <motion.div
              key="spotlight"
              initial={false}
              animate={{
                top: targetRect.top,
                left: targetRect.left,
                width: targetRect.width,
                height: targetRect.height,
              }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              onClick={pauseTour}
              style={{
                position: 'fixed',
                borderRadius: 16,
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.62)',
                border: '2px solid #B69B70',
                pointerEvents: 'none',
              }}
            />
          ) : (
            <div
              onClick={pauseTour}
              className="fixed inset-0 bg-black/62"
              aria-hidden="true"
            />
          )}

          {/* Click-outside capture layer (under card) */}
          <div
            onClick={pauseTour}
            className="fixed inset-0 -z-10"
            aria-hidden="true"
          />

          {/* Instruction Card */}
          <motion.div
            key={step.id}
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            style={cardStyle}
            data-testid="guided-tour-card"
            className="rounded-[18px] bg-[#191919] border border-[#B69B70]/45 text-[#F5F5F5] shadow-2xl overflow-hidden"
          >
            {/* Progress hairline */}
            <div className="h-1 bg-[#303030]">
              <div
                className="h-full bg-[#B69B70] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="p-5 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-[#B69B70]" aria-live="polite">
                    Step {step.stepNumber} of {TOUR_STEPS.length} · {state.learning_level}
                  </p>
                  <h3 id="guided-tour-title" className="text-base font-semibold mt-0.5">
                    {step.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={pauseTour}
                  aria-label="Pause tour"
                  title="Pause tour (Esc)"
                  className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs sm:text-[13px] text-[#F5F5F5] leading-relaxed">
                {step.summary[state.learning_level]}
              </p>

              {!targetRect && (
                <p className="text-[11px] text-[#B69B70] bg-[#B69B70]/10 border border-[#B69B70]/25 rounded-lg px-2.5 py-1.5">
                  This control is tucked away on this screen size — showing quick overview here.
                </p>
              )}

              <div className="rounded-xl bg-[#222222] border border-[#303030] px-3 py-2 text-[11px] text-[#A3A3A3] leading-snug">
                <strong className="text-[#B69B70] font-semibold">Tip: </strong>
                {step.tip}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={skipTour}
                    className="text-[11px] text-[#A3A3A3] hover:text-white transition-colors"
                  >
                    Skip Tour
                  </button>
                  <span className="text-[#303030]" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={pauseTour}
                    className="inline-flex items-center gap-1 text-[11px] text-[#A3A3A3] hover:text-white transition-colors"
                  >
                    <Pause className="w-3 h-3" />
                    <span>Pause</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {stepIndex > 0 && (
                    <button
                      type="button"
                      onClick={prevTourStep}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#303030] px-3 py-1.5 text-xs font-medium hover:bg-white/10"
                    >
                      <ArrowLeft className="w-3 h-3" />
                      <span>Back</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="tour-next-btn"
                    onClick={isLast ? completeTour : nextTourStep}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#B69B70] text-[#101010] px-4 py-1.5 text-xs font-semibold hover:bg-[#C6AC82]"
                  >
                    {isLast ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Finish Tour</span>
                      </>
                    ) : (
                      <>
                        <span>Next</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openTutorial(step.moduleId)}
                className="text-[11px] font-medium text-[#B69B70] hover:underline underline-offset-4"
              >
                Open full {step.title} tutorial →
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
