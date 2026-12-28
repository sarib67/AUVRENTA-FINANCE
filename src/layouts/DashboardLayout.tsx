import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { motion } from 'motion/react';
import { FloatingNav } from '../components/FloatingNav';
import { FloatingSidebar } from '../components/FloatingSidebar';
import { CommandSearchModal } from '../components/CommandSearchModal';
import { FloatingQuickActions } from '../components/FloatingQuickActions';
import { BackToTopButton } from '../components/BackToTopButton';
import { openCookiePreferences } from '../components/CookieConsentBanner';
import { PlatformSecurityBadge } from '../components/PlatformSecurityBadge';
import { OnboardingProvider } from '../context/OnboardingContext';
import { WelcomeScreen } from '../components/WelcomeScreen';
import { OnboardingModal } from '../components/OnboardingModal';
import { GuidedTour } from '../components/GuidedTour';
import { TutorialDrawer } from '../components/TutorialDrawer';
import { ContextualHelpWidget } from '../components/ContextualHelpWidget';
import { apiClient } from '../api/client';
import { wsService, type WsStatus } from '../api/websocket';
import type { Account, NotificationItem } from '../types';
import { useToast } from '../context/ToastContext';
import { GmailSyncProvider } from '../context/GmailSyncContext';
import { DashboardSkeleton } from '../components/Skeletons';
import { sortNotifications } from '../utils/fxAlerts';

export interface LayoutOutletContext {
  accounts: Account[];
  selectedScope: string;
  setSelectedScope: (scope: string) => void;
  refreshAccounts: () => Promise<void>;
}

export function DashboardLayout() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [selectedScope, setSelectedScope] = useState<string>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [wsStatus, setWsStatus] = useState<WsStatus>('disconnected');
  const location = useLocation();
  const { pushToast } = useToast();

  const refreshAccounts = useCallback(async () => {
    try {
      const data = await apiClient.get<{ accounts: Account[] }>('/accounts');
      setAccounts(data.accounts);
    } catch {
      // Handled per view
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const data = await apiClient.get<{ notifications: NotificationItem[] }>('/notifications');
      setNotifications(data.notifications);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    refreshAccounts();
    refreshNotifications();
  }, [refreshAccounts, refreshNotifications]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const unsubStatus = wsService.onStatusChange(setWsStatus);
    const unsubNotif = wsService.subscribe('notification.created', (data) => {
      const item = data as NotificationItem;
      setNotifications((prev) => {
        if (prev.some((n) => n.id === item.id)) return prev;
        return sortNotifications([item, ...prev]);
      });
      const toastVariant =
        item.severity === 'critical'
          ? 'error'
          : item.severity === 'success'
            ? 'success'
            : 'info';
      pushToast({ title: item.title, description: item.message, variant: toastVariant });
    });
    const unsubAcct = wsService.subscribe('account.balance_updated', () => {
      refreshAccounts();
    });

    return () => {
      unsubStatus();
      unsubNotif();
      unsubAcct();
    };
  }, [pushToast, refreshAccounts]);

  return (
    <GmailSyncProvider>
      <OnboardingProvider>
        <div className="min-h-screen bg-[#F5F5F3] dark:bg-[#101010] text-[#171717] dark:text-[#F5F5F5] theme-surface">
          <FloatingNav
            accounts={accounts}
            selectedScope={selectedScope}
            onScopeChange={setSelectedScope}
            notifications={notifications}
            onRefreshNotifications={refreshNotifications}
            onNotificationsChange={setNotifications}
            onOpenSearch={() => setSearchOpen(true)}
            wsStatus={wsStatus}
          />

          <FloatingSidebar onOpenSearch={() => setSearchOpen(true)} />

          <main className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:pl-24 lg:pr-8 pt-5 sm:pt-6 pb-28 lg:pb-24">
            <Suspense fallback={<DashboardSkeleton />}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                <Outlet
                  context={{
                    accounts,
                    selectedScope,
                    setSelectedScope,
                    refreshAccounts,
                  } satisfies LayoutOutletContext}
                />
              </motion.div>
            </Suspense>

            <footer className="mt-12 pt-6 lg:pr-40 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-3 text-xs text-[#636363] dark:text-[#A3A3A3]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="inline-flex items-center gap-2">
                  <span className="font-semibold tracking-[0.06em] text-[#171717] dark:text-[#F5F5F5]">AUVRENTA</span>
                  <span className="text-[#8E744B] dark:text-[#B69B70]" aria-hidden="true">·</span>
                  <span>Financial Management Platform · Clarity in Finance. Confidence in Every Decision.</span>
                </span>
                <PlatformSecurityBadge compact placement="top" align="left" />
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <Link to="/help" className="hover:text-[#171717] dark:hover:text-white transition-colors">
                  Help Centre
                </Link>
                <Link to="/privacy" className="hover:text-[#171717] dark:hover:text-white transition-colors">
                  Privacy Policy
                </Link>
                <Link to="/terms" className="hover:text-[#171717] dark:hover:text-white transition-colors">
                  Terms &amp; Conditions
                </Link>
                <button
                  type="button"
                  onClick={openCookiePreferences}
                  className="hover:text-[#171717] dark:hover:text-white transition-colors"
                >
                  Cookie Preferences
                </button>
              </div>
            </footer>
          </main>

          <BackToTopButton />
          <FloatingQuickActions accounts={accounts} onRefreshAccounts={refreshAccounts} />
          <ContextualHelpWidget />
          <CommandSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
          <WelcomeScreen />
          <OnboardingModal accounts={accounts} onRefreshAccounts={refreshAccounts} />
          <GuidedTour />
          <TutorialDrawer />
        </div>
      </OnboardingProvider>
    </GmailSyncProvider>
  );
}
