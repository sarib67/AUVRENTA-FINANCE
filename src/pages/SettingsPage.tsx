import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  User as UserIcon,
  Building2,
  Palette,
  Bell,
  Shield,
  SlidersHorizontal,
  Users,
  Database,
  Info,
  Download,
  RotateCcw,
  Check,
  AlertTriangle,
  KeyRound,
  LogOut,
  ArrowRight,
  Monitor,
  Smartphone,
  ChevronDown,
  Lock,
  Mail,
  MessageSquare,
  Moon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiClient, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { AuvrentaSymbol, Logo } from '../components/Logo';
import { SettingsSkeleton } from '../components/Skeletons';
import {
  OPEN_ONBOARDING_EVENT,
  OPEN_WELCOME_EVENT,
  START_TOUR_EVENT,
} from '../context/OnboardingContext';
import { PageHeader } from '../components/DesignPrimitives';
import {
  LiveDownloadButton,
  SplitConfirmButton,
} from '../components/OpticalGlass';
import {
  AURELIS_EASE,
  CrossfadeBlurIcon,
  MaskReveal,
  MotionCard,
  MotionCollapse,
  MotionSection,
  PulseConfirm,
} from '../components/MotionPrimitives';
import { FieldError, FieldLabel, DisabledHint } from '../components/FormPrimitives';
import { StickyActionBar } from '../components/StickyActionBar';
import { AddressAutocomplete } from '../components/AddressAutocomplete';
import { useSessionState } from '../hooks/usePreservedListState';
import { openCookiePreferences } from '../components/CookieConsentBanner';
import { DatabaseBackupsPanel, ErrorTrackingPanel } from '../components/SystemHealthPanels';
import { EmailDeliveryPanel } from '../components/EmailDeliveryPanel';
import { formatCentsExact, formatIndianCurrency, formatPhoneChunked } from '../utils/finance';
import { getPasswordStrength, validateEmailInput, validatePhoneInput } from '../utils/validation';
import { getPrivacyPreferences, savePrivacyPreferences } from '../utils/analytics';
import {
  getCurrencySymbol,
  NOTIFICATION_ALERT_TYPES,
  NOTIFICATION_CHANNEL_OPTIONS,
  parseRichNotificationPrefs,
  type NotificationAlertKey,
  type NotificationChannel,
  type RichNotificationPrefs,
} from '../utils/notificationPrefs';
import type {
  AuthSessionRecord,
  PrivacyStateResponse,
  SecurityEventRecord,
  ThemeMode,
  TrustedDeviceRecord,
  User,
} from '../types';
import { AppSelect } from '../components/AppSelect';

type SectionId =
  | 'Personal Profile'
  | 'Company Profile'
  | 'Appearance'
  | 'Notifications'
  | 'Security'
  | 'Email Delivery'
  | 'Preferences'
  | 'Team Management'
  | 'Data Management'
  | 'About Auvrenta';

const SECTIONS: Array<{ id: SectionId; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'Personal Profile', icon: UserIcon },
  { id: 'Company Profile', icon: Building2 },
  { id: 'Appearance', icon: Palette },
  { id: 'Notifications', icon: Bell },
  { id: 'Security', icon: Shield },
  { id: 'Email Delivery', icon: Mail },
  { id: 'Preferences', icon: SlidersHorizontal },
  { id: 'Team Management', icon: Users },
  { id: 'Data Management', icon: Database },
  { id: 'About Auvrenta', icon: Info },
];

const parseNotifPrefs = parseRichNotificationPrefs;

