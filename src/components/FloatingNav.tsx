import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Briefcase,
  Calculator,
  ChevronDown,
  ChevronRight,
  Check,
  CheckCheck,
  CreditCard,
  Globe,
  HelpCircle,
  KanbanSquare,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Mail,
  MailOpen,
  Menu,
  Pin,
  Plus,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { Account, NotificationItem } from '../types';
import { apiClient } from '../api/client';
import { ReactionDock, type ReactionType } from './OpticalGlass';
import {
  formatRelativeTime,
  matchesNotificationFilter,
  sortNotifications,
  type NotificationFilterTab,
} from '../utils/fxAlerts';
import {
  ALERT_META_BY_KEY,
  applyAlertQuickAction,
  mapNotificationCategoryToKey,
  parseRichNotificationPrefs,
  type RichNotificationPrefs,
} from '../utils/notificationPrefs';
import type { User } from '../types';
import {
  DRAWER_ENTER_TRANSITION,
  DRAWER_EXIT_TRANSITION,
  MENU_ENTER_TRANSITION,
  MENU_EXIT_TRANSITION,
} from '../utils/motionCurves';
import { prefetchRoute } from '../utils/routePrefetch';
import { useCurrency } from '../context/CurrencyContext';
import {
  GLOBAL_CURRENCY_META,
  GLOBAL_DISPLAY_CURRENCIES,
  formatGlobalRateHint,
} from '../utils/currencyConversion';

interface FloatingNavProps {
  accounts: Account[];
  selectedScope: string;
  onScopeChange: (scope: string) => void;
  notifications: NotificationItem[];
  onRefreshNotifications: () => void;
  onNotificationsChange?: React.Dispatch<React.SetStateAction<NotificationItem[]>>;
  onOpenSearch?: () => void;
  wsStatus: 'disconnected' | 'connecting' | 'connected';
}

const NAV_ITEMS = [
  { label: 'Dashboard', path: '/', icon: LayoutDashboard },
  { label: 'Accounts', path: '/accounts', icon: Wallet },
  { label: 'Transactions', path: '/transactions', icon: ArrowLeftRight },
  { label: 'Payments', path: '/payments', icon: Send },
  { label: 'Investments', path: '/investments', icon: TrendingUp },
  { label: 'Clients', path: '/clients', icon: Users },
  { label: 'Analytics', path: '/analytics', icon: BarChart3 },
  { label: 'Automations', path: '/automations', icon: Workflow },
];

const UTILITY_NAV_ITEMS = [
  { label: 'Treasury', path: '/treasury', icon: Landmark },
  { label: 'Workspace', path: '/workspace', icon: KanbanSquare },
  { label: 'Network Map', path: '/network', icon: Globe },
  { label: 'Mail & Cloud', path: '/mail', icon: Mail },
  { label: 'AI Assistant', path: '/assistant', icon: Sparkles },
  { label: 'Tools', path: '/tools', icon: Calculator },
  { label: 'Help Centre', path: '/help', icon: HelpCircle },
];

