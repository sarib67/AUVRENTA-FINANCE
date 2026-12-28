import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHonestChartDomains,
  formatAxisCurrencyTick,
  getMarkersForMonth,
  mapAiInsightsToChartMarkers,
} from './aiChartMarkers';
import type { ForecastGeminiInsights } from '../types';
import { build12MonthCashflowForecast } from './cashflowForecast';

const SAMPLE_POINTS = [
  { label: "Jan '27", monthKey: '2027-01' },
  { label: "Feb '27", monthKey: '2027-02' },
  { label: "Mar '27", monthKey: '2027-03' },
  { label: "Apr '27", monthKey: '2027-04' },
  { label: "May '27", monthKey: '2027-05' },
  { label: "Jun '27", monthKey: '2027-06' },
  { label: "Jul '27", monthKey: '2027-07' },
  { label: "Aug '27", monthKey: '2027-08' },
  { label: "Sep '27", monthKey: '2027-09' },
  { label: "Oct '27", monthKey: '2027-10' },
  { label: "Nov '27", monthKey: '2027-11' },
  { label: "Dec '27", monthKey: '2027-12' },
];

test('mapAiInsightsToChartMarkers parses single months, ranges, and quarters onto chart coordinates', () => {
  const insights: ForecastGeminiInsights = {
    executive_assessment: 'Steady liquidity growth.',
    risk_level: 'low',
    model: 'gemini-2.5-flash',
    generated_at: '2026-12-27T00:00:00Z',
    runway_risks: [
      {
        title: 'Unconfigured Reserve Safety Threshold',
        severity: 'watch',
        month_label: "Jan '27",
        impact: 'Buffer is unmonitored.',
        mitigation: 'Set minimum reserve.',
      },
      {
        title: 'Steady Monthly Outflow Creep',
        severity: 'medium',
        month_label: "Dec '27",
        impact: 'Expenses climb.',
        mitigation: 'Monitor opex.',
      },
    ],
    optimization_opportunities: [
      {
        title: 'Idle Cash Yield Deployment',
        potential_impact: 'Surplus cash above outflows',
        timeframe: "Jan '27 - Dec '27",
        action_step: 'Move excess into T-bills.',
      },
      {
        title: 'Second Half Revenue Expansion',
        potential_impact: '+$96k spread upside',
        timeframe: "Jun '27 – Dec '27",
        action_step: 'Accelerate renewals.',
      },
    ],
  };

  const markers = mapAiInsightsToChartMarkers(insights, SAMPLE_POINTS);
  assert.equal(markers.length, 4);

  const r1 = markers.find((m) => m.code === 'R1')!;
  assert.equal(r1.kind, 'risk');
  assert.equal(r1.startIndex, 0);
  assert.equal(r1.endIndex, 0);
  assert.equal(r1.anchorLabel, "Jan '27");

  const r2 = markers.find((m) => m.code === 'R2')!;
  assert.equal(r2.startIndex, 11);
  assert.equal(r2.endIndex, 11);

  const o1 = markers.find((m) => m.code === 'O1')!;
  assert.equal(o1.kind, 'optimization');
  assert.equal(o1.startIndex, 0);
  assert.equal(o1.endIndex, 11);

  const o2 = markers.find((m) => m.code === 'O2')!;
  assert.equal(o2.startIndex, 5);
  assert.equal(o2.endIndex, 11);

  const janMarkers = getMarkersForMonth(markers, "Jan '27", 0);
  assert.ok(janMarkers.some((m) => m.code === 'R1'));
  assert.ok(janMarkers.some((m) => m.code === 'O1'));
});

test('computeHonestChartDomains uses tight balance axis and true flow axis (no 2.35x fake bar stretch)', () => {
  const forecast = build12MonthCashflowForecast({
    monthlySeries: [
      { cash_in: 26_000, cash_out: 16_500 },
      { cash_in: 27_000, cash_out: 16_800 },
    ],
    startingBalance: 2_334_460,
    scenario: 'base',
    safetyThreshold: 0,
  });

  const single = computeHonestChartDomains(forecast.points, 0, 'single', true);
  // Balance domain should frame the trajectory tightly rather than starting at 0
  assert.ok(single.balanceDomain[0] > 2_000_000);
  assert.ok(single.balanceDomain[1] > forecast.endingBalance);

  // Flow domain should stay strictly proportional to actual monthly inflow/outflow (~1.25x, not 2.35x)
  const maxActualFlow = Math.max(
    ...forecast.points.flatMap((p) => [p.projectedInflow, p.projectedOutflow])
  );
  assert.equal(single.flowDomain[0], 0);
  assert.ok(single.flowDomain[1] <= Math.ceil(maxActualFlow * 1.3));
  assert.ok(single.flowDomain[1] >= maxActualFlow);
});

test('formatAxisCurrencyTick prevents duplicate rounded labels on narrow million-scale domains', () => {
  const low = formatAxisCurrencyTick(2_340_000, [2_310_000, 2_490_000], 'USD', 'en-US');
  const mid = formatAxisCurrencyTick(2_410_000, [2_310_000, 2_490_000], 'USD', 'en-US');
  assert.notEqual(low, mid);
  assert.match(low, /2\.34M/);
  assert.match(mid, /2\.41M/);
});
