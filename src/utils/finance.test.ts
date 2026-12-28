import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsvDocument,
  calculateCompoundGrowth,
  calculateCompoundInterest,
  calculateDeltaPct,
  calculateEmi,
  calculateFinancialHealthScore,
  calculateLoanSchedule,
  calculateNetWorth,
  calculateProfitMargin,
  calculateProfitMarginPct,
  calculateSimpleInterest,
  calculateSip,
  calculateTaxEstimate,
  chunkReferenceCode,
  formatCents,
  formatCentsExact,
  formatIndianCurrency,
  formatOtpChunked,
  formatPhoneChunked,
  maskAccountNumber,
  parseCurrencyToCents,
} from './finance.ts';
import {
  getPasswordStrength,
  validateOtpInput,
  validatePhoneInput,
  validateRegisterForm,
} from './validation.ts';

test('parseCurrencyToCents avoids floating point drift', () => {
  assert.equal(parseCurrencyToCents('19.99'), 1999);
  assert.equal(parseCurrencyToCents('$1,250.45'), 125045);
  assert.equal(parseCurrencyToCents(100.1), 10010);
});

test('formatCents and formatCentsExact format currency cleanly', () => {
  assert.equal(formatCents(4587300), '$45,873');
  assert.equal(formatCentsExact(4587300), '$45,873.00');
  assert.equal(formatCents(125050), '$1,250.50');
});

test('calculateDeltaPct handles positive, negative, and zero baselines', () => {
  assert.equal(calculateDeltaPct(1142, 1000), 14.2);
  assert.equal(calculateDeltaPct(900, 1000), -10);
  assert.equal(calculateDeltaPct(500, 0), 100);
  assert.equal(calculateDeltaPct(0, 0), 0);
});

test('calculateProfitMarginPct computes margin accurately', () => {
  assert.equal(calculateProfitMarginPct(100000, 62000), 38);
  assert.equal(calculateProfitMarginPct(0, 5000), 0);
});

test('calculateFinancialHealthScore bounds score 0-100 and sets tier label', () => {
  const high = calculateFinancialHealthScore({
    revenueCents: 12000000,
    expensesCents: 6000000,
    totalAssetsCents: 180000000,
    liabilitiesCents: 30000000,
    targetRevenueCents: 11000000,
  });
  assert.ok(high.score >= 80 && high.score <= 100);
  assert.equal(high.tierLabel, 'Ahead of plan');

  const low = calculateFinancialHealthScore({
    revenueCents: 100000,
    expensesCents: 120000,
    totalAssetsCents: 100000,
    liabilitiesCents: 500000,
    targetRevenueCents: 1000000,
  });
  assert.ok(low.score >= 0 && low.score < 45);
  assert.equal(low.tierLabel, 'Needs Attention');

  const empty = calculateFinancialHealthScore({
    revenueCents: 0,
    expensesCents: 0,
    totalAssetsCents: 0,
    liabilitiesCents: 0,
    targetRevenueCents: 24000000,
  });
  assert.equal(empty.score, 0);
  assert.equal(empty.targetAchievementPct, 0);
  assert.equal(empty.tierLabel, 'No activity yet');
});

test('buildCsvDocument escapes commas, quotes, newlines, and spreadsheet formulas while keeping negative numbers', () => {
  const csv = buildCsvDocument(['Name', 'Notes'], [['Acme, Corp', 'He said "Approved"']]);
  assert.equal(csv, 'Name,Notes\n"Acme, Corp","He said ""Approved"""');

  const formulaSafe = buildCsvDocument(
    ['Title', 'Amount'],
    [
      ['=SUM(A1:A2)', '-45.00'],
      ['+cmd|calc', '-InvoiceNote'],
      ['@HYPERLINK("http://x")', '\tIndented'],
    ]
  );
  assert.equal(
    formulaSafe,
    'Title,Amount\n\'=SUM(A1:A2),-45.00\n\'+cmd|calc,\'-InvoiceNote\n"\'@HYPERLINK(""http://x"")",\'\tIndented'
  );
});

test('calculateCompoundGrowth returns expected schedule length and positive growth', () => {
  const schedule = calculateCompoundGrowth(10000, 500, 8, 5);
  assert.equal(schedule.length, 6);
  assert.ok(schedule[5].totalValue > schedule[5].principalContributed);
  assert.ok(schedule[5].interestEarned > 0);
});

