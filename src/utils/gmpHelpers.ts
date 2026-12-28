export interface GmailHeaderLike {
  name?: string;
  value?: string;
}

export interface GmailPayloadLike {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeaderLike[];
  body?: {
    attachmentId?: string;
    data?: string;
    size?: number;
  };
  parts?: GmailPayloadLike[];
}

export interface GmailAttachmentMeta {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  isPdf: boolean;
}

export type SyncedDocumentKind = 'invoice' | 'receipt' | 'confirmation';
export type SyncedFlowType = 'inflow' | 'outflow';

export interface ParsedGmailFinancialDocument {
  documentKind: SyncedDocumentKind;
  flowType: SyncedFlowType;
  amountCents: number;
  currency: 'USD' | 'EUR' | 'GBP' | 'INR' | 'CHF';
  vendor: string;
  title: string;
  category: string;
  occurredAt: string;
  isFinancialEmail: boolean;
  hasPdfAttachment: boolean;
  primaryPdf: GmailAttachmentMeta | null;
  confidenceNote: string;
}

export interface ComposeGmailInput {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  references?: string;
}

/**
 * Checks whether an error message or API payload signals Google Maps Platform quota exhaustion.
 * Note: Returns false for empty searches, missing routes, or normal 404 results.
 */
export function isMapsQuotaErrorMessage(errOrMsg: unknown): boolean {
  if (!errOrMsg) return false;
  if (typeof errOrMsg === 'object' && errOrMsg !== null) {
    const record = errOrMsg as Record<string, unknown>;
    if (record.status === 429 || record.status === 'OVER_QUERY_LIMIT' || record.status === 'RESOURCE_EXHAUSTED') {
      return true;
    }
    const nestedErr = record.error;
    if (nestedErr && typeof nestedErr === 'object') {
      const errObj = nestedErr as Record<string, unknown>;
      if (errObj.code === 429 || errObj.status === 'RESOURCE_EXHAUSTED') {
        return true;
      }
      if (typeof errObj.message === 'string' && isMapsQuotaErrorMessage(errObj.message)) {
        return true;
      }
    }
    if (typeof record.message === 'string' && isMapsQuotaErrorMessage(record.message)) {
      return true;
    }
  }
  const text = String(errOrMsg);
  return (
    text.includes('OverQuotaMapError') ||
    text.includes('QuotaExceededError') ||
    text.includes('OVER_QUERY_LIMIT') ||
    text.includes('RESOURCE_EXHAUSTED')
  );
}

export function dispatchGmpQuotaExceeded(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

export function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToStandardBase64(encoded: string): string {
  if (!encoded) return '';
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const padLength = (4 - (normalized.length % 4)) % 4;
  return normalized + '='.repeat(padLength);
}

export function decodeBase64UrlUtf8(encoded: string): string {
  if (!encoded) return '';
  const padded = base64UrlToStandardBase64(encoded);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function encodeGmailRawMessage(input: ComposeGmailInput): string {
  const to = sanitizeHeaderValue(input.to);
  const subject = sanitizeHeaderValue(input.subject);
  const headers = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];
  if (input.inReplyTo) {
    headers.push(`In-Reply-To: ${sanitizeHeaderValue(input.inReplyTo)}`);
  }
  if (input.references) {
    headers.push(`References: ${sanitizeHeaderValue(input.references)}`);
  }
  const normalizedBody = input.body.replace(/\r?\n/g, '\r\n');
  const rfc2822 = `${headers.join('\r\n')}\r\n\r\n${normalizedBody}`;
  return encodeBase64UrlUtf8(rfc2822);
}

export function getGmailHeader(
  headers: GmailHeaderLike[] | undefined,
  headerName: string
): string {
  if (!Array.isArray(headers) || !headerName) return '';
  const target = headerName.toLowerCase();
  const match = headers.find((h) => (h.name || '').toLowerCase() === target);
  return (match?.value || '').trim();
}

function stripBasicHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function collectPartByMime(
  payload: GmailPayloadLike | undefined,
  targetMime: string
): string | null {
  if (!payload) return null;
  if (payload.mimeType?.toLowerCase() === targetMime && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      const found = collectPartByMime(part, targetMime);
      if (found) return found;
    }
  }
  return null;
}

