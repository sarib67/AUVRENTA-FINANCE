export type ReconFlowType = 'inflow' | 'outflow';
export type ReconRuleFlow = 'any' | ReconFlowType;
export type ReconAction = 'post' | 'skip_duplicate' | 'skip';

export interface ParsedCsvRow {
  row_index: number;
  occurred_at: string; // YYYY-MM-DD
  description: string;
  reference_code: string;
  amount_cents: number; // positive integer cents
  flow_type: ReconFlowType;
  source_category: string;
  parse_warning: string;
}

export interface ReconExistingTx {
  id: number;
  reference_code: string;
  title: string;
  category: string;
  amount_cents: number;
  type: string;
  status: string;
  occurred_at: string;
}

export interface ReconRule {
  id: number;
  pattern: string;
  category: string;
  flow_type: ReconRuleFlow;
  is_active: number;
  match_count?: number;
}

export interface ReconciledRowCandidate {
  row_index: number;
  occurred_at: string;
  description: string;
  reference_code: string;
  amount_cents: number;
  flow_type: ReconFlowType;
  suggested_category: string;
  matched_tx_id: number | null;
  matched_ref_code: string;
  match_confidence: number;
  match_reason: string;
  applied_rule_id: number | null;
  applied_rule_label: string;
  action: ReconAction;
  is_exception: boolean;
  exception_reason: string;
}

export interface ReconBatchSummary {
  total_rows: number;
  to_post_count: number;
  duplicate_count: number;
  skipped_count: number;
  auto_categorized_count: number;
  exception_count: number;
  inflow_post_cents: number;
  outflow_post_cents: number;
  net_post_cents: number;
}

const DEFAULT_KEYWORD_RULES: Array<{ pattern: string; category: string; flow: ReconRuleFlow }> = [
  { pattern: 'payroll', category: 'Payroll', flow: 'outflow' },
  { pattern: 'salary', category: 'Payroll', flow: 'outflow' },
  { pattern: 'adp', category: 'Payroll', flow: 'outflow' },
  { pattern: 'gusto', category: 'Payroll', flow: 'outflow' },
  { pattern: 'aws', category: 'Cloud Infrastructure', flow: 'outflow' },
  { pattern: 'amazon web', category: 'Cloud Infrastructure', flow: 'outflow' },
  { pattern: 'google cloud', category: 'Cloud Infrastructure', flow: 'outflow' },
  { pattern: 'azure', category: 'Cloud Infrastructure', flow: 'outflow' },
  { pattern: 'datadog', category: 'Operations', flow: 'outflow' },
  { pattern: 'stripe', category: 'Payment Processing', flow: 'any' },
  { pattern: 'lease', category: 'Facilities', flow: 'outflow' },
  { pattern: 'rent', category: 'Facilities', flow: 'outflow' },
  { pattern: 'wework', category: 'Facilities', flow: 'outflow' },
  { pattern: 'legal', category: 'Legal & Compliance', flow: 'outflow' },
  { pattern: 'counsel', category: 'Legal & Compliance', flow: 'outflow' },
  { pattern: 'audit', category: 'Legal & Compliance', flow: 'outflow' },
  { pattern: 'retainer', category: 'Advisory Revenue', flow: 'inflow' },
  { pattern: 'advisory', category: 'Advisory Revenue', flow: 'inflow' },
  { pattern: 'consulting', category: 'Consulting Revenue', flow: 'inflow' },
  { pattern: 'invoice', category: 'Client Revenue', flow: 'inflow' },
  { pattern: 'yield', category: 'Yield Income', flow: 'inflow' },
  { pattern: 'interest', category: 'Yield Income', flow: 'inflow' },
  { pattern: 'dividend', category: 'Investment Income', flow: 'inflow' },
  { pattern: 'airline', category: 'Travel & Hosting', flow: 'outflow' },
  { pattern: 'hotel', category: 'Travel & Hosting', flow: 'outflow' },
  { pattern: 'uber', category: 'Travel & Hosting', flow: 'outflow' },
  { pattern: 'software', category: 'Software & SaaS', flow: 'outflow' },
  { pattern: 'slack', category: 'Software & SaaS', flow: 'outflow' },
  { pattern: 'figma', category: 'Software & SaaS', flow: 'outflow' },
  { pattern: 'notion', category: 'Software & SaaS', flow: 'outflow' },
  { pattern: 'utility', category: 'Utilities', flow: 'outflow' },
  { pattern: 'electric', category: 'Utilities', flow: 'outflow' },
  { pattern: 'tax', category: 'Taxes & Filing', flow: 'outflow' },
];

const LARGE_AMOUNT_EXCEPTION_CENTS = 25_000_00; // 25,000 units triggers review exception when uncategorized or unusual
const MAX_IMPORT_ROWS = 500;

