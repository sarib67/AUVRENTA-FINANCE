import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  Compass,
  Landmark,
  Lock,
  Palette,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useOnboarding, OPEN_ONBOARDING_EVENT } from '../context/OnboardingContext';
import type { Account, ThemeMode, User, Workspace } from '../types';
import type { WorkspaceOnboardingType } from '../data/onboardingContent';
import { AppSelect } from './AppSelect';

export { OPEN_ONBOARDING_EVENT };

interface OnboardingModalProps {
  accounts: Account[];
  onRefreshAccounts: () => Promise<void>;
}

const CURRENCIES = [
  { code: 'USD', label: 'USD — US Dollar ($)' },
  { code: 'EUR', label: 'EUR — Euro (€)' },
  { code: 'GBP', label: 'GBP — British Pound (£)' },
  { code: 'INR', label: 'INR — Indian Rupee (₹)' },
  { code: 'AED', label: 'AED — UAE Dirham' },
  { code: 'SGD', label: 'SGD — Singapore Dollar' },
  { code: 'JPY', label: 'JPY — Japanese Yen (¥)' },
];

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
];

const PERIODS = [
  { value: '7D', label: '7 Days' },
  { value: '30D', label: '30 Days' },
  { value: '90D', label: '90 Days' },
  { value: 'YTD', label: 'Year to Date' },
  { value: '1Y', label: '1 Year' },
];

const DATE_FORMATS = [
  { value: 'YYYY-MM-DD', label: '2026-12-25 (ISO)' },
  { value: 'DD/MM/YYYY', label: '25/12/2026 (Day/Month/Year)' },
  { value: 'MM/DD/YYYY', label: '12/25/2026 (Month/Day/Year)' },
] as const;

const WORKSPACE_TYPES: { id: WorkspaceOnboardingType; label: string; desc: string }[] = [
  { id: 'personal', label: 'Personal', desc: 'Track personal cash, savings, and goals.' },
  { id: 'business', label: 'Business', desc: 'Manage treasury, teams, clients, and reports.' },
  { id: 'freelance', label: 'Freelance', desc: 'Separate client invoices, taxes, and expenses.' },
  { id: 'other', label: 'Other', desc: 'Custom financial organization.' },
];

const STEPS = [
  { id: 1, title: 'Intro', icon: Sparkles },
  { id: 2, title: 'Profile', icon: Briefcase },
  { id: 3, title: 'Preferences', icon: Palette },
  { id: 4, title: 'Account', icon: Landmark },
  { id: 5, title: 'Ready', icon: Check },
];

