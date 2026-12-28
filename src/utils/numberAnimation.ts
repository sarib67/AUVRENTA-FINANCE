export type CountUpEasing = 'easeOutExpo' | 'easeOutCubic';

/**
 * Exponential ease-out curve for executive KPI counters:
 * confident launch, long silky deceleration into the final digits.
 */
export function easeOutExpo(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  if (x === 0) return 0;
  if (x === 1) return 1;
  return 1 - Math.pow(2, -10 * x);
}

/**
 * Cubic ease-out curve for compact secondary counters.
 */
export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

/**
 * Evaluates the chosen count-up easing curve at normalized progress [0, 1].
 */
export function applyCountUpEasing(t: number, easing: CountUpEasing = 'easeOutExpo'): number {
  return easing === 'easeOutCubic' ? easeOutCubic(t) : easeOutExpo(t);
}

/**
 * Interpolates strictly between start and target, guaranteeing exact target
 * landing at progress >= 1 without floating-point drift.
 */
export function interpolateNumber(
  start: number,
  target: number,
  progress: number,
  easing: CountUpEasing = 'easeOutExpo'
): number {
  if (!Number.isFinite(target)) return 0;
  if (!Number.isFinite(start)) return target;
  if (progress <= 0) return start;
  if (progress >= 1) return target;
  const eased = applyCountUpEasing(progress, easing);
  return start + (target - start) * eased;
}

/**
 * Computes a natural count-up duration (ms) proportional to numeric jump size.
 * Small delta updates feel crisp (~380ms) while full executive totals glide (~760-1080ms).
 */
export function computeCountUpDurationMs(
  delta: number,
  baseMs = 780,
  minMs = 360,
  maxMs = 1080
): number {
  const absDelta = Number.isFinite(delta) ? Math.abs(delta) : 0;
  if (absDelta === 0) return 0;
  // Subtle log scaling: 100 -> ~680ms, 100k -> ~840ms, 100M -> ~980ms
  const scale = Math.min(1.38, Math.max(0.46, 0.46 + Math.log10(absDelta + 1) * 0.11));
  const computed = Math.round(baseMs * scale);
  return Math.min(maxMs, Math.max(minMs, computed));
}

/**
 * Infers decimal precision from a numeric value (capped at 2 decimals) so
 * animated percentages settle to the exact visual formatting of the target.
 */
export function inferDecimalPlaces(target: number): number {
  if (!Number.isFinite(target) || Number.isInteger(target)) return 0;
  const parts = String(Math.abs(target)).split('.');
  if (parts.length < 2) return 0;
  return Math.min(2, parts[1].length);
}

/**
 * Formats a signed delta percentage (e.g., "+4.8%", "-2.1%", "0%").
 * Avoids "-0%" artifacts during count-up crossings near zero.
 */
export function formatDeltaPercent(val: number, decimals: number): string {
  if (!Number.isFinite(val)) return '0%';
  const safeDecimals = Math.max(0, Math.min(2, Math.floor(decimals)));
  const factor = Math.pow(10, safeDecimals);
  const rounded = Math.round(val * factor) / factor;
  if (Object.is(rounded, -0) || rounded === 0) {
    return safeDecimals > 0 ? `${(0).toFixed(safeDecimals)}%` : '0%';
  }
  const prefix = rounded > 0 ? '+' : '';
  return `${prefix}${rounded.toFixed(safeDecimals)}%`;
}
