import React from 'react';
import { AnimatePresence, motion, useReducedMotion, type HTMLMotionProps } from 'motion/react';

import {
  DRAWER_ENTER_TRANSITION,
  DRAWER_EXIT_TRANSITION,
  MOTION_CURVES,
} from '../utils/motionCurves';

export const AURELIS_EASE = MOTION_CURVES.drawerOpen.bezier;
export {
  MENU_ENTER_TRANSITION,
  MENU_EXIT_TRANSITION,
  DRAWER_ENTER_TRANSITION,
  DRAWER_EXIT_TRANSITION,
  MODAL_ENTER_TRANSITION,
  MODAL_EXIT_TRANSITION,
  NAV_SHRINK_TRANSITION,
  MOTION_CURVES,
} from '../utils/motionCurves';

interface MotionCardProps extends HTMLMotionProps<'div'> {
  index?: number;
  delay?: number;
  hoverLift?: boolean;
  children: React.ReactNode;
}

/**
 * Subtle, cohesive card entrance with optional stagger index and hover lift + elevation.
 * Automatically respects prefers-reduced-motion and MotionConfig settings.
 */
export function MotionCard({
  index = 0,
  delay,
  hoverLift = false,
  children,
  className = '',
  ...rest
}: MotionCardProps) {
  const prefersReduced = useReducedMotion();
  const computedDelay = delay ?? Math.min(index, 8) * 0.045;
  const interactiveClass = hoverLift && !className.includes('aurelis-card-interactive')
    ? 'aurelis-card-interactive'
    : '';
  const mergedClassName = [className, interactiveClass].filter(Boolean).join(' ');

  if (prefersReduced) {
    return (
      <div className={mergedClassName} {...(rest as React.HTMLAttributes<HTMLDivElement>)}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.28,
        delay: computedDelay,
        ease: AURELIS_EASE,
      }}
      whileHover={hoverLift ? { y: -3, transition: { duration: 0.18, ease: AURELIS_EASE } } : undefined}
      className={mergedClassName}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

interface MotionSectionProps extends HTMLMotionProps<'section'> {
  delay?: number;
  children: React.ReactNode;
}

/**
 * Subtle section entrance for headers, filter bars, and full-width panels.
 */
export function MotionSection({
  delay = 0,
  children,
  className = '',
  ...rest
}: MotionSectionProps) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return (
      <section className={className} {...(rest as React.HTMLAttributes<HTMLElement>)}>
        {children}
      </section>
    );
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay, ease: AURELIS_EASE }}
      className={className}
      {...rest}
    >
      {children}
    </motion.section>
  );
}

/**
 * Smooth collapsible container for FAQ accordions and expandable details.
 */
export function MotionCollapse({
  open,
  children,
  className = '',
}: {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, height: 0, y: -4 }}
          animate={{ opacity: 1, height: 'auto', y: 0, transition: DRAWER_ENTER_TRANSITION }}
          exit={
            prefersReduced
              ? { opacity: 0 }
              : { opacity: 0, height: 0, y: -4, transition: DRAWER_EXIT_TRANSITION }
          }
          className={`overflow-hidden ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * 03 — Crossfade Icons with Blur (Save->Saved, Show->Hide password, Theme toggle, Expand->Collapse)
 */
export function CrossfadeBlurIcon({
  stateKey,
  icon,
  className = 'inline-flex items-center justify-center',
}: {
  stateKey: string | boolean;
  icon: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={String(stateKey)}
        initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.88 }}
        animate={prefersReduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
        exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.88 }}
        transition={{ duration: 0.14, ease: AURELIS_EASE }}
        className={className}
      >
        {icon}
      </motion.span>
    </AnimatePresence>
  );
}

/**
 * 05 — Reveal with Masks (panel switches, previews, section content)
 */
export function MaskReveal({
  revealKey,
  children,
  className = '',
}: {
  revealKey: string;
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={revealKey}
        initial={
          prefersReduced
            ? { opacity: 0 }
            : { opacity: 0, clipPath: 'inset(0% 0% 8% 0% round 12px)', y: 4 }
        }
        animate={
          prefersReduced
            ? { opacity: 1 }
            : { opacity: 1, clipPath: 'inset(0% 0% 0% 0% round 0px)', y: 0 }
        }
        exit={
          prefersReduced
            ? { opacity: 0 }
            : { opacity: 0, clipPath: 'inset(6% 0% 0% 0% round 12px)', y: -3 }
        }
        transition={{ duration: 0.22, ease: AURELIS_EASE }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/**
 * 01 — Pulse to Confirm (short restrained state-change pulse, always paired with text/icon)
 */
export function PulseConfirm({
  triggerKey,
  children,
  className = '',
}: {
  triggerKey: string | number | boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      key={String(triggerKey)}
      initial={prefersReduced ? false : { scale: 0.992 }}
      animate={prefersReduced ? undefined : { scale: [0.992, 1.012, 1] }}
      transition={{ duration: 0.28, ease: AURELIS_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * 06 — Stage the Focus (visual framing for OTP verification, multi-step onboarding, payment confirm)
 */
export function FocusStage({
  active = true,
  children,
  className = '',
}: {
  active?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      animate={
        prefersReduced || !active
          ? undefined
          : {
              boxShadow: '0 0 0 1px rgba(23,23,23,0.14), 0 10px 28px rgba(0,0,0,0.06)',
            }
      }
      transition={{ duration: 0.28, ease: AURELIS_EASE }}
      className={`rounded-[18px] transition-colors ${
        active
          ? 'ring-1 ring-[#171717]/15 dark:ring-white/20 bg-white dark:bg-[#191919]'
          : ''
      } ${className}`}
    >
      {children}
    </motion.div>
  );
}

/**
 * 04 — Rubber Band Past the Edge (controlled spring overshoot for cards/panels with reduced-motion fallback)
 */
export function RubberBandSurface({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.975, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 24, mass: 0.85 }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

