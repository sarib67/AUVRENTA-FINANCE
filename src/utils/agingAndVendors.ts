export type AgingBucketKey = 'current' | 'days_1_30' | 'days_31_60' | 'days_61_90' | 'days_90_plus';

export interface AgingBucketDef {
  key: AgingBucketKey;
  label: string;
  shortLabel: string;
}

export const AGING_BUCKETS: AgingBucketDef[] = [
  { key: 'current', label: 'Current', shortLabel: 'Current' },
  { key: 'days_1_30', label: '1–30 Days Past Due', shortLabel: '1–30d' },
  { key: 'days_31_60', label: '31–60 Days Past Due', shortLabel: '31–60d' },
  { key: 'days_61_90', label: '61–90 Days Past Due', shortLabel: '61–90d' },
  { key: 'days_90_plus', label: '90+ Days Past Due', shortLabel: '90+d' },
];

export interface AgingEntryItem {
  id: string;
  side: 'ar' | 'ap';
  counterparty: string;
  reference: string;
  terms: string;
  issue_date: string;
  due_date: string;
  days_past_due: number;
  amount_cents: number;
  bucket: AgingBucketKey;
  status: string;
  source: 'invoice' | 'gmail_bill' | 'scheduled_payment' | 'pending_tx';
}

export interface AgingBucketSummary {
  key: AgingBucketKey;
  label: string;
  shortLabel: string;
  ar_cents: number;
  ap_cents: number;
  ar_count: number;
  ap_count: number;
}

export interface AgingReportResult {
  as_of_date: string;
  total_ar_cents: number;
  total_ap_cents: number;
  overdue_ar_cents: number;
  overdue_ap_cents: number;
  net_working_capital_gap_cents: number;
  buckets: AgingBucketSummary[];
  ar_items: AgingEntryItem[];
  ap_items: AgingEntryItem[];
}

