import { emailProviderBreaker, fetchWithTimeout } from './resilience.ts';

export type OtpEmailPurpose = 'register_workspace' | 'login' | 'forgot_password';

export type EmailDeliveryChannel = 'resend' | 'brevo' | 'sendgrid' | 'webhook' | 'dev_mailbox' | 'unconfigured';

export interface TransactionalEmailResult {
  ok: boolean;
  configured: boolean;
  channel: EmailDeliveryChannel;
  notice: string;
  error?: string;
  provider_message_id?: string;
  http_status?: number;
}

export interface EmailEnvCheck {
  key: string;
  label: string;
  present: boolean;
  required: boolean;
  note: string;
}

export interface EmailDeliveryStatus {
  configured: boolean;
  provider: EmailDeliveryChannel;
  is_production: boolean;
  sender_name: string;
  sender_address: string;
  sender_is_placeholder: boolean;
  reply_to_configured: boolean;
  otp_store: 'redis' | 'sqlite' | 'memory';
  redis_required: boolean;
  otp_expiry_seconds: number;
  otp_max_attempts: number;
  otp_resend_cooldown_seconds: number;
  env_checks: EmailEnvCheck[];
}

export interface DevOutboxMessage {
  id: string;
  to: string;
  subject: string;
  purpose: OtpEmailPurpose | 'security_alert' | 'risk_alert';
  otpCode?: string;
  textPreview?: string;
  workspaceName?: string;
  createdAt: string;
  expiresAt?: string;
}

const MAX_DEV_OUTBOX = 25;
const devOutbox: DevOutboxMessage[] = [];

const PLACEHOLDER_API_KEYS = new Set([
  'replace_with_real_provider_key',
  'your_resend_api_key',
  're_placeholder',
]);

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

function getEmailProviderApiKey(): string {
  const raw = (
    process.env.EMAIL_API_KEY ||
    process.env.EMAIL_PROVIDER_API_KEY ||
    process.env.RESEND_API_KEY ||
    process.env.BREVO_API_KEY ||
    process.env.SENDGRID_API_KEY ||
    ''
  ).trim();
  if (!raw || PLACEHOLDER_API_KEYS.has(raw)) return '';
  return raw;
}

function resolveEmailProvider(apiKey: string): string {
  const explicit = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  if (explicit) return explicit;
  if (apiKey) {
    if (Boolean(process.env.BREVO_API_KEY?.trim()) || apiKey.startsWith('xkeysib-')) {
      return 'brevo';
    }
    if (Boolean(process.env.SENDGRID_API_KEY?.trim()) || apiKey.startsWith('SG.')) {
      return 'sendgrid';
    }
    if (Boolean(process.env.RESEND_API_KEY?.trim()) || apiKey.startsWith('re_')) {
      return 'resend';
    }
  }
  return isProductionEnv() ? '' : 'console';
}

let loggedUnconfiguredEmailWarning = false;
function noteUnconfiguredEmailOnce(): void {
  if (!loggedUnconfiguredEmailWarning && isProductionEnv()) {
    loggedUnconfiguredEmailWarning = true;
    console.warn(
      '[Auvrenta Email] Transactional email provider is not configured in production. Set RESEND_API_KEY, BREVO_API_KEY, SENDGRID_API_KEY (or EMAIL_PROVIDER + EMAIL_API_KEY / EMAIL_WEBHOOK_URL) and EMAIL_FROM_ADDRESS in server environment variables.'
    );
  }
}

function getSenderConfig(): {
  fromName: string;
  fromEmail: string;
  fromHeader: string;
  replyTo?: string;
} {
  const defaultName = (process.env.EMAIL_FROM_NAME || 'AUVRENTA').trim();
  const rawFrom = (process.env.EMAIL_FROM_ADDRESS || 'verify@your-verified-domain.com').trim();
  const bracketMatch = rawFrom.match(/^(.*?)<\s*([^>]+)\s*>$/);
  const fromName = bracketMatch ? bracketMatch[1].trim() || defaultName : defaultName;
  const fromEmail = bracketMatch ? bracketMatch[2].trim() : rawFrom;
  const fromHeader = rawFrom.includes('<') ? rawFrom : `${fromName} <${fromEmail}>`;
  const replyToRaw = (process.env.EMAIL_REPLY_TO || '').trim();
  const replyTo = replyToRaw && !replyToRaw.includes('your-verified-domain.com') ? replyToRaw : undefined;
  return { fromName, fromEmail, fromHeader, replyTo };
}

function isAllowedWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function supersedeDevOutboxOtp(email: string, purpose: OtpEmailPurpose): void {
  if (isProductionEnv()) return;
  const normalized = email.trim().toLowerCase();
  for (let i = devOutbox.length - 1; i >= 0; i--) {
    if (devOutbox[i].to.toLowerCase() === normalized && devOutbox[i].purpose === purpose) {
      devOutbox.splice(i, 1);
    }
  }
}

export function purgeExpiredDevOutboxMessages(nowMs = Date.now()): void {
  if (isProductionEnv()) return;
  for (let i = devOutbox.length - 1; i >= 0; i--) {
    const exp = devOutbox[i].expiresAt;
    if (exp && Date.parse(exp) <= nowMs) {
      devOutbox.splice(i, 1);
    }
  }
}

export function recordDevOutboxMessage(msg: DevOutboxMessage): void {
  if (isProductionEnv()) return;
  purgeExpiredDevOutboxMessages();
  devOutbox.unshift(msg);
  if (devOutbox.length > MAX_DEV_OUTBOX) {
    devOutbox.length = MAX_DEV_OUTBOX;
  }
}

export function listDevOutboxMessages(emailFilter?: string): DevOutboxMessage[] {
  if (isProductionEnv()) return [];
  purgeExpiredDevOutboxMessages();
  const normalized = emailFilter?.trim().toLowerCase();
  if (!normalized) return [...devOutbox];
  return devOutbox.filter((m) => m.to.toLowerCase() === normalized);
}

export function clearDevOutboxMessages(): void {
  devOutbox.length = 0;
}

