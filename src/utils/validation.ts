export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export interface PasswordStrengthReport {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Empty' | 'Weak' | 'Fair' | 'Strong' | 'Verified';
  hasMinLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  hasSymbolOrUpper: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

export function getPasswordStrength(password: string): PasswordStrengthReport {
  if (!password) {
    return {
      score: 0,
      label: 'Empty',
      hasMinLength: false,
      hasLetter: false,
      hasNumber: false,
      hasSymbolOrUpper: false,
    };
  }
  const hasMinLength = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbolOrUpper = /[A-Z]/.test(password) && /[^A-Za-z0-9]/.test(password);

  let pts = 0;
  if (hasMinLength) pts += 1;
  if (hasLetter) pts += 1;
  if (hasNumber) pts += 1;
  if (password.length >= 12 || hasSymbolOrUpper) pts += 1;

  const score = Math.min(4, Math.max(1, pts)) as 1 | 2 | 3 | 4;
  const label = score === 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Strong' : 'Verified';
  return { score, label, hasMinLength, hasLetter, hasNumber, hasSymbolOrUpper };
}

export function validatePasswordStrength(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password should include both letters and numbers.';
  }
  return null;
}

export function validateOtpInput(otp: string): string | null {
  const clean = otp.replace(/\s+/g, '').trim();
  if (!clean) return 'Enter the 6-digit code sent to your email.';
  if (!/^\d{6}$/.test(clean)) return 'Verification code must contain 6 numeric digits.';
  return null;
}

export function validatePhoneInput(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return 'Phone number is required.';
  if (digits.length < 7 || digits.length > 15) return 'Enter a valid phone number (7–15 digits).';
  return null;
}

export function validateEmailInput(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Email address is required.';
  if (!isValidEmail(trimmed)) {
    return 'Enter a valid email address, such as name@example.com.';
  }
  return null;
}

export function validateLoginForm(input: {
  email: string;
  password: string;
  honeypot?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (input.honeypot && input.honeypot.trim().length > 0) {
    errors._form = 'Automated submission blocked.';
  }
  if (!input.email.trim()) {
    errors.email = 'Work email is required.';
  } else if (!isValidEmail(input.email)) {
    errors.email = 'Enter a valid email address (for example, name@company.com).';
  }
  if (!input.password) {
    errors.password = 'Password is required.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateRegisterForm(input: {
  fullName: string;
  companyName: string;
  email: string;
  password: string;
  confirmPassword?: string;
  acceptLegal: boolean;
  honeypot?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (input.honeypot && input.honeypot.trim().length > 0) {
    errors._form = 'Automated submission blocked.';
  }
  if (input.fullName.trim().length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }
  if (input.companyName.trim().length > 0 && input.companyName.trim().length < 2) {
    errors.companyName = 'Workspace name must be at least 2 characters.';
  }
  if (!input.email.trim()) {
    errors.email = 'Work email is required.';
  } else if (!isValidEmail(input.email)) {
    errors.email = 'Enter a valid email address.';
  }
  const pwErr = validatePasswordStrength(input.password);
  if (pwErr) errors.password = pwErr;
  if (input.confirmPassword !== undefined) {
    if (!input.confirmPassword) {
      errors.confirmPassword = 'Confirm your password.';
    } else if (input.confirmPassword !== input.password) {
      errors.confirmPassword = 'Passwords do not match.';
    }
  }
  if (!input.acceptLegal) {
    errors.acceptLegal = 'Please acknowledge the Privacy Policy and Terms & Conditions.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateSupportTicketForm(input: {
  category: string;
  subject: string;
  description: string;
  honeypot?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (input.honeypot && input.honeypot.trim().length > 0) {
    errors._form = 'Automated submission blocked.';
  }
  if (!input.category.trim()) {
    errors.category = 'Please choose a topic category.';
  }
  if (input.subject.trim().length < 3) {
    errors.subject = 'Subject must be at least 3 characters.';
  }
  if (input.description.trim().length < 8) {
    errors.description = 'Description must be at least 8 characters.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
