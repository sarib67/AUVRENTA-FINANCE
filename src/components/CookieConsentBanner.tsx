import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { Cookie, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import {
  getCookieConsent,
  getPrivacyPreferences,
  savePrivacyPreferences,
  trackCtaClick,
  trackPageView,
} from '../utils/analytics';
import { AURELIS_EASE } from './MotionPrimitives';

export function openCookiePreferences() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aurelis:open-cookie-banner'));
  }
}

export function CookieConsentBanner() {
  const [visible, setVisible] = useState<boolean>(() => getCookieConsent() === null);
  const [showDetails, setShowDetails] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState<boolean>(() => getPrivacyPreferences().analytics);
  const [personalizationEnabled, setPersonalizationEnabled] = useState<boolean>(
    () => getPrivacyPreferences().personalization
  );
  const [aiOptInEnabled, setAiOptInEnabled] = useState<boolean>(() => getPrivacyPreferences().ai_assistant);

  useEffect(() => {
    const onOpen = () => {
      const current = getPrivacyPreferences();
      setAnalyticsEnabled(current.analytics);
      setPersonalizationEnabled(current.personalization);
      setAiOptInEnabled(current.ai_assistant);
      setVisible(true);
      setShowDetails(true);
    };
    window.addEventListener('aurelis:open-cookie-banner', onOpen);
    return () => window.removeEventListener('aurelis:open-cookie-banner', onOpen);
  }, []);

  const applySelection = (prefs: {
    analytics: boolean;
    personalization: boolean;
    ai_assistant: boolean;
  }) => {
    savePrivacyPreferences(prefs, 'banner', true);
    setAnalyticsEnabled(prefs.analytics);
    setPersonalizationEnabled(prefs.personalization);
    setAiOptInEnabled(prefs.ai_assistant);
    setVisible(false);
    setShowDetails(false);
    if (prefs.analytics) {
      const route = typeof window !== 'undefined' ? window.location.pathname : '/';
      trackPageView(route);
      trackCtaClick('cookie_preferences_saved', route);
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.aside
          role="region"
          aria-label="Cookie consent preferences"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 14 }}
          transition={{ duration: 0.25, ease: AURELIS_EASE }}
          className="fixed bottom-20 lg:bottom-6 left-4 right-4 lg:left-24 lg:right-auto sm:max-w-md z-50 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-xl p-4 sm:p-5 text-[#171717] dark:text-[#F5F5F5]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] flex items-center justify-center shrink-0">
                <Cookie className="w-4 h-4 text-[#171717] dark:text-[#F5F5F5]" />
              </span>
              <div>
                <h2 className="text-sm font-semibold leading-tight">Cookie &amp; Privacy Controls</h2>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                  Non-essential analytics stays off until consented
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                applySelection({
                  analytics: false,
                  personalization: false,
                  ai_assistant: aiOptInEnabled,
                })
              }
              aria-label="Keep essential cookies only and dismiss"
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-2.5 leading-relaxed">
            Auvrenta uses essential HttpOnly session cookies for security. Optional telemetry and AI sharing require your explicit consent. Review our{' '}
            <Link to="/privacy" className="underline text-[#171717] dark:text-white font-medium">
              Privacy Policy
            </Link>{' '}
            and{' '}
            <Link to="/terms" className="underline text-[#171717] dark:text-white font-medium">
              Terms
            </Link>
            .
          </p>

          {showDetails && (
            <div className="mt-3 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3 space-y-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                  Essential Security Cookies
                </span>
                <span className="font-mono-num text-[#186F50] dark:text-[#54C99A]">Always Active</span>
              </div>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-[#171717] dark:text-[#F5F5F5]">First-Party Route Analytics (90d)</span>
                <input
                  type="checkbox"
                  checked={analyticsEnabled}
                  onChange={(e) => setAnalyticsEnabled(e.target.checked)}
                  aria-label="Enable first-party route analytics"
                  className="accent-[#171717] dark:accent-white"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-[#171717] dark:text-[#F5F5F5]">Workspace Personalization Prefs</span>
                <input
                  type="checkbox"
                  checked={personalizationEnabled}
                  onChange={(e) => setPersonalizationEnabled(e.target.checked)}
                  aria-label="Enable workspace personalization preferences"
                  className="accent-[#171717] dark:accent-white"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-[#171717] dark:text-[#F5F5F5]">External AI Summary Opt-In (Redacted)</span>
                <input
                  type="checkbox"
                  checked={aiOptInEnabled}
                  onChange={(e) => setAiOptInEnabled(e.target.checked)}
                  aria-label="Enable external AI summary opt-in"
                  className="accent-[#171717] dark:accent-white"
                />
              </label>
            </div>
          )}

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{showDetails ? 'Hide controls' : 'Manage'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  applySelection({
                    analytics: false,
                    personalization: false,
                    ai_assistant: false,
                  })
                }
                className="rounded-full border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3.5 py-1.5 text-xs font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#303030] transition-colors"
              >
                Essential Only
              </button>
              {showDetails ? (
                <button
                  type="button"
                  onClick={() =>
                    applySelection({
                      analytics: analyticsEnabled,
                      personalization: personalizationEnabled,
                      ai_assistant: aiOptInEnabled,
                    })
                  }
                  className="rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Save Choices
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    applySelection({
                      analytics: true,
                      personalization: true,
                      ai_assistant: false,
                    })
                  }
                  className="rounded-full bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Accept Analytics
                </button>
              )}
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
