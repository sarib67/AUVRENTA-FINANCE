import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calculator,
  RotateCcw,
  Save,
  Info,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { AURELIS_EASE, MotionCollapse, MotionSection } from '../components/MotionPrimitives';
import { LiquidTabs, MagneticSaveButton } from '../components/OpticalGlass';
import { useSessionState } from '../hooks/usePreservedListState';
import { FieldError } from '../components/FormPrimitives';
import { FxConverterWidget } from '../components/FxConverterWidget';
import { PageHeader } from '../components/DesignPrimitives';
import {
  calculateCompoundInterest,
  calculateEmi,
  calculateLoanSchedule,
  calculateNetWorth,
  calculateProfitMargin,
  calculateSimpleInterest,
  calculateSip,
  calculateTaxEstimate,
  resolveCurrencyLocale,
} from '../utils/finance';
import { AppSelect } from '../components/AppSelect';

type ToolId =
  | 'emi'
  | 'loan'
  | 'sip'
  | 'compound'
  | 'simple'
  | 'tax'
  | 'currency'
  | 'budget'
  | 'networth'
  | 'margin';

const TOOL_TABS: Array<{ id: ToolId; label: string }> = [
  { id: 'emi', label: '1. EMI Calculator' },
  { id: 'loan', label: '2. Loan Schedule' },
  { id: 'sip', label: '3. SIP Projector' },
  { id: 'compound', label: '4. Compound Interest' },
  { id: 'simple', label: '5. Simple Interest' },
  { id: 'tax', label: '6. Tax Estimator' },
  { id: 'currency', label: '7. Currency Converter' },
  { id: 'budget', label: '8. Budget Planner' },
  { id: 'networth', label: '9. Net Worth' },
  { id: 'margin', label: '10. Profit Margin' },
];

const DARK_CHART_COLORS = ['#F5F5F5', '#54C99A', '#D5BE97', '#A3A3A3', '#F07878', '#E6BD72', '#B69B70'];
const LIGHT_CHART_COLORS = ['#171717', '#186F50', '#8E744B', '#636363', '#B83232', '#8F610C', '#858585'];

const num = (v: string, min = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, n) : min;
};

const fmtNum = (n: number) =>
  n.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });

export function ToolsPage() {
  const [activeTool, setActiveTool] = useSessionState<ToolId>('tools.active', 'emi');
  const [showAssumptions, setShowAssumptions] = useState(false);
  const { user } = useAuth();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const chartColors = isDark ? DARK_CHART_COLORS : LIGHT_CHART_COLORS;
  const { pushToast } = useToast();
  const currency = user?.currency_preference || 'USD';
  const locale = resolveCurrencyLocale(currency);
  const formatCur = (amount: number, overrideCurrency?: string) => {
    const targetCur = overrideCurrency || currency;
    const targetLoc = resolveCurrencyLocale(targetCur);
    return new Intl.NumberFormat(targetLoc, {
      style: 'currency',
      currency: targetCur,
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  };

  // 1. EMI
  const [emiPrincipal, setEmiPrincipal] = useState(250000);
  const [emiRate, setEmiRate] = useState(6.8);
  const [emiTenure, setEmiTenure] = useState(10);
  const [emiUnit, setEmiUnit] = useState<'years' | 'months'>('years');
  const emiMonths = emiUnit === 'years' ? emiTenure * 12 : emiTenure;
  const emiRes = useMemo(() => calculateEmi(emiPrincipal, emiRate, emiMonths), [emiPrincipal, emiRate, emiMonths]);

  // 2. Loan
  const [loanPrincipal, setLoanPrincipal] = useState(150000);
  const [loanRate, setLoanRate] = useState(7.2);
  const [loanYears, setLoanYears] = useState(5);
  const loanRes = useMemo(
    () => calculateLoanSchedule(loanPrincipal, loanRate, loanYears),
    [loanPrincipal, loanRate, loanYears]
  );

  // 3. SIP
  const [sipMonthly, setSipMonthly] = useState(2500);
  const [sipReturn, setSipReturn] = useState(10.5);
  const [sipYears, setSipYears] = useState(12);
  const sipRes = useMemo(() => calculateSip(sipMonthly, sipReturn, sipYears), [sipMonthly, sipReturn, sipYears]);

  // 4. Compound Interest
  const [ciPrincipal, setCiPrincipal] = useState(100000);
  const [ciRate, setCiRate] = useState(6.5);
  const [ciFreq, setCiFreq] = useState(12);
  const [ciYears, setCiYears] = useState(8);
  const ciRes = useMemo(
    () => calculateCompoundInterest(ciPrincipal, ciRate, ciFreq, ciYears),
    [ciPrincipal, ciRate, ciFreq, ciYears]
  );

  // 5. Simple Interest
  const [siPrincipal, setSiPrincipal] = useState(50000);
  const [siRate, setSiRate] = useState(5.25);
  const [siYears, setSiYears] = useState(4);
  const siRes = useMemo(() => calculateSimpleInterest(siPrincipal, siRate, siYears), [siPrincipal, siRate, siYears]);

  // 6. Tax Estimator
  const [taxIncome, setTaxIncome] = useState(185000);
  const [taxYear, setTaxYear] = useState('2026');
  const [taxDeductions, setTaxDeductions] = useState(24000);
  const [taxRate, setTaxRate] = useState(22);
  const [taxSurcharge, setTaxSurcharge] = useState(2);
  const taxRes = useMemo(
    () => calculateTaxEstimate(taxIncome, taxDeductions, taxRate, taxSurcharge),
    [taxIncome, taxDeductions, taxRate, taxSurcharge]
  );

  // 7. Currency Converter uses live <FxConverterWidget />

  // 8. Budget Planner
  const [budgetIncome, setBudgetIncome] = useState(18000);
  const [bHousing, setBHousing] = useState(4500);
  const [bFood, setBFood] = useState(1400);
  const [bTransport, setBTransport] = useState(900);
  const [bUtilities, setBUtilities] = useState(650);
  const [bEntertainment, setBEntertainment] = useState(800);
  const [bSavings, setBSavings] = useState(5200);
  const [bOther, setBOther] = useState(1100);
  const [savingBudget, setSavingBudget] = useState(false);

  const budgetOutflows = bHousing + bFood + bTransport + bUtilities + bEntertainment + bOther;
  const totalAllocated = budgetOutflows + bSavings;
  const remainingBalance = budgetIncome - totalAllocated;
  const savingsPct = budgetIncome > 0 ? Math.round((bSavings / budgetIncome) * 1000) / 10 : 0;

  const budgetChartData = [
    { name: 'Housing', value: bHousing },
    { name: 'Food', value: bFood },
    { name: 'Transport', value: bTransport },
    { name: 'Utilities', value: bUtilities },
    { name: 'Entertainment', value: bEntertainment },
    { name: 'Savings', value: bSavings },
    { name: 'Other', value: bOther },
  ].filter((d) => d.value > 0);

  const saveBudgetToDb = async () => {
    setSavingBudget(true);
    try {
      await apiClient.post('/budgets', {
        items: [
          { category: 'Housing', allocated_cents: Math.round(bHousing * 100), spent_cents: Math.round(bHousing * 100) },
          { category: 'Food', allocated_cents: Math.round(bFood * 100), spent_cents: Math.round(bFood * 100) },
          { category: 'Transport', allocated_cents: Math.round(bTransport * 100), spent_cents: Math.round(bTransport * 100) },
          { category: 'Utilities', allocated_cents: Math.round(bUtilities * 100), spent_cents: Math.round(bUtilities * 100) },
          { category: 'Entertainment', allocated_cents: Math.round(bEntertainment * 100), spent_cents: Math.round(bEntertainment * 100) },
          { category: 'Savings', allocated_cents: Math.round(bSavings * 100), spent_cents: Math.round(bSavings * 100) },
          { category: 'Other', allocated_cents: Math.round(bOther * 100), spent_cents: Math.round(bOther * 100) },
        ],
      });
      pushToast({ title: 'Budget saved', description: 'Monthly allocations persisted to SQLite.' });
    } catch (err) {
      pushToast({
        title: 'Could not save budget',
        description: err instanceof ApiError ? err.detail : 'Failed to save allocations.',
        variant: 'error',
      });
    } finally {
      setSavingBudget(false);
    }
  };

  // 9. Net Worth
  const [nwCash, setNwCash] = useState(145000);
  const [nwBank, setNwBank] = useState(320000);
  const [nwInvestments, setNwInvestments] = useState(890000);
  const [nwProperty, setNwProperty] = useState(1250000);
  const [nwLoans, setNwLoans] = useState(410000);
  const [nwCredit, setNwCredit] = useState(18500);
  const [nwOtherDebt, setNwOtherDebt] = useState(25000);
  const nwAssets = nwCash + nwBank + nwInvestments + nwProperty;
  const nwLiabilities = nwLoans + nwCredit + nwOtherDebt;
  const nwNetWorth = calculateNetWorth(nwAssets, nwLiabilities);

  // 10. Profit Margin
  const [pmRevenue, setPmRevenue] = useState(480000);
  const [pmCogs, setPmCogs] = useState(165000);
  const [pmOpex, setPmOpex] = useState(142000);
  const pmRes = useMemo(() => calculateProfitMargin(pmRevenue, pmCogs, pmOpex), [pmRevenue, pmCogs, pmOpex]);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Treasury Calculators"
        title="Financial Tools"
        subtitle="Everything you need to calculate, plan and understand your finances."
      />

      {/* 10-Tool Navigation Tabs */}
      <LiquidTabs
        layoutId="tools-selector-pill"
        variant="grid"
        gridColsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
        size="sm"
        tabs={TOOL_TABS.map((t) => ({ id: t.id, label: t.label }))}
        value={activeTool}
        onChange={(id) => {
          setActiveTool(id as ToolId);
          setShowAssumptions(false);
        }}
      />

      <AnimatePresence mode="wait">
        <motion.div
          key={activeTool}
          initial={{ opacity: 0, y: 8, scale: 0.992 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.22, ease: AURELIS_EASE }}
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5 sm:p-6"
        >
        {/* TOOL 1 — EMI CALCULATOR */}
        {activeTool === 'emi' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold tracking-[-0.015em] flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" /> EMI Calculator
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setEmiPrincipal(250000);
                    setEmiRate(6.8);
                    setEmiTenure(10);
                    setEmiUnit('years');
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="emi-p" className="block text-xs font-medium mb-1">Loan Amount ({currency})</label>
                  <input id="emi-p" type="number" min={0} value={emiPrincipal} onChange={(e) => setEmiPrincipal(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
                </div>
                <div>
                  <label htmlFor="emi-r" className="block text-xs font-medium mb-1">Annual Interest Rate (%)</label>
                  <input id="emi-r" type="number" min={0} step="0.1" value={emiRate} onChange={(e) => setEmiRate(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
                </div>
                <div>
                  <label htmlFor="emi-t" className="block text-xs font-medium mb-1">Loan Tenure</label>
                  <input id="emi-t" type="number" min={1} value={emiTenure} onChange={(e) => setEmiTenure(num(e.target.value, 1))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
                </div>
                <div>
                  <label htmlFor="emi-u" className="block text-xs font-medium mb-1">Tenure Unit</label>
                  <AppSelect id="emi-u" value={emiUnit} onChange={(e) => setEmiUnit(e.target.value as 'years' | 'months')} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm">
                    <option value="years">Years</option>
                    <option value="months">Months</option>
                  </AppSelect>
                </div>
              </div>
              {emiPrincipal <= 0 && (
                <FieldError message="Enter a Loan Amount greater than 0 to compute a monthly installment schedule." />
              )}
              {emiRate > 36 && (
                <FieldError message="Annual interest rate exceeds 36%. Verify terms before modeling." />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-3.5">
                  <p className="text-[11px] font-medium text-[#A3A3A3]">Monthly EMI</p>
                  <p className="text-base lg:text-sm xl:text-base font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(emiRes.monthlyEmi)}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
                  <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Total Interest</p>
                  <p className="text-base lg:text-sm xl:text-base font-semibold font-mono-num tabular-nums text-[#B83232] dark:text-[#F07878] mt-1 break-words">{formatCur(emiRes.totalInterest)}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
                  <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Total Repayment</p>
                  <p className="text-base lg:text-sm xl:text-base font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(emiRes.totalRepayment)}</p>
                </div>
              </div>
            </div>
            <div className="lg:col-span-6 w-full min-w-0 flex flex-col items-center justify-center">
              <div className="w-full h-[220px]">
                <ResponsiveContainer width="100%" height={220} minWidth={0}>
                  <PieChart>
                    <Pie
                      data={[
                        { name: 'Principal', value: emiPrincipal },
                        { name: 'Total Interest', value: emiRes.totalInterest },
                      ]}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={84}
                      paddingAngle={4}
                      isAnimationActive={false}
                      stroke="none"
                    >
                      <Cell fill={isDark ? '#F5F5F5' : '#171717'} />
                      <Cell fill={isDark ? '#54C99A' : '#186F50'} />
                    </Pie>
                    <Tooltip
                      formatter={(v) => formatCur(Number(v || 0))}
                      contentStyle={{
                        borderRadius: '10px',
                        border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                        backgroundColor: isDark ? '#191919' : '#FFFFFF',
                        color: isDark ? '#F5F5F5' : '#171717',
                        fontSize: '11px',
                      }}
                      itemStyle={{ color: isDark ? '#F5F5F5' : '#171717' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex items-center justify-center gap-5 text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#171717] dark:bg-[#F5F5F5]" />
                  Principal
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#186F50] dark:bg-[#54C99A]" />
                  Total Interest
                </span>
              </div>
            </div>
          </div>
        )}

        {/* TOOL 2 — LOAN CALCULATOR */}
        {activeTool === 'loan' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-[-0.015em]">Loan Calculator &amp; Amortization Schedule</h2>
              <button
                type="button"
                onClick={() => {
                  setLoanPrincipal(150000);
                  setLoanRate(7.2);
                  setLoanYears(5);
                }}
                className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="loan-p" className="block text-xs font-medium mb-1">Principal Amount ({currency})</label>
                <input id="loan-p" type="number" min={0} value={loanPrincipal} onChange={(e) => setLoanPrincipal(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="loan-r" className="block text-xs font-medium mb-1">Interest Rate (% p.a.)</label>
                <input id="loan-r" type="number" min={0} step="0.1" value={loanRate} onChange={(e) => setLoanRate(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="loan-y" className="block text-xs font-medium mb-1">Loan Duration (Years)</label>
                <input id="loan-y" type="number" min={1} max={35} value={loanYears} onChange={(e) => setLoanYears(Math.min(35, num(e.target.value, 1)))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-4">
                <p className="text-[11px] font-medium text-[#A3A3A3]">Total Repayment</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(loanRes.totalRepayment)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Interest Payable</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(loanRes.interestPayable)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Monthly Payment</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(loanRes.monthlyPayment)}</p>
              </div>
            </div>
            <div>
              <button
                type="button"
                onClick={() => setShowAssumptions((v) => !v)}
                className="text-xs font-medium text-[#186F50] dark:text-[#54C99A] hover:underline"
              >
                {showAssumptions ? 'Hide yearly amortization table' : 'Inspect yearly amortization breakdown'}
              </button>
              <MotionCollapse open={showAssumptions} className="mt-3">
                <div className="overflow-x-auto max-h-56 border border-[#E6E6E3] dark:border-[#303030] rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]">
                      <tr>
                        <th className="py-2.5 px-4">Year</th>
                        <th className="py-2.5 px-4 text-right">Principal Paid</th>
                        <th className="py-2.5 px-4 text-right">Interest Paid</th>
                        <th className="py-2.5 px-4 text-right">Remaining Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030] font-mono-num">
                      {loanRes.yearlySchedule.map((row) => (
                        <tr key={row.year}>
                          <td className="py-2 px-4">Year {row.year}</td>
                          <td className="py-2 px-4 text-right">{formatCur(row.principalPaid)}</td>
                          <td className="py-2 px-4 text-right">{formatCur(row.interestPaid)}</td>
                          <td className="py-2 px-4 text-right">{formatCur(row.remainingBalance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </MotionCollapse>
            </div>
          </div>
        )}

        {/* TOOL 3 — SIP CALCULATOR */}
        {activeTool === 'sip' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold tracking-[-0.015em]">SIP Investment Projector</h2>
                <button
                  type="button"
                  onClick={() => {
                    setSipMonthly(2500);
                    setSipReturn(10.5);
                    setSipYears(12);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </div>
              <div>
                <label htmlFor="sip-m" className="block text-xs font-medium mb-1">Monthly Investment ({currency})</label>
                <input id="sip-m" type="number" min={0} value={sipMonthly} onChange={(e) => setSipMonthly(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
                {sipMonthly <= 0 && (
                  <FieldError message="Enter a monthly contribution greater than 0 to project returns." />
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sip-r" className="block text-xs font-medium mb-1">Expected Return (%)</label>
                  <input id="sip-r" type="number" min={0} step="0.1" value={sipReturn} onChange={(e) => setSipReturn(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
                </div>
                <div>
                  <label htmlFor="sip-y" className="block text-xs font-medium mb-1">Duration (Years)</label>
                  <input id="sip-y" type="number" min={1} max={40} value={sipYears} onChange={(e) => setSipYears(Math.min(40, num(e.target.value, 1)))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3">
                  <p className="text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3]">Total Invested</p>
                  <p className="text-sm lg:text-[13px] xl:text-sm font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(sipRes.totalInvested)}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3">
                  <p className="text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3]">Est. Returns</p>
                  <p className="text-sm lg:text-[13px] xl:text-sm font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] mt-1 break-words">+{formatCur(sipRes.estimatedReturns)}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-3">
                  <p className="text-[10px] font-medium text-[#A3A3A3]">Maturity Value</p>
                  <p className="text-sm lg:text-[13px] xl:text-sm font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(sipRes.maturityValue)}</p>
                </div>
              </div>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 shrink-0" />
                Results are hypothetical projections based on assumed constant returns, not guaranteed performance.
              </p>
            </div>
            <div className="lg:col-span-7 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={sipRes.schedule}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? '#2A2A2A' : '#E6E6E3'} />
                  <XAxis dataKey="year" tickFormatter={(y) => `Yr ${y}`} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: isDark ? '#929292' : '#636363' }} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: isDark ? '#929292' : '#636363' }}
                    tickFormatter={(v) =>
                      new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(Number(v || 0))
                    }
                  />
                  <Tooltip
                    formatter={(v) => formatCur(Number(v || 0))}
                    contentStyle={{
                      borderRadius: '10px',
                      border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                      backgroundColor: isDark ? '#191919' : '#FFFFFF',
                      color: isDark ? '#F5F5F5' : '#171717',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="invested" name="Invested" stroke={isDark ? '#A3A3A3' : '#636363'} fill={isDark ? '#A3A3A3' : '#636363'} fillOpacity={0.12} />
                  <Area type="monotone" dataKey="value" name="Projected Value" stroke={isDark ? '#54C99A' : '#186F50'} fill={isDark ? '#54C99A' : '#186F50'} fillOpacity={0.18} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* TOOL 4 — COMPOUND INTEREST */}
        {activeTool === 'compound' && (
          <div className="space-y-5 max-w-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-[-0.015em]">Compound Interest Calculator</h2>
              <button type="button" onClick={() => { setCiPrincipal(100000); setCiRate(6.5); setCiFreq(12); setCiYears(8); }} className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3]">
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="ci-p" className="block text-xs font-medium mb-1">Principal</label>
                <input id="ci-p" type="number" min={0} value={ciPrincipal} onChange={(e) => setCiPrincipal(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="ci-r" className="block text-xs font-medium mb-1">Annual Rate (%)</label>
                <input id="ci-r" type="number" min={0} step="0.1" value={ciRate} onChange={(e) => setCiRate(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="ci-f" className="block text-xs font-medium mb-1">Compounding</label>
                <AppSelect id="ci-f" value={ciFreq} onChange={(e) => setCiFreq(Number(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm">
                  <option value={1}>Annually</option>
                  <option value={2}>Semi-Annually</option>
                  <option value={4}>Quarterly</option>
                  <option value={12}>Monthly</option>
                </AppSelect>
              </div>
              <div>
                <label htmlFor="ci-y" className="block text-xs font-medium mb-1">Duration (Years)</label>
                <input id="ci-y" type="number" min={0} value={ciYears} onChange={(e) => setCiYears(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-4">
                <p className="text-[11px] font-medium text-[#A3A3A3]">Final Amount</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(ciRes.finalAmount)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Principal</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(ciRes.principal)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Accumulated Interest</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] mt-1 break-words">+{formatCur(ciRes.accumulatedInterest)}</p>
              </div>
            </div>
          </div>
        )}

        {/* TOOL 5 — SIMPLE INTEREST */}
        {activeTool === 'simple' && (
          <div className="space-y-5 max-w-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-[-0.015em]">Simple Interest Calculator</h2>
              <button type="button" onClick={() => { setSiPrincipal(50000); setSiRate(5.25); setSiYears(4); }} className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3]">
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="si-p" className="block text-xs font-medium mb-1">Principal ({currency})</label>
                <input id="si-p" type="number" min={0} value={siPrincipal} onChange={(e) => setSiPrincipal(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="si-r" className="block text-xs font-medium mb-1">Annual Rate (%)</label>
                <input id="si-r" type="number" min={0} step="0.05" value={siRate} onChange={(e) => setSiRate(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="si-y" className="block text-xs font-medium mb-1">Duration (Years)</label>
                <input id="si-y" type="number" min={0} value={siYears} onChange={(e) => setSiYears(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Interest Earned</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] mt-1 break-words">+{formatCur(siRes.interestEarned)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-4">
                <p className="text-[11px] font-medium text-[#A3A3A3]">Final Amount</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(siRes.finalAmount)}</p>
              </div>
            </div>
          </div>
        )}

        {/* TOOL 6 — TAX CALCULATOR */}
        {activeTool === 'tax' && (
          <div className="space-y-5 max-w-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-[-0.015em]">Configurable Tax Estimator</h2>
              <button type="button" onClick={() => { setTaxIncome(185000); setTaxDeductions(24000); setTaxRate(22); setTaxSurcharge(2); }} className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3]">
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="tax-inc" className="block text-xs font-medium mb-1">Annual Income ({currency})</label>
                <input id="tax-inc" type="number" min={0} value={taxIncome} onChange={(e) => setTaxIncome(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="tax-yr" className="block text-xs font-medium mb-1">Financial Year</label>
                <AppSelect id="tax-yr" value={taxYear} onChange={(e) => setTaxYear(e.target.value)} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm">
                  <option value="2026">FY 2026</option>
                  <option value="2025">FY 2025</option>
                  <option value="2024">FY 2024</option>
                </AppSelect>
              </div>
              <div>
                <label htmlFor="tax-ded" className="block text-xs font-medium mb-1">Deductions</label>
                <input id="tax-ded" type="number" min={0} value={taxDeductions} onChange={(e) => setTaxDeductions(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="tax-rate" className="block text-xs font-medium mb-1">Assumed Rate (%)</label>
                <input id="tax-rate" type="number" min={0} max={75} step="0.5" value={taxRate} onChange={(e) => setTaxRate(Math.min(75, num(e.target.value)))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
            </div>
            {taxDeductions > taxIncome && (
              <p role="alert" className="text-xs text-[#8F610C] dark:text-[#E6BD72]">
                Deductions exceed gross income; taxable base floors at {formatCur(0)}.
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Taxable Base ({taxYear})</p>
                <p className="text-sm sm:text-base font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(taxRes.taxableIncome)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-3.5">
                <p className="text-[11px] font-medium text-[#A3A3A3]">Estimated Tax</p>
                <p className="text-sm sm:text-base font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(taxRes.estimatedTax)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Effective Tax Rate</p>
                <p className="text-sm sm:text-base font-semibold font-mono-num tabular-nums mt-1 break-words">{taxRes.effectiveOverallPct}%</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3.5">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Net After-Tax</p>
                <p className="text-sm sm:text-base font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] mt-1 break-words">{formatCur(taxRes.netAfterTax)}</p>
              </div>
            </div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0" />
              Tax outputs are user-configured estimates for planning purposes only and must be verified against applicable statutory tax rules.
            </p>
          </div>
        )}

        {/* TOOL 7 — CURRENCY CONVERTER */}
        {activeTool === 'currency' && (
          <FxConverterWidget embedded defaultFrom={currency} />
        )}

        {/* TOOL 8 — BUDGET PLANNER */}
        {activeTool === 'budget' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold tracking-[-0.015em]">Monthly Budget Planner</h2>
                <MagneticSaveButton saving={savingBudget} onClick={saveBudgetToDb} className="!py-1.5 !px-4 !text-xs">
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingBudget ? 'Saving...' : 'Save Budget'}</span>
                </MagneticSaveButton>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="b-inc" className="block text-xs font-medium mb-1">Monthly Income</label>
                  <input id="b-inc" type="number" min={0} value={budgetIncome} onChange={(e) => setBudgetIncome(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                </div>
                <div>
                  <label htmlFor="b-hou" className="block text-xs font-medium mb-1">Housing</label>
                  <input id="b-hou" type="number" min={0} value={bHousing} onChange={(e) => setBHousing(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                </div>
                <div>
                  <label htmlFor="b-food" className="block text-xs font-medium mb-1">Food</label>
                  <input id="b-food" type="number" min={0} value={bFood} onChange={(e) => setBFood(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                </div>
                <div>
                  <label htmlFor="b-trn" className="block text-xs font-medium mb-1">Transport</label>
                  <input id="b-trn" type="number" min={0} value={bTransport} onChange={(e) => setBTransport(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                </div>
                <div>
                  <label htmlFor="b-utl" className="block text-xs font-medium mb-1">Utilities</label>
                  <input id="b-utl" type="number" min={0} value={bUtilities} onChange={(e) => setBUtilities(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                </div>
                <div>
                  <label htmlFor="b-ent" className="block text-xs font-medium mb-1">Entertainment</label>
                  <input id="b-ent" type="number" min={0} value={bEntertainment} onChange={(e) => setBEntertainment(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                </div>
                <div>
                  <label htmlFor="b-sav" className="block text-xs font-medium mb-1">Savings</label>
                  <input id="b-sav" type="number" min={0} value={bSavings} onChange={(e) => setBSavings(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                </div>
                <div>
                  <label htmlFor="b-oth" className="block text-xs font-medium mb-1">Other</label>
                  <input id="b-oth" type="number" min={0} value={bOther} onChange={(e) => setBOther(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                </div>
              </div>
              {remainingBalance < 0 && (
                <p role="alert" className="text-xs text-[#B83232] dark:text-[#F07878]">
                  Allocated categories exceed monthly income by {formatCur(Math.abs(remainingBalance))}.
                </p>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3">
                  <p className="text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3]">Total Income</p>
                  <p className="text-sm font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(budgetIncome)}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3">
                  <p className="text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3]">Total Expenses</p>
                  <p className="text-sm font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(budgetOutflows)}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-3">
                  <p className="text-[10px] font-medium text-[#A3A3A3]">Remaining</p>
                  <p className="text-sm font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(remainingBalance)}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-3">
                  <p className="text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3]">Savings Rate</p>
                  <p className="text-sm font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] mt-1 break-words">{savingsPct}%</p>
                </div>
              </div>
            </div>
            <div className="lg:col-span-5 h-60">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={budgetChartData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} paddingAngle={3}>
                    {budgetChartData.map((_, idx) => (
                      <Cell key={idx} fill={chartColors[idx % chartColors.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(v) => formatCur(Number(v || 0))}
                    contentStyle={{
                      borderRadius: '10px',
                      border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                      backgroundColor: isDark ? '#191919' : '#FFFFFF',
                      color: isDark ? '#F5F5F5' : '#171717',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* TOOL 9 — NET WORTH CALCULATOR */}
        {activeTool === 'networth' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-[-0.015em]">Net Worth Calculator</h2>
              <button type="button" onClick={() => { setNwCash(145000); setNwBank(320000); setNwInvestments(890000); setNwProperty(1250000); setNwLoans(410000); setNwCredit(18500); setNwOtherDebt(25000); }} className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3]">
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#186F50] dark:text-[#54C99A]">Assets</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="nw-cash" className="block text-xs mb-1">Cash</label>
                    <input id="nw-cash" type="number" min={0} value={nwCash} onChange={(e) => setNwCash(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                  </div>
                  <div>
                    <label htmlFor="nw-bank" className="block text-xs mb-1">Bank Balances</label>
                    <input id="nw-bank" type="number" min={0} value={nwBank} onChange={(e) => setNwBank(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                  </div>
                  <div>
                    <label htmlFor="nw-inv" className="block text-xs mb-1">Investments</label>
                    <input id="nw-inv" type="number" min={0} value={nwInvestments} onChange={(e) => setNwInvestments(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                  </div>
                  <div>
                    <label htmlFor="nw-prop" className="block text-xs mb-1">Property / Assets</label>
                    <input id="nw-prop" type="number" min={0} value={nwProperty} onChange={(e) => setNwProperty(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                  </div>
                </div>
              </div>
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#B83232] dark:text-[#F07878]">Liabilities</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="nw-loans" className="block text-xs mb-1">Loans</label>
                    <input id="nw-loans" type="number" min={0} value={nwLoans} onChange={(e) => setNwLoans(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                  </div>
                  <div>
                    <label htmlFor="nw-cred" className="block text-xs mb-1">Credit Debt</label>
                    <input id="nw-cred" type="number" min={0} value={nwCredit} onChange={(e) => setNwCredit(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                  </div>
                  <div>
                    <label htmlFor="nw-oth" className="block text-xs mb-1">Other</label>
                    <input id="nw-oth" type="number" min={0} value={nwOtherDebt} onChange={(e) => setNwOtherDebt(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num" />
                  </div>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Total Assets</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(nwAssets)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Total Liabilities</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums text-[#B83232] dark:text-[#F07878] mt-1 break-words">{formatCur(nwLiabilities)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-4">
                <p className="text-[11px] font-medium text-[#A3A3A3]">Calculated Net Worth</p>
                <p className="text-base sm:text-lg font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(nwNetWorth)}</p>
              </div>
            </div>
          </div>
        )}

        {/* TOOL 10 — PROFIT MARGIN CALCULATOR */}
        {activeTool === 'margin' && (
          <div className="space-y-5 max-w-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-[-0.015em]">Profit Margin Calculator</h2>
              <button type="button" onClick={() => { setPmRevenue(480000); setPmCogs(165000); setPmOpex(142000); }} className="inline-flex items-center gap-1 text-xs text-[#636363] dark:text-[#A3A3A3]">
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="pm-rev" className="block text-xs font-medium mb-1">Revenue ({currency})</label>
                <input id="pm-rev" type="number" min={0} value={pmRevenue} onChange={(e) => setPmRevenue(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="pm-cogs" className="block text-xs font-medium mb-1">Cost of Goods / Services</label>
                <input id="pm-cogs" type="number" min={0} value={pmCogs} onChange={(e) => setPmCogs(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label htmlFor="pm-opex" className="block text-xs font-medium mb-1">Operating Expenses</label>
                <input id="pm-opex" type="number" min={0} value={pmOpex} onChange={(e) => setPmOpex(num(e.target.value))} className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num" />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Gross Profit</p>
                <p className="text-sm sm:text-base font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(pmRes.grossProfit)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-4">
                <p className="text-[11px] font-medium text-[#A3A3A3]">Net Profit</p>
                <p className="text-sm sm:text-base font-semibold font-mono-num tabular-nums mt-1 break-words">{formatCur(pmRes.netProfit)}</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Gross Margin</p>
                <p className="text-sm sm:text-base font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] mt-1 break-words">{pmRes.grossMarginPct}%</p>
              </div>
              <div className="min-w-0 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-4">
                <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Net Margin</p>
                <p className="text-sm sm:text-base font-semibold font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A] mt-1 break-words">{pmRes.netMarginPct}%</p>
              </div>
            </div>
          </div>
        )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