export function buildOtpEmailTemplates(params: {
  recipientName: string;
  recipientEmail: string;
  otpCode: string;
  purpose: OtpEmailPurpose;
  workspaceName?: string;
  expiryMinutes: number;
}): { subject: string; html: string; text: string } {
  const safeOtp = escapeHtml(params.otpCode.trim());
  const expiryMinutes = Math.max(1, Math.round(params.expiryMinutes));

  const subjectByPurpose: Record<OtpEmailPurpose, string> = {
    register_workspace: 'Verify your email — AUVRENTA',
    login: 'Your sign-in verification code — AUVRENTA',
    forgot_password: 'Your password reset code — AUVRENTA',
  };

  const subject = subjectByPurpose[params.purpose];

  if (params.purpose === 'register_workspace') {
    const text = [
      'Hello,',
      '',
      'Welcome to AUVRENTA.',
      '',
      'Use the verification code below to verify your email address and continue creating your workspace.',
      '',
      'YOUR VERIFICATION CODE:',
      '',
      params.otpCode.trim(),
      '',
      `This code expires in ${expiryMinutes} minutes.`,
      '',
      'For your security:',
      '- Do not share this code with anyone.',
      '- AUVRENTA will never ask you to disclose your OTP over a phone call or chat.',
      '- If you did not request this code, you can safely ignore this email.',
      '',
      'Clarity in Finance. Confidence in Every Decision.',
      'A unified financial workspace.',
      '',
      'AUVRENTA Security Team',
    ].join('\n');

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#F5F5F3;color:#171717;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E6E6E3;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:28px 28px 20px;border-bottom:1px solid #E6E6E3;">
        <div style="font-size:15px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#171717;">AUVRENTA</div>
        <div style="font-size:10px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:#636363;margin-top:3px;">Financial Management Platform</div>
        <div style="font-size:12px;color:#636363;margin-top:8px;">Clarity in Finance. Confidence in Every Decision.</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#171717;">Hello,</p>
        <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#404040;">Welcome to AUVRENTA.</p>
        <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#404040;">Use the verification code below to verify your email address and continue creating your workspace.</p>
        <div style="background:#F5F5F3;color:#171717;border-radius:14px;padding:22px 24px;text-align:center;margin:0 0 22px;border:1px solid #E6E6E3;">
          <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#636363;margin-bottom:8px;">YOUR VERIFICATION CODE</div>
          <div style="font-family:'SFMono-Regular',Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:0.24em;color:#171717;">${safeOtp}</div>
          <div style="font-size:12px;color:#636363;margin-top:10px;">This code expires in ${expiryMinutes} minutes.</div>
        </div>
        <p style="margin:0 0 8px;font-size:12px;font-weight:600;color:#404040;">For your security:</p>
        <ul style="margin:0 0 18px;padding-left:18px;font-size:12px;line-height:1.6;color:#636363;">
          <li>Do not share this code with anyone.</li>
          <li>AUVRENTA will never ask you to disclose your OTP over a phone call or chat.</li>
          <li>If you did not request this code, you can safely ignore this email.</li>
        </ul>
        <p style="margin:0 0 6px;font-size:12px;color:#636363;">Clarity in Finance. Confidence in Every Decision. A unified financial workspace.</p>
        <p style="margin:0;font-size:12px;font-weight:600;color:#171717;">AUVRENTA Security Team</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return { subject, html, text };
  }

  const introLine =
    params.purpose === 'login'
      ? 'A sign-in verification request was made for your AUVRENTA account.'
      : 'A password recovery verification request was made for your AUVRENTA account.';
  const actionLine =
    params.purpose === 'login'
      ? 'Use the following code to complete your sign-in:'
      : 'Use the following code to continue resetting your password:';
  const warningLine =
    params.purpose === 'login'
      ? 'If you did not attempt to sign in, do not share this code. Consider reviewing your account security.'
      : 'If you did not attempt to reset your password, do not share this code. Consider reviewing your account security.';

  const text = [
    'Hello,',
    '',
    introLine,
    '',
    actionLine,
    '',
    'YOUR VERIFICATION CODE:',
    '',
    params.otpCode.trim(),
    '',
    `This code expires in ${expiryMinutes} minutes.`,
    '',
    warningLine,
    '',
    'Clarity in Finance. Confidence in Every Decision.',
    'A unified financial workspace.',
    '',
    'AUVRENTA Security Team',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#F5F5F3;color:#171717;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E6E6E3;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:28px 28px 20px;border-bottom:1px solid #E6E6E3;">
        <div style="font-size:15px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#171717;">AUVRENTA</div>
        <div style="font-size:10px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:#636363;margin-top:3px;">Financial Management Platform</div>
        <div style="font-size:12px;color:#636363;margin-top:8px;">Clarity in Finance. Confidence in Every Decision.</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#171717;">Hello,</p>
        <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#404040;">${escapeHtml(introLine)}</p>
        <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#404040;">${escapeHtml(actionLine)}</p>
        <div style="background:#F5F5F3;color:#171717;border-radius:14px;padding:22px 24px;text-align:center;margin:0 0 22px;border:1px solid #E6E6E3;">
          <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#636363;margin-bottom:8px;">YOUR VERIFICATION CODE</div>
          <div style="font-family:'SFMono-Regular',Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:0.24em;color:#171717;">${safeOtp}</div>
          <div style="font-size:12px;color:#636363;margin-top:10px;">This code expires in ${expiryMinutes} minutes.</div>
        </div>
        <p style="margin:0 0 18px;font-size:12px;line-height:1.6;color:#636363;">${escapeHtml(warningLine)}</p>
        <p style="margin:0 0 6px;font-size:12px;color:#636363;">Clarity in Finance. Confidence in Every Decision. A unified financial workspace.</p>
        <p style="margin:0;font-size:12px;font-weight:600;color:#171717;">AUVRENTA Security Team</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

export async function sendOtpEmail(params: {
  recipientName: string;
  recipientEmail: string;
  otpCode: string;
  purpose: OtpEmailPurpose;
  workspaceName?: string;
  expirySeconds: number;
  expiresAtIso: string;
  diagnosticTest?: boolean;
}): Promise<TransactionalEmailResult> {
  const apiKey = getEmailProviderApiKey();
  const provider = resolveEmailProvider(apiKey);
  const { fromName, fromEmail, fromHeader, replyTo } = getSenderConfig();
  const expiryMinutes = Math.max(1, Math.round(params.expirySeconds / 60));

  const template = params.diagnosticTest
    ? (() => {
        const subject = 'AUVRENTA Diagnostic Test — Email & OTP Dispatcher';
        const safeName = escapeHtml(params.recipientName || 'Administrator');
        const safeProvider = escapeHtml(provider || 'dev_mailbox');
        const ts = new Date().toISOString();
        const text = [
          `Hello ${params.recipientName || 'Administrator'},`,
          '',
          'This is a diagnostic test email from AUVRENTA Financial.',
          'Your transactional email and 6-digit OTP dispatcher pipeline is functioning properly.',
          '',
          `Active provider: ${provider || 'dev_mailbox'}`,
          `Timestamp: ${ts}`,
          '',
          'No sign-in action is required. This message does not contain a live verification code.',
        ].join('\n');
        const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:24px;background:#F5F5F3;color:#171717;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E6E6E3;border-radius:16px;overflow:hidden;"><tr><td style="padding:24px 28px;border-bottom:1px solid #E6E6E3;"><div style="font-size:15px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;">AUVRENTA</div><div style="font-size:11px;color:#636363;margin-top:4px;">Transactional Email &amp; OTP Dispatcher Check</div></td></tr><tr><td style="padding:28px;"><p style="margin:0 0 12px;font-size:14px;">Hello ${safeName},</p><p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#404040;">Your transactional email and 6-digit OTP dispatcher pipeline responded successfully.</p><div style="background:#F5F5F3;border:1px solid #E6E6E3;border-radius:12px;padding:16px 18px;font-size:12px;color:#404040;margin:0 0 16px;"><div><strong>Active Provider:</strong> ${safeProvider}</div><div style="margin-top:4px;"><strong>Dispatched At:</strong> ${escapeHtml(ts)}</div></div><p style="margin:0;font-size:12px;color:#636363;">No sign-in action is required. This message does not contain a live verification code.</p></td></tr></table></body></html>`;
        return { subject, html, text };
      })()
    : buildOtpEmailTemplates({
        recipientName: params.recipientName,
        recipientEmail: params.recipientEmail,
        otpCode: params.otpCode,
        purpose: params.purpose,
        workspaceName: params.workspaceName,
        expiryMinutes,
      });

  if (provider === 'resend' && apiKey) {
    try {
      const response = await emailProviderBreaker.execute(() =>
        fetchWithTimeout(
          'https://api.resend.com/emails',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: fromHeader,
              to: [params.recipientEmail],
              ...(replyTo ? { reply_to: replyTo } : {}),
              subject: template.subject,
              html: template.html,
              text: template.text,
            }),
          },
          8000
        )
      );

      if (!response.ok) {
        console.warn(`[Auvrenta Email] Resend rejected OTP delivery with HTTP ${response.status}.`);
        return {
          ok: false,
          configured: true,
          channel: 'resend',
          http_status: response.status,
          notice: "We couldn't send your verification code. Please try again.",
          error: "We couldn't send your verification code. Please try again.",
        };
      }
      let msgId = '';
      try {
        const json = (await response.json()) as { id?: string };
        msgId = typeof json?.id === 'string' ? json.id : '';
      } catch {
        // optional id
      }
      return {
        ok: true,
        configured: true,
        channel: 'resend',
        http_status: response.status,
        provider_message_id: msgId,
        notice: 'Verification code sent to your email address.',
      };
    } catch {
      return {
        ok: false,
        configured: true,
        channel: 'resend',
        notice: "We couldn't send your verification code. Please try again.",
        error: "We couldn't send your verification code. Please try again.",
      };
    }
  }

  if (provider === 'brevo' && apiKey) {
    try {
      const response = await emailProviderBreaker.execute(() =>
        fetchWithTimeout(
          'https://api.brevo.com/v3/smtp/email',
          {
            method: 'POST',
            headers: {
              'api-key': apiKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              sender: { name: fromName, email: fromEmail },
              to: [{ email: params.recipientEmail, name: params.recipientName || params.recipientEmail }],
              ...(replyTo ? { replyTo: { email: replyTo } } : {}),
              subject: template.subject,
              htmlContent: template.html,
              textContent: template.text,
            }),
          },
          8000
        )
      );

      if (!response.ok) {
        console.warn(`[Auvrenta Email] Brevo rejected OTP delivery with HTTP ${response.status}.`);
        return {
          ok: false,
          configured: true,
          channel: 'brevo',
          http_status: response.status,
          notice: "We couldn't send your verification code. Please try again.",
          error: "We couldn't send your verification code. Please try again.",
        };
      }
      let msgId = '';
      try {
        const json = (await response.json()) as { messageId?: string };
        msgId = typeof json?.messageId === 'string' ? json.messageId : '';
      } catch {
        // optional id
      }
      return {
        ok: true,
        configured: true,
        channel: 'brevo',
        http_status: response.status,
        provider_message_id: msgId,
        notice: 'Verification code sent to your email address.',
      };
    } catch {
      return {
        ok: false,
        configured: true,
        channel: 'brevo',
        notice: "We couldn't send your verification code. Please try again.",
        error: "We couldn't send your verification code. Please try again.",
      };
    }
  }

  if (provider === 'sendgrid' && apiKey) {
    try {
      const response = await emailProviderBreaker.execute(() =>
        fetchWithTimeout(
          'https://api.sendgrid.com/v3/mail/send',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              personalizations: [
                {
                  to: [{ email: params.recipientEmail, name: params.recipientName || undefined }],
                },
              ],
              from: { email: fromEmail, name: fromName },
              ...(replyTo ? { reply_to: { email: replyTo } } : {}),
              subject: template.subject,
              content: [
                { type: 'text/plain', value: template.text },
                { type: 'text/html', value: template.html },
              ],
            }),
          },
          8000
        )
      );

      if (!response.ok) {
        console.warn(`[Auvrenta Email] SendGrid rejected OTP delivery with HTTP ${response.status}.`);
        return {
          ok: false,
          configured: true,
          channel: 'sendgrid',
          http_status: response.status,
          notice: "We couldn't send your verification code. Please try again.",
          error: "We couldn't send your verification code. Please try again.",
        };
      }
      const msgId = response.headers.get('x-message-id') || '';
      return {
        ok: true,
        configured: true,
        channel: 'sendgrid',
        http_status: response.status,
        provider_message_id: msgId,
        notice: 'Verification code sent to your email address.',
      };
    } catch {
      return {
        ok: false,
        configured: true,
        channel: 'sendgrid',
        notice: "We couldn't send your verification code. Please try again.",
        error: "We couldn't send your verification code. Please try again.",
      };
    }
  }

  if (provider === 'webhook') {
    const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();
    if (!webhookUrl || !isAllowedWebhookUrl(webhookUrl)) {
      return {
        ok: false,
        configured: false,
        channel: 'unconfigured',
        notice: "We couldn't send your verification code. Please try again.",
        error: "We couldn't send your verification code. Please try again.",
      };
    }
    try {
      const response = await emailProviderBreaker.execute(() =>
        fetchWithTimeout(
          webhookUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
            },
            body: JSON.stringify({
              from: fromHeader,
              ...(replyTo ? { reply_to: replyTo } : {}),
              to: params.recipientEmail,
              subject: template.subject,
              html: template.html,
              text: template.text,
              purpose: params.purpose,
            }),
          },
          8000
        )
      );
      if (!response.ok) {
        return {
          ok: false,
          configured: true,
          channel: 'webhook',
          notice: "We couldn't send your verification code. Please try again.",
          error: "We couldn't send your verification code. Please try again.",
        };
      }
      return {
        ok: true,
        configured: true,
        channel: 'webhook',
        notice: 'Verification code sent to your email address.',
      };
    } catch {
      return {
        ok: false,
        configured: true,
        channel: 'webhook',
        notice: "We couldn't send your verification code. Please try again.",
        error: "We couldn't send your verification code. Please try again.",
      };
    }
  }

  if (!isProductionEnv() && (provider === 'console' || provider === '' || !apiKey)) {
    recordDevOutboxMessage({
      id: `dev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      to: params.recipientEmail,
      subject: template.subject,
      purpose: params.purpose,
      otpCode: params.otpCode,
      textPreview: template.text,
      workspaceName: params.workspaceName,
      createdAt: new Date().toISOString(),
      expiresAt: params.expiresAtIso,
    });
    // Never log plaintext OTP codes to stdout/application logs
    console.info(
      `[Auvrenta Dev Email Outbox] Purpose=${params.purpose} Channel=dev_mailbox Expires=${params.expiresAtIso}`
    );
    return {
      ok: true,
      configured: false,
      channel: 'dev_mailbox',
      notice:
        'Preview sandbox active — live email delivery is offline here, so your verification email was placed in the local preview inbox below.',
    };
  }

  noteUnconfiguredEmailOnce();
  return {
    ok: false,
    configured: false,
    channel: 'unconfigured',
    notice:
      'Live email verification is not configured on this server yet. Please use Demo Workspace to explore or ask the administrator to enable email delivery.',
    error:
      'Live email verification is not configured on this server yet. Please use Demo Workspace to explore or ask the administrator to enable email delivery.',
  };
}

export async function sendSecurityAlertEmail(params: {
  recipientName: string;
  recipientEmail: string;
  title: string;
  summary: string;
}): Promise<void> {
  const apiKey = getEmailProviderApiKey();
  const provider = resolveEmailProvider(apiKey);
  const { fromHeader, replyTo } = getSenderConfig();

  if (provider === 'resend' && apiKey) {
    try {
      await emailProviderBreaker.execute(() =>
        fetchWithTimeout(
          'https://api.resend.com/emails',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: fromHeader,
              to: [params.recipientEmail],
              ...(replyTo ? { reply_to: replyTo } : {}),
              subject: `Auvrenta Security Notice: ${params.title}`,
              text: `Hello ${params.recipientName},\n\n${params.summary}\n\nTimestamp: ${new Date().toISOString()}`,
            }),
          },
          8000
        )
      );
    } catch {
      // Best-effort alert notification
    }
    return;
  }

  if (!isProductionEnv()) {
    recordDevOutboxMessage({
      id: `dev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      to: params.recipientEmail,
      subject: `Auvrenta Security Notice: ${params.title}`,
      purpose: 'security_alert',
      createdAt: new Date().toISOString(),
    });
  }
}

