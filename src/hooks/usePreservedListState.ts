import { useEffect, useState } from 'react';

const SCROLL_STORAGE_PREFIX = 'aurelis.scroll.';
const STATE_STORAGE_PREFIX = 'aurelis.liststate.';

export function useSessionState<T>(
  key: string,
  initialValue: T
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const storageKey = `${STATE_STORAGE_PREFIX}${key}`;
  const [state, setState] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw !== null) {
        return JSON.parse(raw) as T;
      }
    } catch {
      // Ignore sessionStorage unavailable/parse errors
    }
    return initialValue;
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [storageKey, state]);

  return [state, setState];
}

export function useScrollRestoration(routeKey: string, ready = true): void {
  const storageKey = `${SCROLL_STORAGE_PREFIX}${routeKey}`;

  useEffect(() => {
    let rafId = 0;
    const handleScroll = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        try {
          sessionStorage.setItem(storageKey, String(Math.round(window.scrollY)));
        } catch {
          // Ignore
        }
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId) cancelAnimationFrame(rafId);
      try {
        sessionStorage.setItem(storageKey, String(Math.round(window.scrollY)));
      } catch {
        // Ignore
      }
    };
  }, [storageKey]);

  useEffect(() => {
    if (!ready) return;
    let savedY = 0;
    try {
      savedY = Number(sessionStorage.getItem(storageKey) || 0);
    } catch {
      savedY = 0;
    }
    if (savedY > 0) {
      const id = requestAnimationFrame(() => {
        window.scrollTo({ top: savedY, behavior: 'auto' });
      });
      return () => cancelAnimationFrame(id);
    }
  }, [storageKey, ready]);
}
