import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { PlatformSecurityBadge } from '../components/PlatformSecurityBadge';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ApiError, apiClient } from '../api/client';
import {
  getPasswordStrength,
  isValidEmail,
  validateLoginForm,
  validateOtpInput,
  validatePasswordStrength,
} from '../utils/validation';
import { trackCtaClick } from '../utils/analytics';
import { openCookiePreferences } from '../components/CookieConsentBanner';
import { FaceIdUnlockOverlay, OtpFusionInput } from '../components/OpticalGlass';
import { CrossfadeBlurIcon, FocusStage } from '../components/MotionPrimitives';
import { DisabledHint, FieldError, FieldLabel } from '../components/FormPrimitives';
import { StepProgress } from '../components/StepProgress';
import { DevPreviewMailbox } from '../components/DevPreviewMailbox';
import type { OtpChallenge, User, Workspace } from '../types';

type AuthStep = 'credentials' | 'otp' | 'forgot_email' | 'forgot_reset';

export function LoginPage() {
  const [step, setStep] = useState<AuthStep>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [trustDevice, setTrustDevice] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [deactivatedPrompt, setDeactivatedPrompt] = useState(false);
  const [reactivating, setReactivating] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  // OTP Challenge State
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [otpValue, setOtpValue] = useState('');
  const [otpStatus, setOtpStatus] = useState<'idle' | 'verifying' | 'verified' | 'error'>('idle');
  const [expiryLeft, setExpiryLeft] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Forgot/Reset Password State
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotNotFound, setForgotNotFound] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetChallengeToken, setResetChallengeToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Post-OTP Verification Visual Transition
  const [unlockPending, setUnlockPending] = useState<{
    token: string;
    user: User;
    workspace?: Workspace | null;
  } | null>(null);

  const formStartedAtRef = useRef<number>(Date.now());
  const { login, loginDemo, verifyOtp, resendOtp, forgotPassword, resetPassword, finalizeDeferredSession } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  // Countdown timers for OTP expiry & resend cooldown
  useEffect(() => {
    if (step !== 'otp' || !challenge) return;
    const interval = window.setInterval(() => {
      setExpiryLeft((s) => Math.max(0, s - 1));
      setResendCooldown((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [step, challenge]);

  const validateFieldLive = (field: string, val: string) => {
    setFieldErrors((prev) => {
      const next = { ...prev };
      if (field === 'email') {
        if (!val.trim()) next.email = 'Work email is required.';
        else if (!isValidEmail(val)) next.email = 'Enter a valid email address (e.g. name@company.com).';
        else delete next.email;
      } else if (field === 'password') {
        if (!val) next.password = 'Password is required.';
        else delete next.password;
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusNote('');
    setTouched({ email: true, password: true });
    const check = validateLoginForm({ email, password, honeypot });
    if (!check.valid) {
      setFieldErrors(check.errors);
      if (check.errors._form) setError(check.errors._form);
      return;
    }

    setFieldErrors({});
    setDeactivatedPrompt(false);
    setSubmitting(true);
    trackCtaClick('login_submit', '/login');
    try {
      const result = await login(email.trim(), password, {
        remember_me: rememberMe,
        website_url: honeypot,
        form_started_at: formStartedAtRef.current,
      });

      if (!result.otpRequired) {
        navigate('/', { replace: true });
        return;
      }

      setChallenge(result.challenge);
      setOtpValue('');
      setOtpStatus('idle');
      setExpiryLeft(result.challenge.expires_in_seconds);
      setResendCooldown(result.challenge.resend_cooldown_seconds);
      setStep('otp');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'account_deactivated') {
        setDeactivatedPrompt(true);
      }
      setError(err instanceof ApiError ? err.detail : 'Unable to sign in. Please verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReactivateAccount = async () => {
    if (!email.trim() || !password) return;
    setReactivating(true);
    setError('');
    try {
      await apiClient.post('/auth/reactivate', {
        email: email.trim(),
        password,
      });
      setDeactivatedPrompt(false);
      setStatusNote('Your account has been reactivated. Click Sign in to Workspace to verify and enter.');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Could not reactivate account.');
    } finally {
      setReactivating(false);
    }
  };

  const handleVerifyOtp = async (codeOverride?: string) => {
    if (!challenge) return;
    const code = (codeOverride ?? otpValue).replace(/\s+/g, '').trim();
    const errMsg = validateOtpInput(code);
    if (errMsg) {
      setOtpStatus('error');
      setError(errMsg);
      return;
    }

    setError('');
    setOtpStatus('verifying');
    try {
      const res = await verifyOtp({
        challenge_token: challenge.challenge_token,
        otp: code,
        purpose: challenge.purpose,
        remember_me: rememberMe,
        trust_device: trustDevice,
        deferSessionState: challenge.purpose !== 'forgot_password',
      });

      setOtpStatus('verified');

      if (!res.authenticated) {
        setResetToken(res.resetToken);
        setResetChallengeToken(res.challengeToken);
        setStep('forgot_reset');
        return;
      }

      if (res.access_token && res.user) {
        setUnlockPending({
          token: res.access_token,
          user: res.user,
          workspace: res.workspace,
        });
      }
    } catch (err) {
      setOtpStatus('error');
      setError(err instanceof ApiError ? err.detail : 'Verification code could not be confirmed.');
    }
  };

  const handleResendOtp = async () => {
    if (!challenge || resendCooldown > 0) return;
    setError('');
    try {
      const nextChallenge = await resendOtp(challenge.challenge_token);
      setChallenge(nextChallenge);
      setOtpValue('');
      setOtpStatus('idle');
      setExpiryLeft(nextChallenge.expires_in_seconds);
      setResendCooldown(nextChallenge.resend_cooldown_seconds);
      setStatusNote('A fresh 6-digit verification code was issued to your email.');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Unable to resend verification code right now.');
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setForgotNotFound(false);
    if (!isValidEmail(forgotEmail)) {
      setError('Enter a valid account email address.');
      return;
    }
    setSubmitting(true);
    try {
      const nextChallenge = await forgotPassword(forgotEmail.trim());
      setChallenge(nextChallenge);
      setOtpValue('');
      setOtpStatus('idle');
      setExpiryLeft(nextChallenge.expires_in_seconds);
      setResendCooldown(nextChallenge.resend_cooldown_seconds);
      setStep('otp');
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'EMAIL_NOT_REGISTERED' || err.status === 404)) {
        setForgotNotFound(true);
        setError(
          err.detail || 'No account is registered with this email address. Check for typos or create a new workspace.'
        );
      } else {
        setError(err instanceof ApiError ? err.detail : 'Unable to start password recovery.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await resetPassword({
        challenge_token: resetChallengeToken,
        reset_token: resetToken,
        new_password: newPassword,
      });
      setStatusNote('Your password has been updated. Sign in with your new credentials.');
      setPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setStep('credentials');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoAccess = async () => {
    setError('');
    setFieldErrors({});
    setDemoLoading(true);
    trackCtaClick('demo_workspace_access', '/login');
    try {
      await loginDemo({
        website_url: honeypot,
        form_started_at: formStartedAtRef.current,
      });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Unable to start demonstration session.');
    } finally {
      setDemoLoading(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const pwStrength = getPasswordStrength(newPassword);

  return (
    <div className="min-h-screen bg-[#F5F5F3] dark:bg-[#101010] text-[#171717] dark:text-[#F5F5F5] flex flex-col justify-between p-5 sm:p-10 theme-surface">
      <FaceIdUnlockOverlay
        open={Boolean(unlockPending)}
        label="Sign-In & Email Verified"
        sublabel="Confirming server-side refresh session…"
        onComplete={() => {
          if (unlockPending) {
            finalizeDeferredSession(unlockPending.token, unlockPending.user, unlockPending.workspace);
            navigate('/', { replace: true });
          }
        }}
      />

      <div className="flex items-center justify-between max-w-6xl w-full mx-auto">
        <Logo />
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle color theme"
          className="w-11 h-11 sm:w-9 sm:h-9 rounded-full bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center hover:bg-[#E9E9E5] dark:hover:bg-[#222222] transition-colors btn-tactile"
        >
          <CrossfadeBlurIcon
            stateKey={resolvedTheme}
            icon={resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          />
        </button>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md mx-auto my-8"
      >
        <div className="aurelis-card relative overflow-visible rounded-[18px] p-6 sm:p-8 shadow-sm">
          <div className="aurelis-accent-hairline rounded-t-[18px]" aria-hidden="true" />
          <AnimatePresence mode="wait" initial={false}>
            {step === 'credentials' && (
              <motion.div
                key="credentials"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={{ duration: 0.2 }}
              >
                <span className="block text-[11px] font-semibold text-[#8E744B] dark:text-[#B69B70] mb-1.5">
                  Financial Management Platform
                </span>
                <h1 className="text-2xl font-semibold tracking-tight">Sign in to Auvrenta</h1>
                <p className="text-sm text-[#636363] dark:text-[#A3A3A3] mt-1.5">
                  Clarity in Finance. Confidence in Every Decision.
                </p>
                <p className="text-xs text-[#737373] dark:text-[#929292] mt-0.5">
                  A unified financial workspace.
                </p>

                {statusNote && (
                  <div
                    role="status"
                    className="mt-4 rounded-xl border border-[#186F50]/30 bg-[#186F50]/10 px-3.5 py-2.5 text-xs font-medium text-[#186F50] dark:text-[#54C99A] flex items-center gap-2"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>{statusNote}</span>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="mt-4 rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 px-3.5 py-2.5 text-xs font-medium text-[#B83232] dark:text-[#F07878] space-y-2"
                  >
                    <p>{error}</p>
                    {deactivatedPrompt && (
                      <button
                        type="button"
                        disabled={reactivating}
                        onClick={() => void handleReactivateAccount()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-[11px] font-semibold hover:opacity-90 disabled:opacity-60"
                      >
                        <span>{reactivating ? 'Reactivating…' : 'Reactivate Deactivated Account'}</span>
                      </button>
                    )}
                  </div>
                )}

                <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-4">
                  <div className="sr-only" aria-hidden="true">
                    <label htmlFor="login-website-url">Website URL</label>
                    <input
                      id="login-website-url"
                      name="website_url"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="login-email" required>
                      Work Email
                    </FieldLabel>
                    <input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? 'login-email-err' : undefined}
                      value={email}
                      onBlur={() => {
                        setTouched((t) => ({ ...t, email: true }));
                        validateFieldLive('email', email);
                      }}
                      onChange={(e) => {
                        const v = e.target.value;
                        setEmail(v);
                        if (touched.email || fieldErrors.email) validateFieldLive('email', v);
                      }}
                      placeholder="name@company.com"
                      className={`w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 ${
                        fieldErrors.email
                          ? 'border-[#B83232] focus:ring-[#B83232]/40'
                          : 'border-[#E6E6E3] dark:border-[#303030] focus:ring-[#171717] dark:focus:ring-white'
                      }`}
                    />
                    <FieldError id="login-email-err" message={fieldErrors.email} />
                  </div>

                  <div>
                    <FieldLabel
                      htmlFor="login-password"
                      required
                      rightSlot={
                        <button
                          type="button"
                          onClick={() => {
                            setError('');
                            setForgotNotFound(false);
                            setForgotEmail(email);
                            setStep('forgot_email');
                          }}
                          className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white underline underline-offset-4"
                        >
                          Forgot password?
                        </button>
                      }
                    >
                      Password
                    </FieldLabel>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPass ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        aria-invalid={Boolean(fieldErrors.password)}
                        aria-describedby={fieldErrors.password ? 'login-pw-err' : undefined}
                        value={password}
                        onBlur={() => {
                          setTouched((t) => ({ ...t, password: true }));
                          validateFieldLive('password', password);
                        }}
                        onChange={(e) => {
                          const v = e.target.value;
                          setPassword(v);
                          if (touched.password || fieldErrors.password) validateFieldLive('password', v);
                        }}
                        placeholder="Enter your password"
                        className={`w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border px-3.5 py-2.5 pr-11 text-sm focus:outline-none focus:ring-2 ${
                          fieldErrors.password
                            ? 'border-[#B83232] focus:ring-[#B83232]/40'
                            : 'border-[#E6E6E3] dark:border-[#303030] focus:ring-[#171717] dark:focus:ring-white'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label={showPass ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                      >
                        <CrossfadeBlurIcon
                          stateKey={showPass ? 'hide' : 'show'}
                          icon={showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        />
                      </button>
                    </div>
                    <FieldError id="login-pw-err" message={fieldErrors.password} />
                  </div>

                  <div className="flex items-center justify-between pt-0.5">
                    <label className="inline-flex items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="rounded border-[#E6E6E3] dark:border-[#303030] accent-[#171717]"
                      />
                      <span>Remember me (30-day session cookie)</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || demoLoading}
                    className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] py-2.5 px-5 text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition-opacity btn-tactile"
                  >
                    <span>{submitting ? 'Verifying credentials…' : 'Sign in to Workspace'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <div className="mt-5 pt-5 border-t border-[#E6E6E3] dark:border-[#303030]">
                  <button
                    type="button"
                    disabled={demoLoading || submitting}
                    onClick={handleDemoAccess}
                    className="w-full flex items-center justify-center gap-2 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] py-2 px-4 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#303030] transition-colors disabled:opacity-60 btn-tactile"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3]" />
                    <span>{demoLoading ? 'Starting Demonstration Session…' : 'Launch Interactive Demo Workspace'}</span>
                  </button>
                  <div className="mt-3 flex justify-center">
                    <PlatformSecurityBadge
                      label="Protected cookies & backend OTP verification"
                      placement="bottom"
                      align="center"
                    />
                  </div>
                </div>

                <p className="mt-6 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                  New to Auvrenta?{' '}
                  <Link to="/register" className="font-medium text-[#171717] dark:text-[#F5F5F5] underline underline-offset-4">
                    Create Auvrenta Workspace
                  </Link>
                </p>
              </motion.div>
            )}

            {step === 'otp' && challenge && (
              <motion.div
                key="otp"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.22 }}
                className="space-y-4"
              >
                <StepProgress
                  steps={
                    challenge.purpose === 'forgot_password'
                      ? [
                          { id: 'email', label: 'Account', description: 'Identify account email' },
                          { id: 'otp', label: 'Verify OTP', description: 'Enter the 6-digit recovery code sent to your inbox.' },
                          { id: 'reset', label: 'New Password', description: 'Set a replacement password' },
                        ]
                      : [
                          { id: 'creds', label: 'Credentials', description: 'Email and password verified' },
                          { id: 'otp', label: 'Email OTP', description: 'Enter the 6-digit code below. Codes stay valid for 5–10 minutes and expire automatically.' },
                        ]
                  }
                  currentIndex={1}
                  onBack={() => {
                    setStep(challenge.purpose === 'forgot_password' ? 'forgot_email' : 'credentials');
                    setError('');
                    setOtpValue('');
                  }}
                  backLabel={challenge.purpose === 'forgot_password' ? 'Change account' : 'Back to Sign In'}
                />

                <FocusStage active={otpStatus !== 'verified'} className="p-4 border border-[#E6E6E3] dark:border-[#303030] space-y-4">
                  <div>
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-[#186F50] dark:text-[#54C99A] mb-1.5">
                      <Mail className="w-4 h-4" />
                      <span>Verify Your Email</span>
                    </div>
                    <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Enter 6-digit security code</h1>
                    <p className="text-sm text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-prose">
                      {challenge.message || 'Verification code sent to your email address.'}{' '}
                      Sent to{' '}
                      <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">
                        {challenge.email_masked || challenge.masked_email}
                      </span>
                      . Clicking Resend invalidates previous codes.
                    </p>
                  </div>

                  <DevPreviewMailbox
                    deliveryChannel={challenge.delivery_channel}
                    deliveryNotice={challenge.delivery_notice}
                    recipientEmail={challenge.purpose === 'forgot_password' ? forgotEmail : email}
                    challengeToken={challenge.challenge_token}
                    purpose={challenge.purpose}
                    onUseCode={(code) => {
                      setOtpValue(code);
                      void handleVerifyOtp(code);
                    }}
                  />

                  {statusNote && (
                    <div className="rounded-xl border border-[#186F50]/30 bg-[#186F50]/10 px-3.5 py-2 text-xs text-[#186F50] dark:text-[#54C99A]">
                      {statusNote}
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 px-3.5 py-2.5 text-xs font-medium text-[#B83232] dark:text-[#F07878]"
                    >
                      {error}
                    </div>
                  )}

                  <div className="py-1">
                    <OtpFusionInput
                      value={otpValue}
                      onChange={(next) => {
                        setOtpValue(next);
                        if (otpStatus === 'error') setOtpStatus('idle');
                      }}
                      onComplete={(code) => void handleVerifyOtp(code)}
                      status={otpStatus}
                      disabled={otpStatus === 'verifying'}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#636363] dark:text-[#A3A3A3] tabular-nums">
                    <span>
                      {expiryLeft > 0
                        ? `Code expires in ${formatTimer(expiryLeft)} (auto-deleted on expiry)`
                        : 'Code expired & deleted — request a new one'}
                    </span>
                    <button
                      type="button"
                      disabled={resendCooldown > 0}
                      onClick={() => void handleResendOtp()}
                      className="inline-flex items-center gap-1.5 font-medium text-[#171717] dark:text-[#F5F5F5] disabled:opacity-45 hover:underline underline-offset-4 min-h-[32px]"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}</span>
                    </button>
                  </div>

                  {challenge.purpose === 'login' && (
                    <label className="flex items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3] cursor-pointer select-none pt-1">
                      <input
                        type="checkbox"
                        checked={trustDevice}
                        onChange={(e) => setTrustDevice(e.target.checked)}
                        className="rounded border-[#E6E6E3] dark:border-[#303030] accent-[#171717]"
                      />
                      <span>Trust this browser for 30 days (revocable in Settings → Security)</span>
                    </label>
                  )}

                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={otpStatus === 'verifying' || otpValue.replace(/\D/g, '').length < 6}
                      aria-describedby={otpValue.replace(/\D/g, '').length < 6 ? 'login-otp-verify-hint' : undefined}
                      onClick={() => void handleVerifyOtp()}
                      className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] py-2.5 px-5 text-sm font-semibold hover:opacity-90 disabled:opacity-55 btn-tactile"
                    >
                      <span>{otpStatus === 'verifying' ? 'Verifying Code…' : 'Verify & Continue'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    {otpValue.replace(/\D/g, '').length < 6 && (
                      <DisabledHint
                        id="login-otp-verify-hint"
                        reason={`Enter all 6 verification digits above (${6 - otpValue.replace(/\D/g, '').length} remaining) to enable verification.`}
                      />
                    )}
                  </div>
                </FocusStage>
              </motion.div>
            )}

            {step === 'forgot_email' && (
              <motion.div
                key="forgot_email"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <StepProgress
                  steps={[
                    { id: 'email', label: 'Account', description: 'Enter your registered email to receive a 6-digit recovery OTP (valid 5–10 min).' },
                    { id: 'otp', label: 'Verify OTP' },
                    { id: 'reset', label: 'New Password' },
                  ]}
                  currentIndex={0}
                />

                <button
                  type="button"
                  onClick={() => {
                    setStep('credentials');
                    setError('');
                    setForgotNotFound(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
                <h1 className="text-2xl font-semibold tracking-tight">Reset password</h1>
                <p className="text-sm text-[#636363] dark:text-[#A3A3A3] max-w-prose">
                  Enter your registered work email to receive a single-use 6-digit recovery code.
                </p>

                {error && (
                  <div
                    role="alert"
                    data-testid="forgot-password-error"
                    className="rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 px-3.5 py-2.5 text-xs font-medium text-[#B83232] dark:text-[#F07878] space-y-1.5"
                  >
                    <p>{error}</p>
                    {forgotNotFound && (
                      <p>
                        <Link
                          to="/register"
                          className="inline-flex items-center gap-1 font-semibold underline underline-offset-4 hover:opacity-80"
                        >
                          Create a new workspace account
                        </Link>
                      </p>
                    )}
                  </div>
                )}

                <form noValidate onSubmit={handleForgotSubmit} className="space-y-4 pt-1">
                  <div>
                    <FieldLabel htmlFor="forgot-email" required>
                      Registered Email
                    </FieldLabel>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => {
                        setForgotEmail(e.target.value);
                        if (error) setError('');
                        if (forgotNotFound) setForgotNotFound(false);
                      }}
                      placeholder="name@company.com"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !isValidEmail(forgotEmail)}
                    aria-describedby={!isValidEmail(forgotEmail) ? 'forgot-email-hint' : undefined}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] py-2.5 px-5 text-sm font-semibold hover:opacity-90 disabled:opacity-60 btn-tactile"
                  >
                    <span>{submitting ? 'Sending recovery code…' : 'Send Verification Code'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  {!isValidEmail(forgotEmail) && (
                    <DisabledHint
                      id="forgot-email-hint"
                      reason="Enter a valid work email address (for example, name@company.com) to send a code."
                    />
                  )}
                </form>
              </motion.div>
            )}

            {step === 'forgot_reset' && (
              <motion.div
                key="forgot_reset"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <StepProgress
                  steps={[
                    { id: 'email', label: 'Account' },
                    { id: 'otp', label: 'Verify OTP' },
                    { id: 'reset', label: 'New Password', description: 'Set a strong new password; all existing sessions will be revoked.' },
                  ]}
                  currentIndex={2}
                />

                <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
                <p className="text-sm text-[#636363] dark:text-[#A3A3A3] max-w-prose">
                  Resetting your password will revoke all other active sessions.
                </p>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 px-3.5 py-2.5 text-xs font-medium text-[#B83232] dark:text-[#F07878]"
                  >
                    {error}
                  </div>
                )}

                <form noValidate onSubmit={handleResetPasswordSubmit} className="space-y-4 pt-1">
                  <div>
                    <FieldLabel htmlFor="reset-new-pw" required>
                      New Password
                    </FieldLabel>
                    <input
                      id="reset-new-pw"
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 8 chars with letters & numbers"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                    />
                    {newPassword && (
                      <div className="mt-2 space-y-1">
                        <div className="grid grid-cols-4 gap-1">
                          {[1, 2, 3, 4].map((bar) => (
                            <span
                              key={bar}
                              className={`h-1 rounded-full transition-colors ${
                                pwStrength.score >= bar
                                  ? pwStrength.score >= 3
                                    ? 'bg-[#186F50] dark:bg-[#54C99A]'
                                    : 'bg-[#8F610C] dark:bg-[#E6BD72]'
                                  : 'bg-[#E6E6E3] dark:bg-[#303030]'
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Strength: {pwStrength.label}</p>
                      </div>
                    )}
                  </div>
                  <div>
                    <FieldLabel htmlFor="reset-confirm-pw" required>
                      Confirm New Password
                    </FieldLabel>
                    <input
                      id="reset-confirm-pw"
                      type="password"
                      required
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                    />
                    {confirmNewPassword && confirmNewPassword !== newPassword && (
                      <FieldError message="Confirmation password does not match your new password." />
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || Boolean(validatePasswordStrength(newPassword)) || newPassword !== confirmNewPassword}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] py-2.5 px-5 text-sm font-semibold hover:opacity-90 disabled:opacity-60 btn-tactile"
                  >
                    <span>{submitting ? 'Updating Password…' : 'Update Password'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  {(Boolean(validatePasswordStrength(newPassword)) || newPassword !== confirmNewPassword) && (
                    <DisabledHint reason="Enter a valid password (8+ chars with letters & numbers) and confirm it above." />
                  )}
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      <footer className="max-w-6xl w-full mx-auto flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
        <span>AUVRENTA · Financial Management Platform · Clarity in Finance. Confidence in Every Decision.</span>
        <Link to="/privacy" className="hover:text-[#171717] dark:hover:text-white underline underline-offset-4">
          Privacy Policy
        </Link>
        <Link to="/terms" className="hover:text-[#171717] dark:hover:text-white underline underline-offset-4">
          Terms &amp; Conditions
        </Link>
        <button
          type="button"
          onClick={openCookiePreferences}
          className="hover:text-[#171717] dark:hover:text-white underline underline-offset-4"
        >
          Cookie Preferences
        </button>
      </footer>
    </div>
  );
}
