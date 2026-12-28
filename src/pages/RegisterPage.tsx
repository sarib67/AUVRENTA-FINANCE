import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, Mail, Moon, RefreshCw, Sun } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ApiError } from '../api/client';
import {
  getPasswordStrength,
  isValidEmail,
  validateOtpInput,
  validatePasswordStrength,
  validateRegisterForm,
} from '../utils/validation';
import { trackCtaClick } from '../utils/analytics';
import { openCookiePreferences } from '../components/CookieConsentBanner';
import { FaceIdUnlockOverlay, OtpFusionInput } from '../components/OpticalGlass';
import { CrossfadeBlurIcon, FocusStage } from '../components/MotionPrimitives';
import { DisabledHint, FieldError, FieldLabel } from '../components/FormPrimitives';
import { StepProgress } from '../components/StepProgress';
import { DevPreviewMailbox } from '../components/DevPreviewMailbox';
import { useDebounce } from '../hooks/usePerceivedPerf';
import type { OtpChallenge, User, Workspace } from '../types';

export function RegisterPage() {
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [fullName, setFullName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [trustDevice, setTrustDevice] = useState(false);
  const [acceptLegal, setAcceptLegal] = useState(true);
  const [honeypot, setHoneypot] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [emailAvailability, setEmailAvailability] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [error, setError] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // OTP Verification State
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [otpValue, setOtpValue] = useState('');
  const [otpStatus, setOtpStatus] = useState<'idle' | 'verifying' | 'verified' | 'error'>('idle');
  const [expiryLeft, setExpiryLeft] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [unlockPending, setUnlockPending] = useState<{
    token: string;
    user: User;
    workspace?: Workspace | null;
  } | null>(null);

  const [changingEmail, setChangingEmail] = useState(false);
  const [replacementEmail, setReplacementEmail] = useState('');
  const [changingSubmitting, setChangingSubmitting] = useState(false);

  const formStartedAtRef = useRef<number>(Date.now());
  const debouncedEmail = useDebounce(email, 320);
  const { register, verifyOtp, resendOtp, changeRegistrationEmail, finalizeDeferredSession } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  // Live duplicate-email check on debounced valid email
  useEffect(() => {
    const clean = debouncedEmail.trim().toLowerCase();
    if (!clean || !isValidEmail(clean)) {
      setEmailAvailability('idle');
      return;
    }
    const ctrl = new AbortController();
    setEmailAvailability('checking');
    fetch(`/api/v1/auth/check-email?email=${encodeURIComponent(clean)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { available?: boolean } | null) => {
        if (!data) return;
        setEmailAvailability(data.available ? 'available' : 'taken');
        if (data.available === false) {
          setFieldErrors((p) => ({
            ...p,
            email: 'This email is already registered. Sign in instead or use another email.',
          }));
        }
      })
      .catch(() => {
        setEmailAvailability('idle');
      });
    return () => ctrl.abort();
  }, [debouncedEmail]);

  useEffect(() => {
    if (step !== 'otp' || !challenge) return;
    const timer = window.setInterval(() => {
      setExpiryLeft((s) => Math.max(0, s - 1));
      setResendCooldown((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, challenge]);

  const validateFieldLive = (field: string, value: string, extra?: { pw?: string }) => {
    setFieldErrors((prev) => {
      const next = { ...prev };
      if (field === 'fullName') {
        if (value.trim().length < 2) next.fullName = 'Full name must be at least 2 characters.';
        else delete next.fullName;
      } else if (field === 'workspaceName') {
        if (value.trim().length > 0 && value.trim().length < 2) {
          next.workspaceName = 'Workspace name must be at least 2 characters.';
        } else {
          delete next.workspaceName;
        }
      } else if (field === 'email') {
        if (!value.trim()) next.email = 'Work email is required.';
        else if (!isValidEmail(value)) next.email = 'Enter a valid email address.';
        else delete next.email;
      } else if (field === 'password') {
        const msg = validatePasswordStrength(value);
        if (msg) next.password = msg;
        else delete next.password;
      } else if (field === 'confirmPassword') {
        const basePw = extra?.pw ?? password;
        if (!value) next.confirmPassword = 'Confirm your password.';
        else if (value !== basePw) next.confirmPassword = 'Passwords do not match.';
        else delete next.confirmPassword;
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setTouched({ fullName: true, workspaceName: true, email: true, password: true, confirmPassword: true });

    const check = validateRegisterForm({
      fullName,
      companyName: workspaceName,
      email,
      password,
      confirmPassword,
      acceptLegal,
      honeypot,
    });
    if (!check.valid) {
      setFieldErrors(check.errors);
      if (check.errors._form) setError(check.errors._form);
      return;
    }

    if (emailAvailability === 'taken') {
      setFieldErrors((p) => ({ ...p, email: 'This email is already registered. Please sign in.' }));
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    trackCtaClick('register_submit', '/register');
    try {
      const challengeRes = await register({
        full_name: fullName.trim(),
        workspace_name: workspaceName.trim() || undefined,
        company_name: workspaceName.trim() || undefined,
        email: email.trim(),
        password,
        confirm_password: confirmPassword,
        remember_me: rememberMe,
        website_url: honeypot,
        form_started_at: formStartedAtRef.current,
      });

      setChallenge(challengeRes);
      setOtpValue('');
      setOtpStatus('idle');
      setExpiryLeft(challengeRes.expires_in_seconds);
      setResendCooldown(challengeRes.resend_cooldown_seconds);
      setStep('otp');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Unable to initiate workspace verification.');
    } finally {
      setSubmitting(false);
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
        purpose: 'register_workspace',
        remember_me: rememberMe,
        trust_device: trustDevice,
        deferSessionState: true,
      });

      setOtpStatus('verified');
      if (res.authenticated && res.access_token && res.user) {
        setUnlockPending({
          token: res.access_token,
          user: res.user,
          workspace: res.workspace,
        });
      }
    } catch (err) {
      setOtpStatus('error');
      setError(err instanceof ApiError ? err.detail : 'Unable to verify code.');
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
      setStatusNote('New 6-digit verification code sent to your email address.');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Unable to resend verification code.');
    }
  };

  const handleChangeRegistrationEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    const cleanNext = replacementEmail.trim().toLowerCase();
    if (!isValidEmail(cleanNext)) {
      setError('Enter a valid email address.');
      return;
    }
    setError('');
    setStatusNote('');
    setChangingSubmitting(true);
    try {
      const nextChallenge = await changeRegistrationEmail(challenge.challenge_token, cleanNext);
      setEmail(cleanNext);
      setChallenge(nextChallenge);
      setOtpValue('');
      setOtpStatus('idle');
      setExpiryLeft(nextChallenge.expires_in_seconds);
      setResendCooldown(nextChallenge.resend_cooldown_seconds);
      setChangingEmail(false);
      setStatusNote('Prior challenge invalidated. New verification code sent to your updated email.');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Unable to update registration email.');
    } finally {
      setChangingSubmitting(false);
    }
  };

  const pwStrength = getPasswordStrength(password);
  const formatTimer = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div className="min-h-screen bg-[#F5F5F3] dark:bg-[#101010] text-[#171717] dark:text-[#F5F5F5] flex flex-col justify-between p-5 sm:p-10 theme-surface">
      <FaceIdUnlockOverlay
        open={Boolean(unlockPending)}
        label="Workspace Created & Verified"
        sublabel="Provisioning encrypted treasury workspace…"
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
        <div className="aurelis-card relative overflow-hidden rounded-[18px] p-6 sm:p-8 shadow-sm">
          <div className="aurelis-accent-hairline" aria-hidden="true" />
          <AnimatePresence mode="wait" initial={false}>
            {step === 'form' ? (
              <motion.div
                key="reg-form"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={{ duration: 0.2 }}
              >
                <StepProgress
                  className="mb-5"
                  steps={[
                    { id: 'details', label: 'Workspace Details', description: 'Complete your identity and workspace profile to receive a 6-digit confirmation code.' },
                    { id: 'verify', label: 'Email OTP' },
                  ]}
                  currentIndex={0}
                />
                <span className="block text-[11px] font-semibold text-[#8E744B] dark:text-[#B69B70] mb-1.5">
                  Financial Management Platform
                </span>
                <h1 className="text-2xl font-semibold tracking-tight">Create Auvrenta Workspace</h1>
                <p className="text-sm text-[#636363] dark:text-[#A3A3A3] mt-1.5 max-w-prose">
                  Clarity in Finance. Confidence in Every Decision.
                </p>
                <p className="text-xs text-[#737373] dark:text-[#929292] mt-0.5">
                  A unified financial workspace.
                </p>

                {error && (
                  <div
                    role="alert"
                    className="mt-5 rounded-xl border border-[#B83232]/30 bg-[#B83232]/10 px-3.5 py-2.5 text-xs font-medium text-[#B83232] dark:text-[#F07878]"
                  >
                    {error}
                  </div>
                )}

                <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-4">
                  <div className="sr-only" aria-hidden="true">
                    <label htmlFor="reg-website-url">Website URL</label>
                    <input
                      id="reg-website-url"
                      name="website_url"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor="reg-name" required>
                      Full Name
                    </FieldLabel>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      aria-invalid={Boolean(fieldErrors.fullName)}
                      value={fullName}
                      onBlur={() => {
                        setTouched((t) => ({ ...t, fullName: true }));
                        validateFieldLive('fullName', fullName);
                      }}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (touched.fullName || fieldErrors.fullName) validateFieldLive('fullName', e.target.value);
                      }}
                      placeholder="Jordan Blake"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                    />
                    <FieldError message={fieldErrors.fullName} />
                  </div>

                  <div>
                    <FieldLabel htmlFor="reg-workspace" optional>
                      Workspace / Organization Name
                    </FieldLabel>
                    <input
                      id="reg-workspace"
                      type="text"
                      aria-invalid={Boolean(fieldErrors.workspaceName)}
                      value={workspaceName}
                      onBlur={() => {
                        setTouched((t) => ({ ...t, workspaceName: true }));
                        validateFieldLive('workspaceName', workspaceName);
                      }}
                      onChange={(e) => {
                        setWorkspaceName(e.target.value);
                        if (touched.workspaceName || fieldErrors.workspaceName) {
                          validateFieldLive('workspaceName', e.target.value);
                        }
                      }}
                      placeholder="Blake Capital Advisors"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                    />
                    <FieldError message={fieldErrors.workspaceName} />
                  </div>

                  <div>
                    <FieldLabel
                      htmlFor="reg-email"
                      required
                      rightSlot={
                        emailAvailability === 'available' && !fieldErrors.email ? (
                          <span className="text-[11px] font-medium text-[#186F50] dark:text-[#54C99A] inline-flex items-center gap-1">
                            <Check className="w-3 h-3" /> Available
                          </span>
                        ) : null
                      }
                    >
                      Work Email
                    </FieldLabel>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      aria-invalid={Boolean(fieldErrors.email)}
                      value={email}
                      onBlur={() => {
                        setTouched((t) => ({ ...t, email: true }));
                        validateFieldLive('email', email);
                      }}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (touched.email || fieldErrors.email) validateFieldLive('email', e.target.value);
                      }}
                      placeholder="jordan@company.com"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                    />
                    <FieldError message={fieldErrors.email} />
                  </div>

                  <div>
                    <FieldLabel htmlFor="reg-password" required>
                      Password
                    </FieldLabel>
                    <div className="relative">
                      <input
                        id="reg-password"
                        type={showPass ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        aria-invalid={Boolean(fieldErrors.password)}
                        value={password}
                        onBlur={() => {
                          setTouched((t) => ({ ...t, password: true }));
                          validateFieldLive('password', password);
                        }}
                        onChange={(e) => {
                          const v = e.target.value;
                          setPassword(v);
                          if (touched.password || fieldErrors.password) validateFieldLive('password', v);
                          if (touched.confirmPassword || confirmPassword) {
                            validateFieldLive('confirmPassword', confirmPassword, { pw: v });
                          }
                        }}
                        placeholder="8+ chars with letters & numbers"
                        className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 pr-11 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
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
                    {password && (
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
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          Strength: <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">{pwStrength.label}</span>
                        </p>
                      </div>
                    )}
                    <FieldError message={fieldErrors.password} />
                  </div>

                  <div>
                    <FieldLabel htmlFor="reg-confirm-password" required>
                      Confirm Password
                    </FieldLabel>
                    <input
                      id="reg-confirm-password"
                      type="password"
                      required
                      autoComplete="new-password"
                      aria-invalid={Boolean(fieldErrors.confirmPassword)}
                      value={confirmPassword}
                      onBlur={() => {
                        setTouched((t) => ({ ...t, confirmPassword: true }));
                        validateFieldLive('confirmPassword', confirmPassword);
                      }}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (touched.confirmPassword || fieldErrors.confirmPassword) {
                          validateFieldLive('confirmPassword', e.target.value);
                        }
                      }}
                      placeholder="Re-enter password"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                    />
                    <FieldError message={fieldErrors.confirmPassword} />
                  </div>

                  <div className="space-y-2 pt-0.5">
                    <label className="flex items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="rounded border-[#E6E6E3] dark:border-[#303030] accent-[#171717]"
                      />
                      <span>Keep session active on this browser (30 days)</span>
                    </label>
                    <label className="flex items-start gap-2.5 text-xs text-[#636363] dark:text-[#A3A3A3] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptLegal}
                        onChange={(e) => {
                          setAcceptLegal(e.target.checked);
                          if (fieldErrors.acceptLegal) setFieldErrors((p) => ({ ...p, acceptLegal: '' }));
                        }}
                        className="mt-0.5 rounded border-[#E6E6E3] dark:border-[#303030]"
                      />
                      <span>
                        I agree to the{' '}
                        <Link to="/terms" className="underline text-[#171717] dark:text-white font-medium">
                          Terms &amp; Conditions
                        </Link>{' '}
                        and{' '}
                        <Link to="/privacy" className="underline text-[#171717] dark:text-white font-medium">
                          Privacy Policy
                        </Link>
                        .
                      </span>
                    </label>
                    {fieldErrors.acceptLegal && (
                      <p className="mt-1 text-xs font-medium text-[#B83232] dark:text-[#F07878]">{fieldErrors.acceptLegal}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] py-2.5 px-5 text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition-opacity btn-tactile"
                  >
                    <span>{submitting ? 'Sending verification code…' : 'Continue to Email Verification'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <p className="mt-6 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                  Already registered?{' '}
                  <Link to="/login" className="font-medium text-[#171717] dark:text-[#F5F5F5] underline underline-offset-4">
                    Sign in
                  </Link>
                </p>
              </motion.div>
            ) : (
              <motion.div
                key="reg-otp"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.22 }}
                className="space-y-4"
              >
                <StepProgress
                  steps={[
                    { id: 'details', label: 'Workspace Details' },
                    { id: 'verify', label: 'Email OTP', description: 'Enter the 6-digit code sent to confirm your email (expires & deleted after 5–10 minutes).' },
                  ]}
                  currentIndex={1}
                  onBack={() => {
                    setStep('form');
                    setError('');
                    setOtpValue('');
                  }}
                  backLabel="Edit details"
                />

                <FocusStage active={otpStatus !== 'verified'} className="p-4 border border-[#E6E6E3] dark:border-[#303030] space-y-4">
                  <div>
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-[#186F50] dark:text-[#54C99A] mb-1.5">
                      <Mail className="w-4 h-4" />
                      <span>Verify Your Email</span>
                    </div>
                    <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Activate your workspace</h1>
                    <p className="text-sm text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-prose">
                      {challenge?.message || 'Verification code sent to your email address.'}{' '}
                      Sent to{' '}
                      <span className="font-medium text-[#171717] dark:text-[#F5F5F5]">
                        {challenge?.email_masked || challenge?.masked_email}
                      </span>
                      .{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setReplacementEmail(email);
                          setChangingEmail((v) => !v);
                          setError('');
                        }}
                        className="font-medium text-[#171717] dark:text-[#F5F5F5] underline underline-offset-4 hover:opacity-80"
                      >
                        {changingEmail ? 'Cancel' : 'Change email'}
                      </button>
                    </p>
                  </div>

                  {changingEmail && (
                    <form
                      noValidate
                      onSubmit={handleChangeRegistrationEmail}
                      className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] p-3 space-y-2.5"
                    >
                      <label htmlFor="change-reg-email" className="block text-xs font-medium text-[#171717] dark:text-[#F5F5F5]">
                        New verification email address
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id="change-reg-email"
                          type="email"
                          required
                          value={replacementEmail}
                          onChange={(e) => setReplacementEmail(e.target.value)}
                          placeholder="name@company.com"
                          className="flex-1 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
                        />
                        <button
                          type="submit"
                          disabled={changingSubmitting}
                          className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
                        >
                          {changingSubmitting ? 'Sending…' : 'Send new code'}
                        </button>
                      </div>
                    </form>
                  )}

                  {challenge && (
                    <DevPreviewMailbox
                      deliveryChannel={challenge.delivery_channel}
                      deliveryNotice={challenge.delivery_notice}
                      recipientEmail={email}
                      challengeToken={challenge.challenge_token}
                      purpose={challenge.purpose}
                      onUseCode={(code) => {
                        setOtpValue(code);
                        void handleVerifyOtp(code);
                      }}
                    />
                  )}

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

                  <label className="flex items-center gap-2 text-xs text-[#636363] dark:text-[#A3A3A3] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={trustDevice}
                      onChange={(e) => setTrustDevice(e.target.checked)}
                      className="rounded border-[#E6E6E3] dark:border-[#303030] accent-[#171717]"
                    />
                    <span>Trust this browser for 30 days</span>
                  </label>

                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={otpStatus === 'verifying' || otpValue.replace(/\D/g, '').length < 6}
                      aria-describedby={otpValue.replace(/\D/g, '').length < 6 ? 'reg-otp-verify-hint' : undefined}
                      onClick={() => void handleVerifyOtp()}
                      className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] py-2.5 px-5 text-sm font-semibold hover:opacity-90 disabled:opacity-55 btn-tactile"
                    >
                      <span>{otpStatus === 'verifying' ? 'Provisioning Workspace…' : 'Verify & Activate Workspace'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    {otpValue.replace(/\D/g, '').length < 6 && (
                      <DisabledHint
                        id="reg-otp-verify-hint"
                        reason={`Enter all 6 verification digits above (${6 - otpValue.replace(/\D/g, '').length} remaining) to activate your workspace.`}
                      />
                    )}
                  </div>
                </FocusStage>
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
