import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExecutiveHeadlineSummary,
  deriveExecutivePosture,
  formatPostureLabel,
  formatSignedPct,
  sanitizeExecutiveBriefText,
  type ExecutiveRiskSnapshot,
} from './executiveSummary.ts';

function makeSnapshot(overrides: Partial<ExecutiveRiskSnapshot> = {}): ExecutiveRiskSnapshot {
  return {
    scope: 'all',
    rangeDays: 30,
    currency: 'USD',
    revenueDeltaPct: 8.4,
    expensesDeltaPct: 3.1,
    netCashflowCents: 6967650,
    avgMonthlyInflowCents: 10886667,
    avgMonthlyOutflowCents: 3919017,
    avgMonthlyNetCents: 6967650,
    topVariances: [],
    anomalyCount: 0,
    portfolioValueCents: 107389400,
    portfolioDrawdownPct: 1.5,
    var95Pct: 1.37,
    var95AmountCents: 1471235,
    cashReserveCents: 233445950,
    runwayMonths: null,
    breachedAlertCount: 0,
    breachedAlertTitles: [],
    hasHoldings: true,
    hasLedgerActivity: true,
    ...overrides,
  };
}

test('deriveExecutivePosture classifies healthy, watch, and elevated risk accurately', () => {
  assert.equal(deriveExecutivePosture(makeSnapshot()), 'healthy');
  assert.equal(
    deriveExecutivePosture(
      makeSnapshot({
        anomalyCount: 2,
        topVariances: [
          {
            id: 'out-1',
            label: "Dec '26",
            title: "Dec '26 Outflow Surge",
            kind: 'outflow_spike',
            severity: 'elevated',
            variancePct: 412.5,
            zScore: 6,
            impactCents: 6807050,
          },
        ],
      })
    ),
    'watch'
  );
  assert.equal(
    deriveExecutivePosture(makeSnapshot({ portfolioDrawdownPct: 18.2, breachedAlertCount: 2 })),
    'elevated'
  );
  assert.equal(deriveExecutivePosture(makeSnapshot({ runwayMonths: 2.1 })), 'elevated');
  assert.equal(formatPostureLabel('elevated'), 'Elevated Risk');
  assert.equal(formatPostureLabel('watch'), 'Watch Closely');
  assert.equal(formatPostureLabel('healthy'), 'Healthy Posture');
});

test('buildExecutiveHeadlineSummary and format helpers render concise USD metrics', () => {
  const headline = buildExecutiveHeadlineSummary(
    makeSnapshot({ anomalyCount: 2, portfolioDrawdownPct: 0, var95Pct: 1.37, breachedAlertCount: 1 })
  );
  assert.equal(headline, '2 variance signals · 0.0% drawdown · 1.37% 1D VaR · 1 alert breached');
  assert.equal(formatSignedPct(412.5), '+412.5%');
  assert.equal(formatSignedPct(-45.5), '-45.5%');
  assert.equal(sanitizeExecutiveBriefText('Cash ₹2,334,459.50', 'USD'), 'Cash $2,334,459.50');
});
