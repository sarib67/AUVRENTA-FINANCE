import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { recordPageLoadTiming, trackPageView } from '../utils/analytics';

export function RouteAnalyticsTracker() {
  const { pathname } = useLocation();
  const timingRecordedRef = useRef(false);

  useEffect(() => {
    trackPageView(pathname);
    if (!timingRecordedRef.current) {
      timingRecordedRef.current = true;
      const timer = window.setTimeout(() => recordPageLoadTiming(pathname), 600);
      return () => window.clearTimeout(timer);
    }
  }, [pathname]);

  return null;
}
