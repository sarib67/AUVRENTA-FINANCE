from __future__ import annotations

import html
from dataclasses import dataclass
from typing import Literal

import httpx

from app.core.config import get_settings

OtpPurpose = Literal["register_workspace", "login", "forgot_password"]

_PLACEHOLDER_KEYS = {
    "",
    "replace_with_real_provider_key",
    "your_resend_api_key",
    "re_placeholder",
}


@dataclass(frozen=True)
class EmailDeliveryResult:
    ok: bool
    provider: str
    error_detail: str = ""


def build_otp_email_content(
    *,
    purpose: OtpPurpose,
    otp_code: str,
    expiry_seconds: int,
) -> tuple[str, str, str]:
    minutes = max(1, round(expiry_seconds / 60))
    safe_otp = html.escape(otp_code.strip())

    if purpose == "register_workspace":
        subject = "Verify your email — AUVRENTA"
        text = "\n".join(
            [
                "Hello,",
                "",
                "Welcome to AUVRENTA.",
                "",
                "Use the verification code below to verify your email address and continue creating your workspace.",
                "",
                "YOUR VERIFICATION CODE:",
                "",
                otp_code.strip(),
                "",
                f"This code expires in {minutes} minutes.",
                "",
                "For your security:",
                "- Do not share this code with anyone.",
                "- AUVRENTA will never ask you to disclose your OTP over a phone call or chat.",
                "- If you did not request this code, you can safely ignore this email.",
                "",
                "Clarity in Finance. Confidence in Every Decision.",
                "A unified financial workspace.",
                "",
                "AUVRENTA Security Team",
            ]
        )
        intro_html = (
            '<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#404040;">Welcome to AUVRENTA.</p>'
            '<p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#404040;">Use the verification code below to verify your email address and continue creating your workspace.</p>'
        )
        footer_note = (
            '<p style="margin:0 0 8px;font-size:12px;font-weight:600;color:#404040;">For your security:</p>'
            '<ul style="margin:0 0 18px;padding-left:18px;font-size:12px;line-height:1.6;color:#636363;">'
            "<li>Do not share this code with anyone.</li>"
            "<li>AUVRENTA will never ask you to disclose your OTP over a phone call or chat.</li>"
            "<li>If you did not request this code, you can safely ignore this email.</li>"
            "</ul>"
        )
    else:
        subject = (
            "Your sign-in verification code — AUVRENTA"
            if purpose == "login"
            else "Your password reset code — AUVRENTA"
        )
        intro_line = (
            "A sign-in verification request was made for your AUVRENTA account."
            if purpose == "login"
            else "A password recovery verification request was made for your AUVRENTA account."
        )
        action_line = (
            "Use the following code to complete your sign-in:"
            if purpose == "login"
            else "Use the following code to continue resetting your password:"
        )
        warning_line = (
            "If you did not attempt to sign in, do not share this code. Consider reviewing your account security."
            if purpose == "login"
            else "If you did not attempt to reset your password, do not share this code. Consider reviewing your account security."
        )
        text = "\n".join(
            [
                "Hello,",
                "",
                intro_line,
                "",
                action_line,
                "",
                "YOUR VERIFICATION CODE:",
                "",
                otp_code.strip(),
                "",
                f"This code expires in {minutes} minutes.",
                "",
                warning_line,
                "",
                "Clarity in Finance. Confidence in Every Decision.",
                "A unified financial workspace.",
                "",
                "AUVRENTA Security Team",
            ]
        )
        intro_html = (
            f'<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#404040;">{html.escape(intro_line)}</p>'
            f'<p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#404040;">{html.escape(action_line)}</p>'
        )
        footer_note = (
            f'<p style="margin:0 0 18px;font-size:12px;line-height:1.6;color:#636363;">{html.escape(warning_line)}</p>'
        )

    html_body = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{html.escape(subject)}</title>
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
        {intro_html}
        <div style="background:#F5F5F3;color:#171717;border-radius:14px;padding:22px 24px;text-align:center;margin:0 0 22px;border:1px solid #E6E6E3;">
          <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#636363;margin-bottom:8px;">YOUR VERIFICATION CODE</div>
          <div style="font-family:'SFMono-Regular',Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:0.24em;color:#171717;">{safe_otp}</div>
          <div style="font-size:12px;color:#636363;margin-top:10px;">This code expires in {minutes} minutes.</div>
        </div>
        {footer_note}
        <p style="margin:0 0 6px;font-size:12px;color:#636363;">Clarity in Finance. Confidence in Every Decision. A unified financial workspace.</p>
        <p style="margin:0;font-size:12px;font-weight:600;color:#171717;">AUVRENTA Security Team</p>
      </td>
    </tr>
  </table>
</body>
</html>"""
    return subject, text, html_body


class TransactionalEmailService:
    async def send_otp_email(
        self,
        *,
        recipient_email: str,
        otp_code: str,
        purpose: OtpPurpose,
        expiry_seconds: int,
    ) -> EmailDeliveryResult:
        settings = get_settings()
        provider = (settings.EMAIL_PROVIDER or "").strip().lower()
        api_key = (settings.EMAIL_API_KEY or "").strip()

        if provider != "resend" or api_key in _PLACEHOLDER_KEYS:
            return EmailDeliveryResult(
                ok=False,
                provider=provider or "unconfigured",
                error_detail="Transactional email provider is not configured.",
            )

        from_name = (settings.EMAIL_FROM_NAME or "AUVRENTA").strip()
        from_addr = (settings.EMAIL_FROM_ADDRESS or "").strip()
        from_header = from_addr if "<" in from_addr else f"{from_name} <{from_addr}>"
        reply_to = (settings.EMAIL_REPLY_TO or "").strip()

        subject, text_body, html_body = build_otp_email_content(
            purpose=purpose,
            otp_code=otp_code,
            expiry_seconds=expiry_seconds,
        )

        payload: dict[str, object] = {
            "from": from_header,
            "to": [recipient_email],
            "subject": subject,
            "text": text_body,
            "html": html_body,
        }
        if reply_to and "your-verified-domain.com" not in reply_to:
            payload["reply_to"] = reply_to

        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                response = await client.post(
                    "https://api.resend.com/emails",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
        except httpx.HTTPError:
            return EmailDeliveryResult(
                ok=False,
                provider="resend",
                error_detail="We couldn't send your verification code. Please try again.",
            )

        if response.status_code < 200 or response.status_code >= 300:
            return EmailDeliveryResult(
                ok=False,
                provider="resend",
                error_detail="We couldn't send your verification code. Please try again.",
            )

        return EmailDeliveryResult(ok=True, provider="resend")


email_service = TransactionalEmailService()
