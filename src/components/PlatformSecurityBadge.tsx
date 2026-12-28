import React, { useEffect, useId, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Lock, ShieldCheck } from 'lucide-react';

interface PlatformSecurityBadgeProps {
  label?: string;
  compact?: boolean;
  placement?: 'top' | 'bottom';
  align?: 'left' | 'center' | 'right';
  className?: string;
}

const ACTIVE_SAFEGUARDS = [
  'HttpOnly & Secure session cookies',
  'Backend 6-digit OTP verification',
  'Salted scrypt hashing & rate limits',
  'Strict CORS, CSP & signed webhooks',
];

export function PlatformSecurityBadge({
  label = 'Platform Security Active',
  compact = false,
  placement = 'top',
  align = 'center',
  className = '',
}: PlatformSecurityBadgeProps) {
  const [open, setOpen] = useState(false);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const positionClass =
    placement === 'top' ? 'bottom-full mb-2.5' : 'top-full mt-2.5';
  const alignClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <div
      className={`relative inline-flex items-center ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        data-testid="platform-security-badge"
        aria-describedby={open ? popoverId : undefined}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((v) => !v)}
        className={`security-badge-shell group inline-flex items-center gap-2 rounded-full border border-[#186F50]/25 dark:border-[#54C99A]/25 bg-white/80 dark:bg-[#191919]/90 hover:bg-[#186F50]/8 dark:hover:bg-[#186F50]/18 text-[#171717] dark:text-[#F5F5F5] cursor-pointer focus-visible:outline-none ${
          compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-[11px]'
        }`}
      >
        {/* Smooth ambient emerald pulse indicator */}
        <span className="relative flex h-2 w-2 shrink-0 items-center justify-center" aria-hidden="true">
          <span className="security-pulse-ring absolute inset-0 rounded-full bg-[#186F50] dark:bg-[#54C99A]" />
          <span className="security-pulse-core relative h-1.5 w-1.5 rounded-full bg-[#186F50] dark:bg-[#54C99A]" />
        </span>

        <ShieldCheck
          className="security-badge-icon w-3.5 h-3.5 shrink-0 text-[#186F50] dark:text-[#54C99A]"
          aria-hidden="true"
        />

        <span className="font-medium tracking-[-0.005em] text-[#3F3F3D] dark:text-[#D4D4D2] group-hover:text-[#14533D] dark:group-hover:text-[#E6FAF2] transition-colors whitespace-nowrap">
          {label}
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={popoverId}
            role="tooltip"
            data-testid="platform-security-popover"
            initial={{ opacity: 0, y: placement === 'top' ? 6 : -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: placement === 'top' ? 4 : -4, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={`absolute ${positionClass} ${alignClass} z-50 w-64 rounded-[18px] bg-white/96 dark:bg-[#191919]/96 backdrop-blur-xl border border-[#E6E6E3] dark:border-[#303030] p-3.5 text-left pointer-events-none shadow-[0_16px_38px_-12px_rgba(17,17,17,0.22)] dark:shadow-[0_18px_42px_-12px_rgba(0,0,0,0.75)]`}
          >
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#E6E6E3] dark:border-[#303030]">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]">
                <Lock className="w-3 h-3 text-[#186F50] dark:text-[#54C99A]" aria-hidden="true" />
                <span>Verified Protections</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#186F50] dark:text-[#54C99A]">
                Active
              </span>
            </div>
            <ul className="space-y-1.5">
              {ACTIVE_SAFEGUARDS.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-[11px] text-[#525252] dark:text-[#C4C4C2] leading-snug"
                >
                  <Check
                    className="w-3 h-3 mt-0.5 shrink-0 text-[#186F50] dark:text-[#54C99A]"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