export function FloatingNav({
  accounts,
  selectedScope,
  onScopeChange,
  notifications,
  onRefreshNotifications,
  onNotificationsChange,
  onOpenSearch,
  wsStatus,
}: FloatingNavProps) {
  const { user, workspace, workspaces, switchWorkspace, createWorkspace, updateUserLocal, logout } = useAuth();
  const { currency, setCurrency, isLiveRates, getRateFor } = useCurrency();
  const { pushToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const [currOpen, setCurrOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const [notifReactions, setNotifReactions] = useState<Record<string, Set<ReactionType>>>({});
  const [notifTab, setNotifTab] = useState<NotificationFilterTab>('all');
  const [notifQuery, setNotifQuery] = useState('');
  const [undoBanner, setUndoBanner] = useState<{
    message: string;
    previousPrefs: RichNotificationPrefs;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Hysteresis scroll listener so navbar shrinks cleanly with ease-in-out and never flickers
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || window.pageYOffset || 0;
      setNavScrolled((prev) => (prev ? y > 16 : y > 40));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const persistNotifPrefs = async (nextPrefs: RichNotificationPrefs) => {
    const serialized = JSON.stringify(nextPrefs);
    const res = await apiClient.put<{ user: User }>('/users/profile', {
      notification_prefs_json: serialized,
    });
    if (res?.user) {
      updateUserLocal(res.user);
    } else if (user) {
      updateUserLocal({ ...user, notification_prefs_json: serialized });
    }
  };

  const handleAlertQuickAction = async (category: string | undefined, action: 'fewer' | 'mute') => {
    const alertKey = mapNotificationCategoryToKey(category);
    const current = parseRichNotificationPrefs(user?.notification_prefs_json);
    const result = applyAlertQuickAction(current, alertKey, action);
    try {
      await persistNotifPrefs(result.nextPrefs);
      setUndoBanner({ message: result.description, previousPrefs: result.previousPrefs });
      pushToast({
        title: result.description,
        description: 'Other alert types remain active.',
        action: {
          label: 'Undo',
          onClick: () => {
            void persistNotifPrefs(result.previousPrefs)
              .then(() => {
                setUndoBanner(null);
                pushToast({ title: 'Notification preference restored', variant: 'info' });
              })
              .catch(() => pushToast({ title: 'Could not undo change', variant: 'error' }));
          },
        },
      });
    } catch {
      pushToast({ title: 'Could not update alert preference', variant: 'error' });
    }
  };

  const handleUndoInline = async () => {
    if (!undoBanner) return;
    const prev = undoBanner.previousPrefs;
    try {
      await persistNotifPrefs(prev);
      setUndoBanner(null);
      pushToast({ title: 'Notification preference restored', variant: 'info' });
    } catch {
      pushToast({ title: 'Could not undo change', variant: 'error' });
    }
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const fxAlertCount = notifications.filter((n) => n.category === 'fx_alert').length;
  const readUnpinnedCount = notifications.filter((n) => n.is_read && !n.is_pinned).length;
  const sortedNotifications = sortNotifications(notifications);
  const filteredNotifications = sortedNotifications.filter((n) =>
    matchesNotificationFilter(n, notifTab, notifQuery)
  );

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
        setProfileOpen(false);
        setAcctOpen(false);
        setCurrOpen(false);
        setWsOpen(false);
        setMobileMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
        setAcctOpen(false);
        setCurrOpen(false);
        setWsOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!notifOpen) return;
    let active = true;
    apiClient
      .get<{ reactions: Array<{ target_id: string; reaction: ReactionType }> }>('/reactions?target_type=notification')
      .then((res) => {
        if (!active) return;
        const map: Record<string, Set<ReactionType>> = {};
        for (const row of res.reactions) {
          if (!map[row.target_id]) map[row.target_id] = new Set();
          map[row.target_id].add(row.reaction);
        }
        setNotifReactions(map);
      })
      .catch(() => {
        // Ignore gracefully
      });
    return () => {
      active = false;
    };
  }, [notifOpen]);

  const toggleRead = async (n: NotificationItem, desiredRead: boolean) => {
    const prev = notifications;
    onNotificationsChange?.(
      prev.map((item) => (item.id === n.id ? { ...item, is_read: desiredRead ? 1 : 0 } : item))
    );
    try {
      await apiClient.put(`/notifications/${n.id}/read`, { is_read: desiredRead });
      onRefreshNotifications();
    } catch {
      onNotificationsChange?.(prev);
      pushToast({ title: 'Could not update notification status', variant: 'error' });
    }
  };

  const togglePin = async (n: NotificationItem) => {
    const prev = notifications;
    const nextPin = n.is_pinned ? 0 : 1;
    onNotificationsChange?.(
      sortNotifications(
        prev.map((item) => (item.id === n.id ? { ...item, is_pinned: nextPin } : item))
      )
    );
    try {
      await apiClient.put(`/notifications/${n.id}/pin`);
      onRefreshNotifications();
    } catch {
      onNotificationsChange?.(prev);
      pushToast({ title: 'Could not update pin state', variant: 'error' });
    }
  };

  const deleteNotif = async (id: number) => {
    const prev = notifications;
    onNotificationsChange?.(prev.filter((item) => item.id !== id));
    try {
      await apiClient.delete(`/notifications/${id}`);
      onRefreshNotifications();
    } catch {
      onNotificationsChange?.(prev);
      pushToast({ title: 'Could not dismiss notification', variant: 'error' });
    }
  };

  const clearReadNotifs = async () => {
    const prev = notifications;
    onNotificationsChange?.(prev.filter((item) => !item.is_read || Boolean(item.is_pinned)));
    try {
      await apiClient.delete('/notifications/clear-read');
      onRefreshNotifications();
      pushToast({ title: 'Cleared read notifications' });
    } catch {
      onNotificationsChange?.(prev);
      pushToast({ title: 'Could not clear read notifications', variant: 'error' });
    }
  };

  const markAllRead = async () => {
    const prev = notifications;
    onNotificationsChange?.(prev.map((n) => ({ ...n, is_read: 1 })));
    try {
      await apiClient.put('/notifications/read-all');
      onRefreshNotifications();
    } catch {
      onNotificationsChange?.(prev);
      pushToast({ title: 'Could not mark all notifications read', variant: 'error' });
    }
  };

  const renderNotifIcon = (category: string) => {
    const c = (category || '').toLowerCase();
    if (c === 'fx_alert') {
      return (
        <span className="w-7 h-7 rounded-lg bg-[#8F610C]/12 dark:bg-[#E6BD72]/15 text-[#8F610C] dark:text-[#E6BD72] flex items-center justify-center shrink-0">
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </span>
      );
    }
    if (c.includes('security') || c.includes('auth')) {
      return (
        <span className="w-7 h-7 rounded-lg bg-[#B83232]/12 dark:bg-[#F07878]/15 text-[#B83232] dark:text-[#F07878] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
        </span>
      );
    }
    if (c.includes('payment') || c.includes('transaction') || c.includes('invoice')) {
      return (
        <span className="w-7 h-7 rounded-lg bg-[#186F50]/12 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A] flex items-center justify-center shrink-0">
          <CreditCard className="w-3.5 h-3.5" />
        </span>
      );
    }
    if (c.includes('invest')) {
      return (
        <span className="w-7 h-7 rounded-lg bg-[#8E744B]/12 dark:bg-[#D5BE97]/15 text-[#8E744B] dark:text-[#D5BE97] flex items-center justify-center shrink-0">
          <TrendingUp className="w-3.5 h-3.5" />
        </span>
      );
    }
    if (c.includes('support')) {
      return (
        <span className="w-7 h-7 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] flex items-center justify-center shrink-0">
          <LifeBuoy className="w-3.5 h-3.5" />
        </span>
      );
    }
    return (
      <span className="w-7 h-7 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] flex items-center justify-center shrink-0">
        <Bell className="w-3.5 h-3.5" />
      </span>
    );
  };

  const toggleNotifReaction = async (
    targetType: 'ai_message' | 'task' | 'notification' | 'watchlist',
    targetId: string,
    reaction: ReactionType
  ) => {
    const prevSet = new Set(notifReactions[targetId] || []);
    const nextSet = new Set(prevSet);
    if (nextSet.has(reaction)) nextSet.delete(reaction);
    else nextSet.add(reaction);
    setNotifReactions((p) => ({ ...p, [targetId]: nextSet }));
    try {
      await apiClient.post('/reactions', { target_type: targetType, target_id: targetId, reaction });
    } catch {
      setNotifReactions((p) => ({ ...p, [targetId]: prevSet }));
      pushToast({ title: 'Could not save notification reaction', variant: 'error' });
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newWsName.trim().length < 2) return;
    setCreatingWs(true);
    try {
      const ws = await createWorkspace(newWsName.trim());
      setNewWsName('');
      setWsOpen(false);
      pushToast({ title: 'Workspace created', description: `Switched to ${ws.name}` });
    } catch {
      pushToast({ title: 'Could not create workspace', variant: 'error' });
    } finally {
      setCreatingWs(false);
    }
  };

  const activeAccountLabel =
    selectedScope === 'all'
      ? 'All Accounts'
      : accounts.find((a) => String(a.id) === selectedScope || a.account_type === selectedScope)?.name || 'All Accounts';

  const activeWorkspaceLabel = workspace?.name || user?.company_name || 'Auvrenta Workspace';

  const isRouteActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  return (
    <header
      ref={containerRef}
      data-testid="floating-navbar"
      data-scrolled={navScrolled ? 'true' : 'false'}
      className={`sticky top-0 z-30 w-full backdrop-blur-md nav-shrink-shell border-b ${
        navScrolled
          ? 'bg-[#F5F5F3]/95 dark:bg-[#101010]/95 border-[#E6E6E3] dark:border-[#2A2A2A] shadow-[0_6px_20px_-14px_rgba(0,0,0,0.22)] dark:shadow-[0_8px_24px_-14px_rgba(0,0,0,0.65)]'
          : 'bg-[#F5F5F3]/85 dark:bg-[#101010]/85 border-transparent shadow-none'
      }`}
    >
      <div
        className={`max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 nav-shrink-inner ${
          navScrolled ? 'h-[56px]' : 'h-[72px]'
        }`}
      >
        {/* Left: Brand + Workspace Switcher */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <NavLink
            to="/"
            className="shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#171717] dark:focus-visible:ring-white rounded-xl"
          >
            <Logo />
          </NavLink>

          <div className="relative hidden md:block shrink-0" data-tour="workspace-switcher">
            <button
              type="button"
              onClick={() => {
                setWsOpen((v) => !v);
                setAcctOpen(false);
                setCurrOpen(false);
                setNotifOpen(false);
                setProfileOpen(false);
              }}
              aria-label="Switch workspace"
              aria-expanded={wsOpen}
              className="flex items-center gap-1.5 rounded-xl optical-glass px-2.5 py-1.5 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/70 dark:hover:bg-[#222222] transition-colors btn-tactile"
            >
              <Briefcase className="w-3 h-3 text-[#8E744B] dark:text-[#B69B70] shrink-0" />
              <span className="max-w-[78px] 2xl:max-w-[116px] truncate">{activeWorkspaceLabel}</span>
              <ChevronDown className="w-3 h-3 text-[#636363] dark:text-[#A3A3A3]" />
            </button>

            <AnimatePresence>
              {wsOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: MENU_ENTER_TRANSITION }}
                  exit={{ opacity: 0, y: 4, scale: 0.97, transition: MENU_EXIT_TRANSITION }}
                  className="absolute left-0 mt-2 w-72 rounded-[18px] optical-glass-elevated p-2 z-40"
                >
                  <p className="px-2.5 py-1 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                    Active Workspaces
                  </p>
                  <div className="space-y-1 mt-1 max-h-44 overflow-y-auto">
                    {workspaces.map((ws) => {
                      const active = ws.id === workspace?.id || Boolean(ws.is_current);
                      return (
                        <button
                          key={ws.id}
                          type="button"
                          onClick={async () => {
                            await switchWorkspace(ws.id);
                            setWsOpen(false);
                            pushToast({ title: 'Workspace switched', description: ws.name });
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-left transition-colors ${
                            active
                              ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] font-medium'
                              : 'text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                          }`}
                        >
                          <span className="truncate pr-2">{ws.name}</span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  <form onSubmit={handleCreateWorkspace} className="mt-2 pt-2 border-t border-[#E6E6E3] dark:border-[#303030] flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newWsName}
                      onChange={(e) => setNewWsName(e.target.value)}
                      placeholder="New workspace name..."
                      aria-label="New workspace name"
                      className="flex-1 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={creatingWs || newWsName.trim().length < 2}
                      aria-label="Create workspace"
                      className="p-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] disabled:opacity-40 btn-tactile"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Center: Floating Pill Nav */}
        <nav
          aria-label="Primary navigation"
          className="hidden xl:flex items-center gap-0.5 rounded-full bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-1 shadow-[0_1px_2px_rgba(0,0,0,0.03)] shrink-0"
        >
          {NAV_ITEMS.map((item) => {
            const active = isRouteActive(item.path);
            const tourId = `nav-${item.label.toLowerCase()}`;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                data-tour={tourId}
                onMouseEnter={() => prefetchRoute(item.path)}
                onFocus={() => prefetchRoute(item.path)}
                className={`relative px-2.5 2xl:px-3 py-1.5 rounded-full text-[12px] 2xl:text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                  active
                    ? 'text-white dark:text-[#171717]'
                    : 'text-[#636363] hover:text-[#171717] dark:text-[#A3A3A3] dark:hover:text-[#F5F5F5]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="topNavActivePill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-full bg-[#171717] dark:bg-[#F5F5F5] -z-0"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Right: Quick Search, Account selector, Notifications, Profile Avatar */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Open global command search (Ctrl+K)"
              title="Search pages, accounts, transactions (Ctrl+K)"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors btn-tactile"
            >
              <Search className="w-3.5 h-3.5" />
              <kbd className="hidden 2xl:inline text-[10px] font-mono-num px-1 py-0.5 rounded bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030]">
                Ctrl+K
              </kbd>
            </button>
          )}

          {/* Account selector */}
          <div className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => {
                setAcctOpen((v) => !v);
                setCurrOpen(false);
                setNotifOpen(false);
                setProfileOpen(false);
                setWsOpen(false);
              }}
              aria-label="Select active account scope"
              aria-expanded={acctOpen}
              className="flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222] transition-colors whitespace-nowrap btn-tactile"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  wsStatus === 'connected' ? 'bg-[#186F50] dark:bg-[#54C99A]' : 'bg-[#636363] dark:bg-[#A3A3A3]'
                }`}
                title={`Real-time stream: ${wsStatus}`}
              />
              <Wallet className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
              <span className="max-w-[92px] 2xl:max-w-[115px] truncate">{activeAccountLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
            </button>

            <AnimatePresence>
              {acctOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: MENU_ENTER_TRANSITION }}
                  exit={{ opacity: 0, y: 4, scale: 0.97, transition: MENU_EXIT_TRANSITION }}
                  className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-[18px] optical-glass-elevated p-1.5 z-40"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onScopeChange('all');
                      setAcctOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-left transition-colors ${
                      selectedScope === 'all'
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                    }`}
                  >
                    <span>All Accounts</span>
                    {selectedScope === 'all' && <Check className="w-3.5 h-3.5" />}
                  </button>
                  <div className="my-1 border-t border-[#E6E6E3] dark:border-[#303030]" />
                  {accounts.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        onScopeChange(String(a.id));
                        setAcctOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-left transition-colors ${
                        selectedScope === String(a.id)
                          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] font-medium'
                          : 'text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                      }`}
                    >
                      <span className="truncate pr-2">{a.name}</span>
                      <span className="text-[11px] opacity-70 capitalize shrink-0">
                        {a.account_type.replace('_', ' ')}
                      </span>
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Global Multi-Currency Selector */}
          <div className="relative hidden sm:block">
            <button
              type="button"
              data-testid="global-currency-trigger"
              onClick={() => {
                setCurrOpen((v) => !v);
                setAcctOpen(false);
                setNotifOpen(false);
                setProfileOpen(false);
                setWsOpen(false);
              }}
              aria-label={`Display currency: ${currency}. Change currency`}
              aria-expanded={currOpen}
              title={`Display currency (${isLiveRates ? 'live FX rates' : 'reference FX rates'})`}
              className="flex items-center gap-1 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222] transition-colors whitespace-nowrap btn-tactile"
            >
              <span dir="ltr" className="font-mono-num text-[#8E744B] dark:text-[#B69B70]" aria-hidden="true">
                {GLOBAL_CURRENCY_META[currency].symbol}
              </span>
              <span className="font-mono-num">{currency}</span>
              <ChevronDown className="w-3 h-3 text-[#636363] dark:text-[#A3A3A3]" />
            </button>

            <AnimatePresence>
              {currOpen && (
                <motion.div
                  role="menu"
                  aria-label="Select display currency"
                  data-testid="global-currency-menu"
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: MENU_ENTER_TRANSITION }}
                  exit={{ opacity: 0, y: 4, scale: 0.97, transition: MENU_EXIT_TRANSITION }}
                  className="absolute right-0 mt-2 w-64 rounded-[18px] optical-glass-elevated p-2 z-40"
                >
                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                      Display Currency
                    </span>
                    <span className="text-[10px] font-mono-num text-[#8E744B] dark:text-[#B69B70]">
                      {isLiveRates ? 'Live FX' : 'Ref FX'}
                    </span>
                  </div>
                  <div className="mt-0.5 max-h-80 overflow-y-auto space-y-1 pr-0.5">
                    {GLOBAL_DISPLAY_CURRENCIES.map((code) => {
                      const meta = GLOBAL_CURRENCY_META[code];
                      const active = currency === code;
                      const rate = getRateFor(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          data-testid={`currency-option-${code}`}
                          onClick={() => {
                            setCurrency(code);
                            setCurrOpen(false);
                            pushToast({
                              title: `Display currency: ${code}`,
                              description:
                                code === 'USD'
                                  ? 'Showing base USD ledger values.'
                                  : `Portfolio and cash flow metrics converted at ${formatGlobalRateHint(rate, code)}.`,
                            });
                          }}
                          className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs text-left transition-colors ${
                            active
                              ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] font-medium'
                              : 'text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              dir="ltr"
                              className={`w-6 text-center font-mono-num font-semibold shrink-0 ${
                                active ? 'text-[#B69B70] dark:text-[#8E744B]' : 'text-[#8E744B] dark:text-[#B69B70]'
                              }`}
                            >
                              {meta.symbol}
                            </span>
                            <span className="flex flex-col min-w-0">
                              <span className="font-semibold leading-tight truncate">
                                {code} <span className="font-normal opacity-75">· {meta.name}</span>
                              </span>
                              <span
                                className={`text-[10px] leading-tight font-mono-num mt-0.5 ${
                                  active ? 'text-white/75 dark:text-[#171717]/70' : 'text-[#636363] dark:text-[#A3A3A3]'
                                }`}
                              >
                                {formatGlobalRateHint(rate, code)}
                              </span>
                            </span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Notifications */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((v) => !v);
                setProfileOpen(false);
                setAcctOpen(false);
                setCurrOpen(false);
                setWsOpen(false);
              }}
              aria-label={`Notifications (${unreadCount} unread)`}
              aria-expanded={notifOpen}
              className="relative w-11 h-11 sm:w-9 sm:h-9 rounded-full bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222] transition-colors btn-tactile"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#171717] dark:bg-white text-white dark:text-[#171717] text-[10px] font-semibold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <AnimatePresence>
              {notifOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: MENU_ENTER_TRANSITION }}
                  exit={{ opacity: 0, y: 4, scale: 0.97, transition: MENU_EXIT_TRANSITION }}
                  data-testid="notification-center"
                  className={`fixed left-4 right-4 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[420px] rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-[0_20px_50px_rgba(0,0,0,0.14)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.55)] overflow-hidden z-50 ${
                    navScrolled ? 'top-[62px]' : 'top-[76px]'
                  }`}
                >
                  {/* Header */}
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#E6E6E3] dark:border-[#303030]">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        Notifications
                      </span>
                      {unreadCount > 0 && (
                        <span className="rounded-lg bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-2 py-0.5 text-[10px] font-mono-num tabular-nums font-semibold">
                          {unreadCount} new
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          data-testid="notif-mark-all-read"
                          onClick={markAllRead}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white transition-colors"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          Mark all read
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Filter Tabs + Search */}
                  <div className="px-3 py-2.5 border-b border-[#E6E6E3] dark:border-[#303030] space-y-2 bg-[#F5F5F3]/40 dark:bg-[#191919]/40">
                    <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                      {(
                        [
                          { id: 'all', label: 'All', count: notifications.length },
                          { id: 'unread', label: 'Unread', count: unreadCount },
                          { id: 'fx_alert', label: 'FX Alerts', count: fxAlertCount },
                          { id: 'finance', label: 'Finance' },
                          { id: 'security', label: 'Security' },
                        ] as Array<{ id: NotificationFilterTab; label: string; count?: number }>
                      ).map((tab) => {
                        const active = notifTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            data-testid={`notif-tab-${tab.id}`}
                            onClick={() => setNotifTab(tab.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                              active
                                ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                                : 'text-[#636363] dark:text-[#A3A3A3] hover:bg-white/80 dark:hover:bg-[#222222]'
                            }`}
                          >
                            {tab.label}
                            {typeof tab.count === 'number' && tab.count > 0 && (
                              <span className="ml-1 opacity-75 font-mono-num tabular-nums">{tab.count}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        data-testid="notif-search-input"
                        value={notifQuery}
                        onChange={(e) => setNotifQuery(e.target.value)}
                        placeholder="Search alerts, currencies, transfers..."
                        className="w-full rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] pl-8 pr-7 py-1.5 text-xs focus:outline-none focus:border-[#171717]/40 dark:focus:border-white/40"
                      />
                      {notifQuery && (
                        <button
                          type="button"
                          aria-label="Clear notification search"
                          onClick={() => setNotifQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#636363] hover:text-[#171717] dark:hover:text-white"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Rule 05: Inline Undo Banner after quick-muting or reducing frequency */}
                  {undoBanner && (
                    <div
                      data-testid="notif-undo-banner"
                      className="px-4 py-2 bg-[#171717] text-white flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="truncate">{undoBanner.message}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          data-testid="notif-undo-btn"
                          onClick={() => void handleUndoInline()}
                          className="font-semibold underline hover:opacity-80"
                        >
                          Undo
                        </button>
                        <button
                          type="button"
                          aria-label="Dismiss undo banner"
                          onClick={() => setUndoBanner(null)}
                          className="text-white/70 hover:text-white"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Notification List */}
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                    {filteredNotifications.length === 0 ? (
                      <div className="px-4 py-10 text-center space-y-1">
                        <p className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5]">
                          {notifications.length === 0 ? 'All caught up' : 'No matching notifications'}
                        </p>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          {notifications.length === 0
                            ? 'Real-time ledger updates and FX rate alerts will appear here.'
                            : 'Try switching tabs or clearing your search filter.'}
                        </p>
                      </div>
                    ) : (
                      filteredNotifications.map((n) => (
                        <div
                          key={n.id}
                          data-testid={`notif-item-${n.id}`}
                          className={`group px-4 py-3 hover:bg-[#F5F5F3]/80 dark:hover:bg-[#222222]/70 transition-colors ${
                            !n.is_read ? 'bg-[#F5F5F3]/60 dark:bg-[#222222]/40' : ''
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            {renderNotifIcon(n.category)}
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!n.is_read) void toggleRead(n, true);
                                  if (n.action_url) {
                                    setNotifOpen(false);
                                    navigate(n.action_url);
                                  }
                                }}
                                className="w-full text-left"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] leading-snug flex items-center gap-1.5">
                                    {!n.is_read && (
                                      <span
                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                          n.severity === 'critical'
                                            ? 'bg-[#B83232] dark:bg-[#F07878]'
                                            : n.severity === 'warning'
                                              ? 'bg-[#8F610C] dark:bg-[#E6BD72]'
                                              : 'bg-[#186F50] dark:bg-[#54C99A]'
                                        }`}
                                      />
                                    )}
                                    {Boolean(n.is_pinned) && (
                                      <Pin className="w-3 h-3 text-[#186F50] dark:text-[#54C99A] shrink-0" />
                                    )}
                                    <span className="truncate">{n.title}</span>
                                  </p>
                                  <span className="text-[10px] text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap shrink-0 font-mono-num">
                                    {formatRelativeTime(n.created_at)}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5 leading-relaxed">
                                  {n.message}
                                </p>
                              </button>

                              {/* Quick Actions Row */}
                              <div className="mt-2 flex items-center justify-between gap-2">
                                <div className="opacity-90 sm:opacity-75 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                                  <ReactionDock
                                    targetType="notification"
                                    targetId={String(n.id)}
                                    activeReactions={notifReactions[String(n.id)] || new Set()}
                                    onToggle={toggleNotifReaction}
                                    options={['acknowledge', 'flag']}
                                    compact
                                  />
                                </div>
                                <div className="flex items-center gap-1 opacity-90 sm:opacity-60 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                                  <button
                                    type="button"
                                    title={n.is_pinned ? 'Unpin' : 'Pin notification'}
                                    aria-label={n.is_pinned ? 'Unpin notification' : 'Pin notification'}
                                    onClick={() => void togglePin(n)}
                                    className={`p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors ${
                                      n.is_pinned
                                        ? 'text-[#186F50] dark:text-[#54C99A]'
                                        : 'text-[#636363] dark:text-[#A3A3A3]'
                                    }`}
                                  >
                                    <Pin className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    title={n.is_read ? 'Mark unread' : 'Mark read'}
                                    aria-label={n.is_read ? 'Mark unread' : 'Mark read'}
                                    onClick={() => void toggleRead(n, !n.is_read)}
                                    className="p-1 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                                  >
                                    <MailOpen className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Dismiss"
                                    aria-label="Dismiss notification"
                                    onClick={() => void deleteNotif(n.id)}
                                    className="p-1 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#B83232] dark:hover:text-[#F07878] hover:bg-[#B83232]/10 dark:hover:bg-[#F07878]/15 transition-colors"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>

                              {/* Rule 05: Turn off or reduce frequency right from the alert */}
                              {(() => {
                                const alertKey = mapNotificationCategoryToKey(n.category);
                                const shortLabel = ALERT_META_BY_KEY[alertKey].shortLabel.toLowerCase();
                                return (
                                  <div className="mt-1.5 pt-1.5 border-t border-[#E6E6E3]/60 dark:border-[#303030]/60 flex items-center gap-3 text-[10px] text-[#636363] dark:text-[#A3A3A3]">
                                    <button
                                      type="button"
                                      data-testid={`notif-fewer-${n.id}`}
                                      onClick={() => void handleAlertQuickAction(n.category, 'fewer')}
                                      className="hover:text-[#171717] dark:hover:text-white font-medium transition-colors"
                                    >
                                      Fewer {shortLabel}
                                    </button>
                                    <span aria-hidden>·</span>
                                    <button
                                      type="button"
                                      data-testid={`notif-mute-${n.id}`}
                                      onClick={() => void handleAlertQuickAction(n.category, 'mute')}
                                      className="hover:text-[#B83232] dark:hover:text-[#F07878] font-medium transition-colors"
                                    >
                                      Turn off {shortLabel}
                                    </button>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Footer */}
                  <div className="px-4 py-2.5 border-t border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/50 dark:bg-[#191919]/50 flex items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      data-testid="notif-clear-read"
                      disabled={readUnpinnedCount === 0}
                      onClick={() => void clearReadNotifs()}
                      className="text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white disabled:opacity-40 transition-colors"
                    >
                      Clear read{readUnpinnedCount > 0 ? ` (${readUnpinnedCount})` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        navigate('/settings?section=Notifications');
                      }}
                      className="inline-flex items-center gap-1 font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline"
                    >
                      <Settings className="w-3 h-3" />
                      Preferences
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Profile Avatar */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileOpen((v) => !v);
                setNotifOpen(false);
                setAcctOpen(false);
                setCurrOpen(false);
                setWsOpen(false);
              }}
              aria-label="Open user profile menu"
              aria-expanded={profileOpen}
              className="w-11 h-11 sm:w-9 sm:h-9 rounded-full bg-[#E9E9E5] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] hover:ring-2 hover:ring-[#171717]/20 dark:hover:ring-white/20 transition-all btn-tactile"
            >
              {user?.avatar_initials || 'AM'}
            </button>

            <AnimatePresence>
              {profileOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: MENU_ENTER_TRANSITION }}
                  exit={{ opacity: 0, y: 4, scale: 0.97, transition: MENU_EXIT_TRANSITION }}
                  className={`fixed right-4 w-60 max-w-[calc(100vw-2rem)] sm:absolute sm:right-0 sm:top-full sm:mt-2 rounded-[18px] optical-glass-elevated p-1.5 z-40 ${
                    navScrolled ? 'top-[62px]' : 'top-[76px]'
                  }`}
                >
                  <div className="px-3 py-2 border-b border-[#E6E6E3] dark:border-[#303030] mb-1">
                    <p className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                      {user?.full_name}
                    </p>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                      {user?.email}
                    </p>
                    <p className="text-[11px] font-medium text-[#8E744B] dark:text-[#B69B70] truncate mt-1">
                      {activeWorkspaceLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/assistant');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
                    AI Financial Assistant
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/settings');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
                    Settings &amp; Profile
                  </button>
                  <div className="my-1 border-t border-[#E6E6E3] dark:border-[#303030]" />
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      logout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#B83232] dark:text-[#F07878] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Mobile / Tablet Navigation Menu Trigger */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            className="xl:hidden w-11 h-11 rounded-full bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-[#171717] dark:text-[#F5F5F5]"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Responsive Tablet/Mobile Dropdown Nav */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.nav
            aria-label="Mobile navigation"
            data-testid="mobile-nav-drawer"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto', transition: DRAWER_ENTER_TRANSITION }}
            exit={{ opacity: 0, height: 0, transition: DRAWER_EXIT_TRANSITION }}
            className="xl:hidden border-b border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.22)] dark:shadow-[0_20px_48px_-14px_rgba(0,0,0,0.75)] overflow-hidden"
          >
            <div className="max-h-[calc(100dvh-72px)] overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
              {/* Mobile Display Currency Switcher */}
              <div className="space-y-2 pb-3 border-b border-[#E6E6E3] dark:border-[#303030]">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold text-[#636363] dark:text-[#A3A3A3]">
                    Display Currency
                  </span>
                  <span className="text-[10px] font-mono-num text-[#8E744B] dark:text-[#B69B70]">
                    {GLOBAL_CURRENCY_META[currency].name}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="Mobile display currency"
                  className="grid grid-cols-5 gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
                >
                  {GLOBAL_DISPLAY_CURRENCIES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      aria-pressed={currency === code}
                      onClick={() => setCurrency(code)}
                      className={`px-2 py-1.5 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors text-center ${
                        currency === code
                          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                          : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      <span dir="ltr">{GLOBAL_CURRENCY_META[code].symbol}</span> {code}
                    </button>
                  ))}
                </div>
              </div>

              {/* Primary Navigation — balanced 2x4 (mobile) / 4x2 (tablet) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold text-[#8E744B] dark:text-[#B69B70]">
                    Core Navigation
                  </span>
                  <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] truncate max-w-[160px]">
                    {activeWorkspaceLabel}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = isRouteActive(item.path);
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        onMouseEnter={() => prefetchRoute(item.path)}
                        onFocus={() => prefetchRoute(item.path)}
                        className={`min-h-[48px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-[13px] font-semibold tracking-[-0.01em] transition-colors btn-tactile ${
                          active
                            ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5] shadow-[0_6px_16px_-6px_rgba(0,0,0,0.35)]'
                            : 'bg-[#F5F5F3]/70 dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:border-[#171717]/30 dark:hover:border-[#505050] hover:bg-[#E9E9E5]/70 dark:hover:bg-[#2A2A2A]'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active
                              ? 'text-white dark:text-[#171717]'
                              : 'text-[#636363] dark:text-[#A3A3A3]'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>

              {/* Workspace & Tools — balanced 2x3 (mobile) / 3x2 (tablet) + full-width Settings footer */}
              <div className="pt-3 border-t border-[#E6E6E3] dark:border-[#303030] space-y-2.5">
                <span className="block px-1 text-[11px] font-semibold text-[#636363] dark:text-[#A3A3A3]">
                  Workspace &amp; Tools
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {UTILITY_NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = isRouteActive(item.path);
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        onMouseEnter={() => prefetchRoute(item.path)}
                        onFocus={() => prefetchRoute(item.path)}
                        className={`min-h-[46px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors btn-tactile ${
                          active
                            ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5] shadow-[0_6px_16px_-6px_rgba(0,0,0,0.35)]'
                            : 'bg-[#F5F5F3]/70 dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:border-[#171717]/30 dark:hover:border-[#505050] hover:bg-[#E9E9E5]/70 dark:hover:bg-[#2A2A2A]'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active
                              ? 'text-white dark:text-[#171717]'
                              : 'text-[#636363] dark:text-[#A3A3A3]'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </NavLink>
                    );
                  })}
                </div>

                {/* Anchored full-width Settings action so zero orphan cells ever appear */}
                <NavLink
                  to="/settings"
                  onMouseEnter={() => prefetchRoute('/settings')}
                  onFocus={() => prefetchRoute('/settings')}
                  className={`min-h-[48px] w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border transition-colors btn-tactile ${
                    isRouteActive('/settings')
                      ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5] shadow-[0_6px_16px_-6px_rgba(0,0,0,0.35)]'
                      : 'bg-[#F5F5F3]/70 dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:border-[#171717]/30 dark:hover:border-[#505050] hover:bg-[#E9E9E5]/70 dark:hover:bg-[#2A2A2A]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Settings
                      className={`w-4 h-4 shrink-0 ${
                        isRouteActive('/settings')
                          ? 'text-white dark:text-[#171717]'
                          : 'text-[#636363] dark:text-[#A3A3A3]'
                      }`}
                    />
                    <span className="text-[13px] font-semibold truncate">Settings</span>
                    <span
                      className={`text-[11px] truncate hidden sm:inline ${
                        isRouteActive('/settings')
                          ? 'text-white/75 dark:text-[#171717]/75'
                          : 'text-[#636363] dark:text-[#A3A3A3]'
                      }`}
                    >
                      Profile, security &amp; notifications
                    </span>
                  </span>
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 ${
                      isRouteActive('/settings')
                        ? 'text-white/80 dark:text-[#171717]/80'
                        : 'text-[#636363] dark:text-[#A3A3A3]'
                    }`}
                  />
                </NavLink>
              </div>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
