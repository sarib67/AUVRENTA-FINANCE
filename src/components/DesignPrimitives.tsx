import React from 'react';
import { AlertCircle, CheckCircle2, Clock, Sparkles } from 'lucide-react';
import { MotionSection } from './MotionPrimitives';

export type AurelisStatusTone = 'success' | 'warning' | 'danger' | 'premium' | 'neutral';

interface PageHeaderProps {
  title: string;
  subtitle?: React.ReactNode;
  kicker?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
}

/**
 * Shared executive page header ensuring consistent typographic scale, spacing,
 * and action hierarchy across all Aurelis Financial modules.
 */
export function PageHeader({
  title,
  subtitle,
  kicker,
  actions,
  meta,
  className = '',
}: PageHeaderProps) {
  return (
    <MotionSection className={`flex flex-col sm:flex-row sm:flex-wrap sm:items-start sm:justify-between gap-4 ${className}`}>
      <div className="min-w-0 flex-1 space-y-1">
        {kicker && (
          <div className="text-[11px] font-semibold text-[#8E744B] dark:text-[#B69B70]">
            {kicker}
          </div>
        )}
        <h1 className="text-3xl sm:text-[34px] font-semibold tracking-[-0.025em] leading-[1.12] text-[#171717] dark:text-[#F5F5F5]">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-[#636363] dark:text-[#9C9C9C] max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        )}
        {meta && <div className="pt-1 flex flex-wrap items-center gap-3 text-xs">{meta}</div>}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </MotionSection>
  );
}

const BADGE_CLASSES: Record<AurelisStatusTone, string> = {
  success:
    'border-[#186F50]/30 bg-[#186F50]/10 text-[#186F50] dark:border-[#54C99A]/30 dark:bg-[#54C99A]/12 dark:text-[#54C99A]',
  warning:
    'border-[#8F610C]/35 bg-[#8F610C]/12 text-[#8F610C] dark:border-[#E6BD72]/30 dark:bg-[#E6BD72]/12 dark:text-[#E6BD72]',
  danger:
    'border-[#B83232]/35 bg-[#B83232]/10 text-[#B83232] dark:border-[#F07878]/30 dark:bg-[#F07878]/12 dark:text-[#F07878]',
  premium:
    'border-[#8E744B]/40 bg-[#8E744B]/12 text-[#8E744B] dark:border-[#B69B70]/35 dark:bg-[#B69B70]/14 dark:text-[#D5BE97]',
  neutral:
    'border-[#E6E6E3] bg-[#F5F5F3] text-[#525252] dark:border-[#303030] dark:bg-[#222222] dark:text-[#A3A3A3]',
};

const BADGE_ICONS: Record<AurelisStatusTone, React.ReactNode> = {
  success: <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />,
  warning: <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />,
  danger: <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />,
  premium: <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />,
  neutral: null,
};

export function StatusBadge({
  tone = 'neutral',
  children,
  withIcon = true,
  className = '',
}: {
  tone?: AurelisStatusTone;
  children: React.ReactNode;
  withIcon?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-semibold tracking-[-0.01em] whitespace-nowrap ${BADGE_CLASSES[tone]} ${className}`}
    >
      {withIcon && BADGE_ICONS[tone]}
      <span>{children}</span>
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actions,
  className = '',
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-6 py-10 text-center space-y-3 ${className}`}
    >
      {icon && (
        <div className="mx-auto w-11 h-11 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-[#636363] dark:text-[#A3A3A3]">
          {icon}
        </div>
      )}
      <div className="space-y-1">
        <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">{title}</p>
        <p className="text-xs text-[#636363] dark:text-[#9C9C9C] max-w-md mx-auto leading-relaxed">
          {description}
        </p>
      </div>
      {actions && <div className="flex flex-wrap items-center justify-center gap-2 pt-1">{actions}</div>}
    </div>
  );
}

export function AiObservationNotice({
  label = 'AI-generated observation · Does not execute transactions or alter balances',
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  return (
    <p
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8E744B] dark:text-[#D5BE97] ${className}`}
    >
      <Sparkles className="w-3 h-3 shrink-0 text-[#8E744B] dark:text-[#B69B70]" aria-hidden="true" />
      <span>{label}</span>
    </p>
  );
}