export async function sendRiskAlertEmail(params: {
  recipientEmail: string;
  subject: string;
  text: string;
  workspaceName?: string;
}): Promise<{ channel: 'resend' | 'brevo' | 'sendgrid' | 'webhook' | 'dev_mailbox' | 'unconfigured'; ok: boolean; notice: string }> {
  const apiKey = getEmailProviderApiKey();
  const provider = resolveEmailProvider(apiKey);
  const { fromHeader, replyTo } = getSenderConfig();
  const safeHtml = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#F5F5F3;color:#171717;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"><div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E6E6E3;border-radius:16px;padding:28px;"><div style="font-size:13px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:12px;">AUVRENTA Risk Alert</div><pre style="white-space:pre-wrap;font-family:inherit;font-size:13px;line-height:1.6;margin:0;color:#262626;">${escapeHtml(
    params.text
  )}</pre></div></body></html>`;

  if (provider === 'resend' && apiKey) {
    try {
      const response = await emailProviderBreaker.execute(() =>
        fetchWithTimeout(
          'https://api.resend.com/emails',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: fromHeader,
              to: [params.recipientEmail],
              ...(replyTo ? { reply_to: replyTo } : {}),
              subject: params.subject,
              html: safeHtml,
              text: params.text,
            }),
          },
          8000
        )
      );
      if (response.ok) {
        return { channel: 'resend', ok: true, notice: `Alert email sent to ${params.recipientEmail}.` };
      }
      return { channel: 'resend', ok: false, notice: 'Email provider rejected risk alert delivery.' };
    } catch {
      return { channel: 'resend', ok: false, notice: 'Email provider timed out during risk alert delivery.' };
    }
  }

  if (provider === 'webhook') {
    const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();
    if (webhookUrl && isAllowedWebhookUrl(webhookUrl)) {
      try {
        const response = await emailProviderBreaker.execute(() =>
          fetchWithTimeout(
            webhookUrl,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
              },
              body: JSON.stringify({
                from: fromHeader,
                ...(replyTo ? { reply_to: replyTo } : {}),
                to: params.recipientEmail,
                subject: params.subject,
                html: safeHtml,
                text: params.text,
                purpose: 'risk_alert',
              }),
            },
            8000
          )
        );
        if (response.ok) {
          return { channel: 'webhook', ok: true, notice: `Alert email dispatched to ${params.recipientEmail}.` };
        }
      } catch {
        // fall through to failure result
      }
      return { channel: 'webhook', ok: false, notice: 'Email webhook delivery failed.' };
    }
  }

  if (!isProductionEnv()) {
    recordDevOutboxMessage({
      id: `risk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      to: params.recipientEmail,
      subject: params.subject,
      purpose: 'risk_alert',
      textPreview: params.text,
      workspaceName: params.workspaceName,
      createdAt: new Date().toISOString(),
    });
    return {
      channel: 'dev_mailbox',
      ok: true,
      notice: `Preview inbox recorded email for ${params.recipientEmail} (live email provider offline in preview).`,
    };
  }

  return {
    channel: 'unconfigured',
    ok: false,
    notice: 'No transactional email provider configured on this server.',
  };
}

