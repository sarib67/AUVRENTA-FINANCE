import React from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

interface FieldLabelProps {
  htmlFor: string;
  children: React.ReactNode;
  required?: boolean;
  optional?: boolean;
  rightSlot?: React.ReactNode;
  className?: string;
}

export function FieldLabel({
  htmlFor,
  children,
  required = false,
  optional = false,
  rightSlot,
  className = '',
}: FieldLabelProps) {
  return (
    <div className={`flex items-center justify-between gap-2 mb-1.5 ${className}`}>
      <label
        htmlFor={htmlFor}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#171717] dark:text-[#F5F5F5]"
      >
        <span>{children}</span>
        {required && (
          <span
            aria-label="required"
            className="text-[#B83232] dark:text-[#F07878] font-semibold"
            title="Required field"
          >
            *
          </span>
        )}
        {optional && !required && (
          <span className="text-[10px] font-normal text-[#636363] dark:text-[#A3A3A3]">
            (Optional)
          </span>
        )}
      </label>
      {rightSlot}
    </div>
  );
}

interface FieldErrorProps {
  id?: string;
  message?: string | null;
  className?: string;
}

export function FieldError({ id, message, className = '' }: FieldErrorProps) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className={`mt-1.5 inline-flex items-start gap-1.5 text-[11px] leading-snug text-[#B83232] dark:text-[#F07878] ${className}`}
    >
      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
      <span>{message}</span>
    </p>
  );
}

interface FieldSuccessProps {
  message?: string | null;
  className?: string;
}

export function FieldSuccess({ message, className = '' }: FieldSuccessProps) {
  if (!message) return null;
  return (
    <p
      className={`mt-1.5 inline-flex items-center gap-1.5 text-[11px] leading-snug text-[#186F50] dark:text-[#54C99A] ${className}`}
    >
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      <span>{message}</span>
    </p>
  );
}

interface DisabledHintProps {
  id?: string;
  reason?: string | null;
  className?: string;
}

export function DisabledHint({ id, reason, className = '' }: DisabledHintProps) {
  if (!reason) return null;
  return (
    <p
      id={id}
      data-testid="disabled-reason"
      className={`inline-flex items-start gap-1.5 text-[11px] leading-snug text-[#636363] dark:text-[#A3A3A3] ${className}`}
    >
      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
      <span>{reason}</span>
    </p>
  );
}

export { AppSelect, type AppSelectProps, type AppSelectChangeEvent } from './AppSelect';