export function SettingsPage() {
  const { user, workspaces, workspace, switchWorkspace, updateUserLocal, refreshUser, logout } = useAuth();
  const { mode, setMode } = useTheme();
  const { pushToast } = useToast();
  const [searchParams] = useSearchParams();

  const [activeSection, setActiveSection] = useSessionState<SectionId>('settings.section', 'Personal Profile');
  useEffect(() => {
    const requested = searchParams.get('section') as SectionId | null;
    if (requested && SECTIONS.some((s) => s.id === requested)) {
      setActiveSection(requested);
    }
  }, [searchParams, setActiveSection]);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  // Personal Profile
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [role, setRole] = useState(user?.role || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [phoneError, setPhoneError] = useState('');

  // Company Profile
  const [companyName, setCompanyName] = useState(user?.company_name || '');
  const [companyEmail, setCompanyEmail] = useState(user?.company_email || '');
  const [companyEmailError, setCompanyEmailError] = useState('');
  const [companyPhone, setCompanyPhone] = useState(user?.company_phone || '');
  const [companyPhoneError, setCompanyPhoneError] = useState('');
  const [companyAddress, setCompanyAddress] = useState(user?.company_address || '');

  // Preferences & Appearance
  const [currency, setCurrency] = useState(user?.currency_preference || 'USD');
  const [timezone, setTimezone] = useState(user?.timezone || 'America/New_York');
  const [dateFormat, setDateFormat] = useState(user?.date_format || 'YYYY-MM-DD');
  const [numberFormat, setNumberFormat] = useState(user?.number_format || '1,234.56');
  const [defaultPeriod, setDefaultPeriod] = useState(user?.default_period || '30d');
  const [language, setLanguage] = useState(user?.language || 'en-US');
  const [animationEnabled, setAnimationEnabled] = useState((user?.animation_enabled ?? 1) === 1);

  // Notifications
  const [notifEnabled, setNotifEnabled] = useState(Boolean(user?.notifications_enabled ?? 1));
  const [notifPrefs, setNotifPrefs] = useState<RichNotificationPrefs>(() =>
    parseNotifPrefs(user?.notification_prefs_json)
  );

  // Security (Change Password, Sessions, Trusted Devices, Events)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<AuthSessionRecord[]>([]);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceRecord[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRecord[]>([]);
  const [loadingSecurity, setLoadingSecurity] = useState(false);
  const [showEvents, setShowEvents] = useState(false);

  // Privacy, Consent, Retention & Account Closure
  const [privacyState, setPrivacyState] = useState<PrivacyStateResponse | null>(null);
  const [loadingPrivacy, setLoadingPrivacy] = useState(false);
  const [privacyAnalytics, setPrivacyAnalytics] = useState<boolean>(() => getPrivacyPreferences().analytics);
  const [privacyPersonalization, setPrivacyPersonalization] = useState<boolean>(
    () => getPrivacyPreferences().personalization
  );
  const [privacyAiOptIn, setPrivacyAiOptIn] = useState<boolean>((user?.ai_consent_enabled ?? 0) === 1);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [showConsentHistory, setShowConsentHistory] = useState(false);
  const [purgingPrivacy, setPurgingPrivacy] = useState(false);

  const [deactivatePassword, setDeactivatePassword] = useState('');
  const [deactivating, setDeactivating] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [closureError, setClosureError] = useState('');

  useEffect(() => {
    if (!user) return;
    setFullName(user.full_name || '');
    setRole(user.role || '');
    setPhone(user.phone || '');
    setCompanyName(user.company_name || '');
    setCompanyEmail(user.company_email || '');
    setCompanyPhone(user.company_phone || '');
    setCompanyAddress(user.company_address || '');
    setCurrency(user.currency_preference || 'USD');
    setTimezone(user.timezone || 'America/New_York');
    setDateFormat(user.date_format || 'YYYY-MM-DD');
    setNumberFormat(user.number_format || '1,234.56');
    setDefaultPeriod(user.default_period || '30d');
    setLanguage(user.language || 'en-US');
    setAnimationEnabled((user.animation_enabled ?? 1) === 1);
    setNotifEnabled(Boolean(user.notifications_enabled ?? 1));
    setNotifPrefs(parseNotifPrefs(user.notification_prefs_json));
    setPrivacyAiOptIn((user.ai_consent_enabled ?? 0) === 1);
  }, [user]);

  const loadSecurityData = async () => {
    setLoadingSecurity(true);
    try {
      const [sRes, dRes, eRes] = await Promise.all([
        apiClient.get<{ sessions: AuthSessionRecord[] }>('/security/sessions'),
        apiClient.get<{ devices: TrustedDeviceRecord[] }>('/security/trusted-devices'),
        apiClient.get<{ events: SecurityEventRecord[] }>('/security/events'),
      ]);
      setSessions(sRes.sessions);
      setTrustedDevices(dRes.devices);
      setSecurityEvents(eRes.events);
    } catch {
      // Keep non-blocking
    } finally {
      setLoadingSecurity(false);
    }
  };

  const loadPrivacyState = async () => {
    setLoadingPrivacy(true);
    try {
      const res = await apiClient.get<PrivacyStateResponse>('/privacy/state');
      setPrivacyState(res);
      setPrivacyAiOptIn(Boolean(res.ai_consent_enabled));
    } catch {
      // Non-blocking
    } finally {
      setLoadingPrivacy(false);
    }
  };

  useEffect(() => {
    if (activeSection === 'Security') {
      void loadSecurityData();
    } else if (activeSection === 'Data Management') {
      void loadPrivacyState();
    }
  }, [activeSection]);

  const applyAnimationClass = (enabled: boolean) => {
    if (enabled) {
      document.documentElement.classList.remove('reduce-motion');
    } else {
      document.documentElement.classList.add('reduce-motion');
    }
  };

  const fullNameError = fullName.trim().length > 0 && fullName.trim().length < 2 ? 'Full name must be at least 2 characters.' : '';
  const companyNameError =
    companyName.trim().length > 0 && companyName.trim().length < 2
      ? 'Organization name must be at least 2 characters.'
      : '';

  const saveProfile = async (overrides?: {
    theme?: ThemeMode;
    animation_enabled?: boolean;
    notifEnabled?: boolean;
    notifPrefs?: RichNotificationPrefs;
  }) => {
    if (fullName.trim().length < 2) {
      pushToast({ title: 'Validation error', description: 'Full name must be at least 2 characters.', variant: 'error' });
      return;
    }
    if (companyName.trim().length < 2) {
      pushToast({ title: 'Validation error', description: 'Organization name must be at least 2 characters.', variant: 'error' });
      return;
    }
    const pErr = validatePhoneInput(phone);
    if (pErr) {
      setPhoneError(pErr);
      pushToast({ title: 'Check phone number', description: pErr, variant: 'error' });
      return;
    }
    if (companyEmail.trim()) {
      const ceErr = validateEmailInput(companyEmail);
      if (ceErr) {
        setCompanyEmailError(ceErr);
        pushToast({ title: 'Check business email', description: ceErr, variant: 'error' });
        return;
      }
    }

    setSaving(true);
    const nextAnimation = overrides?.animation_enabled ?? animationEnabled;
    const nextNotifEnabled = overrides?.notifEnabled ?? notifEnabled;
    const nextNotifPrefs = overrides?.notifPrefs ?? notifPrefs;

    try {
      const res = await apiClient.put<{ user: User }>('/users/profile', {
        full_name: fullName.trim(),
        role: role.trim() || 'Managing Director',
        phone: phone.trim(),
        company_name: companyName.trim(),
        company_email: companyEmail.trim(),
        company_phone: companyPhone.trim(),
        company_address: companyAddress.trim(),
        currency_preference: currency,
        timezone,
        date_format: dateFormat,
        number_format: numberFormat,
        default_period: defaultPeriod,
        language,
        theme_preference: overrides?.theme ?? mode,
        animation_enabled: nextAnimation,
        notifications_enabled: nextNotifEnabled,
        notification_prefs_json: JSON.stringify(nextNotifPrefs),
      });
      updateUserLocal(res.user);
      applyAnimationClass(nextAnimation);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 2000);
      pushToast({ title: 'Settings saved', description: 'Your preferences have been updated.' });
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.detail : 'Could not update profile.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleThemeSelect = (next: ThemeMode) => {
    setMode(next);
    saveProfile({ theme: next });
  };

  const handleAnimationToggle = () => {
    const next = !animationEnabled;
    setAnimationEnabled(next);
    applyAnimationClass(next);
    saveProfile({ animation_enabled: next });
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setChangingPassword(true);
    try {
      await apiClient.post('/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast({ title: 'Password updated', description: 'Your credentials were updated securely.' });
    } catch (err) {
      const msg = err instanceof ApiError ? err.detail : 'Could not change password.';
      setPasswordError(msg);
      pushToast({ title: 'Password update failed', description: msg, variant: 'error' });
    } finally {
      setChangingPassword(false);
    }
  };

  const handleResetDemo = async () => {
    try {
      await apiClient.post('/users/reset-demo');
      await refreshUser();
      pushToast({
        title: 'Demo workspace restored',
        description: 'Accounts, transactions, investments, budgets and tasks reset to baseline.',
      });
    } catch (err) {
      pushToast({
        title: 'Reset failed',
        description: err instanceof ApiError ? err.detail : 'Could not reset demo data.',
        variant: 'error',
      });
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    await apiClient.delete(`/security/sessions/${encodeURIComponent(sessionId)}`);
    await loadSecurityData();
    pushToast({
      title: sessionId === 'others' ? 'Other sessions signed out' : 'Session revoked',
      description: 'Server refresh session invalidated.',
    });
  };

  const handleRevokeTrustedDevice = async (deviceId: string) => {
    await apiClient.delete(`/security/trusted-devices/${encodeURIComponent(deviceId)}`);
    await loadSecurityData();
    pushToast({
      title: 'Trusted device removed',
      description: 'OTP verification will be required next time this device signs in.',
    });
  };

  const handleSavePrivacyPrefs = async (next: {
    analytics: boolean;
    personalization: boolean;
    ai_assistant: boolean;
  }) => {
    setSavingPrivacy(true);
    try {
      await apiClient.post('/privacy/consent', {
        method: 'settings',
        categories: next,
      });
      savePrivacyPreferences(next, 'settings', false);
      setPrivacyAnalytics(next.analytics);
      setPrivacyPersonalization(next.personalization);
      setPrivacyAiOptIn(next.ai_assistant);
      await refreshUser();
      await loadPrivacyState();
      pushToast({ title: 'Privacy preferences updated' });
    } catch (err) {
      pushToast({
        title: 'Could not update consent settings',
        description: err instanceof ApiError ? err.detail : 'Request failed.',
        variant: 'error',
      });
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handlePurgeStaleRecords = async () => {
    setPurgingPrivacy(true);
    try {
      const res = await apiClient.post<{
        purged: { expiredSessions: number; staleAnalytics: number; expiredDevices: number };
      }>('/privacy/purge-stale');
      pushToast({
        title: 'Retention cleanup completed',
        description: `Cleared ${res.purged.expiredSessions} sessions, ${res.purged.staleAnalytics} telemetry rows, ${res.purged.expiredDevices} device tokens.`,
      });
    } catch (err) {
      pushToast({
        title: 'Purge failed',
        description: err instanceof ApiError ? err.detail : 'Could not run retention cleanup.',
        variant: 'error',
      });
    } finally {
      setPurgingPrivacy(false);
    }
  };

  const handleDeactivateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setClosureError('');
    if (!deactivatePassword) {
      setClosureError('Enter your current password to deactivate your account.');
      return;
    }
    setDeactivating(true);
    try {
      await apiClient.post('/privacy/account/deactivate', {
        current_password: deactivatePassword,
      });
      pushToast({
        title: 'Account deactivated',
        description: 'All active sessions revoked. You can reactivate later on Sign In.',
      });
      await logout();
    } catch (err) {
      setClosureError(err instanceof ApiError ? err.detail : 'Could not deactivate account.');
    } finally {
      setDeactivating(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setClosureError('');
    if (!deletePassword) {
      setClosureError('Enter your current password to confirm permanent account deletion.');
      return;
    }
    if (deleteConfirmText.trim() !== 'DELETE') {
      setClosureError('Type DELETE in all caps to authorize permanent account deletion.');
      return;
    }
    setDeletingAccount(true);
    try {
      await apiClient.post('/privacy/account/delete', {
        current_password: deletePassword,
        confirmation: 'DELETE',
      });
      pushToast({
        title: 'Account permanently deleted',
        description: 'Primary records erased. Rolling infrastructure backups expire on schedule.',
      });
      await logout();
    } catch (err) {
      setClosureError(err instanceof ApiError ? err.detail : 'Could not permanently delete account.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const saveButtonVisible =
    activeSection === 'Personal Profile' ||
    activeSection === 'Company Profile' ||
    activeSection === 'Preferences' ||
    activeSection === 'Notifications';

  useEffect(() => {
    if (!saveButtonVisible) return;
    const onSaveKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!saving) void saveProfile();
      }
    };
    window.addEventListener('keydown', onSaveKey);
    return () => window.removeEventListener('keydown', onSaveKey);
  });

  if (!user) {
    return <SettingsSkeleton />;
  }

  const companyInitials = (companyName || 'AF')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const pwStrength = getPasswordStrength(newPassword);

  const baselineNotifPrefs = JSON.stringify(parseNotifPrefs(user.notification_prefs_json));
  const isDirty =
    fullName !== (user.full_name || '') ||
    role !== (user.role || '') ||
    phone !== (user.phone || '') ||
    companyName !== (user.company_name || '') ||
    companyEmail !== (user.company_email || '') ||
    companyPhone !== (user.company_phone || '') ||
    companyAddress !== (user.company_address || '') ||
    currency !== (user.currency_preference || 'USD') ||
    timezone !== (user.timezone || 'America/New_York') ||
    dateFormat !== (user.date_format || 'YYYY-MM-DD') ||
    numberFormat !== (user.number_format || '1,234.56') ||
    defaultPeriod !== (user.default_period || '30d') ||
    language !== (user.language || 'en-US') ||
    notifEnabled !== Boolean(user.notifications_enabled ?? 1) ||
    JSON.stringify(notifPrefs) !== baselineNotifPrefs;

  const resetUnsavedChanges = () => {
    setFullName(user.full_name || '');
    setRole(user.role || '');
    setPhone(user.phone || '');
    setPhoneError('');
    setCompanyName(user.company_name || '');
    setCompanyEmail(user.company_email || '');
    setCompanyEmailError('');
    setCompanyPhone(user.company_phone || '');
    setCompanyPhoneError('');
    setCompanyAddress(user.company_address || '');
    setCurrency(user.currency_preference || 'USD');
    setTimezone(user.timezone || 'America/New_York');
    setDateFormat(user.date_format || 'YYYY-MM-DD');
    setNumberFormat(user.number_format || '1,234.56');
    setDefaultPeriod(user.default_period || '30d');
    setLanguage(user.language || 'en-US');
    setNotifEnabled(Boolean(user.notifications_enabled ?? 1));
    setNotifPrefs(parseNotifPrefs(user.notification_prefs_json));
  };

  const formValidationReason =
    fullName.trim().length < 2
      ? 'Full name must contain at least 2 characters.'
      : companyName.trim().length < 2
        ? 'Organization name must contain at least 2 characters.'
        : phoneError || companyEmailError || companyPhoneError || null;

  const passwordDisabledReason = !currentPassword
    ? 'Enter your current password to verify changes.'
    : newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)
      ? 'New password must be at least 8 characters with letters and numbers.'
      : newPassword !== confirmPassword
        ? 'Confirm password must match the new password.'
        : null;

  const liveFormattedDate =
    dateFormat === 'MM/DD/YYYY' ? '10/18/2026' : dateFormat === 'DD/MM/YYYY' ? '18/10/2026' : '2026-10-18';
  const liveSampleCurrency =
    currency === 'INR' ? formatIndianCurrency(124567890) : formatCentsExact(124567890, currency);

  return (
    <div className="space-y-6 pb-24 md:pb-4">
      <PageHeader
        kicker="Workspace Governance"
        title="Settings"
        subtitle="Configure personal identity, organization details, visual appearance, notifications, security and data exports."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Navigation Sidebar (9 sections) */}
        <MotionCard index={0} className="lg:col-span-3 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-2">
          <nav aria-label="Settings sections" className="space-y-1">
            {SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveSection(sec.id)}
                  className={`w-full flex items-center justify-between gap-2 text-left px-3.5 py-2.5 min-h-[42px] rounded-xl text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] ring-1 ring-[#171717]/20 dark:ring-white/30'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{sec.id}</span>
                  </span>
                  {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </nav>
        </MotionCard>

        {/* Section Content */}
        <MotionCard index={1} className="lg:col-span-9 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E6E3] dark:border-[#303030] pb-4">
            <h2 className="text-base font-semibold tracking-[-0.015em]">{activeSection}</h2>
            <div className="flex items-center gap-2.5">
              {justSaved && (
                <PulseConfirm triggerKey={justSaved}>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-[#186F50]/12 dark:bg-[#54C99A]/15 px-2.5 py-1 text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]">
                    <Check className="w-3 h-3" /> Changes Saved
                  </span>
                </PulseConfirm>
              )}
              <span className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                Account ID #{user?.id ?? '—'}
              </span>
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: AURELIS_EASE }}
            >
              {activeSection === 'Personal Profile' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <div className="xl:col-span-7 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FieldLabel htmlFor="set-name" required>
                      Full Name
                    </FieldLabel>
                    <input
                      id="set-name"
                      aria-invalid={Boolean(fullNameError)}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                    />
                    <FieldError message={fullNameError} />
                  </div>
                  <div>
                    <FieldLabel htmlFor="set-role" optional>
                      Title / Role
                    </FieldLabel>
                    <input
                      id="set-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="set-phone" optional>
                      Phone Number
                    </FieldLabel>
                    <input
                      id="set-phone"
                      aria-invalid={Boolean(phoneError)}
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        if (phoneError) setPhoneError(validatePhoneInput(e.target.value) || '');
                      }}
                      onBlur={(e) => setPhoneError(validatePhoneInput(e.target.value) || '')}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm font-mono-num"
                    />
                    {phoneError ? (
                      <FieldError message={phoneError} />
                    ) : phone ? (
                      <p className="mt-1 text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                        Formatted: {formatPhoneChunked(phone)}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <FieldLabel htmlFor="set-email">Verified Email</FieldLabel>
                    <input
                      id="set-email"
                      disabled
                      value={user?.email || ''}
                      className="w-full rounded-xl bg-[#E9E9E5] dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm opacity-75"
                    />
                    <p className="mt-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      Primary login address is verified and locked for audit integrity.
                    </p>
                  </div>
                </div>
              </div>

              <div className="xl:col-span-5" data-testid="settings-live-preview">
                <MaskReveal revealKey="personal-preview">
                  <div className="rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3">
                    <div className="flex items-center justify-between text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      <span className="font-semibold">Live Profile Card Preview</span>
                      <span>{isDirty ? 'Unsaved draft' : 'Synced'}</span>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-4 flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] flex items-center justify-center text-sm font-semibold shrink-0">
                        {(fullName || user?.avatar_initials || 'AF')
                          .split(/\s+/)
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((p) => p[0].toUpperCase())
                          .join('')}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{fullName || user?.full_name}</p>
                        <p className="text-xs text-[#636363] dark:text-[#A3A3A3] truncate">
                          {role || 'Managing Director'}
                        </p>
                        <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3] truncate mt-0.5">
                          {phone ? formatPhoneChunked(phone) : user?.email}
                        </p>
                      </div>
                    </div>
                  </div>
                </MaskReveal>
              </div>
            </div>
          )}

          {activeSection === 'Company Profile' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <div className="xl:col-span-7 space-y-5">
                {workspaces.length > 0 && (
                  <div className="max-w-xs">
                    <FieldLabel htmlFor="ws-switch">Active Workspace</FieldLabel>
                    <AppSelect
                      id="ws-switch"
                      value={workspace?.id ?? workspaces[0]?.id}
                      onChange={(e) => {
                        void switchWorkspace(Number(e.target.value));
                        pushToast({ title: 'Active workspace updated' });
                      }}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                    >
                      {workspaces.map((ws) => (
                        <option key={ws.id} value={ws.id}>
                          {ws.name}
                        </option>
                      ))}
                    </AppSelect>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <FieldLabel htmlFor="set-company" required>
                      Organization Name
                    </FieldLabel>
                    <input
                      id="set-company"
                      aria-invalid={Boolean(companyNameError)}
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                    />
                    <FieldError message={companyNameError} />
                  </div>
                  <div>
                    <FieldLabel htmlFor="set-company-email" optional>
                      Business Email
                    </FieldLabel>
                    <input
                      id="set-company-email"
                      type="email"
                      aria-invalid={Boolean(companyEmailError)}
                      value={companyEmail}
                      onChange={(e) => {
                        setCompanyEmail(e.target.value);
                        if (companyEmailError) {
                          setCompanyEmailError(e.target.value.trim() ? validateEmailInput(e.target.value) || '' : '');
                        }
                      }}
                      onBlur={(e) => {
                        setCompanyEmailError(e.target.value.trim() ? validateEmailInput(e.target.value) || '' : '');
                      }}
                      placeholder="treasury@company.com"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                    />
                    <FieldError message={companyEmailError} />
                  </div>
                  <div>
                    <FieldLabel htmlFor="set-company-phone" optional>
                      Corporate Phone
                    </FieldLabel>
                    <input
                      id="set-company-phone"
                      aria-invalid={Boolean(companyPhoneError)}
                      value={companyPhone}
                      onChange={(e) => {
                        setCompanyPhone(e.target.value);
                        if (companyPhoneError) {
                          setCompanyPhoneError(e.target.value.trim() ? validatePhoneInput(e.target.value) || '' : '');
                        }
                      }}
                      onBlur={(e) => {
                        setCompanyPhoneError(e.target.value.trim() ? validatePhoneInput(e.target.value) || '' : '');
                      }}
                      placeholder="+1 (212) 555-0190"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                    />
                    <FieldError message={companyPhoneError} />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabel htmlFor="set-company-address" optional>
                      Registered Office Address
                    </FieldLabel>
                    <AddressAutocomplete
                      id="set-company-address"
                      value={companyAddress}
                      onChange={setCompanyAddress}
                      placeholder="55 Water Street, Suite 3800, New York, NY 10041"
                    />
                  </div>
                </div>
              </div>

              <div className="xl:col-span-5" data-testid="settings-live-preview">
                <MaskReveal revealKey="company-preview">
                  <div className="rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3">
                    <div className="flex items-center justify-between text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      <span className="font-semibold">Statement Letterhead Preview</span>
                      <span>{isDirty ? 'Live Draft' : 'Saved'}</span>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-2.5 text-xs">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] flex items-center justify-center text-xs font-semibold shrink-0">
                          {companyInitials}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-sm truncate">{companyName || 'Auvrenta'}</p>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                            {workspace?.name || 'Corporate Treasury'}
                          </p>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-[#E6E6E3] dark:border-[#303030] space-y-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        <p className="truncate">{companyAddress || 'No registered office address specified'}</p>
                        <p className="font-mono-num truncate">
                          {[companyEmail, companyPhone].filter(Boolean).join(' · ') || 'No treasury contact set'}
                        </p>
                      </div>
                    </div>
                  </div>
                </MaskReveal>
              </div>
            </div>
          )}

          {activeSection === 'Appearance' && (
            <div className="space-y-6 max-w-xl">
              <div>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mb-3 max-w-prose leading-relaxed">
                  Choose the active color theme across dashboards, analytics charts and the network map.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(['light', 'dark', 'system'] as ThemeMode[]).map((t) => {
                    const selected = mode === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleThemeSelect(t)}
                        className={`rounded-[18px] border p-4 text-left capitalize transition-all ${
                          selected
                            ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5] ring-2 ring-[#171717]/20 dark:ring-white/30'
                            : 'bg-[#F5F5F3] dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030] hover:border-[#171717]/30 dark:hover:border-[#505050]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <span
                            className={`w-8 h-5 rounded-md border ${
                              t === 'light'
                                ? 'bg-[#F5F5F3] border-[#E6E6E3]'
                                : t === 'dark'
                                  ? 'bg-[#101010] border-[#303030]'
                                  : 'bg-gradient-to-r from-[#F5F5F3] via-[#636363] to-[#101010] border-[#303030]'
                            }`}
                          />
                          {selected && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold">
                              <Check className="w-3.5 h-3.5" />
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold">{t}</p>
                        <p className="text-[11px] opacity-70 mt-0.5">
                          {t === 'light' ? 'Warm Cream #F5F5F3' : t === 'dark' ? 'Obsidian #101010' : 'Match OS setting'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <div>
                  <p className="text-sm font-medium">Interface Animations &amp; Transitions</p>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                    Disable for minimal motion transitions across page switches and cards.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Interface animations"
                  aria-checked={animationEnabled}
                  onClick={handleAnimationToggle}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                    animationEnabled ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end' : 'bg-[#E6E6E3] dark:bg-[#303030] justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                </button>
              </div>
            </div>
          )}

          {activeSection === 'Notifications' && (() => {
            const currencySymbol = getCurrencySymbol(currency);
            const setChannel = (key: NotificationAlertKey, channel: NotificationChannel) => {
              setNotifPrefs((prev) => ({
                ...prev,
                channels: { ...prev.channels, [key]: channel },
              }));
            };
            const setInstantCadence = (key: NotificationAlertKey) => {
              setNotifPrefs((prev) => ({
                ...prev,
                cadence: { ...prev.cadence, [key]: 'instant' },
              }));
            };
            const groups: Array<{ id: 'critical' | 'activity' | 'digests'; title: string; subtitle: string }> = [
              {
                id: 'critical',
                title: 'Critical Alerts',
                subtitle: 'Always delivered immediately — bypasses quiet hours.',
              },
              {
                id: 'activity',
                title: 'Live Treasury Activity',
                subtitle: 'Pick one delivery channel per alert type.',
              },
              {
                id: 'digests',
                title: 'Digests & Close Reports',
                subtitle: 'Held overnight during quiet hours and delivered in the morning.',
              },
            ];

            return (
              <div data-testid="notification-settings-panel" className="space-y-5 max-w-3xl">
                {/* Master Toggle */}
                <div className="flex items-center justify-between gap-4 rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] p-4">
                  <div>
                    <p className="text-sm font-semibold">Real-Time Alerts (Master Switch)</p>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                      Each alert below gets its own switch and single channel (Push, SMS, or Email).
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Master notifications toggle"
                    aria-checked={notifEnabled}
                    onClick={() => setNotifEnabled((v) => !v)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                      notifEnabled ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end' : 'bg-[#E6E6E3] dark:bg-[#303030] justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                  </button>
                </div>

                {/* Rule 04: Quiet Hours */}
                <div
                  data-testid="quiet-hours-card"
                  className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <span className="w-8 h-8 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] flex items-center justify-center shrink-0 mt-0.5">
                        <Moon className="w-4 h-4 text-[#171717] dark:text-[#F5F5F5]" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold">Quiet Hours</p>
                        <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                          Hold non-critical alerts &amp; digests until morning. Security &amp; Payment updates always come through.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-testid="quiet-hours-toggle"
                      aria-label="Quiet hours toggle"
                      aria-checked={notifPrefs.quiet_hours.enabled}
                      onClick={() =>
                        setNotifPrefs((prev) => ({
                          ...prev,
                          quiet_hours: { ...prev.quiet_hours, enabled: !prev.quiet_hours.enabled },
                        }))
                      }
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        notifPrefs.quiet_hours.enabled
                          ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end'
                          : 'bg-[#E6E6E3] dark:bg-[#303030] justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1 pl-0 sm:pl-10 text-xs">
                    <label className="inline-flex items-center gap-2">
                      <span className="text-[#636363] dark:text-[#A3A3A3]">From</span>
                      <input
                        type="time"
                        data-testid="quiet-hours-start"
                        value={notifPrefs.quiet_hours.start}
                        disabled={!notifPrefs.quiet_hours.enabled}
                        onChange={(e) =>
                          setNotifPrefs((prev) => ({
                            ...prev,
                            quiet_hours: { ...prev.quiet_hours, start: e.target.value || '22:00' },
                          }))
                        }
                        className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 font-mono-num disabled:opacity-50"
                      />
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <span className="text-[#636363] dark:text-[#A3A3A3]">Until</span>
                      <input
                        type="time"
                        data-testid="quiet-hours-end"
                        value={notifPrefs.quiet_hours.end}
                        disabled={!notifPrefs.quiet_hours.enabled}
                        onChange={(e) =>
                          setNotifPrefs((prev) => ({
                            ...prev,
                            quiet_hours: { ...prev.quiet_hours, end: e.target.value || '07:00' },
                          }))
                        }
                        className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1.5 font-mono-num disabled:opacity-50"
                      />
                    </label>
                    {notifPrefs.quiet_hours.enabled && (
                      <span className="rounded-lg bg-[#186F50]/12 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A] px-2.5 py-0.5 text-[11px] font-medium">
                        Holding non-critical {notifPrefs.quiet_hours.start}–{notifPrefs.quiet_hours.end}
                      </span>
                    )}
                  </div>
                </div>

                {/* Rules 01, 02, 03: Grouped Per-Type Switch + Single Channel Picker + Sample Alert */}
                {groups.map((grp) => {
                  const groupItems = NOTIFICATION_ALERT_TYPES.filter((item) => item.group === grp.id);
                  return (
                    <div key={grp.id} className="space-y-2.5">
                      <div className="px-1">
                        <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                          {grp.title}
                        </h3>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">{grp.subtitle}</p>
                      </div>

                      <div className="grid grid-cols-1 gap-3">
                        {groupItems.map((item) => {
                          const enabled = notifPrefs[item.key];
                          const channel = notifPrefs.channels[item.key];
                          const isFewer = notifPrefs.cadence[item.key] === 'fewer';
                          const sampleText = item.buildSampleBody(currencySymbol);

                          return (
                            <div
                              key={item.key}
                              data-testid={`notif-type-card-${item.key}`}
                              className={`rounded-[18px] border p-4 space-y-3 transition-opacity ${
                                enabled
                                  ? 'border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919]'
                                  : 'border-[#E6E6E3]/80 dark:border-[#303030]/70 bg-[#F5F5F3]/50 dark:bg-[#222222]/50 opacity-75'
                              }`}
                            >
                              {/* Row 1: Type Switch + Badges + Channel Picker */}
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <button
                                    type="button"
                                    role="switch"
                                    data-testid={`notif-switch-${item.key}`}
                                    aria-label={item.label}
                                    aria-checked={enabled}
                                    onClick={() =>
                                      setNotifPrefs((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                                    }
                                    className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                                      enabled
                                        ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end'
                                        : 'bg-[#E6E6E3] dark:bg-[#303030] justify-start'
                                    }`}
                                  >
                                    <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                                  </button>
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    <p className="text-sm font-semibold">{item.label}</p>
                                    {item.bypassQuietHours && (
                                      <span className="rounded-lg bg-[#171717]/[0.06] dark:bg-white/10 px-2 py-0.5 text-[10px] font-medium text-[#171717] dark:text-[#F5F5F5]">
                                        Bypasses quiet hours
                                      </span>
                                    )}
                                    {isFewer && (
                                      <button
                                        type="button"
                                        onClick={() => setInstantCadence(item.key)}
                                        title="Click to switch back to instant alerts"
                                        className="rounded-lg bg-[#8F610C]/12 dark:bg-[#E6BD72]/15 text-[#8F610C] dark:text-[#E6BD72] px-2 py-0.5 text-[10px] font-medium hover:opacity-80"
                                      >
                                        Fewer alerts · Restore instant
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Rule 02: One alert, one channel */}
                                <div
                                  role="radiogroup"
                                  aria-label={`Delivery channel for ${item.label}`}
                                  className="inline-flex items-center gap-0.5 rounded-[8px] bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-0.5 shrink-0"
                                >
                                  {NOTIFICATION_CHANNEL_OPTIONS.map((opt) => {
                                    const active = channel === opt.id;
                                    const Icon =
                                      opt.id === 'push'
                                        ? Smartphone
                                        : opt.id === 'sms'
                                          ? MessageSquare
                                          : Mail;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        disabled={!enabled}
                                        data-testid={`notif-channel-${item.key}-${opt.id}`}
                                        onClick={() => setChannel(item.key, opt.id)}
                                        className={`inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                                          active
                                            ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                                            : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                                        }`}
                                      >
                                        <Icon className="w-3 h-3" />
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* Rule 03: Live Sample Alert Preview */}
                              <div className="rounded-xl bg-[#F5F5F3]/80 dark:bg-[#222222]/70 border border-[#E6E6E3]/80 dark:border-[#303030] px-3 py-2.5 flex items-start gap-2.5">
                                <span className="w-6 h-6 rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0 mt-0.5">
                                  <Bell className="w-3 h-3 text-[#186F50] dark:text-[#54C99A]" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                                      {item.sampleTitle}
                                    </span>
                                    <span className="text-[10px] font-mono-num text-[#636363] dark:text-[#A3A3A3] shrink-0">
                                      Sample · {channel.toUpperCase()} · {item.sampleTime}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                                    {sampleText}
                                  </p>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] px-1">
                  Tip: You can also pick <span className="font-medium">Fewer alerts</span> or <span className="font-medium">Turn off</span> directly from any notification in the header bell — with instant Undo.
                </p>
              </div>
            );
          })()}

          {activeSection === 'Security' && (
            <div className="space-y-6 max-w-2xl">
              <form noValidate onSubmit={handleChangePassword} className="space-y-4 rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] p-5">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
                  <h3 className="text-sm font-semibold">Change Password</h3>
                </div>

                <div>
                  <FieldLabel htmlFor="sec-current-pw" required>
                    Current Password
                  </FieldLabel>
                  <input
                    id="sec-current-pw"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="sec-new-pw" required>
                      New Password
                    </FieldLabel>
                    <input
                      id="sec-new-pw"
                      type="password"
                      autoComplete="new-password"
                      aria-invalid={Boolean(newPassword && newPassword.length < 8)}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                    />
                    {newPassword && newPassword.length < 8 && (
                      <FieldError message="Your password must contain at least 8 characters." />
                    )}
                    {newPassword && (
                      <div className="mt-1.5 space-y-1">
                        <div className="grid grid-cols-4 gap-1">
                          {[0, 1, 2, 3].map((i) => (
                            <span
                              key={i}
                              className={`h-1 rounded-full transition-colors ${
                                i < pwStrength.score
                                  ? pwStrength.score >= 3
                                    ? 'bg-[#186F50] dark:bg-[#54C99A]'
                                    : 'bg-[#8F610C] dark:bg-[#E6BD72]'
                                  : 'bg-[#E6E6E3] dark:bg-[#303030]'
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          Strength: <span className="font-semibold text-[#171717] dark:text-white">{pwStrength.label}</span>
                        </p>
                      </div>
                    )}
                  </div>
                  <div>
                    <FieldLabel htmlFor="sec-confirm-pw" required>
                      Confirm New Password
                    </FieldLabel>
                    <input
                      id="sec-confirm-pw"
                      type="password"
                      autoComplete="new-password"
                      aria-invalid={Boolean(confirmPassword && newPassword !== confirmPassword)}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-sm"
                    />
                    {confirmPassword && newPassword !== confirmPassword && (
                      <FieldError message="Passwords do not match. Re-enter both fields identically." />
                    )}
                  </div>
                </div>

                <FieldError message={passwordError} />

                <div className="space-y-1.5">
                  <button
                    type="submit"
                    disabled={changingPassword || Boolean(passwordDisabledReason)}
                    className="inline-flex items-center justify-center rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-45 btn-tactile"
                  >
                    {changingPassword ? 'Updating Password...' : 'Update Password'}
                  </button>
                  <DisabledHint reason={!changingPassword ? passwordDisabledReason : null} />
                </div>
              </form>

              {/* Active Sessions */}
              <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold">Active Sessions ({sessions.length})</h3>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                      Server-tracked HttpOnly refresh sessions for {user?.email}.
                    </p>
                  </div>
                  {sessions.filter((s) => !s.is_current).length > 0 && (
                    <SplitConfirmButton
                      label="Revoke Other Sessions"
                      confirmLabel="Revoke Others"
                      onConfirm={() => handleRevokeSession('others')}
                    />
                  )}
                </div>

                {loadingSecurity ? (
                  <div className="h-20 rounded-xl skeleton-box" />
                ) : sessions.length === 0 ? (
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                    No active persistent sessions recorded.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                    {sessions.map((s) => (
                      <div key={s.session_id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Monitor className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="font-semibold flex items-center gap-2">
                              <span className="truncate max-w-[260px]">{s.user_agent || 'Browser Session'}</span>
                              {s.is_current && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-[#186F50]/12 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]">
                                  Current
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                              IP {s.ip_address || '127.0.0.1'} · {s.remember_me ? '30d Remembered' : 'Browser Session'} · Last active{' '}
                              {s.last_used_at.slice(0, 16).replace('T', ' ')}
                            </p>
                          </div>
                        </div>
                        {!s.is_current ? (
                          <SplitConfirmButton
                            label="Revoke"
                            confirmLabel="Revoke Session"
                            onConfirm={() => handleRevokeSession(s.session_id)}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={logout}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[#B83232]/40 dark:border-[#F07878]/40 text-[#B83232] dark:text-[#F07878] px-3 py-1.5 text-xs font-medium hover:bg-[#B83232]/10 dark:hover:bg-[#F07878]/15 btn-tactile"
                          >
                            <LogOut className="w-3.5 h-3.5" /> Sign out
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Trusted Devices */}
              <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold">Trusted Browsers &amp; Devices ({trustedDevices.length})</h3>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                    Recognized browsers may skip secondary email OTP prompts on sign-in until revoked.
                  </p>
                </div>

                {trustedDevices.length === 0 ? (
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                    No trusted browsers registered. Check &ldquo;Trust this browser&rdquo; during OTP sign-in to add one.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                    {trustedDevices.map((d) => (
                      <div key={d.device_id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-start gap-2.5">
                          <Smartphone className="w-4 h-4 text-[#186F50] dark:text-[#54C99A] shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold flex items-center gap-2">
                              <span>{d.device_label}</span>
                              {d.is_current && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-[#186F50]/12 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]">
                                  This Device
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                              Expires {d.expires_at.slice(0, 10)} · Last used {d.last_used_at.slice(0, 16).replace('T', ' ')}
                            </p>
                          </div>
                        </div>
                        <SplitConfirmButton
                          label="Revoke Device"
                          confirmLabel="Confirm Revoke"
                          onConfirm={() => handleRevokeTrustedDevice(d.device_id)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Progressive Disclosure: Security Events Audit */}
              <div className="rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-4">
                <button
                  type="button"
                  aria-expanded={showEvents}
                  onClick={() => setShowEvents((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-semibold"
                >
                  <span className="inline-flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                    Security Events &amp; Verification Audit ({securityEvents.length})
                  </span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${showEvents ? 'rotate-180' : ''}`} />
                </button>
                <MotionCollapse open={showEvents}>
                  <div className="mt-3 pt-3 border-t border-[#E6E6E3] dark:border-[#303030] space-y-2 max-h-60 overflow-y-auto text-[11px]">
                    {securityEvents.map((ev) => (
                      <div key={ev.id} className="flex items-start justify-between gap-3">
                        <div>
                          <span className="font-semibold font-mono-num">{ev.event_type}</span>
                          <span className="text-[#636363] dark:text-[#A3A3A3]"> · {ev.detail}</span>
                        </div>
                        <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3] shrink-0">
                          {ev.created_at.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </MotionCollapse>
              </div>

              <div className="rounded-[16px] border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Mail className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                    <span>Email Verification &amp; OTP Delivery Diagnostics</span>
                  </div>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    Run a live test email dispatch and verify server email provider configuration.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('Email Delivery')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-2 text-xs font-semibold hover:opacity-90"
                >
                  <span>Open Email Delivery</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <ErrorTrackingPanel />
            </div>
          )}

          {activeSection === 'Email Delivery' && <EmailDeliveryPanel />}

          {activeSection === 'Preferences' && (
            <div className="space-y-4 max-w-2xl">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="set-curr" className="block text-xs font-medium mb-1">
                    Reporting Currency
                  </label>
                  <AppSelect
                    id="set-curr"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="INR">INR (₹ Indian Grouping)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="CHF">CHF (Fr)</option>
                  </AppSelect>
                </div>

              <div>
                <label htmlFor="set-tz" className="block text-xs font-medium mb-1">
                  Timezone
                </label>
                <AppSelect
                  id="set-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                >
                  <option value="America/New_York">America/New_York (EST)</option>
                  <option value="Europe/London">Europe/London (GMT)</option>
                  <option value="Europe/Zurich">Europe/Zurich (CET)</option>
                  <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                  <option value="UTC">UTC</option>
                </AppSelect>
              </div>

              <div>
                <label htmlFor="set-datefmt" className="block text-xs font-medium mb-1">
                  Date Format
                </label>
                <AppSelect
                  id="set-datefmt"
                  value={dateFormat}
                  onChange={(e) => setDateFormat(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                >
                  <option value="YYYY-MM-DD">YYYY-MM-DD (2026-10-18)</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY (10/18/2026)</option>
                  <option value="DD/MM/YYYY">DD/MM/YYYY (18/10/2026)</option>
                </AppSelect>
              </div>

              <div>
                <label htmlFor="set-numfmt" className="block text-xs font-medium mb-1">
                  Number Format
                </label>
                <AppSelect
                  id="set-numfmt"
                  value={numberFormat}
                  onChange={(e) => setNumberFormat(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                >
                  <option value="1,234.56">1,234.56 (Comma thousands)</option>
                  <option value="1.234,56">1.234,56 (European)</option>
                  <option value="1 234.56">1 234.56 (Space thousands)</option>
                </AppSelect>
              </div>

              <div>
                <label htmlFor="set-period" className="block text-xs font-medium mb-1">
                  Default Analytics Window
                </label>
                <AppSelect
                  id="set-period"
                  value={defaultPeriod}
                  onChange={(e) => setDefaultPeriod(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                >
                  <option value="7d">7 Days</option>
                  <option value="30d">30 Days</option>
                  <option value="90d">90 Days</option>
                  <option value="12m">12 Months</option>
                </AppSelect>
              </div>

              <div>
                <label htmlFor="set-lang" className="block text-xs font-medium mb-1">
                  Interface Language
                </label>
                <AppSelect
                  id="set-lang"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                >
                  <option value="en-US">English (United States)</option>
                  <option value="en-GB">English (United Kingdom)</option>
                  <option value="en-IN">English (India · ₹ Grouping)</option>
                </AppSelect>
              </div>
              </div>

              <div data-testid="settings-live-preview">
                <MaskReveal revealKey={`${currency}-${dateFormat}-${numberFormat}-${defaultPeriod}`}>
                  <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-4 py-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Live Regional Format Preview
                      </span>
                      <span className="font-mono-num text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        {timezone} · {language}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-[#636363] dark:text-[#A3A3A3]">
                        Ledger Date ({dateFormat}): <strong className="font-mono-num text-[#171717] dark:text-[#F5F5F5]">{liveFormattedDate}</strong>
                      </span>
                      <span className="font-mono-num font-semibold text-[#186F50] dark:text-[#54C99A]">
                        Sample Balance ({currency}): {liveSampleCurrency}
                      </span>
                    </div>
                  </div>
                </MaskReveal>
              </div>
            </div>
          )}

          {activeSection === 'Team Management' && (
            <div className="space-y-4 max-w-2xl text-xs">
              <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5 text-[#636363] dark:text-[#A3A3A3]">
                Demonstration team directory: your primary authenticated user holds workspace ownership. Multi-tenant external seat invitations are disabled in this single-workspace demonstration deployment.
              </div>
              <div className="space-y-2.5">
                {[
                  {
                    name: user?.full_name || 'Alex Mercer',
                    email: user?.email || 'alex.mercer@aurelisfinancial.com',
                    role: user?.role || 'Chief Financial Officer',
                    permissions: 'Full Ledger, Treasury, Exports & Security',
                    status: 'Owner',
                  },
                  {
                    name: 'Claire Beaumont',
                    email: 'claire.beaumont@auvrenta.com',
                    role: 'VP Portfolio Strategy',
                    permissions: 'Investments, Analytics & Client Directory',
                    status: 'Active',
                  },
                  {
                    name: 'Marcus Thorne',
                    email: 'marcus.thorne@auvrenta.com',
                    role: 'Treasury Controller',
                    permissions: 'Accounts, Payments & Workspace Tasks',
                    status: 'Active',
                  },
                ].map((m) => (
                  <div
                    key={m.email}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-4 py-3.5"
                  >
                    <div>
                      <p className="font-semibold text-sm">{m.name}</p>
                      <p className="text-[#636363] dark:text-[#A3A3A3]">{m.role} · {m.email}</p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">{m.permissions}</p>
                    </div>
                    <span className="text-[#186F50] dark:text-[#54C99A] font-medium shrink-0">
                      {m.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSection === 'Data Management' && (
            <div className="space-y-6 max-w-2xl">
              {/* Data Export */}
              <div className="rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] p-5 space-y-3">
                <h3 className="text-sm font-semibold">Export Personal &amp; Financial Records</h3>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                  Download an authenticated archive of your accounts, transactions, budgets, and workspace tasks in JSON or formula-safe CSV format. All export downloads are logged to your security audit trail.
                </p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <LiveDownloadButton
                    endpoint="/users/export"
                    filename="auvrenta-records-export.json"
                    label="Export Full Records (JSON)"
                    variant="solid"
                  />
                  <LiveDownloadButton
                    endpoint="/analytics/export"
                    filename="auvrenta-financial-report.csv"
                    label="Export Transactions (CSV)"
                    variant="glass"
                  />
                </div>
              </div>

              {/* Granular Privacy & Consent Controls */}
              <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Privacy &amp; Consent Management</h3>
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                      Control non-essential telemetry and whether redacted aggregates may use external Gemini AI.
                    </p>
                  </div>
                  <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                    Policy {privacyState?.policy_version || '2026-12-v1'}
                  </span>
                </div>

                <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030] rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-4">
                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold">Essential Session &amp; Fraud Protection</p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        HttpOnly authentication cookies and security logging. Always active.
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#186F50] dark:text-[#54C99A]">Required</span>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold">First-Party Route Analytics (90-day TTL)</p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Tracks route visits and navigation load timing without third-party ad networks.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="First-party analytics consent"
                      aria-checked={privacyAnalytics}
                      disabled={savingPrivacy}
                      onClick={() =>
                        void handleSavePrivacyPrefs({
                          analytics: !privacyAnalytics,
                          personalization: privacyPersonalization,
                          ai_assistant: privacyAiOptIn,
                        })
                      }
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        privacyAnalytics ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end' : 'bg-[#E6E6E3] dark:bg-[#303030] justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                    </button>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold">Workspace UI Personalization</p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Remembers layout tab filters and optional workflow convenience hints.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Workspace personalization consent"
                      aria-checked={privacyPersonalization}
                      disabled={savingPrivacy}
                      onClick={() =>
                        void handleSavePrivacyPrefs({
                          analytics: privacyAnalytics,
                          personalization: !privacyPersonalization,
                          ai_assistant: privacyAiOptIn,
                        })
                      }
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        privacyPersonalization ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end' : 'bg-[#E6E6E3] dark:bg-[#303030] justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                    </button>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold">External AI Summary Opt-In (Redacted)</p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Off by default. Enables redacted aggregate ratio synthesis via server-side Gemini.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="External AI summary opt-in"
                      aria-checked={privacyAiOptIn}
                      disabled={savingPrivacy}
                      onClick={() =>
                        void handleSavePrivacyPrefs({
                          analytics: privacyAnalytics,
                          personalization: privacyPersonalization,
                          ai_assistant: !privacyAiOptIn,
                        })
                      }
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        privacyAiOptIn ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end' : 'bg-[#E6E6E3] dark:bg-[#303030] justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                    </button>
                  </div>
                </div>

                {/* Consent Audit Trail */}
                <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-3.5">
                  <button
                    type="button"
                    aria-expanded={showConsentHistory}
                    onClick={() => setShowConsentHistory((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-semibold"
                  >
                    <span>Consent Audit History ({privacyState?.consents.length ?? 0})</span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${showConsentHistory ? 'rotate-180' : ''}`} />
                  </button>
                  <MotionCollapse open={showConsentHistory}>
                    <div className="mt-3 pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030] space-y-1.5 max-h-48 overflow-y-auto text-[11px]">
                      {loadingPrivacy ? (
                        <p className="text-[#636363] dark:text-[#A3A3A3]">Loading consent records…</p>
                      ) : !privacyState || privacyState.consents.length === 0 ? (
                        <p className="text-[#636363] dark:text-[#A3A3A3]">
                          No linked consent changes recorded yet for this account.
                        </p>
                      ) : (
                        privacyState.consents.map((c) => (
                          <div key={c.id} className="flex items-center justify-between gap-3">
                            <span>
                              <strong className="font-mono-num">{c.category}</strong> &middot; {c.choice} ({c.method})
                            </span>
                            <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                              {c.policy_version} &middot; {c.created_at.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </MotionCollapse>
                </div>
              </div>

              {/* Data Retention & Vendor Summary */}
              {privacyState && (
                <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">Retention Schedule &amp; Automated Cleanup</h3>
                      <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                        Expired OTPs, aged analytics rows, and expired session tokens purge automatically.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={purgingPrivacy}
                      onClick={() => void handlePurgeStaleRecords()}
                      className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3.5 py-1.5 text-xs font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#303030] disabled:opacity-50"
                    >
                      {purgingPrivacy ? 'Purging…' : 'Run Retention Purge'}
                    </button>
                  </div>
                  <div className="space-y-2 text-xs">
                    {privacyState.retention_schedule.map((item) => (
                      <div
                        key={item.category}
                        className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                      >
                        <span className="font-medium">{item.category}</span>
                        <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">{item.window}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-1 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#636363] dark:text-[#A3A3A3]">
                      {privacyState.vendors.length} disclosed service providers
                    </span>
                    <Link to="/privacy" className="underline font-medium">
                      View Vendor Inventory &amp; Privacy Notice
                    </Link>
                  </div>
                </div>
              )}

              <DatabaseBackupsPanel />

              {/* Demo Reset */}
              <div className="rounded-[18px] border border-[#8F610C]/35 dark:border-[#E6BD72]/35 bg-[#8F610C]/5 dark:bg-[#E6BD72]/5 p-5 space-y-3">
                <div className="flex items-center gap-2 text-[#8F610C] dark:text-[#E6BD72]">
                  <RotateCcw className="w-4 h-4" />
                  <h3 className="text-sm font-semibold">Reset Demonstration Workspace</h3>
                </div>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                  Restores accounts, transactions, investments, payments, budgets and workspace tasks back to the initial seeded baseline.
                </p>
                <SplitConfirmButton
                  label="Reset Demo Data"
                  confirmLabel="Confirm Reset"
                  pendingLabel="Resetting..."
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                  onConfirm={handleResetDemo}
                />
              </div>

              {/* Account Deactivation vs. Permanent Deletion */}
              <div className="rounded-[18px] border border-[#B83232]/40 dark:border-[#F07878]/40 bg-[#B83232]/5 dark:bg-[#F07878]/5 p-5 space-y-5">
                <div className="flex items-center gap-2 text-[#B83232] dark:text-[#F07878]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold">Account Closure Controls</h3>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                      Password reauthentication is required. Choose temporary deactivation (recoverable) or permanent deletion.
                    </p>
                  </div>
                </div>

                <FieldError message={closureError} />

                <form onSubmit={handleDeactivateAccount} className="rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3">
                  <div>
                    <h4 className="text-xs font-semibold">Option A — Temporarily Deactivate Account (Recoverable)</h4>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                      Revokes all active sessions and trusted devices and suspends access while preserving workspace records for future reactivation on Sign In.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="password"
                      value={deactivatePassword}
                      onChange={(e) => setDeactivatePassword(e.target.value)}
                      placeholder="Current password"
                      aria-label="Current password to deactivate account"
                      className="flex-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={deactivating || !deactivatePassword}
                      className="rounded-xl border border-[#8F610C]/45 dark:border-[#E6BD72]/45 bg-[#8F610C]/10 dark:bg-[#E6BD72]/10 px-4 py-2 text-xs font-semibold text-[#8F610C] dark:text-[#E6BD72] disabled:opacity-45"
                    >
                      {deactivating ? 'Deactivating…' : 'Deactivate Account'}
                    </button>
                  </div>
                </form>

                <form onSubmit={handleDeleteAccount} className="rounded-xl bg-white dark:bg-[#191919] border border-[#B83232]/40 dark:border-[#F07878]/40 p-4 space-y-3">
                  <div>
                    <h4 className="text-xs font-semibold text-[#B83232] dark:text-[#F07878]">
                      Option B — Permanently Delete Account &amp; Workspace Data
                    </h4>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                      Irreversibly erases profile credentials, active sessions, analytics, OTP history, and owned workspaces from primary storage. Anonymized consent proof and infrastructure backup snapshots expire on documented schedules.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Current password"
                      aria-label="Current password to permanently delete account"
                      className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder="Type DELETE to confirm"
                      aria-label="Type DELETE to confirm permanent account deletion"
                      className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={deletingAccount || !deletePassword || deleteConfirmText.trim() !== 'DELETE'}
                    className="rounded-xl bg-[#B83232] text-white px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-45"
                  >
                    {deletingAccount ? 'Deleting Account…' : 'Permanently Delete Account'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {activeSection === 'About Auvrenta' && (
            <div className="space-y-5 max-w-2xl">
              <div className="rounded-[18px] bg-[#F5F5F3] dark:bg-[#222222] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <Logo showTagline />
                <span className="text-xs font-mono-num text-[#636363] dark:text-[#A3A3A3]">Platform Build v2.4</span>
              </div>

              <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold">Guided Onboarding &amp; Interactive Tour</h3>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                    Replay the welcome screen, workspace setup wizard, or 8-step interactive spotlight tour anytime without affecting your financial data.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent(START_TOUR_EVENT))}
                    className="rounded-xl bg-[#171717] text-white dark:bg-[#B69B70] dark:text-[#101010] px-4 py-2 text-xs font-semibold hover:opacity-90"
                  >
                    Restart Quick Tour
                  </button>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent(OPEN_ONBOARDING_EVENT))}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    Open Setup Wizard
                  </button>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent(OPEN_WELCOME_EVENT))}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    Welcome Screen
                  </button>
                </div>
              </div>

              <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] overflow-hidden bg-white dark:bg-[#191919]">
                <div
                  role="img"
                  aria-label="AUVRENTA — Financial Management Platform. Clarity in Finance. Confidence in Every Decision. A unified financial workspace."
                  className="relative px-6 py-10 sm:px-10 sm:py-12 bg-gradient-to-b from-[#171614] via-[#111110] to-[#0D0D0C] text-center overflow-hidden"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#B69B70]/50 to-transparent"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 -top-24 -translate-x-1/2 w-[360px] h-[180px] rounded-full bg-[#B69B70]/12 blur-3xl"
                  />

                  <div className="relative z-10 flex flex-col items-center">
                    <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#B69B70]/12 ring-1 ring-[#B69B70]/35 text-[#B69B70] mb-4">
                      <AuvrentaSymbol className="w-8 h-[22px]" />
                    </div>
                    <h3 className="text-2xl sm:text-[28px] font-bold tracking-[0.26em] text-white pl-[0.26em] leading-tight">
                      AUVRENTA
                    </h3>
                    <p className="mt-2 text-[10px] sm:text-[11px] font-medium tracking-[0.22em] uppercase text-[#B69B70] pl-[0.22em]">
                      Financial Management Platform
                    </p>

                    <div
                      aria-hidden="true"
                      className="my-6 w-full max-w-[340px] h-px bg-gradient-to-r from-transparent via-white/20 to-transparent"
                    />

                    <p className="text-sm sm:text-base font-semibold tracking-[0.01em] text-white/95">
                      Clarity in Finance. Confidence in Every Decision.
                    </p>
                    <p className="mt-1.5 text-xs text-[#A3A3A3]">
                      A unified financial workspace.
                    </p>
                  </div>
                </div>
                <div className="px-5 py-3.5 bg-[#F5F5F3] dark:bg-[#222222] border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">Official Brand Lockup</span>
                  <span className="text-[#636363] dark:text-[#A3A3A3]">
                    AUVRENTA · Financial Management Platform
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-1.5">
                  <p className="font-semibold text-sm">Brand &amp; Purpose</p>
                  <p className="text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                    Clarity in Finance. Confidence in Every Decision. A unified financial workspace built for treasury analytics, multi-account liquidity tracking, task coordination and executive intelligence.
                  </p>
                </div>
                <div className="rounded-[18px] border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-1.5">
                  <p className="font-semibold text-sm">Governance &amp; Legal</p>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <Link to="/privacy" className="underline text-[#171717] dark:text-white font-medium">
                      Privacy Policy
                    </Link>
                    <Link to="/terms" className="underline text-[#171717] dark:text-white font-medium">
                      Terms &amp; Conditions
                    </Link>
                    <button
                      type="button"
                      onClick={openCookiePreferences}
                      className="underline text-[#171717] dark:text-white font-medium"
                    >
                      Cookie Preferences
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <Link
                  to="/help"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90"
                >
                  Open Help Centre <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  to="/tools"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  Open Financial Tools <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          )}

            </motion.div>
          </AnimatePresence>

          {saveButtonVisible && !isDirty && (
            <div className="pt-3 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
                <Check className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                <span>All changes in {activeSection} are saved</span>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Save shortcut:
                <kbd className="px-1.5 py-0.5 rounded bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] font-mono-num text-[10px]">
                  Ctrl + S
                </kbd>
              </span>
            </div>
          )}
        </MotionCard>
      </div>

      <StickyActionBar
        visible={saveButtonVisible && isDirty}
        statusText={`Unsaved changes in ${activeSection}`}
        primaryLabel="Save Preferences"
        savedLabel="Preferences Saved"
        saving={saving}
        saved={justSaved}
        disabled={Boolean(formValidationReason)}
        disabledReason={formValidationReason}
        onPrimary={() => void saveProfile()}
        onReset={resetUnsavedChanges}
      />
    </div>
  );
}
