import type { AnalyticsOverview } from '../types';
import { formatCentsExact } from './finance';

export type AnalyticsExportCadence = 'monthly' | 'quarterly' | 'annual';

export interface AnalyticsExportPayload {
  overview: AnalyticsOverview;
  currency: string;
  days: number;
  cadence: AnalyticsExportCadence;
  generatedAt?: Date;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection and RFC-4180 escapes CSV cells.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function csvRow(cells: Array<unknown>): string {
  return cells.map(escapeCsvCell).join(',');
}

/**
 * Converts Unicode typography and currency symbols into WinAnsi / ASCII-safe strings
 * so built-in Helvetica PDF fonts render INR, AED, EUR, GBP, JPY, etc. without garbled glyphs.
 */
export function sanitizePdfText(value: string): string {
  return value
    .replace(/د\.إ\s?/g, 'AED ')
    .replace(/₹\s?/g, 'INR ')
    .replace(/€/g, 'EUR ')
    .replace(/£/g, 'GBP ')
    .replace(/¥/g, 'JPY ')
    .replace(/₩/g, 'KRW ')
    .replace(/CHF\s?/g, 'CHF ')
    .replace(/[—–]/g, '-')
    .replace(/[•·]/g, ' | ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function escapePdfLiteral(value: string): string {
  return sanitizePdfText(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function formatCadenceLabel(cadence: AnalyticsExportCadence): string {
  if (cadence === 'quarterly') return 'Quarterly';
  if (cadence === 'annual') return 'Annual';
  return 'Monthly';
}

export function buildExportFilename(
  kind: 'executive-report' | 'analytics-summary' | 'ledger-transactions',
  cadence: AnalyticsExportCadence,
  ext: 'pdf' | 'csv',
  date: Date = new Date()
): string {
  const stamp = date.toISOString().slice(0, 10);
  return `auvrenta-${cadence}-${kind}-${stamp}.${ext}`;
}

export function buildAnalyticsSummaryCsv({
  overview,
  currency,
  days,
  cadence,
  generatedAt = new Date(),
}: AnalyticsExportPayload): string {
  const k = overview.kpis;
  const lines: string[] = [];

  lines.push(csvRow(['Auvrenta Financial Analytics Summary']));
  lines.push(csvRow(['Cadence', formatCadenceLabel(cadence)]));
  lines.push(csvRow(['Horizon Days', days]));
  lines.push(csvRow(['Display Currency', currency]));
  lines.push(csvRow(['Generated At', generatedAt.toISOString()]));
  lines.push('');

  lines.push(csvRow(['Executive KPI Summary']));
  lines.push(csvRow(['Metric', `Amount (${currency})`, 'Minor Units', 'Period Delta (%)']));
  const kpiRows: Array<[string, number, number]> = [
    ['Total Revenue', k.total_revenue_cents, k.revenue_delta_pct],
    ['Operating Expenses', k.total_expenses_cents, k.expenses_delta_pct],
    ['Net Profit / Loss', k.net_profit_cents, k.profit_delta_pct],
    ['Net Cash Flow', k.net_cashflow_cents, k.cashflow_delta_pct],
    ['Total Asset Base', k.total_assets_cents, k.assets_delta_pct],
  ];
  for (const [label, cents, delta] of kpiRows) {
    lines.push(
      csvRow([
        label,
        formatCentsExact(cents, currency),
        (cents / 100).toFixed(2),
        `${delta > 0 ? '+' : ''}${delta}%`,
      ])
    );
  }
  lines.push('');

  lines.push(csvRow(['Monthly Performance Series']));
  lines.push(
    csvRow([
      'Period',
      `Revenue (${currency})`,
      `Expenses (${currency})`,
      `Net Profit (${currency})`,
      `Net Cash Flow (${currency})`,
      `Cash Inflow (${currency})`,
      `Cash Outflow (${currency})`,
    ])
  );
  for (const pt of overview.monthly_series) {
    lines.push(
      csvRow([
        pt.label,
        Number(pt.revenue || 0).toFixed(2),
        Number(pt.expenses || 0).toFixed(2),
        Number(pt.profit || 0).toFixed(2),
        Number(pt.cashflow || 0).toFixed(2),
        Number(pt.cash_in || 0).toFixed(2),
        Number(pt.cash_out || 0).toFixed(2),
      ])
    );
  }
  lines.push('');

  lines.push(csvRow(['Operating Expense Mix']));
  lines.push(csvRow(['Category', `Amount (${currency})`, 'Share (%)']));
  const totalExpCents = overview.expense_by_category.reduce(
    (sum, item) => sum + Math.max(0, item.amount_cents),
    0
  );
  for (const cat of overview.expense_by_category) {
    const sharePct = totalExpCents > 0 ? Math.round((cat.amount_cents / totalExpCents) * 1000) / 10 : 0;
    lines.push(csvRow([cat.category, formatCentsExact(cat.amount_cents, currency), `${sharePct}%`]));
  }

  return lines.join('\r\n');
}

function formatMajorValue(majorAmount: number, currency: string): string {
  return formatCentsExact(Math.round(majorAmount * 100), currency);
}

function padRight(text: string, width: number): string {
  const clean = sanitizePdfText(text);
  return clean.length >= width ? clean.slice(0, width) : clean + ' '.repeat(width - clean.length);
}

function padLeft(text: string, width: number): string {
  const clean = sanitizePdfText(text);
  return clean.length >= width ? clean.slice(0, width) : ' '.repeat(width - clean.length) + clean;
}

/**
 * Generates a standards-compliant PDF 1.4 binary containing the financial analytics report.
 */
export function buildAnalyticsPdfBytes({
  overview,
  currency,
  days,
  cadence,
  generatedAt = new Date(),
}: AnalyticsExportPayload): Uint8Array {
  const k = overview.kpis;
  const commands: string[] = [];

  const drawText = (
    x: number,
    y: number,
    text: string,
    options?: { font?: 'F1' | 'F2' | 'F3'; size?: number; rgb?: [number, number, number] }
  ) => {
    const font = options?.font ?? 'F1';
    const size = options?.size ?? 10;
    const [r, g, b] = options?.rgb ?? [0.09, 0.09, 0.09];
    commands.push(
      `BT /${font} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 1 0 0 1 ${x} ${y} Tm (${escapePdfLiteral(text)}) Tj ET`
    );
  };

  const drawRule = (y: number, gray = 0.88, width = 0.75) => {
    commands.push(`${gray} ${gray} ${gray} RG ${width} w 44 ${y} m 568 ${y} l S`);
  };

  // Header band
  commands.push('0.090 0.090 0.090 rg 44 720 524 52 re f');
  drawText(58, 750, 'AUVRENTA EXECUTIVE FINANCIAL REPORT', {
    font: 'F2',
    size: 13,
    rgb: [0.97, 0.97, 0.96],
  });
  drawText(
    58,
    732,
    `${formatCadenceLabel(cadence)} Cadence  |  Window: Last ${days} Days  |  Currency: ${currency}  |  Generated: ${generatedAt.toISOString().slice(0, 10)}`,
    { font: 'F1', size: 8.5, rgb: [0.76, 0.76, 0.74] }
  );

  let y = 696;
  drawText(44, y, 'EXECUTIVE KPI SUMMARY', { font: 'F2', size: 10.5, rgb: [0.557, 0.455, 0.294] });
  y -= 8;
  drawRule(y, 0.84, 0.75);
  y -= 16;

  drawText(44, y, 'METRIC', { font: 'F2', size: 8.5, rgb: [0.42, 0.42, 0.42] });
  drawText(280, y, `VALUE (${currency})`, { font: 'F2', size: 8.5, rgb: [0.42, 0.42, 0.42] });
  drawText(470, y, 'PERIOD CHANGE', { font: 'F2', size: 8.5, rgb: [0.42, 0.42, 0.42] });
  y -= 14;

  const kpiItems: Array<[string, number, number]> = [
    ['Total Revenue', k.total_revenue_cents, k.revenue_delta_pct],
    ['Operating Expenses', k.total_expenses_cents, k.expenses_delta_pct],
    ['Net Profit / Loss', k.net_profit_cents, k.profit_delta_pct],
    ['Net Cash Flow', k.net_cashflow_cents, k.cashflow_delta_pct],
    ['Consolidated Asset Base', k.total_assets_cents, k.assets_delta_pct],
  ];

  for (const [label, cents, delta] of kpiItems) {
    drawText(44, y, label, { font: 'F2', size: 9.5 });
    drawText(280, y, formatCentsExact(cents, currency), { font: 'F3', size: 9.5 });
    const deltaText = `${delta > 0 ? '+' : ''}${delta}% vs previous`;
    const deltaRgb: [number, number, number] =
      delta > 0 ? [0.094, 0.435, 0.314] : delta < 0 ? [0.722, 0.196, 0.196] : [0.39, 0.39, 0.39];
    drawText(470, y, deltaText, { font: 'F1', size: 9, rgb: deltaRgb });
    y -= 16;
  }

  // Monthly P&L & Cash Flow table
  y -= 12;
  drawText(44, y, 'MONTHLY P&L AND CASH FLOW SERIES', {
    font: 'F2',
    size: 10.5,
    rgb: [0.557, 0.455, 0.294],
  });
  y -= 8;
  drawRule(y, 0.84, 0.75);
  y -= 15;

  drawText(
    44,
    y,
    `${padRight('Period', 10)}  ${padLeft('Revenue', 15)}  ${padLeft('Expenses', 15)}  ${padLeft('Net Profit', 15)}  ${padLeft('Cash Flow', 15)}`,
    { font: 'F3', size: 8, rgb: [0.42, 0.42, 0.42] }
  );
  y -= 13;

  const seriesSlice = overview.monthly_series.slice(-10);
  if (seriesSlice.length === 0) {
    drawText(44, y, 'No ledger period series recorded in selected window.', {
      font: 'F1',
      size: 9,
      rgb: [0.45, 0.45, 0.45],
    });
    y -= 16;
  } else {
    for (const pt of seriesSlice) {
      const line = `${padRight(pt.label, 10)}  ${padLeft(formatMajorValue(Number(pt.revenue || 0), currency), 15)}  ${padLeft(formatMajorValue(Number(pt.expenses || 0), currency), 15)}  ${padLeft(formatMajorValue(Number(pt.profit || 0), currency), 15)}  ${padLeft(formatMajorValue(Number(pt.cashflow || 0), currency), 15)}`;
      drawText(44, y, line, { font: 'F3', size: 8.2 });
      y -= 13.5;
    }
  }

  // Operating Expense Mix
  y -= 14;
  drawText(44, y, 'OPERATING EXPENSE MIX', {
    font: 'F2',
    size: 10.5,
    rgb: [0.557, 0.455, 0.294],
  });
  y -= 8;
  drawRule(y, 0.84, 0.75);
  y -= 15;

  const expenseSlice = overview.expense_by_category.slice(0, 8);
  const totalExpCents = overview.expense_by_category.reduce(
    (sum, item) => sum + Math.max(0, item.amount_cents),
    0
  );

  if (expenseSlice.length === 0) {
    drawText(44, y, 'No operating expenses recorded in selected horizon.', {
      font: 'F1',
      size: 9,
      rgb: [0.45, 0.45, 0.45],
    });
    y -= 14;
  } else {
    for (const cat of expenseSlice) {
      if (y < 76) break;
      const share = totalExpCents > 0 ? Math.round((cat.amount_cents / totalExpCents) * 1000) / 10 : 0;
      drawText(44, y, cat.category, { font: 'F1', size: 9.2 });
      drawText(280, y, formatCentsExact(cat.amount_cents, currency), { font: 'F3', size: 9.2 });
      drawText(470, y, `${share}% of total`, { font: 'F1', size: 9, rgb: [0.39, 0.39, 0.39] });
      y -= 14.5;
    }
  }

  // Footer
  drawRule(52, 0.88, 0.5);
  drawText(
    44,
    38,
    'Auvrenta Treasury & Financial Analytics  |  Authoritative Ledger Export',
    { font: 'F1', size: 8, rgb: [0.48, 0.48, 0.48] }
  );
  drawText(522, 38, 'Page 1 of 1', { font: 'F1', size: 8, rgb: [0.48, 0.48, 0.48] });

  const streamContent = commands.join('\n');
  const encoder = new TextEncoder();
  const streamBytes = encoder.encode(streamContent);

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
    `7 0 obj\n<< /Length ${streamBytes.byteLength} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const parts: string[] = [header];
  const offsets: number[] = [0];
  let runningByteOffset = encoder.encode(header).byteLength;

  for (const obj of objects) {
    offsets.push(runningByteOffset);
    parts.push(obj);
    runningByteOffset += encoder.encode(obj).byteLength;
  }

  const xrefOffset = runningByteOffset;
  const xrefLines: string[] = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(xrefLines.join(''), trailer);

  return encoder.encode(parts.join(''));
}

export function triggerBlobDownload(
  data: BlobPart,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([data], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
