import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, Copy, Inbox, MailOpen, RefreshCw, Sparkles } from 'lucide-react';

interface DevOutboxItem {
  id: string;
  to: string;
  subject: string;
  purpose: string;
  otpCode?: string;
  textPreview?: string;
  createdAt: string;
  expiresAt?: string;
}

interface DevPreviewMailboxProps {
  deliveryChannel: string;
  deliveryNotice: string;
  recipientEmail: string;
  challengeToken: string;
  purpose: string;
  onUseCode: (code: string) => void;
}

export function DevPreviewMailbox({
  deliveryChannel,
  deliveryNotice,
  recipientEmail,
  challengeToken,
  purpose,
  onUseCode,
}: DevPreviewMailboxProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<DevOutboxItem | null>(null);
  const [copied, setCopied] = useState(false);
  const [showBody, setShowBody] = useState(false);

  const fetchLatest = useCallback(async () => {
    const cleanEmail = recipientEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/auth/dev-outbox?email=${encodeURIComponent(cleanEmail)}`);
      if (!res.ok) {
        setMessage(null);
        return;
      }
      const data = (await res.json()) as { messages?: DevOutboxItem[] };
      const list = data.messages || [];
      const matched = list.find((m) => m.purpose === purpose && m.otpCode) || list.find((m) => m.otpCode) || null;
      setMessage(matched);
    } catch {
      setMessage(null);
    } finally {
      setLoading(false);
    }
  }, [recipientEmail, purpose]);

  useEffect(() => {
    setCopied(false);
    if (open) {
      void fetchLatest();
    } else {
      setMessage(null);
    }
  }, [challengeToken, recipientEmail, open, fetchLatest]);

  if (deliveryChannel !== 'dev_mailbox') return null;

  const handleToggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      void fetchLatest();
    }
  };

  const handleCopy = async () => {
    if (!message?.otpCode) return;
    try {
      await navigator.clipboard.writeText(message.otpCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission denial
    }
  };

  return (
    <div className="rounded-xl border border-[#8F610C]/25 dark:border-[#E6BD72]/25 bg-[#F5F5F3] dark:bg-[#222222] px-3.5 py-3 text-xs space-y-2.5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2 min-w-0">
          <Inbox className="w-4 h-4 text-[#8F610C] dark:text-[#E6BD72] shrink-0 mt-0.5" />
          <p className="text-[11.5px] leading-relaxed text-[#8F610C] dark:text-[#E6BD72]">
            {deliveryNotice}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          onClick={handleToggle}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-2.5 py-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] transition-colors"
        >
          <MailOpen className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
          <span>{open ? 'Hide preview inbox' : 'Open preview inbox'}</span>
          <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchLatest()}
            aria-label="Refresh preview inbox"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        )}
      </div>

      {open && (
        <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] p-3 space-y-2.5">
          {loading && !message ? (
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Loading verification email…</p>
          ) : message && message.otpCode ? (
            <>
              <div className="space-y-0.5">
                <div className="text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                  {message.subject}
                </div>
                <div className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                  To: <span className="font-medium text-[#171717] dark:text-[#E5E5E5]">{message.to}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2">
                <div className="font-mono-num text-base font-bold tracking-[0.22em] text-[#171717] dark:text-[#F5F5F5] select-all">
                  {message.otpCode}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-2 py-1 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A]"
                  >
                    {copied ? <Check className="w-3 h-3 text-[#186F50] dark:text-[#54C99A]" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUseCode(message.otpCode!)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Fill code</span>
                  </button>
                </div>
              </div>

              {message.textPreview && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowBody((v) => !v)}
                    className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white underline underline-offset-4"
                  >
                    {showBody ? 'Hide email message' : 'View email message'}
                  </button>
                  {showBody && (
                    <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#F5F5F3] dark:bg-[#222222] p-2.5 text-[10.5px] leading-relaxed text-[#636363] dark:text-[#A3A3A3] font-sans border border-[#E6E6E3] dark:border-[#303030]">
                      {message.textPreview}
                    </pre>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              No active verification email found for this address yet. Request a new code if expired.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