test('calculateEmi and calculateLoanSchedule compute accurate loan repayment', () => {
  const emi = calculateEmi(100000, 12, 12);
  assert.ok(Math.abs(emi.monthlyEmi - 8884.88) < 0.05);
  assert.ok(emi.totalInterest > 6000 && emi.totalInterest < 7000);

  const sched = calculateLoanSchedule(100000, 12, 1);
  assert.equal(sched.yearlySchedule.length, 1);
  assert.equal(sched.yearlySchedule[0].remainingBalance, 0);
});

test('calculateSip, calculateCompoundInterest, and calculateSimpleInterest match mathematical formulas', () => {
  const sip = calculateSip(1000, 12, 5);
  assert.equal(sip.totalInvested, 60000);
  assert.ok(sip.maturityValue > 80000);

  const ci = calculateCompoundInterest(10000, 10, 1, 2);
  assert.equal(ci.finalAmount, 12100);
  assert.equal(ci.accumulatedInterest, 2100);

  const si = calculateSimpleInterest(10000, 5, 3);
  assert.equal(si.interestEarned, 1500);
  assert.equal(si.finalAmount, 11500);
});

test('calculateTaxEstimate, calculateNetWorth, and calculateProfitMargin compute expected values', () => {
  const tax = calculateTaxEstimate(120000, 20000, 22, 0);
  assert.equal(tax.taxableIncome, 100000);
  assert.equal(tax.estimatedTax, 22000);
  assert.equal(tax.netAfterTax, 98000);

  assert.equal(calculateNetWorth(500000, 150000), 350000);

  const pm = calculateProfitMargin(100000, 40000, 25000);
  assert.equal(pm.grossProfit, 60000);
  assert.equal(pm.netProfit, 35000);
  assert.equal(pm.grossMarginPct, 60);
  assert.equal(pm.netMarginPct, 35);
});

test('UX Law 01: formatIndianCurrency and formatCents INR format en-IN lakh/crore grouping cleanly', () => {
  assert.equal(formatIndianCurrency(1245678.9), '₹12,45,678.90');
  assert.equal(formatIndianCurrency(48500, 0), '₹48,500');
  assert.equal(formatCents(124567890, 'INR'), '₹12,45,678.90');
  assert.equal(formatCents(4587300, 'INR'), '₹45,873');
});

test('UX Law 01: chunked phone, masked account number, reference chunking, and OTP chunking', () => {
  assert.equal(formatPhoneChunked('+919876543210'), '+91 98765 43210');
  assert.equal(formatPhoneChunked('9876543210'), '98765 43210');
  assert.equal(formatPhoneChunked('12125550148'), '+1 (212) 555-0148');

  assert.equal(maskAccountNumber('ACC-9940-4821', false), 'XXXX XXXX 4821');
  assert.equal(maskAccountNumber('ACC-9940-4821', true), 'ACC-9940-4821');

  assert.equal(chunkReferenceCode('tx88214821'), 'TX88-2148-21');
  assert.equal(chunkReferenceCode('AUR-9042-71'), 'AUR-9042-71');

  assert.equal(formatOtpChunked('482910'), '482 910');
  assert.equal(formatOtpChunked('482'), '482');
});

test('UX Law 02: inline validation helpers report strength, OTP, phone, and confirmPassword errors', () => {
  const weak = getPasswordStrength('abc');
  assert.equal(weak.score, 1);
  assert.equal(weak.label, 'Weak');

  const verified = getPasswordStrength('AurelisTreasury#2026');
  assert.equal(verified.score, 4);
  assert.equal(verified.label, 'Verified');

  assert.ok(validateOtpInput('12345'));
  assert.equal(validateOtpInput('482 910'), null);

  assert.ok(validatePhoneInput('123'));
  assert.equal(validatePhoneInput('+91 98765 43210'), null);

  const mismatch = validateRegisterForm({
    fullName: 'Asha Rao',
    companyName: 'Rao Capital',
    email: 'asha@raocapital.in',
    password: 'Password123',
    confirmPassword: 'Password124',
    acceptLegal: true,
  });
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.errors.confirmPassword, 'Passwords do not match.');
});

