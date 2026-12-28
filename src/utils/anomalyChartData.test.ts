import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnomalyChartModel,
  condenseBriefSummary,
  findInactiveWindows,
  matchBriefInsightToAnomaly,
  sanitizeBriefCurrencyText,
} from './anomalyChartData.ts';
import type { CashflowAnomalyItem, MonthlyCashflowBucket } from '../types/index.ts';

const SAMPLE_SERIES: MonthlyCashflowBucket[] = [
  { monthKey: '2026-07', label: "Jul '26", inflowCents: 0, outflowCents: 0, netCents: 0, txCount: 0, topExpenseCategory: 'None', topExpenseCents: 0 },
  { monthKey: '2026-08', label: "Aug '26", inflowCents: 0, outflowCents: 0, netCents: 0, txCount: 0, topExpenseCategory: 'None', topExpenseCents: 0 },
  { monthKey: '2026-09', label: "Sep '26", inflowCents: 0, outflowCents: 0, netCents: 0, txCount: 0, topExpenseCategory: 'None', topExpenseCents: 0 },
  { monthKey: '2026-10', label: "Oct '26", inflowCents: 6990000, outflowCents: 520000, netCents: 6470000, txCount: 3, topExpenseCategory: 'Operations', topExpenseCents: 520000 },
  { monthKey: '2026-11', label: "Nov '26", inflowCents: 8930000, outflowCents: 2780000, netCents: 6150000, txCount: 6, topExpenseCategory: 'Facilities', topExpenseCents: 2200000 },
  { monthKey: '2026-12', label: "Dec '26", inflowCents: 16740000, outflowCents: 8457050, netCents: 8282950, txCount: 16, topExpenseCategory: 'Payroll', topExpenseCents: 3120000 },
];

const SAMPLE_ANOMALIES: CashflowAnomalyItem[] = [
  {
    id: 'outflow-2026-12',
    monthKey: '2026-12',
    label: "Dec '26",
    kind: 'outflow_spike',
    severity: 'elevated',
    title: "Dec '26 Outflow Surge",
    metricImpactCents: 6807050,
    variancePct: 412.5,
    zScore: 6,
    category: 'Payroll',
    detail: 'Monthly outflows spiked 412.5% above baseline.',
  },
  {
    id: 'inflow-2026-10',
    monthKey: '2026-10',
    label: "Oct '26",
    kind: 'inflow_drop',
    severity: 'elevated',
    title: "Oct '26 Inflow Contraction",
    metricImpactCents: -5845000,
    variancePct: -45.5,
    zScore: -1.8,
    detail: 'Monthly inflows fell 45.5% below peer average.',
  },
];

test('buildAnomalyChartModel maps series, inactive spans, volatility band, and variance bars accurately', () => {
  const model = buildAnomalyChartModel({
    monthlySeries: SAMPLE_SERIES,
    baseline: {
      avgInflowCents: 10886667,
      avgOutflowCents: 3919017,
      avgNetCents: 6967650,
      stdDevOutflowCents: 3338883,
      stdDevNetCents: 938400,
    },
    anomalies: SAMPLE_ANOMALIES,
  });

  assert.equal(model.points.length, 6);
  assert.equal(model.activeMonths, 3);
  assert.equal(model.inactiveMonths, 3);
  assert.deepEqual(model.inactiveWindows, [{ startLabel: "Jul '26", endLabel: "Sep '26", count: 3 }]);
  assert.equal(model.points[5].isOutflowSpike, true);
  assert.deepEqual(model.points[5].markerCodes, ['A1']);
  assert.equal(model.points[3].isInflowDrop, true);
  assert.deepEqual(model.points[3].markerCodes, ['A2']);
  assert.equal(model.varianceBars[0].code, 'A1');
  assert.equal(model.varianceBars[0].variancePct, 412.5);
  assert.equal(model.categoryDrivers.length, 3);
  assert.equal(model.categoryDrivers[2].category, 'Payroll');
  assert.equal(findInactiveWindows(model.points).length, 1);
});

test('condenseBriefSummary keeps executive prose concise without splitting decimal currency or z-scores', () => {
  const withDecimals =
    "Over the trailing 6 months, average monthly net cash flow stood at $69,676.50, concentrated in Oct '26–Dec '26. Two elevated anomalies were flagged: Dec '26 (+412.5%, z-score 6) and Oct '26 (-45.5%, z-score -1.8). Despite higher outflows, Dec '26 delivered the strongest net cash flow.";
  assert.equal(
    condenseBriefSummary(withDecimals, 1),
    "Over the trailing 6 months, average monthly net cash flow stood at $69,676.50, concentrated in Oct '26–Dec '26."
  );
  assert.equal(
    condenseBriefSummary(withDecimals, 2),
    "Over the trailing 6 months, average monthly net cash flow stood at $69,676.50, concentrated in Oct '26–Dec '26. Two elevated anomalies were flagged: Dec '26 (+412.5%, z-score 6) and Oct '26 (-45.5%, z-score -1.8)."
  );
  assert.equal(condenseBriefSummary(''), '');
});

test('matchBriefInsightToAnomaly links exact month titles accurately without mislabeling unrelated takeaways', () => {
  const model = buildAnomalyChartModel({
    monthlySeries: SAMPLE_SERIES,
    baseline: {
      avgInflowCents: 10886667,
      avgOutflowCents: 3919017,
      avgNetCents: 6967650,
      stdDevOutflowCents: 3338883,
      stdDevNetCents: 938400,
    },
    anomalies: SAMPLE_ANOMALIES,
  });

  const decMatch = matchBriefInsightToAnomaly(
    {
      title: "Dec '26 Outflow Surge Led by Payroll",
      insight: "Outflows spiked in Dec '26.",
      metric_impact: '$68,070.50',
      recommended_action: 'Audit Payroll.',
    },
    model.indexedAnomalies
  );
  assert.equal(decMatch?.code, 'A1');

  const octMatch = matchBriefInsightToAnomaly(
    {
      title: "Oct '26 Inflow Contraction Below Peer Average",
      insight: "Rebounded in Nov '26 and Dec '26.",
      metric_impact: '-$58,450.00',
      recommended_action: 'Review collections.',
    },
    model.indexedAnomalies
  );
  assert.equal(octMatch?.code, 'A2');

  const volMatch = matchBriefInsightToAnomaly(
    {
      title: 'High Outflow Volatility Relative to Baseline',
      insight: "Expenses scaled from Oct '26 to Dec '26 Payroll.",
      metric_impact: '$33,388.83',
      recommended_action: 'Keep 90-day reserve.',
    },
    model.indexedAnomalies
  );
  assert.equal(volMatch, null);

  assert.equal(sanitizeBriefCurrencyText('Average ₹69,676.50 net flow', 'USD'), 'Average $69,676.50 net flow');
  assert.equal(sanitizeBriefCurrencyText('Average ₹69,676.50 net flow', 'INR'), 'Average ₹69,676.50 net flow');
});
