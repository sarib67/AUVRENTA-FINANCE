import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, RotateCcw, SlidersHorizontal, TrendingDown } from 'lucide-react';
import type { InvestmentHolding } from '../types';
import { VAR_CONFIDENCE_PRESETS, type VarConfidence, type VarHorizonDays } from '../utils/portfolioRisk';
import {
  DEFAULT_CUSTOM_MACRO_PARAMS,
  MACRO_SHOCK_PRESETS,
  simulateMacroVarStress,
  type MacroCorrelationRegime,
  type MacroShockParams,
  type MacroShockPresetId,
} from '../utils/macroVarStress';
import { formatCentsExact, resolveCurrencyLocale } from '../utils/finance';
import { useTheme } from '../context/ThemeContext';
import { MotionCard } from './MotionPrimitives';

interface MacroVarStressModuleProps {
  holdings: InvestmentHolding[];
  currency: string;
}

type MacroChartView = 'comparison' | 'distribution';

const CONFIDENCE_OPTIONS = VAR_CONFIDENCE_PRESETS;

const HORIZON_OPTIONS: ReadonlyArray<{ value: VarHorizonDays; label: string }> = [
  { value: 1, label: '1D' },
  { value: 10, label: '10D' },
  { value: 21, label: '1M' },
];

const CORRELATION_REGIME_OPTIONS: ReadonlyArray<{
  value: MacroCorrelationRegime;
  label: string;
}> = [
  { value: 'flight_to_safety', label: 'Flight to Safety (ρ -0.28)' },
  { value: 'inflation_flip', label: 'Inflation Flip (ρ +0.38)' },
  { value: 'systemic_crisis', label: 'Systemic Crisis (ρ +0.18)' },
];

