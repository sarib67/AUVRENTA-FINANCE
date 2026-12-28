import React, { useEffect, useRef, useState } from 'react';
import {
  computeCountUpDurationMs,
  interpolateNumber,
  type CountUpEasing,
} from '../utils/numberAnimation';

interface AnimatedNumberProps {
  value: number;
  formatter?: (val: number) => string;
  /** Fixed duration in ms. If omitted, scales smoothly based on delta magnitude. */
  durationMs?: number;
  /** Optional stagger delay in ms applied on initial mount only. */
  delayMs?: number;
  /** Easing curve for the roll-up. Defaults to silky executive easeOutExpo. */
  easing?: CountUpEasing;
  /** Start from 0 on initial mount (default true). Set false to render final value immediately on first paint. */
  animateOnMount?: boolean;
  /** When true, applies subtle tabular/alignment layout classes cleanly. */
  className?: string;
}

function shouldReduceMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.classList.contains('reduce-motion')
  );
}

export function AnimatedNumber({
  value,
  formatter = (v) => Math.round(v).toLocaleString('en-US'),
  durationMs,
  delayMs = 0,
  easing = 'easeOutExpo',
  animateOnMount = true,
  className = '',
}: AnimatedNumberProps) {
  const initialDisplay =
    !animateOnMount || shouldReduceMotion() || value === 0 ? value : 0;

  const [display, setDisplay] = useState<number>(initialDisplay);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);

  // Track exact live displayed value so mid-flight updates retarget seamlessly
  // instead of snapping back to an old settled value.
  const currentRef = useRef<number>(initialDisplay);
  const hasMountedRef = useRef<boolean>(false);
  const formatterRef = useRef(formatter);
  formatterRef.current = formatter;

  useEffect(() => {
    const isInitialRun = !hasMountedRef.current;
    hasMountedRef.current = true;

    if (!Number.isFinite(value)) {
      currentRef.current = 0;
      setDisplay(0);
      setIsAnimating(false);
      return;
    }

    if (shouldReduceMotion()) {
      currentRef.current = value;
      setDisplay(value);
      setIsAnimating(false);
      return;
    }

    const startVal = currentRef.current;
    const diff = value - startVal;
    if (diff === 0) {
      setDisplay(value);
      setIsAnimating(false);
      return;
    }

    const effectiveDuration =
      typeof durationMs === 'number'
        ? Math.max(0, durationMs)
        : computeCountUpDurationMs(diff);

    if (effectiveDuration === 0) {
      currentRef.current = value;
      setDisplay(value);
      setIsAnimating(false);
      return;
    }

    // Apply stagger only on initial mount so interactive filter switches respond immediately
    const effectiveDelay = isInitialRun ? Math.max(0, delayMs) : 0;

    let rafId = 0;
    let timerId = 0;
    let cancelled = false;

    const beginAnimation = () => {
      if (cancelled) return;
      setIsAnimating(true);
      const startTime = performance.now();

      const step = (now: number) => {
        if (cancelled) return;
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / effectiveDuration);
        const nextVal = interpolateNumber(startVal, value, progress, easing);
        currentRef.current = nextVal;
        setDisplay(nextVal);

        if (progress < 1) {
          rafId = window.requestAnimationFrame(step);
        } else {
          currentRef.current = value;
          setDisplay(value);
          setIsAnimating(false);
        }
      };

      rafId = window.requestAnimationFrame(step);
    };

    if (effectiveDelay > 0) {
      timerId = window.setTimeout(beginAnimation, effectiveDelay);
    } else {
      beginAnimation();
    }

    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [value, durationMs, delayMs, easing]);

  return (
    <span
      data-animating={isAnimating ? 'true' : 'false'}
      data-target-value={String(value)}
      className={`tabular-nums ${className}`}
    >
      {formatterRef.current(display)}
    </span>
  );
}