export function getEmailDeliveryStatus(opts: {
  otpStore: 'redis' | 'sqlite' | 'memory';
  redisRequired: boolean;
  otpExpirySeconds: number;
  otpMaxAttempts: number;
  otpResendCooldownSeconds: number;
}): EmailDeliveryStatus {
  const apiKey = getEmailProviderApiKey();
  const rawProvider = resolveEmailProvider(apiKey);
  const { fromName, fromEmail, replyTo } = getSenderConfig();
  const webhookUrlRaw = (process.env.EMAIL_WEBHOOK_URL || '').trim();
  const webhookValid = Boolean(webhookUrlRaw && isAllowedWebhookUrl(webhookUrlRaw));
  const senderIsPlaceholder =
    !fromEmail || fromEmail.toLowerCase().includes('your-verified-domain.com');

  let effectiveProvider: EmailDeliveryChannel = 'unconfigured';
  let configured = false;

  if (rawProvider === 'resend' && apiKey) {
    effectiveProvider = 'resend';
    configured = true;
  } else if (rawProvider === 'brevo' && apiKey) {
    effectiveProvider = 'brevo';
    configured = true;
  } else if (rawProvider === 'sendgrid' && apiKey) {
    effectiveProvider = 'sendgrid';
    configured = true;
  } else if (rawProvider === 'webhook' && webhookValid) {
    effectiveProvider = 'webhook';
    configured = true;
  } else if (!isProductionEnv() && (rawProvider === 'console' || rawProvider === '' || !apiKey)) {
    effectiveProvider = 'dev_mailbox';
    configured = false;
  }

  const hasResendKey = Boolean(
    (process.env.RESEND_API_KEY || '').trim() ||
      ((process.env.EMAIL_API_KEY || process.env.EMAIL_PROVIDER_API_KEY || '').trim().startsWith('re_'))
  );
  const hasBrevoKey = Boolean(
    (process.env.BREVO_API_KEY || '').trim() ||
      ((process.env.EMAIL_API_KEY || process.env.EMAIL_PROVIDER_API_KEY || '').trim().startsWith('xkeysib-'))
  );
  const hasSendGridKey = Boolean(
    (process.env.SENDGRID_API_KEY || '').trim() ||
      ((process.env.EMAIL_API_KEY || process.env.EMAIL_PROVIDER_API_KEY || '').trim().startsWith('SG.'))
  );

  const envChecks: EmailEnvCheck[] = [
    {
      key: 'BREVO_API_KEY',
      label: 'Brevo API Key',
      present: hasBrevoKey,
      required: false,
      note: 'Free tier supports single verified sender emails without a custom domain.',
    },
    {
      key: 'RESEND_API_KEY',
      label: 'Resend API Key',
      present: hasResendKey,
      required: false,
      note: 'Recommended when sending from a verified custom domain.',
    },
    {
      key: 'SENDGRID_API_KEY',
      label: 'SendGrid API Key',
      present: hasSendGridKey,
      required: false,
      note: 'Supports verified single senders and domain authentication.',
    },
    {
      key: 'EMAIL_WEBHOOK_URL',
      label: 'HTTPS Email Webhook',
      present: webhookValid,
      required: false,
      note: 'Alternative custom HTTPS relay endpoint (requires EMAIL_PROVIDER=webhook).',
    },
    {
      key: 'EMAIL_FROM_ADDRESS',
      label: 'Verified Sender Address',
      present: !senderIsPlaceholder,
      required: true,
      note: 'Must match the verified sender address or domain in your email provider.',
    },
    {
      key: 'REDIS_URL',
      label: 'Redis OTP Store',
      present: opts.otpStore === 'redis',
      required: false,
      note: 'Optional for single-instance hosting; SQLite atomic OTP storage is active when unset.',
    },
  ];

  return {
    configured,
    provider: effectiveProvider,
    is_production: isProductionEnv(),
    sender_name: fromName,
    sender_address: senderIsPlaceholder ? 'Not set (placeholder)' : fromEmail,
    sender_is_placeholder: senderIsPlaceholder,
    reply_to_configured: Boolean(replyTo),
    otp_store: opts.otpStore,
    redis_required: opts.redisRequired,
    otp_expiry_seconds: opts.otpExpirySeconds,
    otp_max_attempts: opts.otpMaxAttempts,
    otp_resend_cooldown_seconds: opts.otpResendCooldownSeconds,
    env_checks: envChecks,
  };
}

export async function sendTestTransactionalEmail(params: {
  recipientEmail: string;
  recipientName: string;
  workspaceName?: string;
}): Promise<TransactionalEmailResult & { latency_ms: number }> {
  const startedAt = Date.now();
  const result = await sendOtpEmail({
    recipientName: params.recipientName || 'Administrator',
    recipientEmail: params.recipientEmail,
    otpCode: '000000',
    purpose: 'login',
    workspaceName: params.workspaceName,
    expirySeconds: 300,
    expiresAtIso: new Date(startedAt + 300_000).toISOString(),
    diagnosticTest: true,
  });
  const latency_ms = Math.max(1, Date.now() - startedAt);
  if (result.ok && result.channel === 'dev_mailbox') {
    return {
      ...result,
      latency_ms,
      notice:
        'Test email rendered and queued in the local preview sandbox outbox (no live email provider configured in this environment).',
    };
  }
  if (result.ok) {
    return {
      ...result,
      latency_ms,
      notice: `Test verification email dispatched via ${result.channel} to ${params.recipientEmail}.`,
    };
  }
  return {
    ...result,
    latency_ms,
  };
}