export function extractPlainTextEmailBody(
  payload: GmailPayloadLike | undefined
): string {
  if (!payload) return '';
  const plain = collectPartByMime(payload, 'text/plain');
  if (plain && plain.trim()) return plain.trim();

  if (payload.body?.data && (!payload.mimeType || payload.mimeType === 'text/plain')) {
    return decodeBase64UrlUtf8(payload.body.data).trim();
  }

  const html = collectPartByMime(payload, 'text/html');
  if (html && html.trim()) {
    return stripBasicHtmlToText(html);
  }
  if (payload.body?.data) {
    return stripBasicHtmlToText(decodeBase64UrlUtf8(payload.body.data));
  }
  return '';
}

export function extractGmailAttachments(payload: GmailPayloadLike | undefined): GmailAttachmentMeta[] {
  if (!payload) return [];
  const collected: GmailAttachmentMeta[] = [];
  const seen = new Set<string>();

  const walk = (node: GmailPayloadLike | undefined) => {
    if (!node) return;
    const filename = (node.filename || '').trim();
    const mimeType = (node.mimeType || 'application/octet-stream').toLowerCase();
    const attachmentId = (node.body?.attachmentId || '').trim();
    const isPdf = mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf');

    if (attachmentId && (filename || isPdf)) {
      const dedupeKey = `${attachmentId}:${filename}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        collected.push({
          attachmentId,
          filename: filename || 'statement.pdf',
          mimeType,
          size: Number(node.body?.size ?? 0),
          isPdf,
        });
      }
    }

    if (Array.isArray(node.parts)) {
      for (const child of node.parts) {
        walk(child);
      }
    }
  };

  walk(payload);
  return collected;
}

function parseVendorName(fromHeader: string, subject: string): string {
  const cleanedFrom = (fromHeader || '').trim();
  const displayMatch = cleanedFrom.match(/^"?([^"<@]+?)"?\s*<[^>]+>$/);
  if (displayMatch && displayMatch[1].trim().length >= 2) {
    return displayMatch[1].trim().slice(0, 80);
  }
  const emailMatch = cleanedFrom.match(/([a-zA-Z0-9._-]+)@([a-zA-Z0-9.-]+)/);
  if (emailMatch && emailMatch[2]) {
    const domainRoot = emailMatch[2].split('.')[0] || emailMatch[1];
    return (domainRoot.charAt(0).toUpperCase() + domainRoot.slice(1)).slice(0, 80);
  }
  const subjMatch = subject.match(/(?:from|by)\s+([A-Z][A-Za-z0-9&.\- ]{2,35})/);
  if (subjMatch) return subjMatch[1].trim();
  return 'Counterparty';
}

function detectCurrencyAndAmountCents(corpus: string): {
  amountCents: number;
  currency: 'USD' | 'EUR' | 'GBP' | 'INR' | 'CHF';
} {
  const patterns: Array<{
    re: RegExp;
    currency?: 'USD' | 'EUR' | 'GBP' | 'INR' | 'CHF';
  }> = [
    { re: /(?:total\s*(?:due|amount|paid)?|amount\s*(?:due|paid)?|balance\s*due|net\s*settlement)\s*[:\-]?\s*(USD|\$|EUR|€|GBP|£|INR|₹|CHF)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i },
    { re: /(\$)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/, currency: 'USD' },
    { re: /(€)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/, currency: 'EUR' },
    { re: /(£)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/, currency: 'GBP' },
    { re: /(₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/, currency: 'INR' },
    { re: /\b(USD|EUR|GBP|INR|CHF)\s+([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i },
  ];

  const symbolToCurrency = (sym: string): 'USD' | 'EUR' | 'GBP' | 'INR' | 'CHF' => {
    const s = sym.toUpperCase();
    if (s === '€' || s === 'EUR') return 'EUR';
    if (s === '£' || s === 'GBP') return 'GBP';
    if (s === '₹' || s === 'INR') return 'INR';
    if (s === 'CHF') return 'CHF';
    return 'USD';
  };

  for (const p of patterns) {
    const m = corpus.match(p.re);
    if (m && m[2]) {
      const numeric = Number(m[2].replace(/,/g, ''));
      if (Number.isFinite(numeric) && numeric > 0 && numeric < 100_000_000) {
        return {
          amountCents: Math.round(numeric * 100),
          currency: p.currency ?? symbolToCurrency(m[1]),
        };
      }
    }
  }
  return { amountCents: 0, currency: 'USD' };
}

function classifyFinancialCategory(textLower: string, flowType: SyncedFlowType): string {
  if (flowType === 'inflow') {
    if (/\b(retainer|advisory|consulting|client invoice)\b/.test(textLower)) return 'Client Retainer';
    if (/\b(dividend|yield|interest|treasury|coupon)\b/.test(textLower)) return 'Treasury Yield';
    if (/\b(refund|rebate|credit memo)\b/.test(textLower)) return 'Vendor Refund';
    return 'Incoming Settlement';
  }
  if (/\b(aws|amazon web services|google cloud|azure|cloudflare|vercel|hosting|compute)\b/.test(textLower)) {
    return 'Cloud & Infrastructure';
  }
  if (/\b(saas|subscription|slack|notion|figma|linear|github|stripe|license)\b/.test(textLower)) {
    return 'Software & SaaS';
  }
  if (/\b(payroll|contractor|gusto|deel|salary|retainer fee|legal|audit)\b/.test(textLower)) {
    return 'Payroll & Advisory';
  }
  if (/\b(airline|hotel|travel|uber|lyft|flight|lodging)\b/.test(textLower)) {
    return 'Travel & Operations';
  }
  if (/\b(tax|irs|vat|customs|regulatory|filing)\b/.test(textLower)) {
    return 'Tax & Compliance';
  }
  return 'Operating Expense';
}

export function extractEmailTransactionMetadata(input: {
  from?: string;
  subject?: string;
  date?: string;
  snippet?: string;
  bodyText?: string;
  attachments?: GmailAttachmentMeta[];
}): ParsedGmailFinancialDocument {
  const from = input.from || '';
  const subject = input.subject || '';
  const snippet = input.snippet || '';
  const bodyText = input.bodyText || '';
  const attachments = input.attachments ?? [];

  const corpus = `${subject}\n${snippet}\n${bodyText}`;
  const lower = corpus.toLowerCase();

  const primaryPdf = attachments.find((a) => a.isPdf) ?? null;
  const hasPdfAttachment = Boolean(primaryPdf);

  const hasFinancialKeyword =
    /\b(invoice|receipt|statement|payment|wire|ach|transfer|billing|charge|settled|payout|remittance|confirmation)\b/i.test(
      `${subject} ${snippet} ${attachments.map((a) => a.filename).join(' ')}`
    );

  const { amountCents, currency } = detectCurrencyAndAmountCents(corpus);
  const vendor = parseVendorName(from, subject);

  let documentKind: SyncedDocumentKind = 'confirmation';
  if (/\b(invoice|inv[-\s#]*\d+|bill\s*due|statement)\b/i.test(`${subject} ${primaryPdf?.filename || ''}`)) {
    documentKind = 'invoice';
  } else if (/\b(receipt|paid|order\s*summary|pos)\b/i.test(lower)) {
    documentKind = 'receipt';
  }

  const isInflow =
    /\b(payment\s+received|received\s+payment|wire\s+credited|deposit\s+confirmed|payout\s+processed|funds\s+settled|remittance\s+advice|invoice\s+paid\s+to\s+you)\b/i.test(
      lower
    ) && !/\b(you\s+paid|charge\s+to\s+card|amount\s+due)\b/i.test(lower);
  const flowType: SyncedFlowType = isInflow ? 'inflow' : 'outflow';
  const category = classifyFinancialCategory(lower, flowType);

  let occurredAt = new Date().toISOString();
  if (input.date) {
    const parsedMs = Date.parse(input.date);
    if (Number.isFinite(parsedMs)) {
      occurredAt = new Date(parsedMs).toISOString();
    }
  }

  const isFinancialEmail = amountCents > 0 || hasFinancialKeyword || hasPdfAttachment;
  const cleanSubject = subject.replace(/^(re|fwd?):\s*/i, '').trim();
  const title = cleanSubject ? cleanSubject.slice(0, 96) : `${vendor} ${documentKind}`;

  return {
    documentKind,
    flowType,
    amountCents,
    currency,
    vendor,
    title,
    category,
    occurredAt,
    isFinancialEmail,
    hasPdfAttachment,
    primaryPdf,
    confidenceNote: hasPdfAttachment
      ? `Parsed from email & PDF attachment (${primaryPdf!.filename})`
      : amountCents > 0
        ? 'Extracted financial signal from email message'
        : 'Flagged as billing/confirmation notice (amount review recommended)',
  };
}

export function buildReserveThresholdAlertEmail(params: {
  recipientEmail: string;
  workspaceName: string;
  currency: string;
  safetyThreshold: number;
  dipMonthLabel: string;
  projectedBalance: number;
  conservativeEndingBalance: number;
  optimisticEndingBalance: number;
  scenarioLabel: string;
}): ComposeGmailInput {
  const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: params.currency || 'USD',
      maximumFractionDigits: 0,
    }).format(n);

  const shortfall = Math.max(0, params.safetyThreshold - params.projectedBalance);
  const subject = `[Auvrenta Alert] Cash Reserve Threshold Breach Projected in ${params.dipMonthLabel}`;
  const body = [
    `Auvrenta — Automated Cash Reserve Guardrail Alert`,
    ``,
    `Workspace: ${params.workspaceName}`,
    `Monitored Forecast Scenario: ${params.scenarioLabel}`,
    `Configured Safety Threshold: ${fmt(params.safetyThreshold)}`,
    ``,
    `Projected Dip Details:`,
    `- First Breach Month: ${params.dipMonthLabel}`,
    `- Projected Cash Reserve: ${fmt(params.projectedBalance)}`,
    `- Reserve Shortfall vs Threshold: ${fmt(shortfall)}`,
    ``,
    `12-Month Scenario Spread:`,
    `- Conservative Year-End Reserve: ${fmt(params.conservativeEndingBalance)}`,
    `- Optimistic (Growth) Year-End Reserve: ${fmt(params.optimisticEndingBalance)}`,
    ``,
    `Recommended Actions:`,
    `1. Review pending operating outflows or defer non-critical vendor spend ahead of ${params.dipMonthLabel}.`,
    `2. Reconcile open receivables & Gmail-synced invoices inside Auvrenta Analytics.`,
    ``,
    `This alert was authorized inside Auvrenta Predictive Cash Flow Monitoring.`,
  ].join('\n');

  return {
    to: params.recipientEmail.trim(),
    subject,
    body,
  };
}

export interface ClientInvoiceEmailParams {
  recipientEmail: string;
  clientName: string;
  workspaceName: string;
  invoiceNumber: string;
  currency: string;
  issueDate: string;
  dueDate: string;
  subtotalCents: number;
  taxRateBps: number;
  taxCents: number;
  totalCents: number;
  lineItems: Array<{ description: string; quantity: number; unit_price_cents: number }>;
  notes?: string;
}

export function buildClientInvoiceEmail(params: ClientInvoiceEmailParams): ComposeGmailInput {
  const currency = (params.currency || 'USD').toUpperCase();
  const fmtCents = (cents: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format((cents || 0) / 100);

  const itemLines =
    params.lineItems.length > 0
      ? params.lineItems.map((item) => {
          const lineTotal = Math.round((Number(item.quantity) || 0) * (Number(item.unit_price_cents) || 0));
          return `- ${item.description.trim()} (${item.quantity} × ${fmtCents(item.unit_price_cents)}) = ${fmtCents(lineTotal)}`;
        })
      : ['- Advisory / Financial Services'];

  const subject = `Invoice ${params.invoiceNumber} from ${params.workspaceName} — ${fmtCents(params.totalCents)} due ${params.dueDate}`;

  const bodyLines = [
    `Hello ${params.clientName.trim() || 'Client'},`,
    ``,
    `Please find below the summary for Invoice ${params.invoiceNumber} issued by ${params.workspaceName}.`,
    ``,
    `Invoice Details:`,
    `- Invoice Number: ${params.invoiceNumber}`,
    `- Issue Date: ${params.issueDate}`,
    `- Due Date: ${params.dueDate}`,
    `- Currency: ${currency}`,
    ``,
    `Line Items:`,
    ...itemLines,
    ``,
    `Summary:`,
    `- Subtotal: ${fmtCents(params.subtotalCents)}`,
  ];

  if (params.taxCents > 0 || params.taxRateBps > 0) {
    const pct = (params.taxRateBps / 100).toFixed(params.taxRateBps % 100 === 0 ? 0 : 2);
    bodyLines.push(`- Tax (${pct}%): ${fmtCents(params.taxCents)}`);
  }

  bodyLines.push(`- Total Due: ${fmtCents(params.totalCents)}`);

  if (params.notes && params.notes.trim()) {
    bodyLines.push(``, `Notes & Payment Instructions:`, params.notes.trim());
  }

  bodyLines.push(
    ``,
    `Please reply to this email with your remittance reference once payment has been initiated.`,
    ``,
    `Best regards,`,
    `${params.workspaceName} Treasury Desk`
  );

  return {
    to: params.recipientEmail.trim(),
    subject,
    body: bodyLines.join('\n'),
  };
}
