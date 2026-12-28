export type PaymentSoundId = 'click_tick' | 'payment_success' | 'error';

export interface SoundToneSegment {
  /** Offset from sound start in milliseconds. */
  startOffsetMs: number;
  /** Segment duration in milliseconds. */
  durationMs: number;
  /** Starting oscillator frequency in Hz. */
  startFreqHz: number;
  /** Ending oscillator frequency in Hz. */
  endFreqHz: number;
  /** Peak gain (0..1). */
  peakGain: number;
  /** Oscillator waveform. */
  wave: 'sine' | 'triangle';
}

export interface PaymentSoundSpec {
  id: PaymentSoundId;
  /** Exactly one sound in the entire system may be marked hero. */
  isHero: boolean;
  /** Total envelope duration in milliseconds (must be strictly < 300ms). */
  totalDurationMs: number;
  /** Perceptual pitch direction across the sound cue. */
  pitchDirection: 'rising' | 'falling' | 'neutral';
  /** One or more short synthesized tone segments. */
  segments: readonly SoundToneSegment[];
}

export const MAX_UI_SOUND_DURATION_MS = 300;
export const MAX_CLICK_TICK_DURATION_MS = 35;
export const PAYMENT_SOUNDS_STORAGE_KEY = 'aurelis:payment-sounds-enabled';
const PAYMENT_SOUNDS_EVENT = 'aurelis:payment-sounds-changed';

/**
 * Declarative Web Audio cues built around 4 restraint rules:
 * 1. Same-frame micro-tick on deliberate payment actions (<= 35 ms).
 * 2. Rising pitch for success, falling pitch for error.
 * 3. Every sound strictly shorter than 300 ms.
 * 4. Exactly one hero sound (`payment_success`); everything else subtle.
 */
export const PAYMENT_SOUND_SPECS: Record<PaymentSoundId, PaymentSoundSpec> = {
  click_tick: {
    id: 'click_tick',
    isHero: false,
    totalDurationMs: 26,
    pitchDirection: 'neutral',
    segments: [
      {
        startOffsetMs: 0,
        durationMs: 26,
        startFreqHz: 1420,
        endFreqHz: 940,
        peakGain: 0.04,
        wave: 'triangle',
      },
    ],
  },
  payment_success: {
    id: 'payment_success',
    isHero: true,
    totalDurationMs: 268,
    pitchDirection: 'rising',
    segments: [
      {
        startOffsetMs: 0,
        durationMs: 118,
        startFreqHz: 523.25, // C5
        endFreqHz: 523.25,
        peakGain: 0.095,
        wave: 'sine',
      },
      {
        startOffsetMs: 56,
        durationMs: 132,
        startFreqHz: 659.25, // E5
        endFreqHz: 659.25,
        peakGain: 0.085,
        wave: 'sine',
      },
      {
        startOffsetMs: 112,
        durationMs: 156,
        startFreqHz: 783.99, // G5
        endFreqHz: 880.0, // subtle lift toward A5
        peakGain: 0.11,
        wave: 'triangle',
      },
    ],
  },
  error: {
    id: 'error',
    isHero: false,
    totalDurationMs: 192,
    pitchDirection: 'falling',
    segments: [
      {
        startOffsetMs: 0,
        durationMs: 96,
        startFreqHz: 329.63, // E4
        endFreqHz: 293.66, // D4
        peakGain: 0.055,
        wave: 'triangle',
      },
      {
        startOffsetMs: 82,
        durationMs: 110,
        startFreqHz: 261.63, // C4
        endFreqHz: 207.65, // G#3 descending tail
        peakGain: 0.05,
        wave: 'sine',
      },
    ],
  },
};

export function getSoundPeakGain(spec: PaymentSoundSpec): number {
  return spec.segments.reduce((max, seg) => Math.max(max, seg.peakGain), 0);
}

export function getSoundEffectiveDurationMs(spec: PaymentSoundSpec): number {
  return spec.segments.reduce((max, seg) => Math.max(max, seg.startOffsetMs + seg.durationMs), 0);
}

export function getSoundPitchEndpoints(spec: PaymentSoundSpec): { startHz: number; endHz: number } {
  const first = spec.segments[0];
  const last = spec.segments[spec.segments.length - 1];
  return {
    startHz: first ? first.startFreqHz : 0,
    endHz: last ? last.endFreqHz : 0,
  };
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function getOrCreateAudioContext(): AudioContext | null {
  try {
    if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
      return sharedAudioCtx;
    }
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function isPaymentSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(PAYMENT_SOUNDS_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setPaymentSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PAYMENT_SOUNDS_STORAGE_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent(PAYMENT_SOUNDS_EVENT, { detail: { enabled } }));
  } catch {
    // Ignore storage errors in private/restricted browsers
  }
}

export function subscribePaymentSoundEnabled(listener: (enabled: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<{ enabled?: boolean }>).detail;
    listener(typeof detail?.enabled === 'boolean' ? detail.enabled : isPaymentSoundEnabled());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === PAYMENT_SOUNDS_STORAGE_KEY) {
      listener(isPaymentSoundEnabled());
    }
  };
  window.addEventListener(PAYMENT_SOUNDS_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PAYMENT_SOUNDS_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Triggers a synthesized payment cue synchronously on the calling frame.
 * Silently no-ops when muted, in SSR, or when Web Audio is unavailable.
 */
export function playPaymentSound(id: PaymentSoundId): boolean {
  if (!isPaymentSoundEnabled()) return false;
  const spec = PAYMENT_SOUND_SPECS[id];
  if (!spec) return false;

  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      // Resume without awaiting so scheduling remains synchronous on the gesture frame.
      void ctx.resume().catch(() => {});
    }

    const baseTime = ctx.currentTime;
    const attackSec = id === 'click_tick' ? 0.002 : 0.008;

    for (const seg of spec.segments) {
      const startSec = baseTime + seg.startOffsetMs / 1000;
      const durSec = seg.durationMs / 1000;
      const endSec = startSec + durSec;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = seg.wave;
      osc.frequency.setValueAtTime(seg.startFreqHz, startSec);
      if (seg.endFreqHz !== seg.startFreqHz) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, seg.endFreqHz), endSec);
      }

      gain.gain.setValueAtTime(0.0001, startSec);
      gain.gain.linearRampToValueAtTime(seg.peakGain, startSec + Math.min(attackSec, durSec * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, endSec);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startSec);
      osc.stop(endSec + 0.004);
    }

    return true;
  } catch {
    return false;
  }
}
