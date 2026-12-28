import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnalyticsPdfBytes,
  buildAnalyticsSummaryCsv,
  buildExportFilename,
  escapeCsvCell,
  sanitizePdfText,
} from './analyticsExport';
import type { AnalyticsOverview } from '../types';

const SAMPLE_OVERVIEW: AnalyticsOverview = {
  kpis: {
    total_revenue_cents: 12540050,
    yearly_revenue_cents: 45120000,
    total_expenses_cents: 4820025,
    net_profit_cents: 7720025,
    profit_margin_pct: 61.6,
    net_cashflow_cents: 6910000,
    incoming_cash_cents: 8700000,
    outgoing_cash_cents: 1790000,
    total_assets_cents: 84250000,
    revenue_delta_pct: 12.4,
    expenses_delta_pct: -3.2,
    profit_delta_pct: 18.6,
    cashflow_delta_pct: 14.1,
    assets_delta_pct: 6.5,
  },
  monthly_series: [
    {
      label: 'Jan',
      revenue: 40000,
      expenses: 15000,
      profit: 25000,
      cashflow: 22000,
      assets: 800000,
      cash_in: 41000,
      cash_out: 19000,
      previous_revenue: 36000,
      previous_expenses: 15500,
      previous_profit: 20500,
      previous_cashflow: 19000,
    },
    {
      label: 'Feb',
      revenue: 45400,
      expenses: 16200,
      profit: 29200,
      cashflow: 26100,
      assets: 842500,
      cash_in: 46000,
      cash_out: 19900,
      previous_revenue: 39000,
      previous_expenses: 16000,
      previous_profit: 23000,
      previous_cashflow: 21000,
    },
  ],
  expense_by_category: [
    { category: 'Payroll & Advisory', amount_cents: 3000000 },
    { category: 'Infrastructure & Cloud', amount_cents: 1820025 },
  ],
  health: {
    score: 88,
    targetAchievementPct: 94,
    tierLabel: 'Strong',
    trend_points: 12,
    monthly_performance_pct: 6.4,
  },
  distribution: [
    { name: 'Operating', value_cents: 34250000 },
    { name: 'Investments', value_cents: 50000000 },
  ],
  recent_activity: [],
  accounts_count: 4,
  transactions_count: 42,
};

test('escapeCsvCell neutralizes spreadsheet formula injection and quotes commas', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(escapeCsvCell('+100'), "'+100");
  assert.equal(escapeCsvCell('Payroll, Q4'), '"Payroll, Q4"');
  assert.equal(escapeCsvCell('He said "ok"'), '"He said ""ok"""');
});

test('sanitizePdfText normalizes INR, AED, and European currency symbols cleanly for Helvetica', () => {
  assert.equal(sanitizePdfText('₹12,50,000.00'), 'INR 12,50,000.00');
  assert.equal(sanitizePdfText('د.إ 45,000.00'), 'AED 45,000.00');
  assert.equal(sanitizePdfText('€9,200.50'), 'EUR 9,200.50');
});

test('buildAnalyticsSummaryCsv renders KPI summary, monthly series, and expense mix', () => {
  const csv = buildAnalyticsSummaryCsv({
    overview: SAMPLE_OVERVIEW,
    currency: 'INR',
    days: 90,
    cadence: 'quarterly',
    generatedAt: new Date('2026-12-27T10:00:00Z'),
  });

  assert.match(csv, /Auvrenta Financial Analytics Summary/);
  assert.match(csv, /Cadence,Quarterly/);
  assert.match(csv, /Horizon Days,90/);
  assert.match(csv, /Display Currency,INR/);
  assert.match(csv, /Total Revenue/);
  assert.match(csv, /Operating Expenses/);
  assert.match(csv, /Payroll & Advisory/);
  assert.match(csv, /62\.2%/);
});

test('buildAnalyticsPdfBytes produces a valid PDF 1.4 binary with header, xref, and EOF trailer', () => {
  const bytes = buildAnalyticsPdfBytes({
    overview: SAMPLE_OVERVIEW,
    currency: 'USD',
    days: 30,
    cadence: 'monthly',
    generatedAt: new Date('2026-12-27T10:00:00Z'),
  });

  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.byteLength > 800);

  const decoded = new TextDecoder().decode(bytes);
  assert.ok(decoded.startsWith('%PDF-1.4\n'), 'Must start with PDF-1.4 header');
  assert.ok(decoded.includes('\nxref\n0 8\n'), 'Must include valid xref table for 7 objects');
  assert.ok(decoded.endsWith('%%EOF\n'), 'Must end with %%EOF');
  assert.ok(decoded.includes('AUVRENTA EXECUTIVE FINANCIAL REPORT'));
  assert.ok(decoded.includes('Total Revenue'));
  assert.ok(decoded.includes('Payroll & Advisory'));
});

test('buildExportFilename formats clean cadence-scoped filenames', () => {
  const fixedDate = new Date('2026-12-27T08:00:00Z');
  assert.equal(
    buildExportFilename('executive-report', 'annual', 'pdf', fixedDate),
    'auvrenta-annual-executive-report-2026-12-27.pdf'
  );
  assert.equal(
    buildExportFilename('analytics-summary', 'monthly', 'csv', fixedDate),
    'auvrenta-monthly-analytics-summary-2026-12-27.csv'
  );
});
