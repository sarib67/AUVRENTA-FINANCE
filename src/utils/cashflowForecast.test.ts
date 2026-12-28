import test from 'node:test';
import assert from 'node:assert/strict';
import { build12MonthCashflowForecast } from './cashflowForecast';

test('build12MonthCashflowForecast handles zero-state ledger without synthetic defaults', () => {
  const result = build12MonthCashflowForecast({
    monthlySeries: [
      { label: 'Oct', cash_in: 0, cash_out: 0 },
      { label: 'Nov', cash_in: 0, cash_out: 0 },
    ],
    startingBalance: 0,
    scenario: 'base',
    nowMs: Date.UTC(2026, 11, 15),
  });

  assert.equal(result.hasHistoricalActivity, false);
  assert.equal(result.points.length, 12);
  assert.equal(result.totalProjectedInflow, 0);
  assert.equal(result.totalProjectedOutflow, 0);
  assert.equal(result.endingBalance, 0);
  assert.equal(result.points[0].monthKey, '2027-01');
  assert.equal(result.points[11].monthKey, '2027-12');
});

test('build12MonthCashflowForecast diverges appropriately across Base, Growth, Conservative, and Stress scenarios', () => {
  const history = [
    { label: 'Oct', cash_in: 20000, cash_out: 14000 },
    { label: 'Nov', cash_in: 22000, cash_out: 15000 },
    { label: 'Dec', cash_in: 24000, cash_out: 15000 },
  ];
  const nowMs = Date.UTC(2026, 11, 15);

  const base = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 50000,
    scenario: 'base',
    nowMs,
  });
  const growth = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 50000,
    scenario: 'growth',
    nowMs,
  });
  const conservative = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 50000,
    scenario: 'conservative',
    nowMs,
  });
  const stress = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 50000,
    scenario: 'stress',
    nowMs,
  });

  assert.equal(base.hasHistoricalActivity, true);
  assert.equal(base.points.length, 12);
  assert.ok(growth.endingBalance > base.endingBalance);
  assert.ok(base.endingBalance > conservative.endingBalance);
  assert.ok(conservative.endingBalance > stress.endingBalance);
  assert.ok(base.points[0].growthBalance === growth.points[0].projectedBalance);
  assert.ok(base.points[11].stressBalance === stress.points[11].projectedBalance);
});

test('build12MonthCashflowForecast detects cash exhaustion runway month under heavy stress burn', () => {
  const history = [
    { label: 'Nov', cash_in: 4000, cash_out: 14000 },
    { label: 'Dec', cash_in: 4000, cash_out: 15000 },
  ];
  const stress = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 25000,
    scenario: 'stress',
    nowMs: Date.UTC(2026, 11, 15),
  });

  assert.ok(stress.runwayMonths !== null);
  assert.ok(stress.runwayMonths >= 1 && stress.runwayMonths <= 6);
  assert.ok(stress.endingBalance < 0);
});

test('build12MonthCashflowForecast computes optimistic vs conservative side-by-side spreads, synced adjustments, and threshold dips', () => {
  const history = [
    { label: 'Oct', cash_in: 12000, cash_out: 14000 },
    { label: 'Nov', cash_in: 13000, cash_out: 15000 },
  ];
  const nowMs = Date.UTC(2026, 11, 15);
  const res = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 24000,
    scenario: 'conservative',
    safetyThreshold: 15000,
    syncedAdjustments: [
      {
        id: 1,
        title: 'Pending AWS Infrastructure Invoice',
        vendor: 'AWS',
        category: 'Cloud & Infrastructure',
        flowType: 'outflow',
        amount: 3000,
        occurredAt: '2027-02-10T00:00:00.000Z',
        sourceType: 'pdf',
      },
      {
        id: 2,
        title: 'Advisory Retainer Confirmed',
        vendor: 'Meridian Corp',
        category: 'Client Retainer',
        flowType: 'inflow',
        amount: 5000,
        occurredAt: '2027-03-10T00:00:00.000Z',
        sourceType: 'email',
      },
    ],
    nowMs,
  });

  assert.equal(res.syncedItemsApplied, 2);
  assert.equal(res.syncedNetAdjustment, 2000);
  assert.equal(res.points[1].syncedOutflowDelta, 3000);
  assert.equal(res.points[2].syncedInflowDelta, 5000);
  assert.ok(res.comparison.optimisticEndingBalance > res.comparison.conservativeEndingBalance);
  assert.equal(
    res.comparison.endingBalanceSpread,
    Math.round((res.comparison.optimisticEndingBalance - res.comparison.conservativeEndingBalance) * 100) / 100
  );
  assert.ok(res.firstActiveDip !== null, 'Expected conservative curve to dip below 15000 threshold');
  assert.ok(res.firstActiveDip!.shortfall > 0);
});

test('build12MonthCashflowForecast applies What-If hiring, CapEx, OpEx, and Revenue sliders accurately', () => {
  const history = [
    { label: 'Oct', cash_in: 30000, cash_out: 20000 },
    { label: 'Nov', cash_in: 30000, cash_out: 20000 },
  ];
  const nowMs = Date.UTC(2026, 11, 15);
  const baseline = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 100000,
    scenario: 'base',
    nowMs,
  });

  const modeled = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 100000,
    scenario: 'base',
    nowMs,
    whatIf: {
      newHiresCount: 2,
      avgMonthlySalaryPerHire: 5000,
      hiringStartMonth: 4, // Months 4..12 => 9 months * $10,000 = $90,000 payroll
      opexDeltaPct: 0,
      revenueDeltaPct: 0,
      oneTimeCapex: 15000,
      capexMonth: 6,
    },
  });

  assert.equal(modeled.whatIfDelta?.totalPayrollAdded, 90000);
  assert.equal(modeled.whatIfDelta?.totalCapex, 15000);
  assert.equal(modeled.whatIfDelta?.endingBalanceDelta, -105000);
  // Month 3 (index 2) is before hire start month 4
  assert.equal(modeled.points[2].projectedOutflow, baseline.points[2].projectedOutflow);
  // Month 4 (index 3) adds $10,000 hiring payroll
  assert.equal(
    Math.round((modeled.points[3].projectedOutflow - baseline.points[3].projectedOutflow) * 100) / 100,
    10000
  );
  // Month 6 (index 5) adds $10,000 payroll + $15,000 CapEx = $25,000
  assert.equal(
    Math.round((modeled.points[5].projectedOutflow - baseline.points[5].projectedOutflow) * 100) / 100,
    25000
  );
  // Revenue +20% and OpEx -10% lift ending balance above baseline
  const upside = build12MonthCashflowForecast({
    monthlySeries: history,
    startingBalance: 100000,
    scenario: 'base',
    nowMs,
    whatIf: {
      newHiresCount: 0,
      avgMonthlySalaryPerHire: 8500,
      hiringStartMonth: 1,
      opexDeltaPct: -10,
      revenueDeltaPct: 20,
      oneTimeCapex: 0,
      capexMonth: 1,
    },
  });
  assert.ok((upside.whatIfDelta?.endingBalanceDelta ?? 0) > 0);
  assert.ok((upside.whatIfDelta?.monthlyBurnDelta ?? 0) < 0);
});