export function OnboardingModal({ accounts, onRefreshAccounts }: OnboardingModalProps) {
  const { user, workspace, updateUserLocal } = useAuth();
  const { setMode } = useTheme();
  const { pushToast } = useToast();
  const { wizardOpen, closeWizard, startTour, refreshState } = useOnboarding();

  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [completedSummary, setCompletedSummary] = useState<{
    createdAccountName: string | null;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Step 2: Workspace Profile
  const [displayName, setDisplayName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [workspaceType, setWorkspaceType] = useState<WorkspaceOnboardingType>('business');
  const [currency, setCurrency] = useState('USD');
  const [timezone, setTimezone] = useState('America/New_York');

  // Step 3: Preferences
  const [themePref, setThemePref] = useState<ThemeMode>('light');
  const [dateFormat, setDateFormat] = useState<'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY'>('YYYY-MM-DD');
  const [defaultPeriod, setDefaultPeriod] = useState('30D');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);

  // Step 4: Starter ledger account (optional)
  const [addAccount, setAddAccount] = useState(false);
  const [accountName, setAccountName] = useState('Primary Operating Account');
  const [accountType, setAccountType] = useState<'savings' | 'current' | 'investment' | 'fixed_deposit' | 'credit'>('current');
  const [institution, setInstitution] = useState('Auvrenta Treasury Vault');
  const [openingBalance, setOpeningBalance] = useState('0');

  useEffect(() => {
    if (!wizardOpen || !user) return;
    setStep(1);
    setErrorMsg('');
    setCompletedSummary(null);
    setDisplayName(user.full_name || '');
    setWorkspaceName(workspace?.name || user.company_name || 'Main Workspace');
    setCurrency(user.currency_preference || 'USD');
    setTimezone(user.timezone || 'America/New_York');
    setDateFormat(
      user.date_format === 'DD/MM/YYYY' || user.date_format === 'MM/DD/YYYY'
        ? user.date_format
        : 'YYYY-MM-DD'
    );
    setDefaultPeriod(user.default_period || '30D');
    setThemePref(
      user.theme_preference === 'dark' || user.theme_preference === 'system'
        ? user.theme_preference
        : 'light'
    );
    setNotificationsEnabled(user.notifications_enabled !== 0);
    setAddAccount(accounts.length === 0);
  }, [wizardOpen, user, workspace?.name, accounts.length]);

  useEffect(() => {
    if (!wizardOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void handleSkip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleSkip = async () => {
    if (user?.onboarding_completed === 0) {
      try {
        const res = await apiClient.post<{ user: User; workspace: Workspace | null }>(
          '/users/onboarding/complete',
          {}
        );
        updateUserLocal(res.user);
        await refreshState();
      } catch {
        // Keep user unblocked even if offline
      }
    }
    closeWizard();
  };

  const handleNext = () => {
    setErrorMsg('');
    if (step === 2) {
      if (displayName.trim().length < 2) {
        setErrorMsg('Please enter a display name of at least 2 characters.');
        return;
      }
      if (workspaceName.trim().length < 2) {
        setErrorMsg('Please enter a workspace name of at least 2 characters.');
        return;
      }
    }
    if (step === 4 && addAccount) {
      if (accountName.trim().length < 2) {
        setErrorMsg('Please enter an account name of at least 2 characters.');
        return;
      }
      const parsedBal = Number(openingBalance.replace(/,/g, ''));
      if (!Number.isFinite(parsedBal) || parsedBal < 0) {
        setErrorMsg('Opening balance must be a valid non-negative number.');
        return;
      }
    }
    if (step === 4) {
      void saveAndAdvanceToComplete();
      return;
    }
    setStep((s) => Math.min(5, s + 1));
  };

  const saveAndAdvanceToComplete = async () => {
    setErrorMsg('');
    setSaving(true);
    try {
      const parsedBalance = Number(openingBalance.replace(/,/g, ''));
      const balanceCents =
        addAccount && Number.isFinite(parsedBalance) && parsedBalance > 0
          ? Math.round(parsedBalance * 100)
          : 0;

      const res = await apiClient.post<{
        user: User;
        workspace: Workspace | null;
        created_account: Account | null;
      }>('/users/onboarding/complete', {
        display_name: displayName.trim() || undefined,
        workspace_name: workspaceName.trim() || undefined,
        workspace_type: workspaceType,
        currency_preference: currency,
        timezone,
        date_format: dateFormat,
        default_period: defaultPeriod,
        theme_preference: themePref,
        notifications_enabled: notificationsEnabled,
        initial_account: addAccount
          ? {
              name: accountName.trim(),
              account_type: accountType,
              balance_cents: balanceCents,
              institution: institution.trim() || 'Auvrenta Treasury Vault',
            }
          : null,
      });

      updateUserLocal(res.user);
      setMode(themePref);
      if (res.created_account) {
        await onRefreshAccounts();
      }
      await refreshState();
      setCompletedSummary({
        createdAccountName: res.created_account ? res.created_account.name : null,
      });
      setStep(5);
      pushToast({
        title: 'Workspace ready',
        description: res.created_account
          ? `Saved preferences and created ${res.created_account.name}.`
          : 'Your workspace preferences have been saved.',
        variant: 'success',
      });
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.detail
          : 'Unable to save workspace setup. Please try again.';
      setErrorMsg(message);
    } finally {
      setSaving(false);
    }
  };

  const pct = Math.round(((step - 1) / (STEPS.length - 1)) * 100);

  return (
    <AnimatePresence>
      {wizardOpen && (
        <div
          className="fixed inset-0 z-[92] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="onboarding-title"
          data-testid="onboarding-modal"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-2xl rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-2xl overflow-hidden text-[#171717] dark:text-[#F5F5F5]"
          >
            {/* Header */}
            <div className="px-6 pt-5 pb-4 border-b border-[#E6E6E3] dark:border-[#303030] flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#8E744B] dark:text-[#B69B70]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Workspace Setup · Step {step} of {STEPS.length}</span>
                </div>
                <h2 id="onboarding-title" className="text-lg font-semibold tracking-tight">
                  {step === 1 && 'Welcome to your workspace'}
                  {step === 2 && 'Workspace profile'}
                  {step === 3 && 'Personalise preferences'}
                  {step === 4 && 'Financial account setup'}
                  {step === 5 && 'Your AUVRENTA workspace is ready.'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void handleSkip()}
                aria-label="Skip workspace setup"
                className="p-1.5 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Progress Bar + Step Chips */}
            <div className="bg-[#F5F5F3]/75 dark:bg-[#222222] border-b border-[#E6E6E3] dark:border-[#303030]">
              <div className="h-1 w-full bg-[#E6E6E3] dark:bg-[#303030]">
                <div
                  className="h-full bg-[#8E744B] dark:bg-[#B69B70] transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="px-4 sm:px-6 py-3 grid grid-cols-5 gap-1.5">
                {STEPS.map((item) => {
                  const Icon = item.icon;
                  const active = step === item.id;
                  const done = step > item.id;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-center sm:justify-start gap-1.5 text-[11px] ${
                        active
                          ? 'font-semibold text-[#171717] dark:text-white'
                          : done
                            ? 'text-[#8E744B] dark:text-[#B69B70]'
                            : 'text-[#858585]'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                          done
                            ? 'bg-[#8E744B] border-[#8E744B] text-white dark:bg-[#B69B70] dark:border-[#B69B70] dark:text-[#101010]'
                            : active
                              ? 'bg-[#171717] border-[#171717] text-white dark:bg-[#F5F5F5] dark:border-[#F5F5F5] dark:text-[#171717]'
                              : 'border-[#E6E6E3] dark:border-[#303030]'
                        }`}
                      >
                        {done ? <Check className="w-3 h-3" /> : <Icon className="w-3 h-3" />}
                      </span>
                      <span className="hidden sm:inline truncate">{item.title}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4 min-h-[280px]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={step}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4"
                >
                  {step === 1 && (
                    <div className="space-y-4">
                      <p className="text-sm text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                        Your workspace is your central financial environment. It helps you organise your financial activities, accounts, tasks, and business information cleanly in one place.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 space-y-1">
                          <UserIcon className="w-4 h-4 text-[#8E744B] dark:text-[#B69B70]" />
                          <p className="font-semibold">Personal &amp; Isolated</p>
                          <p className="text-[#636363] dark:text-[#A3A3A3] leading-snug">
                            Each workspace keeps its own accounts, reports, and progress.
                          </p>
                        </div>
                        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 space-y-1">
                          <Palette className="w-4 h-4 text-[#8E744B] dark:text-[#B69B70]" />
                          <p className="font-semibold">Flexible Anytime</p>
                          <p className="text-[#636363] dark:text-[#A3A3A3] leading-snug">
                            Update currency, theme, or notifications whenever you wish.
                          </p>
                        </div>
                        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 space-y-1">
                          <Lock className="w-4 h-4 text-[#8E744B] dark:text-[#B69B70]" />
                          <p className="font-semibold">Privacy First</p>
                          <p className="text-[#636363] dark:text-[#A3A3A3] leading-snug">
                            Never asks for bank passwords or card CVVs.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 2 && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="onb-display-name" className="block text-xs font-medium mb-1">
                            Display Name
                          </label>
                          <input
                            id="onb-display-name"
                            type="text"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder="Your name"
                            className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label htmlFor="onb-workspace-name" className="block text-xs font-medium mb-1">
                            Workspace Name
                          </label>
                          <input
                            id="onb-workspace-name"
                            type="text"
                            value={workspaceName}
                            onChange={(e) => setWorkspaceName(e.target.value)}
                            placeholder="e.g., Personal Treasury"
                            className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <span className="block text-xs font-medium mb-2">Workspace Type</span>
                        <div className="grid grid-cols-2 gap-2.5">
                          {WORKSPACE_TYPES.map((wt) => {
                            const selected = workspaceType === wt.id;
                            return (
                              <button
                                key={wt.id}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setWorkspaceType(wt.id)}
                                className={`text-left rounded-xl border p-3 transition-colors ${
                                  selected
                                    ? 'border-[#8E744B] dark:border-[#B69B70] bg-[#8E744B]/10 dark:bg-[#B69B70]/15'
                                    : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/70 dark:bg-[#222222]/70 hover:border-[#8E744B]/50'
                                }`}
                              >
                                <p className="text-xs font-semibold">{wt.label}</p>
                                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5 leading-snug">
                                  {wt.desc}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="onb-currency" className="block text-xs font-medium mb-1">
                            Preferred Currency
                          </label>
                          <AppSelect
                            id="onb-currency"
                            value={currency}
                            onChange={(e) => setCurrency(e.target.value)}
                            className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                          >
                            {CURRENCIES.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.label}
                              </option>
                            ))}
                          </AppSelect>
                        </div>
                        <div>
                          <label htmlFor="onb-timezone" className="block text-xs font-medium mb-1">
                            Time Zone
                          </label>
                          <AppSelect
                            id="onb-timezone"
                            value={timezone}
                            onChange={(e) => setTimezone(e.target.value)}
                            className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                          >
                            {TIMEZONES.map((tz) => (
                              <option key={tz} value={tz}>
                                {tz}
                              </option>
                            ))}
                          </AppSelect>
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 3 && (
                    <div className="space-y-4">
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                        Tailor how Auvrenta displays dates, metrics, and theme colors. All preferences can be changed later in Settings.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="onb-theme" className="block text-xs font-medium mb-1">
                            Appearance
                          </label>
                          <AppSelect
                            id="onb-theme"
                            value={themePref}
                            onChange={(e) => {
                              const next = e.target.value as ThemeMode;
                              setThemePref(next);
                              setMode(next);
                            }}
                            className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                          >
                            <option value="light">Light</option>
                            <option value="dark">Dark</option>
                            <option value="system">System Default</option>
                          </AppSelect>
                        </div>
                        <div>
                          <label htmlFor="onb-date-format" className="block text-xs font-medium mb-1">
                            Date Format
                          </label>
                          <AppSelect
                            id="onb-date-format"
                            value={dateFormat}
                            onChange={(e) => setDateFormat(e.target.value as typeof dateFormat)}
                            className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                          >
                            {DATE_FORMATS.map((df) => (
                              <option key={df.value} value={df.value}>
                                {df.label}
                              </option>
                            ))}
                          </AppSelect>
                        </div>
                        <div>
                          <label htmlFor="onb-period" className="block text-xs font-medium mb-1">
                            Default Dashboard Range
                          </label>
                          <AppSelect
                            id="onb-period"
                            value={defaultPeriod}
                            onChange={(e) => setDefaultPeriod(e.target.value)}
                            className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                          >
                            {PERIODS.map((p) => (
                              <option key={p.value} value={p.value}>
                                {p.label}
                              </option>
                            ))}
                          </AppSelect>
                        </div>
                        <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5">
                          <div>
                            <p className="text-xs font-semibold">Alerts &amp; Notifications</p>
                            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                              Balance, payment, and security updates.
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            aria-label="Enable notifications"
                            checked={notificationsEnabled}
                            onChange={(e) => setNotificationsEnabled(e.target.checked)}
                            className="h-4 w-4 accent-[#8E744B]"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 4 && (
                    <div className="space-y-4">
                      <div className="rounded-xl bg-[#8E744B]/10 dark:bg-[#B69B70]/12 border border-[#8E744B]/30 dark:border-[#B69B70]/30 p-3 text-xs text-[#6E5938] dark:text-[#DFC89F] leading-relaxed">
                        Accounts in Auvrenta are local ledger entries for tracking and modeling. We never ask for bank passwords, card CVVs, or claim a live bank connection unless a verified integration is enabled.
                      </div>

                      <div className="flex items-start justify-between gap-3 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5">
                        <div>
                          <p className="text-xs font-semibold">Add a starter ledger account (optional)</p>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                            {accounts.length > 0
                              ? `You already have ${accounts.length} account(s). Toggle on to create another, or continue without adding one.`
                              : 'Create your first account now, or skip and add accounts later.'}
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          aria-label="Add a starter ledger account"
                          checked={addAccount}
                          onChange={(e) => setAddAccount(e.target.checked)}
                          className="mt-1 h-4 w-4 accent-[#8E744B]"
                        />
                      </div>

                      {addAccount && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="sm:col-span-2">
                            <label htmlFor="onb-acct-name" className="block text-xs font-medium mb-1">
                              Account Name
                            </label>
                            <input
                              id="onb-acct-name"
                              type="text"
                              value={accountName}
                              onChange={(e) => setAccountName(e.target.value)}
                              placeholder="e.g., Operating Treasury"
                              className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                            />
                          </div>
                          <div>
                            <label htmlFor="onb-acct-type" className="block text-xs font-medium mb-1">
                              Account Type
                            </label>
                            <AppSelect
                              id="onb-acct-type"
                              value={accountType}
                              onChange={(e) => setAccountType(e.target.value as typeof accountType)}
                              className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                            >
                              <option value="current">Current / Checking</option>
                              <option value="savings">Savings / Reserve</option>
                              <option value="investment">Investment</option>
                              <option value="fixed_deposit">Fixed Deposit</option>
                              <option value="credit">Credit Line</option>
                            </AppSelect>
                          </div>
                          <div>
                            <label htmlFor="onb-acct-balance" className="block text-xs font-medium mb-1">
                              Opening Balance ({currency})
                            </label>
                            <input
                              id="onb-acct-balance"
                              type="number"
                              min="0"
                              step="0.01"
                              value={openingBalance}
                              onChange={(e) => setOpeningBalance(e.target.value)}
                              className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm font-mono-num"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label htmlFor="onb-acct-inst" className="block text-xs font-medium mb-1">
                              Institution Label
                            </label>
                            <input
                              id="onb-acct-inst"
                              type="text"
                              value={institution}
                              onChange={(e) => setInstitution(e.target.value)}
                              className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {step === 5 && (
                    <div className="space-y-4 text-center py-2">
                      <div className="w-12 h-12 rounded-xl bg-[#8E744B]/15 dark:bg-[#B69B70]/20 text-[#8E744B] dark:text-[#B69B70] flex items-center justify-center mx-auto">
                        <Check className="w-6 h-6" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-xl font-semibold">Your AUVRENTA workspace is ready.</h3>
                        <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                          You can adjust any of these settings or reopen guidance using the &ldquo;?&rdquo; button anytime.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left text-xs max-w-lg mx-auto">
                        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 space-y-1">
                          <p className="font-semibold text-[#8E744B] dark:text-[#B69B70]">Workspace</p>
                          <p className="text-[#171717] dark:text-[#F5F5F5]">
                            {workspaceName.trim() || 'Main Workspace'} ({workspaceType})
                          </p>
                          <p className="text-[#636363] dark:text-[#A3A3A3]">
                            {currency} · {timezone}
                          </p>
                        </div>
                        <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 space-y-1">
                          <p className="font-semibold text-[#8E744B] dark:text-[#B69B70]">Preferences</p>
                          <p className="text-[#171717] dark:text-[#F5F5F5] capitalize">
                            Theme: {themePref} · Range: {defaultPeriod}
                          </p>
                          <p className="text-[#636363] dark:text-[#A3A3A3]">
                            {completedSummary?.createdAccountName
                              ? `Added: ${completedSummary.createdAccountName}`
                              : 'No new account added now'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#B83232]/30 dark:border-[#F07878]/30 bg-[#B83232]/10 dark:bg-[#F07878]/10 px-3.5 py-2.5 text-xs text-[#B83232] dark:text-[#F07878]"
                >
                  {errorMsg}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {step > 1 && step < 5 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.max(1, s - 1))}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>
                ) : step === 1 ? (
                  <button
                    type="button"
                    onClick={() => void handleSkip()}
                    className="rounded-xl px-3 py-2 text-xs text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                  >
                    Skip for now
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      closeWizard();
                      startTour(0);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    <Compass className="w-3.5 h-3.5 text-[#8E744B] dark:text-[#B69B70]" />
                    <span>Take Quick Tour</span>
                  </button>
                )}
              </div>

              {step < 4 && (
                <button
                  type="button"
                  data-testid="onboarding-next-btn"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2 text-xs font-semibold hover:opacity-90"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {step === 4 && (
                <button
                  type="button"
                  data-testid="onboarding-finish-btn"
                  disabled={saving}
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#8E744B] text-white dark:bg-[#B69B70] dark:text-[#101010] px-5 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : addAccount ? 'Save & Finish' : 'Skip & Finish'}</span>
                </button>
              )}

              {step === 5 && (
                <button
                  type="button"
                  data-testid="onboarding-enter-workspace-btn"
                  onClick={closeWizard}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#B69B70] dark:text-[#101010] px-5 py-2 text-xs font-semibold hover:opacity-90"
                >
                  <span>Enter My Workspace</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
