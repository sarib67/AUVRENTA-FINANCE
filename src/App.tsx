import React, { useEffect, useState } from 'react';
import { BrowserRouter } from 'react-router';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CurrencyProvider } from './context/CurrencyContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppRouter } from './routes/AppRouter';
import { LoadingScreen } from './components/LoadingScreen';
import { RouteMetaManager } from './components/RouteMetaManager';
import { RouteAnalyticsTracker } from './components/RouteAnalyticsTracker';
import { CookieConsentBanner } from './components/CookieConsentBanner';

function AppShell() {
  const { user } = useAuth();
  const [introDone] = useState(true);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <MotionConfig reducedMotion={user?.animation_enabled === 0 ? 'always' : 'user'}>
      <BrowserRouter>
        {mapsQuotaExceeded && (
          <div
            role="status"
            className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm"
          >
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <RouteMetaManager />
        <RouteAnalyticsTracker />
        <AppRouter />
        <CookieConsentBanner />
        <AnimatePresence>
          {!introDone && <LoadingScreen key="splash" />}
        </AnimatePresence>
      </BrowserRouter>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <CurrencyProvider>
              <AppShell />
            </CurrencyProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
