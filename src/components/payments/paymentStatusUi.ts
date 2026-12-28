export const PAYMENT_CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'SGD', 'AED', 'AUD', 'CAD'] as const;

export const PAYMENT_RAIL_OPTIONS = [
  'Simulated Wire',
  'Internal Ledger',
  'ACH Transfer (Demo)',
  'UPI Rail (Demo)',
  'SEPA / SWIFT (Demo)',
  'Corporate Card Token (Demo)',
] as const;

export interface StatusPresentation {
  label: string;
  className: string;
  symbol: string;
}

export function getPaymentStatusMeta(status: string): StatusPresentation {
  switch (status) {
    case 'completed':
    case 'paid':
    case 'approved':
    case 'verified':
    case 'resolved':
      return {
        label: status.charAt(0).toUpperCase() + status.slice(1),
        className: 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A] border border-[#186F50]/25 dark:border-[#54C99A]/25',
        symbol: '●',
      };
    case 'scheduled':
    case 'active':
    case 'partially_paid':
      return {
        label: status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        className: 'bg-[#8E744B]/12 text-[#8E744B] dark:bg-[#D5BE97]/15 dark:text-[#D5BE97] border border-[#8E744B]/25 dark:border-[#D5BE97]/25',
        symbol: '◷',
      };
    case 'pending':
    case 'processing':
    case 'initiated':
    case 'awaiting_approval':
    case 'paused':
    case 'investigating':
    case 'open':
      return {
        label: status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        className: 'bg-[#8F610C]/15 text-[#8F610C] dark:bg-[#E6BD72]/15 dark:text-[#E6BD72] border border-[#8F610C]/30 dark:border-[#E6BD72]/30',
        symbol: '◐',
      };
    case 'partially_refunded':
    case 'refunded':
    case 'reversed':
      return {
        label: status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        className: 'bg-[#636363]/12 text-[#636363] dark:bg-[#A3A3A3]/15 dark:text-[#A3A3A3] border border-[#636363]/25 dark:border-[#A3A3A3]/25',
        symbol: '↺',
      };
    case 'failed':
    case 'rejected':
    case 'cancelled':
    case 'expired':
    case 'flagged':
    case 'escalated':
    case 'blocked':
    default:
      return {
        label: status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        className: 'bg-[#B83232]/12 text-[#B83232] dark:bg-[#F07878]/15 dark:text-[#F07878] border border-[#B83232]/25 dark:border-[#F07878]/25',
        symbol: '✕',
      };
  }
}

export function getRiskLevelMeta(level: string | undefined): StatusPresentation {
  switch (level) {
    case 'critical':
    case 'high':
      return {
        label: `${(level || 'high').toUpperCase()} RISK`,
        className: 'bg-[#B83232]/12 text-[#B83232] dark:bg-[#F07878]/15 dark:text-[#F07878] border border-[#B83232]/25 dark:border-[#F07878]/25',
        symbol: '▲',
      };
    case 'medium':
      return {
        label: 'MEDIUM RISK',
        className: 'bg-[#8F610C]/15 text-[#8F610C] dark:bg-[#E6BD72]/15 dark:text-[#E6BD72] border border-[#8F610C]/30 dark:border-[#E6BD72]/30',
        symbol: '◆',
      };
    default:
      return {
        label: 'LOW RISK',
        className: 'bg-[#186F50]/12 text-[#186F50] dark:bg-[#54C99A]/15 dark:text-[#54C99A] border border-[#186F50]/25 dark:border-[#54C99A]/25',
        symbol: '●',
      };
  }
}

export function looksLikeRawCardInput(value: string): boolean {
  const digits = (value || '').replace(/[\s-]/g, '');
  return /^\d{13,19}$/.test(digits);
}

export function generateIdempotencyKey(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `payreq_${Date.now().toString(36)}_${hex}`;
}

export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
