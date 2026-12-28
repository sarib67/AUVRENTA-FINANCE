export type CubicBezierTuple = readonly [number, number, number, number];

export interface CurveSpec {
  readonly name: string;
  readonly bezier: CubicBezierTuple;
  readonly css: string;
  readonly kind: 'ease-out' | 'ease-in' | 'ease-in-out' | 'linear';
}

/**
 * Per-part motion curves — never apply one curve globally across the entire UI.
 * - Menus / drawers open: ease-out (fast start, soft landing)
 * - Modals / menus close: ease-in (quicker exit than entrance)
 * - Navbar scroll shrink: ease-in-out (smooth symmetrical settle)
 * - Progress bars & spinners: linear (constant velocity)
 */
export const MOTION_CURVES = {
  menuOpen: {
    name: 'menu-open',
    bezier: [0.22, 1, 0.36, 1],
    css: 'cubic-bezier(0.22, 1, 0.36, 1)',
    kind: 'ease-out',
  },
  drawerOpen: {
    name: 'drawer-open',
    bezier: [0.16, 1, 0.3, 1],
    css: 'cubic-bezier(0.16, 1, 0.3, 1)',
    kind: 'ease-out',
  },
  modalEnter: {
    name: 'modal-enter',
    bezier: [0.22, 1, 0.36, 1],
    css: 'cubic-bezier(0.22, 1, 0.36, 1)',
    kind: 'ease-out',
  },
  modalExit: {
    name: 'modal-exit',
    bezier: [0.4, 0, 1, 1],
    css: 'cubic-bezier(0.4, 0, 1, 1)',
    kind: 'ease-in',
  },
  menuExit: {
    name: 'menu-exit',
    bezier: [0.4, 0, 1, 1],
    css: 'cubic-bezier(0.4, 0, 1, 1)',
    kind: 'ease-in',
  },
  navShrink: {
    name: 'nav-shrink',
    bezier: [0.42, 0, 0.58, 1],
    css: 'cubic-bezier(0.42, 0, 0.58, 1)',
    kind: 'ease-in-out',
  },
  progressLinear: {
    name: 'progress-linear',
    bezier: [0, 0, 1, 1],
    css: 'linear',
    kind: 'linear',
  },
} as const satisfies Record<string, CurveSpec>;

/**
 * Explicit enter vs. exit durations (in milliseconds).
 * Exits are intentionally shorter than entrances so dismissing feels snappy.
 */
export const MOTION_DURATIONS_MS = {
  menuOpen: 210,
  menuExit: 130,
  drawerOpen: 260,
  drawerExit: 170,
  modalEnter: 240,
  modalExit: 140,
  backdropEnter: 200,
  backdropExit: 130,
  navShrink: 280,
} as const;

export const MENU_ENTER_TRANSITION = {
  duration: MOTION_DURATIONS_MS.menuOpen / 1000,
  ease: MOTION_CURVES.menuOpen.bezier,
} as const;

export const MENU_EXIT_TRANSITION = {
  duration: MOTION_DURATIONS_MS.menuExit / 1000,
  ease: MOTION_CURVES.menuExit.bezier,
} as const;

export const DRAWER_ENTER_TRANSITION = {
  duration: MOTION_DURATIONS_MS.drawerOpen / 1000,
  ease: MOTION_CURVES.drawerOpen.bezier,
} as const;

export const DRAWER_EXIT_TRANSITION = {
  duration: MOTION_DURATIONS_MS.drawerExit / 1000,
  ease: MOTION_CURVES.menuExit.bezier,
} as const;

export const MODAL_ENTER_TRANSITION = {
  duration: MOTION_DURATIONS_MS.modalEnter / 1000,
  ease: MOTION_CURVES.modalEnter.bezier,
} as const;

export const MODAL_EXIT_TRANSITION = {
  duration: MOTION_DURATIONS_MS.modalExit / 1000,
  ease: MOTION_CURVES.modalExit.bezier,
} as const;

export const BACKDROP_ENTER_TRANSITION = {
  duration: MOTION_DURATIONS_MS.backdropEnter / 1000,
  ease: MOTION_CURVES.menuOpen.bezier,
} as const;

export const BACKDROP_EXIT_TRANSITION = {
  duration: MOTION_DURATIONS_MS.backdropExit / 1000,
  ease: MOTION_CURVES.modalExit.bezier,
} as const;

export const NAV_SHRINK_TRANSITION = {
  duration: MOTION_DURATIONS_MS.navShrink / 1000,
  ease: MOTION_CURVES.navShrink.bezier,
} as const;

export const BACK_TO_TOP_MIN_MS = 320;
export const BACK_TO_TOP_MAX_MS = 1000;

/**
 * Scales back-to-top scroll duration by travel distance so short hops stay
 * snappy while full-page journeys glide smoothly instead of jumping in 300ms.
 */
export function computeBackToTopDurationMs(distancePx: number): number {
  const d = Number.isFinite(distancePx) ? Math.max(0, distancePx) : 0;
  if (d === 0) return 0;
  const scaled = Math.round(280 + Math.sqrt(d) * 14);
  return Math.min(BACK_TO_TOP_MAX_MS, Math.max(BACK_TO_TOP_MIN_MS, scaled));
}

/**
 * Smooth ease-in-out cubic easing for distance-scaled page scroll.
 */
export function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.classList.contains('reduce-motion')) return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Smoothly scrolls window to top with a distance-scaled ease-in-out curve.
 * Automatically cancels if the user scrolls manually via wheel/touch/pointer.
 */
export function scrollToTopSmooth(onComplete?: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const startY = window.scrollY || window.pageYOffset || 0;
  if (startY <= 0) {
    onComplete?.();
    return () => {};
  }

  if (prefersReducedMotion()) {
    window.scrollTo({ top: 0, behavior: 'auto' });
    onComplete?.();
    return () => {};
  }

  const durationMs = computeBackToTopDurationMs(startY);
  const startTime = performance.now();
  let rafId: number | null = null;
  let cancelled = false;

  const cleanup = () => {
    cancelled = true;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener('wheel', cleanup);
    window.removeEventListener('touchstart', cleanup);
    window.removeEventListener('keydown', onKeyCancel);
  };

  const onKeyCancel = (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Space', 'Home', 'End'].includes(e.key)) {
      cleanup();
    }
  };

  window.addEventListener('wheel', cleanup, { passive: true, once: true });
  window.addEventListener('touchstart', cleanup, { passive: true, once: true });
  window.addEventListener('keydown', onKeyCancel, { once: true });

  const step = (now: number) => {
    if (cancelled) return;
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / durationMs);
    const eased = easeInOutCubic(progress);
    window.scrollTo(0, Math.round(startY * (1 - eased)));
    if (progress < 1) {
      rafId = window.requestAnimationFrame(step);
    } else {
      cleanup();
      onComplete?.();
    }
  };

  rafId = window.requestAnimationFrame(step);
  return cleanup;
}