function diffDaysUtc(earlierIso: string, laterIso: string): number {
  const a = Date.parse(earlierIso.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(laterIso.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function classifyAgingBucket(daysPastDue: number): AgingBucketKey {
  if (daysPastDue <= 0) return 'current';
  if (daysPastDue <= 30) return 'days_1_30';
  if (daysPastDue <= 60) return 'days_31_60';
  if (daysPastDue <= 90) return 'days_61_90';
  return 'days_90_plus';
}

export function inferPaymentTermsLabel(issueDate: string, dueDate: string): string {
  const span = diffDaysUtc(issueDate, dueDate);
  if (span <= 0) return 'Due on Receipt';
  if (span <= 10) return 'Net 7';
  if (span <= 18) return 'Net 15';
  if (span <= 35) return 'Net 30';
  if (span <= 50) return 'Net 45';
  if (span <= 70) return 'Net 60';
  return `Net ${span}`;
}

export function buildAgingReport(params: {
  invoices: Array<{
    id: number;
    invoice_number: string;
    client_name: string;
    issue_date: string;
    due_date: string;
    status: string;
    total_cents: number;
  }>;
  gmailPayables: Array<{
    id: number;
    vendor: string;
    title: string;
    document_kind: string;
    flow_type: string;
    amount_cents: number;
    occurred_at: string;
    imported_tx_id: number | null;
  }>;
  scheduledPayments: Array<{
    id: number;
    recipient_name: string;
    recipient_reference: string;
    payment_type: string;
    amount_cents: number;
    scheduled_date: string;
    status: string;
    created_at?: string;
  }>;
  pendingExpenses?: Array<{
    id: number;
    reference_code: string;
    title: string;
    amount_cents: number;
    occurred_at: string;
    status: string;
    type: string;
  }>;
  todayIso?: string;
}): AgingReportResult {
  const asOfDate = (params.todayIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const bucketMap = new Map<AgingBucketKey, AgingBucketSummary>();
  for (const def of AGING_BUCKETS) {
    bucketMap.set(def.key, {
      key: def.key,
      label: def.label,
      shortLabel: def.shortLabel,
      ar_cents: 0,
      ap_cents: 0,
      ar_count: 0,
      ap_count: 0,
    });
  }

  const arItems: AgingEntryItem[] = [];
  let totalAr = 0;
  let overdueAr = 0;

  for (const inv of params.invoices) {
    if (inv.status === 'paid' || inv.status === 'void') continue;
    const amount = Math.max(0, Number(inv.total_cents || 0));
    if (amount <= 0) continue;
    const daysPastDue = Math.max(0, diffDaysUtc(inv.due_date, asOfDate));
    const bucket = classifyAgingBucket(daysPastDue);
    const terms = inferPaymentTermsLabel(inv.issue_date, inv.due_date);

    totalAr += amount;
    if (daysPastDue > 0) overdueAr += amount;
    const b = bucketMap.get(bucket)!;
    b.ar_cents += amount;
    b.ar_count += 1;

    arItems.push({
      id: `inv-${inv.id}`,
      side: 'ar',
      counterparty: inv.client_name,
      reference: inv.invoice_number,
      terms,
      issue_date: inv.issue_date.slice(0, 10),
      due_date: inv.due_date.slice(0, 10),
      days_past_due: daysPastDue,
      amount_cents: amount,
      bucket,
      status: daysPastDue > 0 && inv.status === 'sent' ? 'overdue' : inv.status,
      source: 'invoice',
    });
  }

  const apItems: AgingEntryItem[] = [];
  let totalAp = 0;
  let overdueAp = 0;

  // Unposted Gmail outflow bills/invoices default to Net 30 from occurred_at
  for (const doc of params.gmailPayables) {
    if (doc.imported_tx_id !== null || doc.flow_type !== 'outflow') continue;
    const amount = Math.max(0, Number(doc.amount_cents || 0));
    if (amount <= 0) continue;
    const issueIso = (doc.occurred_at || asOfDate).slice(0, 10);
    const dueMs = Date.parse(issueIso + 'T00:00:00Z') + 30 * 86_400_000;
    const dueIso = Number.isFinite(dueMs) ? new Date(dueMs).toISOString().slice(0, 10) : asOfDate;
    const daysPastDue = Math.max(0, diffDaysUtc(dueIso, asOfDate));
    const bucket = classifyAgingBucket(daysPastDue);

    totalAp += amount;
    if (daysPastDue > 0) overdueAp += amount;
    const b = bucketMap.get(bucket)!;
    b.ap_cents += amount;
    b.ap_count += 1;

    apItems.push({
      id: `gmail-${doc.id}`,
      side: 'ap',
      counterparty: doc.vendor,
      reference: doc.title.slice(0, 42),
      terms: 'Net 30',
      issue_date: issueIso,
      due_date: dueIso,
      days_past_due: daysPastDue,
      amount_cents: amount,
      bucket,
      status: daysPastDue > 0 ? 'overdue' : 'awaiting_post',
      source: 'gmail_bill',
    });
  }

  // Scheduled / pending outgoing payments
  for (const pay of params.scheduledPayments) {
    if (pay.status === 'completed' || pay.status === 'failed' || pay.payment_type === 'receive' || pay.payment_type === 'internal_transfer') {
      continue;
    }
    const amount = Math.max(0, Number(pay.amount_cents || 0));
    if (amount <= 0) continue;
    const issueIso = (pay.created_at || asOfDate).slice(0, 10);
    const dueIso = (pay.scheduled_date || asOfDate).slice(0, 10);
    const daysPastDue = Math.max(0, diffDaysUtc(dueIso, asOfDate));
    const bucket = classifyAgingBucket(daysPastDue);

    totalAp += amount;
    if (daysPastDue > 0) overdueAp += amount;
    const b = bucketMap.get(bucket)!;
    b.ap_cents += amount;
    b.ap_count += 1;

    apItems.push({
      id: `pay-${pay.id}`,
      side: 'ap',
      counterparty: pay.recipient_name,
      reference: pay.recipient_reference || `PAY-${pay.id}`,
      terms: inferPaymentTermsLabel(issueIso, dueIso),
      issue_date: issueIso,
      due_date: dueIso,
      days_past_due: daysPastDue,
      amount_cents: amount,
      bucket,
      status: daysPastDue > 0 ? 'overdue' : pay.status,
      source: 'scheduled_payment',
    });
  }

  // Pending / processing expense transactions
  for (const tx of params.pendingExpenses ?? []) {
    if (tx.status !== 'pending' && tx.status !== 'processing') continue;
    if (tx.type !== 'expense' && tx.type !== 'withdrawal') continue;
    const amount = Math.max(0, Number(tx.amount_cents || 0));
    if (amount <= 0) continue;
    const issueIso = (tx.occurred_at || asOfDate).slice(0, 10);
    const dueIso = issueIso;
    const daysPastDue = Math.max(0, diffDaysUtc(dueIso, asOfDate));
    const bucket = classifyAgingBucket(daysPastDue);

    totalAp += amount;
    if (daysPastDue > 0) overdueAp += amount;
    const b = bucketMap.get(bucket)!;
    b.ap_cents += amount;
    b.ap_count += 1;

    apItems.push({
      id: `tx-${tx.id}`,
      side: 'ap',
      counterparty: tx.title,
      reference: tx.reference_code,
      terms: 'Due on Receipt',
      issue_date: issueIso,
      due_date: dueIso,
      days_past_due: daysPastDue,
      amount_cents: amount,
      bucket,
      status: tx.status,
      source: 'pending_tx',
    });
  }

  arItems.sort((a, b) => b.days_past_due - a.days_past_due || b.amount_cents - a.amount_cents);
  apItems.sort((a, b) => b.days_past_due - a.days_past_due || b.amount_cents - a.amount_cents);

  return {
    as_of_date: asOfDate,
    total_ar_cents: totalAr,
    total_ap_cents: totalAp,
    overdue_ar_cents: overdueAr,
    overdue_ap_cents: overdueAp,
    net_working_capital_gap_cents: totalAr - totalAp,
    buckets: AGING_BUCKETS.map((d) => bucketMap.get(d.key)!),
    ar_items: arItems,
    ap_items: apItems,
  };
}

export interface RecurringVendorItem {
  vendor: string;
  category: string;
  total_spend_cents: number;
  avg_payment_cents: number;
  annualized_spend_cents: number;
  tx_count: number;
  cadence: 'Monthly' | 'Bi-weekly' | 'Quarterly' | 'Recurring' | 'One-Time';
  is_recurring: boolean;
  has_autopost_rule: boolean;
  share_pct: number;
  last_payment_date: string;
}

export interface RecurringVendorBreakdownResult {
  total_outflow_cents: number;
  recurring_spend_cents: number;
  annualized_run_rate_cents: number;
  recurring_vendor_count: number;
  autopost_covered_count: number;
  rule_coverage_pct: number;
  vendors: RecurringVendorItem[];
}

const KNOWN_RECURRING_HINT = /\b(aws|amazon web services|google cloud|azure|cloudflare|vercel|stripe|slack|notion|figma|linear|github|payroll|gusto|deel|rent|lease|utilities|insurance|subscription|saas|retainer|internet|data feeds|infrastructure)\b/i;

function normalizeVendorLabel(title: string): string {
  const cleaned = title
    .replace(/\b(inv|invoice|bill|statement|payment|charge|receipt|monthly|annual|quarterly|run|q[1-4]|20\d{2})\b/gi, ' ')
    .replace(/[#:\-_—–]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return 'Operating Vendor';
  return cleaned.length > 36 ? cleaned.slice(0, 36).trim() : cleaned;
}

function detectCadence(datesIso: string[], isHintedRecurring: boolean): {
  cadence: RecurringVendorItem['cadence'];
  annualFactor: number;
  isRecurring: boolean;
} {
  if (datesIso.length < 2) {
    return isHintedRecurring
      ? { cadence: 'Monthly', annualFactor: 12, isRecurring: true }
      : { cadence: 'One-Time', annualFactor: 1, isRecurring: false };
  }
  const sortedMs = datesIso
    .map((d) => Date.parse(d))
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b);
  if (sortedMs.length < 2) {
    return { cadence: 'Recurring', annualFactor: 12, isRecurring: true };
  }
  let sumGapDays = 0;
  for (let i = 1; i < sortedMs.length; i++) {
    sumGapDays += Math.max(1, (sortedMs[i] - sortedMs[i - 1]) / 86_400_000);
  }
  const avgGap = sumGapDays / (sortedMs.length - 1);
  if (avgGap <= 20) return { cadence: 'Bi-weekly', annualFactor: 26, isRecurring: true };
  if (avgGap <= 48) return { cadence: 'Monthly', annualFactor: 12, isRecurring: true };
  if (avgGap <= 110) return { cadence: 'Quarterly', annualFactor: 4, isRecurring: true };
  return { cadence: 'Recurring', annualFactor: Math.max(1, Math.round(365 / avgGap)), isRecurring: true };
}

export function buildRecurringVendorBreakdown(params: {
  transactions: Array<{
    title: string;
    category: string;
    amount_cents: number;
    type: string;
    status: string;
    occurred_at: string;
  }>;
  gmailDocs?: Array<{
    vendor: string;
    category: string;
    amount_cents: number;
    flow_type: string;
    occurred_at: string;
    imported_tx_id: number | null;
  }>;
  autoPostRulePatterns?: string[];
  maxVendors?: number;
}): RecurringVendorBreakdownResult {
  const rulePatterns = (params.autoPostRulePatterns ?? [])
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  const grouped = new Map<
    string,
    {
      vendor: string;
      category: string;
      total_cents: number;
      dates: string[];
      last_date: string;
    }
  >();

  let totalOutflowCents = 0;

  const pushEntry = (rawVendor: string, category: string, amountCents: number, occurredAt: string) => {
    const amt = Math.max(0, Number(amountCents || 0));
    if (amt <= 0) return;
    totalOutflowCents += amt;
    const vendorLabel = normalizeVendorLabel(rawVendor);
    const key = vendorLabel.toLowerCase();
    const dateStr = (occurredAt || '').slice(0, 10);
    if (!grouped.has(key)) {
      grouped.set(key, {
        vendor: vendorLabel,
        category: category || 'Operating Expense',
        total_cents: 0,
        dates: [],
        last_date: dateStr,
      });
    }
    const entry = grouped.get(key)!;
    entry.total_cents += amt;
    entry.dates.push(occurredAt || dateStr);
    if (dateStr > entry.last_date) entry.last_date = dateStr;
  };

  for (const tx of params.transactions) {
    if (tx.status === 'failed') continue;
    if (tx.type !== 'expense' && tx.type !== 'withdrawal') continue;
    pushEntry(tx.title, tx.category, tx.amount_cents, tx.occurred_at);
  }

  for (const doc of params.gmailDocs ?? []) {
    if (doc.imported_tx_id !== null || doc.flow_type !== 'outflow') continue;
    pushEntry(doc.vendor, doc.category, doc.amount_cents, doc.occurred_at);
  }

  const allVendors: RecurringVendorItem[] = [];
  let recurringSpendCents = 0;
  let annualizedRunRateCents = 0;
  let autopostCoveredCount = 0;

  for (const g of grouped.values()) {
    const hasRule = rulePatterns.some(
      (pat) => g.vendor.toLowerCase().includes(pat) || g.category.toLowerCase().includes(pat)
    );
    const hinted = hasRule || KNOWN_RECURRING_HINT.test(`${g.vendor} ${g.category}`);
    const { cadence, annualFactor, isRecurring } = detectCadence(g.dates, hinted);
    const avgCents = Math.round(g.total_cents / g.dates.length);
    const annualized = avgCents * annualFactor;

    if (isRecurring) {
      recurringSpendCents += g.total_cents;
      annualizedRunRateCents += annualized;
      if (hasRule) autopostCoveredCount += 1;
    }

    allVendors.push({
      vendor: g.vendor,
      category: g.category,
      total_spend_cents: g.total_cents,
      avg_payment_cents: avgCents,
      annualized_spend_cents: annualized,
      tx_count: g.dates.length,
      cadence,
      is_recurring: isRecurring,
      has_autopost_rule: hasRule,
      share_pct: 0,
      last_payment_date: g.last_date,
    });
  }

  // Prefer recurring vendors first, then highest spend
  allVendors.sort((a, b) => {
    if (a.is_recurring !== b.is_recurring) return a.is_recurring ? -1 : 1;
    return b.total_spend_cents - a.total_spend_cents;
  });

  const denom = Math.max(1, recurringSpendCents > 0 ? recurringSpendCents : totalOutflowCents);
  for (const v of allVendors) {
    v.share_pct = Math.round((v.total_spend_cents / denom) * 1000) / 10;
  }

  const recurringList = allVendors.filter((v) => v.is_recurring);
  const displayList = (recurringList.length > 0 ? recurringList : allVendors).slice(0, params.maxVendors ?? 10);
  const ruleCoveragePct =
    recurringList.length > 0 ? Math.round((autopostCoveredCount / recurringList.length) * 100) : 0;

  return {
    total_outflow_cents: totalOutflowCents,
    recurring_spend_cents: recurringSpendCents > 0 ? recurringSpendCents : totalOutflowCents,
    annualized_run_rate_cents: annualizedRunRateCents,
    recurring_vendor_count: recurringList.length,
    autopost_covered_count: autopostCoveredCount,
    rule_coverage_pct: ruleCoveragePct,
    vendors: displayList,
  };
}