/**
 * Neutralize spreadsheet formula prefixes (=, +, -, @) on non-numeric text
 * to prevent formula injection if statements are later exported.
 */
export function sanitizeCsvTextCell(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (/^[=+\-@\t\r]/.test(cleaned) && !/^[+-]?\d/.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

/**
 * RFC-4180 aware CSV line splitter handling quoted commas and escaped quotes.
 */
export function splitCsvLines(csvText: string): string[][] {
  const input = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function parseAmountCents(raw: string): { cents: number; negative: boolean; valid: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { cents: 0, negative: false, valid: false };
  const isParenNeg = /^\(.*\)$/.test(trimmed);
  const stripped = trimmed
    .replace(/[()]/g, '')
    .replace(/[₹$€£¥,\s]/g, '')
    .replace(/^(USD|EUR|GBP|INR|CHF|SGD|CAD|AUD|AED)/i, '');
  if (!stripped || stripped === '-') return { cents: 0, negative: false, valid: false };
  const num = Number(stripped);
  if (!Number.isFinite(num)) return { cents: 0, negative: false, valid: false };
  const cents = Math.round(Math.abs(num) * 100);
  return { cents, negative: isParenNeg || num < 0, valid: cents > 0 };
}

function normalizeDateIso(raw: string): { iso: string; valid: boolean } {
  const s = raw.trim();
  if (!s) return { iso: new Date().toISOString().slice(0, 10), valid: false };

  // YYYY-MM-DD or ISO timestamp
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, valid: true };
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY or DD-MM-YYYY
  const slashMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const y = Number(slashMatch[3]);
    let m = a;
    let d = b;
    if (a > 12 && b <= 12) {
      d = a;
      m = b;
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, valid: true };
    }
  }

  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) {
    return { iso: new Date(parsed).toISOString().slice(0, 10), valid: true };
  }

  return { iso: new Date().toISOString().slice(0, 10), valid: false };
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  for (const cand of candidates) {
    const idx = normalized.findIndex((h) => h === cand || h.includes(cand));
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseBankCsv(csvText: string): { rows: ParsedCsvRow[]; error?: string } {
  if (!csvText || !csvText.trim()) {
    return { rows: [], error: 'CSV file is empty.' };
  }

  const matrix = splitCsvLines(csvText);
  if (matrix.length < 2) {
    return { rows: [], error: 'CSV must include a header row and at least one transaction row.' };
  }

  const headers = matrix[0];
  const dateIdx = findColumnIndex(headers, ['occurredat', 'transactiondate', 'valuedate', 'postingdate', 'date', 'posted']);
  const descIdx = findColumnIndex(headers, ['description', 'narration', 'merchant', 'title', 'memo', 'details', 'payee', 'name']);
  const refIdx = findColumnIndex(headers, ['referencecode', 'reference', 'ref', 'txnid', 'transactionid', 'checkno']);
  const amtIdx = findColumnIndex(headers, ['amount', 'value', 'netamount', 'total']);
  const debitIdx = findColumnIndex(headers, ['debit', 'withdrawal', 'outflow', 'paidout', 'charge']);
  const creditIdx = findColumnIndex(headers, ['credit', 'deposit', 'inflow', 'paidin', 'received']);
  const typeIdx = findColumnIndex(headers, ['type', 'direction', 'drcr', 'flow']);
  const catIdx = findColumnIndex(headers, ['category', 'group', 'tag']);

  if (descIdx === -1) {
    return { rows: [], error: 'Could not detect a Description/Merchant/Title column in the CSV header.' };
  }
  if (amtIdx === -1 && debitIdx === -1 && creditIdx === -1) {
    return { rows: [], error: 'Could not detect an Amount or Debit/Credit column in the CSV header.' };
  }

  const dataRows = matrix.slice(1, 1 + MAX_IMPORT_ROWS);
  const parsed: ParsedCsvRow[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const cols = dataRows[i];
    const description = sanitizeCsvTextCell(cols[descIdx] || '');
    if (!description) continue;

    const dateInfo = dateIdx !== -1 ? normalizeDateIso(cols[dateIdx] || '') : { iso: new Date().toISOString().slice(0, 10), valid: false };
    const reference_code = refIdx !== -1 ? sanitizeCsvTextCell(cols[refIdx] || '') : '';
    const source_category = catIdx !== -1 ? sanitizeCsvTextCell(cols[catIdx] || '') : '';

    let amount_cents = 0;
    let flow_type: ReconFlowType = 'outflow';
    let validAmount = false;

    if (debitIdx !== -1 || creditIdx !== -1) {
      const deb = debitIdx !== -1 ? parseAmountCents(cols[debitIdx] || '') : { cents: 0, negative: false, valid: false };
      const cr = creditIdx !== -1 ? parseAmountCents(cols[creditIdx] || '') : { cents: 0, negative: false, valid: false };
      if (cr.valid && cr.cents > 0) {
        amount_cents = cr.cents;
        flow_type = 'inflow';
        validAmount = true;
      } else if (deb.valid && deb.cents > 0) {
        amount_cents = deb.cents;
        flow_type = 'outflow';
        validAmount = true;
      }
    }

    if (!validAmount && amtIdx !== -1) {
      const amt = parseAmountCents(cols[amtIdx] || '');
      if (amt.valid) {
        amount_cents = amt.cents;
        const typeRaw = typeIdx !== -1 ? (cols[typeIdx] || '').toLowerCase() : '';
        if (typeRaw.includes('credit') || typeRaw === 'cr' || typeRaw.includes('inflow') || typeRaw.includes('income') || typeRaw.includes('deposit')) {
          flow_type = 'inflow';
        } else if (typeRaw.includes('debit') || typeRaw === 'dr' || typeRaw.includes('outflow') || typeRaw.includes('expense') || typeRaw.includes('withdrawal')) {
          flow_type = 'outflow';
        } else {
          flow_type = amt.negative ? 'outflow' : 'inflow';
        }
        validAmount = true;
      }
    }

    if (!validAmount) continue;

    parsed.push({
      row_index: parsed.length + 1,
      occurred_at: dateInfo.iso,
      description: description.slice(0, 180),
      reference_code: reference_code.slice(0, 80),
      amount_cents,
      flow_type,
      source_category: source_category.slice(0, 80),
      parse_warning: dateInfo.valid ? '' : 'Unrecognized or missing date — defaulted to today',
    });
  }

  if (parsed.length === 0) {
    return { rows: [], error: 'No valid transaction rows with positive amounts were found in this CSV.' };
  }

  return { rows: parsed };
}

function txFlowType(type: string): ReconFlowType | null {
  if (type === 'income' || type === 'deposit') return 'inflow';
  if (type === 'expense' || type === 'withdrawal') return 'outflow';
  return null;
}

function tokenize(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return new Set(words);
}

function textSimilarity(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let overlap = 0;
  for (const w of ta) {
    if (tb.has(w)) overlap += 1;
  }
  return overlap / Math.max(1, Math.min(ta.size, tb.size));
}

function daysBetweenIso(a: string, b: string): number {
  const da = Date.parse(`${a.slice(0, 10)}T00:00:00Z`);
  const db = Date.parse(`${b.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(da) || !Number.isFinite(db)) return 999;
  return Math.abs(Math.round((da - db) / 86_400_000));
}

export function matchAndClassifyRows(params: {
  rows: ParsedCsvRow[];
  existingTransactions: ReconExistingTx[];
  rules: ReconRule[];
}): ReconciledRowCandidate[] {
  const activeRules = params.rules.filter((r) => r.is_active === 1 && r.pattern.trim().length > 0);
  const validTxs = params.existingTransactions.filter((t) => t.status !== 'failed');
  const seenBatchKeys = new Set<string>();

  return params.rows.map((row) => {
    // 1. Duplicate matching against existing ledger transactions
    let bestMatch: { tx: ReconExistingTx; confidence: number; reason: string } | null = null;
    const rowRefLower = row.reference_code.trim().toLowerCase();

    for (const tx of validTxs) {
      const flow = txFlowType(tx.type);
      if (rowRefLower && tx.reference_code.trim().toLowerCase() === rowRefLower) {
        bestMatch = { tx, confidence: 100, reason: `Exact ref match (${tx.reference_code})` };
        break;
      }

      if (flow !== row.flow_type || tx.amount_cents !== row.amount_cents) continue;
      const dayGap = daysBetweenIso(row.occurred_at, tx.occurred_at);
      if (dayGap > 7) continue;

      const sim = textSimilarity(row.description, tx.title);
      if (dayGap <= 3 && sim >= 0.35) {
        const conf = sim >= 0.7 ? 96 : 90;
        if (!bestMatch || conf > bestMatch.confidence) {
          bestMatch = {
            tx,
            confidence: conf,
            reason: `Amount + date (${dayGap}d) + description match`,
          };
        }
      } else if (dayGap <= 2) {
        const conf = 82;
        if (!bestMatch || conf > bestMatch.confidence) {
          bestMatch = {
            tx,
            confidence: conf,
            reason: `Same amount within ${dayGap}d — review match`,
          };
        }
      } else {
        const conf = 65;
        if (!bestMatch || conf > bestMatch.confidence) {
          bestMatch = {
            tx,
            confidence: conf,
            reason: `Possible duplicate (${dayGap}d apart, same amount)`,
          };
        }
      }
    }

    // Intra-batch duplicate check
    const batchKey = `${row.occurred_at}|${row.flow_type}|${row.amount_cents}|${row.description.toLowerCase().slice(0, 40)}`;
    const isIntraDuplicate = seenBatchKeys.has(batchKey);
    seenBatchKeys.add(batchKey);

    // 2. Categorization via user rules first, then CSV source category, then keyword defaults
    let suggested_category = row.source_category || '';
    let applied_rule_id: number | null = null;
    let applied_rule_label = '';

    const descLower = row.description.toLowerCase();
    const matchedUserRule = activeRules.find(
      (r) =>
        (r.flow_type === 'any' || r.flow_type === row.flow_type) &&
        descLower.includes(r.pattern.trim().toLowerCase())
    );

    if (matchedUserRule) {
      suggested_category = matchedUserRule.category;
      applied_rule_id = matchedUserRule.id;
      applied_rule_label = `Rule: ${matchedUserRule.pattern}`;
    } else if (!suggested_category) {
      const fallbackRule = DEFAULT_KEYWORD_RULES.find(
        (r) =>
          (r.flow === 'any' || r.flow === row.flow_type) &&
          descLower.includes(r.pattern)
      );
      if (fallbackRule) {
        suggested_category = fallbackRule.category;
        applied_rule_label = `Auto: ${fallbackRule.pattern}`;
      }
    }

    if (!suggested_category) {
      suggested_category = 'Uncategorized';
    }

    // 3. Determine action & exception flag
    let action: ReconAction = 'post';
    let is_exception = false;
    const exceptions: string[] = [];

    if (bestMatch && bestMatch.confidence >= 85) {
      action = 'skip_duplicate';
    } else if (isIntraDuplicate) {
      action = 'skip_duplicate';
      exceptions.push('Duplicate line inside uploaded CSV');
      is_exception = true;
    } else if (bestMatch && bestMatch.confidence >= 60) {
      is_exception = true;
      exceptions.push(bestMatch.reason);
    }

    if (row.parse_warning) {
      is_exception = true;
      exceptions.push(row.parse_warning);
    }

    if (suggested_category === 'Uncategorized' && action === 'post') {
      is_exception = true;
      exceptions.push('Uncategorized entry needs review');
    }

    if (row.amount_cents >= LARGE_AMOUNT_EXCEPTION_CENTS && action === 'post' && !matchedUserRule) {
      is_exception = true;
      exceptions.push('High-value entry above review threshold');
    }

    return {
      row_index: row.row_index,
      occurred_at: row.occurred_at,
      description: row.description,
      reference_code: row.reference_code,
      amount_cents: row.amount_cents,
      flow_type: row.flow_type,
      suggested_category,
      matched_tx_id: bestMatch?.tx.id ?? null,
      matched_ref_code: bestMatch?.tx.reference_code ?? '',
      match_confidence: isIntraDuplicate && !bestMatch ? 95 : bestMatch?.confidence ?? 0,
      match_reason: isIntraDuplicate && !bestMatch ? 'Repeated row in CSV file' : bestMatch?.reason ?? '',
      applied_rule_id,
      applied_rule_label,
      action,
      is_exception,
      exception_reason: exceptions.join(' · '),
    };
  });
}

export function summarizeBatchRows(
  rows: Array<{
    action: ReconAction;
    amount_cents: number;
    flow_type: ReconFlowType;
    suggested_category: string;
    is_exception: boolean | number;
    applied_rule_label?: string;
  }>
): ReconBatchSummary {
  let to_post_count = 0;
  let duplicate_count = 0;
  let skipped_count = 0;
  let auto_categorized_count = 0;
  let exception_count = 0;
  let inflow_post_cents = 0;
  let outflow_post_cents = 0;

  for (const r of rows) {
    if (r.action === 'post') {
      to_post_count += 1;
      if (r.flow_type === 'inflow') inflow_post_cents += r.amount_cents;
      else outflow_post_cents += r.amount_cents;
    } else if (r.action === 'skip_duplicate') {
      duplicate_count += 1;
    } else {
      skipped_count += 1;
    }
    if (r.suggested_category && r.suggested_category !== 'Uncategorized') {
      auto_categorized_count += 1;
    }
    if (Boolean(r.is_exception)) {
      exception_count += 1;
    }
  }

  return {
    total_rows: rows.length,
    to_post_count,
    duplicate_count,
    skipped_count,
    auto_categorized_count,
    exception_count,
    inflow_post_cents,
    outflow_post_cents,
    net_post_cents: inflow_post_cents - outflow_post_cents,
  };
}