export function MacroVarStressModule({ holdings, currency }: MacroVarStressModuleProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const locale = useMemo(() => resolveCurrencyLocale(currency), [currency]);

  const [presetId, setPresetId] = useState<MacroShockPresetId>('stagflation');
  const [confidence, setConfidence] = useState<VarConfidence>(95);
  const [horizonDays, setHorizonDays] = useState<VarHorizonDays>(10);
  const [chartView, setChartView] = useState<MacroChartView>('comparison');
  const [customParams, setCustomParams] = useState<MacroShockParams>(DEFAULT_CUSTOM_MACRO_PARAMS);

  const result = useMemo(
    () =>
      simulateMacroVarStress({
        holdings,
        presetId,
        customParams,
        confidence,
        horizonDays,
      }),
    [holdings, presetId, customParams, confidence, horizonDays]
  );

  const horizonPreviewMap = useMemo(() => {
    const map = new Map<MacroShockPresetId, number>();
    for (const preset of MACRO_SHOCK_PRESETS) {
      const sim = simulateMacroVarStress({
        holdings,
        presetId: preset.id,
        confidence,
        horizonDays,
      });
      map.set(preset.id, sim.varAmplificationRatio);
    }
    return map;
  }, [holdings, confidence, horizonDays]);

  const horizonLabel = HORIZON_OPTIONS.find((h) => h.value === horizonDays)?.label ?? `${horizonDays}D`;

  const formatCompact = (units: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: Math.abs(units) >= 1000 ? 1 : 0,
    }).format(units);

  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)';
  const axisTickColor = isDark ? '#A3A3A3' : '#636363';
  const baselineBarColor = isDark ? '#737373' : '#8C8C8C';
  const stressedBarColor = isDark ? '#F07878' : '#B83232';
  const baselineCurveColor = isDark ? '#54C99A' : '#186F50';
  const stressedCurveColor = isDark ? '#E5A952' : '#B47B2B';
  const tailFillColor = isDark ? '#F07878' : '#B83232';

  const applyPresetToCustom = (id: Exclude<MacroShockPresetId, 'custom'>) => {
    const found = MACRO_SHOCK_PRESETS.find((p) => p.id === id);
    if (found) {
      setCustomParams({ ...found.params });
      setPresetId('custom');
    }
  };

  return (
    <section
      data-testid="macro-var-stress-module"
      aria-label="Macroeconomic shock Value at Risk stress testing"
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 space-y-5"
    >
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-3.5">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <TrendingDown className="w-4 h-4 text-[#B83232] dark:text-[#F07878] shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
              Macroeconomic Shock &amp; Stressed VaR Simulator
            </h2>
          </div>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
            {result.title} · {result.subtitle} · {confidence}% {horizonLabel} horizon · {currency}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Confidence */}
          <div
            role="group"
            aria-label="Macro stressed VaR confidence level"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            {CONFIDENCE_OPTIONS.map((opt) => {
              const active = confidence === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`macro-var-confidence-${opt.value}`}
                  aria-pressed={active}
                  onClick={() => setConfidence(opt.value)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Horizon */}
          <div
            role="group"
            aria-label="Macro stressed VaR horizon"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            {HORIZON_OPTIONS.map((opt) => {
              const active = horizonDays === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`macro-var-horizon-${opt.label}`}
                  aria-pressed={active}
                  onClick={() => setHorizonDays(opt.value)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold font-mono-num transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Chart Mode */}
          <div
            role="group"
            aria-label="Macro stress visualization mode"
            className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
          >
            <button
              type="button"
              data-testid="macro-var-view-comparison"
              aria-pressed={chartView === 'comparison'}
              onClick={() => setChartView('comparison')}
              className={`px-3 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                chartView === 'comparison'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              VaR Impact
            </button>
            <button
              type="button"
              data-testid="macro-var-view-distribution"
              aria-pressed={chartView === 'distribution'}
              onClick={() => setChartView('distribution')}
              className={`px-3 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                chartView === 'distribution'
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
              }`}
            >
              Tail Curve
            </button>
          </div>
        </div>
      </div>

      {/* Macro Scenario Selector Tabs */}
      <div
        role="tablist"
        aria-label="Macroeconomic shock scenarios"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1.5"
      >
        {MACRO_SHOCK_PRESETS.map((preset) => {
          const active = presetId === preset.id;
          const mult = horizonPreviewMap.get(preset.id);
          return (
            <button
              key={preset.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`macro-preset-${preset.id}`}
              onClick={() => setPresetId(preset.id)}
              className={`flex flex-col items-start justify-between gap-0.5 rounded-[8px] px-3 py-2 text-left transition-colors ${
                active
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <span className="text-xs font-semibold leading-tight whitespace-nowrap">{preset.shortLabel}</span>
              <span
                className={`text-[10px] font-mono-num tabular-nums ${
                  active ? 'text-white/75 dark:text-[#171717]/75' : 'text-[#858585] dark:text-[#8E8E8E]'
                }`}
              >
                {holdings.length > 0 && mult !== undefined
                  ? `${mult.toFixed(2)}× VaR`
                  : `${preset.params.vixMultiplier.toFixed(2)}× Vol`}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          role="tab"
          aria-selected={presetId === 'custom'}
          data-testid="macro-preset-custom"
          onClick={() => setPresetId('custom')}
          className={`flex flex-col items-start justify-between gap-0.5 rounded-[8px] px-3 py-2 text-left transition-colors ${
            presetId === 'custom'
              ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
              : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
          }`}
        >
          <span className="text-xs font-semibold leading-tight inline-flex items-center gap-1 whitespace-nowrap">
            <SlidersHorizontal className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Custom Macro</span>
          </span>
          <span
            className={`text-[10px] font-mono-num tabular-nums ${
              presetId === 'custom'
                ? 'text-white/75 dark:text-[#171717]/75'
                : 'text-[#858585] dark:text-[#8E8E8E]'
            }`}
          >
            {holdings.length > 0 && presetId === 'custom'
              ? `${result.varAmplificationRatio.toFixed(2)}× VaR`
              : 'Factor Sliders'}
          </span>
        </button>
      </div>

      {/* Custom Macroeconomic Parameter Controls */}
      {presetId === 'custom' && (
        <div
          data-testid="macro-custom-controls"
          className="border-y border-[#E6E6E3] dark:border-[#303030] py-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Macroeconomic Transmission Factors
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <button
                type="button"
                data-testid="macro-load-stagflation"
                onClick={() => applyPresetToCustom('stagflation')}
                className="font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] underline-offset-2 hover:underline"
              >
                Seed Stagflation
              </button>
              <button
                type="button"
                data-testid="macro-reset-defaults"
                onClick={() => setCustomParams(DEFAULT_CUSTOM_MACRO_PARAMS)}
                className="inline-flex items-center gap-1 font-medium text-[#8E744B] dark:text-[#D5BE97] hover:underline"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset defaults</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <label className="space-y-1.5 block text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Policy Rate Shock</span>
                <span
                  data-testid="macro-val-rate"
                  className="font-mono-num font-semibold text-[#171717] dark:text-[#F5F5F5]"
                >
                  {customParams.rateShockBps >= 0 ? '+' : ''}
                  {customParams.rateShockBps} bps
                </span>
              </div>
              <input
                type="range"
                data-testid="macro-slider-rate"
                aria-label="Policy rate shock in basis points"
                min={-250}
                max={450}
                step={25}
                value={customParams.rateShockBps}
                onChange={(e) =>
                  setCustomParams((prev) => ({ ...prev, rateShockBps: Number(e.target.value) }))
                }
                className="w-full accent-[#171717] dark:accent-[#F5F5F5] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5 block text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Inflation Surprise</span>
                <span
                  data-testid="macro-val-inflation"
                  className="font-mono-num font-semibold text-[#171717] dark:text-[#F5F5F5]"
                >
                  {customParams.inflationShockPct >= 0 ? '+' : ''}
                  {customParams.inflationShockPct.toFixed(1)}%
                </span>
              </div>
              <input
                type="range"
                data-testid="macro-slider-inflation"
                aria-label="Inflation surprise percentage"
                min={-3}
                max={7}
                step={0.5}
                value={customParams.inflationShockPct}
                onChange={(e) =>
                  setCustomParams((prev) => ({ ...prev, inflationShockPct: Number(e.target.value) }))
                }
                className="w-full accent-[#171717] dark:accent-[#F5F5F5] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5 block text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Real GDP Growth</span>
                <span
                  data-testid="macro-val-gdp"
                  className={`font-mono-num font-semibold ${
                    customParams.gdpShockPct < 0
                      ? 'text-[#B83232] dark:text-[#F07878]'
                      : 'text-[#186F50] dark:text-[#54C99A]'
                  }`}
                >
                  {customParams.gdpShockPct >= 0 ? '+' : ''}
                  {customParams.gdpShockPct.toFixed(1)}%
                </span>
              </div>
              <input
                type="range"
                data-testid="macro-slider-gdp"
                aria-label="Real GDP growth shock percentage"
                min={-7}
                max={4}
                step={0.5}
                value={customParams.gdpShockPct}
                onChange={(e) =>
                  setCustomParams((prev) => ({ ...prev, gdpShockPct: Number(e.target.value) }))
                }
                className="w-full accent-[#171717] dark:accent-[#F5F5F5] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5 block text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Credit Spreads</span>
                <span
                  data-testid="macro-val-spreads"
                  className="font-mono-num font-semibold text-[#171717] dark:text-[#F5F5F5]"
                >
                  {customParams.creditSpreadBps >= 0 ? '+' : ''}
                  {customParams.creditSpreadBps} bps
                </span>
              </div>
              <input
                type="range"
                data-testid="macro-slider-spreads"
                aria-label="Credit spread widening in basis points"
                min={-100}
                max={600}
                step={25}
                value={customParams.creditSpreadBps}
                onChange={(e) =>
                  setCustomParams((prev) => ({ ...prev, creditSpreadBps: Number(e.target.value) }))
                }
                className="w-full accent-[#171717] dark:accent-[#F5F5F5] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5 block text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#636363] dark:text-[#A3A3A3]">Volatility Regime</span>
                <span
                  data-testid="macro-val-vix"
                  className="font-mono-num font-semibold text-[#B47B2B] dark:text-[#E5A952]"
                >
                  {customParams.vixMultiplier.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                data-testid="macro-slider-vix"
                aria-label="Market volatility multiplier"
                min={0.75}
                max={3.25}
                step={0.05}
                value={customParams.vixMultiplier}
                onChange={(e) =>
                  setCustomParams((prev) => ({ ...prev, vixMultiplier: Number(e.target.value) }))
                }
                className="w-full accent-[#171717] dark:accent-[#F5F5F5] cursor-pointer"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
              Cross-Asset Correlation Regime
            </span>
            <div
              role="group"
              aria-label="Cross-asset correlation regime"
              className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
            >
              {CORRELATION_REGIME_OPTIONS.map((opt) => {
                const active = customParams.correlationRegime === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={`macro-corr-${opt.value}`}
                    aria-pressed={active}
                    onClick={() =>
                      setCustomParams((prev) => ({ ...prev, correlationRegime: opt.value }))
                    }
                    className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
        <MotionCard
          index={0}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Stressed VaR ({confidence}% · {horizonLabel})
          </p>
          <p
            data-testid="macro-stressed-var-value"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#B83232] dark:text-[#F07878]"
          >
            {result.holdingsCount > 0 ? `-${formatCentsExact(result.stressedVarCents, currency)}` : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] leading-snug">
            {result.holdingsCount > 0
              ? `-${result.stressedVarPct.toFixed(2)}% tail · Base -${formatCentsExact(result.baselineVarCents, currency)}`
              : 'Add positions to simulate'}
          </p>
        </MotionCard>

        <MotionCard
          index={1}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            VaR Amplification
          </p>
          <p
            data-testid="macro-var-amplification"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#B47B2B] dark:text-[#E5A952]"
          >
            {result.holdingsCount > 0 ? `${result.varAmplificationRatio.toFixed(2)}×` : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] leading-snug">
            {result.holdingsCount > 0
              ? `${result.varDeltaCents >= 0 ? '+' : '-'}${formatCentsExact(Math.abs(result.varDeltaCents), currency)} delta · σ ${result.baselineAnnualVolPct.toFixed(1)}%→${result.stressedAnnualVolPct.toFixed(1)}%`
              : 'Volatility expansion'}
          </p>
        </MotionCard>

        <MotionCard
          index={2}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Macro Valuation Shock
          </p>
          <p
            data-testid="macro-valuation-impact"
            className={`text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight ${
              result.macroValuationImpactCents < 0
                ? 'text-[#B83232] dark:text-[#F07878]'
                : 'text-[#186F50] dark:text-[#54C99A]'
            }`}
          >
            {result.holdingsCount > 0
              ? `${result.macroValuationImpactCents >= 0 ? '+' : '-'}${formatCentsExact(Math.abs(result.macroValuationImpactCents), currency)}`
              : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] leading-snug">
            {result.holdingsCount > 0
              ? `${result.macroValuationImpactPct >= 0 ? '+' : ''}${result.macroValuationImpactPct.toFixed(2)}% · Stock-Bond ρ ${result.equityBondCorrelation >= 0 ? '+' : ''}${result.equityBondCorrelation.toFixed(2)}`
              : 'Immediate factor mark-to-market'}
          </p>
        </MotionCard>

        <MotionCard
          index={3}
          hoverLift
          className="rounded-[14px] bg-[#FAFAF8] dark:bg-[#1E1E1E] border border-[#E6E6E3]/80 dark:border-[#303030] p-4 space-y-1"
        >
          <p className="text-xs font-medium text-[#636363] dark:text-[#A3A3A3]">
            Combined Capital at Risk
          </p>
          <p
            data-testid="macro-combined-risk"
            className="text-lg sm:text-xl font-semibold font-mono-num tabular-nums tracking-tight text-[#171717] dark:text-[#F5F5F5]"
          >
            {result.holdingsCount > 0 ? `-${formatCentsExact(result.combinedCapitalAtRiskCents, currency)}` : '—'}
          </p>
          <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] leading-snug">
            {result.holdingsCount > 0
              ? `${result.combinedCapitalAtRiskPct.toFixed(2)}% combined shock + ${horizonLabel} VaR`
              : 'Shock + stressed tail exposure'}
          </p>
        </MotionCard>
      </div>

      {/* Body */}
      {result.holdingsCount === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] py-12 px-6 text-center space-y-1.5">
          <p className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
            No portfolio holdings for macro VaR stress testing
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
            Add positions above to simulate rate hikes, inflation surprises, GDP recessions, and credit spread shocks on portfolio VaR.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Baseline vs Stressed VaR Visualization */}
          <div className="lg:col-span-7 space-y-3" data-testid="macro-var-chart">
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                {chartView === 'comparison'
                  ? `Baseline vs Macro-Stressed ${confidence}% VaR Across Horizons`
                  : `${horizonLabel} Return Tail Widening (Baseline vs Stressed)`}
              </p>
              <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                {result.summary}
              </p>
            </div>

            <div className="h-[240px] w-full">
              {chartView === 'comparison' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={result.horizonComparisons}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    barGap={6}
                    barCategoryGap="24%"
                    onClick={(state) => {
                      const label = state?.activeLabel;
                      const match = result.horizonComparisons.find((h) => h.horizonLabel === label);
                      if (match) setHorizonDays(match.horizonDays);
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="horizonLabel"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor, fontWeight: 600 }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      width={58}
                      padding={{ top: 14, bottom: 0 }}
                      domain={[0, 'auto']}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) => formatCompact(Number(v || 0))}
                    />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof result.horizonComparisons)[number];
                        return (
                          <div className="min-w-[245px] rounded-xl bg-[#171717] border border-[#303030] p-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] space-y-1.5">
                            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-1.5">
                              <span className="font-semibold text-white">{row.horizonTitle}</span>
                              <span className="text-[10px] font-mono-num text-[#E5A952]">
                                {row.amplificationRatio.toFixed(2)}× VaR
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums">
                              <span className="text-[#A3A3A3] font-sans">Baseline {confidence}% VaR</span>
                              <span className="text-right text-white">
                                -{formatCentsExact(row.baselineVarCents, currency)} (-{row.baselineVarPct.toFixed(2)}%)
                              </span>
                              <span className="text-[#F07878] font-sans font-medium">Stressed {confidence}% VaR</span>
                              <span className="text-right font-semibold text-[#F07878]">
                                -{formatCentsExact(row.stressedVarCents, currency)} (-{row.stressedVarPct.toFixed(2)}%)
                              </span>
                              <span className="text-[#A3A3A3] font-sans">Stressed CVaR</span>
                              <span className="text-right text-[#E5A952]">
                                -{formatCentsExact(row.stressedCvarCents, currency)}
                              </span>
                              <span className="text-[#A3A3A3] font-sans">Macro VaR Delta</span>
                              <span className="text-right font-semibold text-white">
                                {row.varDeltaCents >= 0 ? '+' : '-'}
                                {formatCentsExact(Math.abs(row.varDeltaCents), currency)}
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="baselineVarUnits"
                      name={`Baseline ${confidence}% VaR`}
                      fill={baselineBarColor}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={30}
                      className="cursor-pointer"
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="stressedVarUnits"
                      name={`Macro-Stressed ${confidence}% VaR`}
                      fill={stressedBarColor}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={30}
                      className="cursor-pointer"
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={result.distributionComparison}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="auvrentaMacroTailGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={tailFillColor} stopOpacity={0.42} />
                        <stop offset="95%" stopColor={tailFillColor} stopOpacity={0.08} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="returnPct"
                      type="number"
                      domain={['dataMin', 'dataMax']}
                      minTickGap={42}
                      tickCount={5}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      tickFormatter={(v) => `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(1)}%`}
                    />
                    <YAxis hide domain={[0, 'dataMax']} />
                    <ReferenceLine
                      x={-result.baselineVarPct}
                      stroke={baselineCurveColor}
                      strokeDasharray="3 3"
                      strokeWidth={1.3}
                    />
                    <ReferenceLine
                      x={-result.stressedVarPct}
                      stroke={tailFillColor}
                      strokeDasharray="4 4"
                      strokeWidth={1.6}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0].payload as (typeof result.distributionComparison)[number];
                        return (
                          <div className="min-w-[230px] rounded-xl bg-[#171717] border border-[#303030] p-3 text-xs text-[#F5F5F5] shadow-[0_14px_36px_rgba(0,0,0,0.45)] space-y-1.5">
                            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-1.5">
                              <span className="font-semibold text-white">{horizonLabel} Return Move</span>
                              <span className="font-mono-num font-semibold text-[#E5A952]">{pt.label}</span>
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums">
                              <span className="text-[#A3A3A3] font-sans">Baseline P&amp;L</span>
                              <span className="text-right text-white">
                                {pt.baselinePnlCents >= 0 ? '+' : '-'}
                                {formatCentsExact(Math.abs(pt.baselinePnlCents), currency)}
                              </span>
                              <span className="text-[#A3A3A3] font-sans">Stressed Capital P&amp;L</span>
                              <span className="text-right font-semibold text-[#F07878]">
                                {pt.stressedPnlCents >= 0 ? '+' : '-'}
                                {formatCentsExact(Math.abs(pt.stressedPnlCents), currency)}
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="baselineDensity"
                      name="Baseline Distribution"
                      stroke={baselineCurveColor}
                      strokeWidth={1.8}
                      strokeDasharray="4 4"
                      fill="none"
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="stressedDensity"
                      name="Macro-Stressed Distribution"
                      stroke={stressedCurveColor}
                      strokeWidth={2}
                      fill="none"
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="stressedTailDensity"
                      name="Stressed Tail Loss"
                      stroke={tailFillColor}
                      strokeWidth={2}
                      fill="url(#auvrentaMacroTailGrad)"
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              {chartView === 'comparison' ? (
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: baselineBarColor }} aria-hidden="true" />
                    <span>Baseline {confidence}% VaR</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: stressedBarColor }} aria-hidden="true" />
                    <span>Macro-Stressed {confidence}% VaR</span>
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: baselineCurveColor }} aria-hidden="true" />
                    <span>Baseline (-{result.baselineVarPct.toFixed(2)}% VaR)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: stressedCurveColor }} aria-hidden="true" />
                    <span>Stressed Regime</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: tailFillColor }} aria-hidden="true" />
                    <span>Stressed {confidence}% Tail (-{result.stressedVarPct.toFixed(2)}%)</span>
                  </span>
                </div>
              )}
              <span className="font-mono-num tabular-nums">
                Stressed CVaR: -{formatCentsExact(result.stressedCvarCents, currency)}
              </span>
            </div>
          </div>

          {/* Right: Position-Level Macro VaR Shift */}
          <div className="lg:col-span-5 space-y-3" data-testid="macro-holding-var-shifts">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#8E744B] dark:text-[#D5BE97]" aria-hidden="true" />
                <span>Asset VaR Migration</span>
              </h3>
              <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                Base → Stressed ({horizonLabel})
              </span>
            </div>

            <div className="divide-y divide-[#E6E6E3] dark:divide-[#2A2A2A]">
              {result.holdingImpacts.slice(0, 6).map((item) => {
                const isIncrease = item.varDeltaCents >= 0;
                const barWidth = Math.min(100, Math.max(4, item.stressedVarSharePct));
                return (
                  <div
                    key={item.holdingId}
                    data-testid={`macro-holding-row-${item.symbol}`}
                    className="py-2.5 first:pt-0 last:pb-0 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                          {item.symbol}
                        </span>
                        <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] ml-2 font-mono-num">
                          σ {item.baselineVolPct.toFixed(1)}%→{item.stressedVolPct.toFixed(1)}% · Val {item.valuationShockPct >= 0 ? '+' : ''}
                          {item.valuationShockPct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-right font-mono-num tabular-nums shrink-0">
                        <span
                          className={`font-semibold ${
                            item.stressedComponentVarCents > 0
                              ? 'text-[#B83232] dark:text-[#F07878]'
                              : 'text-[#186F50] dark:text-[#54C99A]'
                          }`}
                        >
                          {item.stressedComponentVarCents > 0 ? '-' : ''}
                          {formatCentsExact(Math.abs(item.stressedComponentVarCents), currency)}
                        </span>
                        <span
                          className={`text-[11px] ml-1.5 ${
                            isIncrease
                              ? 'text-[#B47B2B] dark:text-[#E5A952]'
                              : 'text-[#186F50] dark:text-[#54C99A]'
                          }`}
                        >
                          ({item.varDeltaCents > 0 ? '+' : item.varDeltaCents < 0 ? '-' : ''}
                          {formatCentsExact(Math.abs(item.varDeltaCents), currency)})
                        </span>
                      </div>
                    </div>
                    <div className="h-1 w-full rounded-full bg-[#F0F0EC] dark:bg-[#262626] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#B83232] dark:bg-[#F07878]"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
