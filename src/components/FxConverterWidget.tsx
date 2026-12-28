import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeftRight, BellRing, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { apiClient } from '../api/client';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import {
  buildSparklineGeometry,
  buildTargetConversionMatrix,
  convertCurrencyAmount,
  EXECUTIVE_FX_PRESETS,
  FALLBACK_REFERENCE_RATES,
  formatFxCurrency,
  formatFxPresetLabel,
  formatFxRate,
  getCurrencyMeta,
  TREASURY_CURRENCIES,
  type FxHistoryResponse,
  type FxRatesResponse,
  type FxSparklinesResponse,
} from '../utils/fxConverter';
import { MotionCard } from './MotionPrimitives';
import { FxRateAlertsPanel } from './FxRateAlertsPanel';
import type { FxAlertCondition, FxRateAlert } from '../utils/fxAlerts';
import { AppSelect } from './AppSelect';

interface FxConverterWidgetProps {
  defaultFrom?: string;
  totalAssetsCents?: number;
  embedded?: boolean;
}

const SPREAD_OPTIONS = [
  { bps: 0, label: 'Mid (0 bps)' },
  { bps: 15, label: '15 bps' },
  { bps: 35, label: '35 bps' },
  { bps: 75, label: '75 bps' },
] as const;

const HISTORY_RANGES = [7, 30, 90] as const;

export function FxConverterWidget({
  defaultFrom = 'USD',
  totalAssetsCents = 0,
  embedded = false,
}: FxConverterWidgetProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const safeDefaultFrom = useMemo(() => {
    const upper = (defaultFrom || 'USD').toUpperCase();
    return TREASURY_CURRENCIES.some((c) => c.code === upper) ? upper : 'USD';
  }, [defaultFrom]);

  const [amountInput, setAmountInput] = useState('25000');
  const [fromCurrency, setFromCurrency] = useState(safeDefaultFrom);
  const [toCurrency, setToCurrency] = useState(safeDefaultFrom === 'EUR' ? 'USD' : 'EUR');
  const [spreadBps, setSpreadBps] = useState<number>(0);
  const [historyDays, setHistoryDays] = useState<(typeof HISTORY_RANGES)[number]>(30);

  const [ratesData, setRatesData] = useState<FxRatesResponse>({
    base: 'USD',
    is_live: false,
    is_demo: true,
    provider: 'Loading',
    label: 'Fetching live exchange rates...',
    updated_at: new Date().toISOString(),
    rates: FALLBACK_REFERENCE_RATES,
  });
  const [loadingRates, setLoadingRates] = useState(true);
  const [refreshingRates, setRefreshingRates] = useState(false);

  const [historyData, setHistoryData] = useState<FxHistoryResponse | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [sparklines, setSparklines] = useState<FxSparklinesResponse | null>(null);
  const [loadingSparklines, setLoadingSparklines] = useState(false);
  const [swapCount, setSwapCount] = useState(0);

  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alerts, setAlerts] = useState<FxRateAlert[]>([]);
  const [loadingAlerts, setLoadingAlerts] = useState(false);
  const [checkingAlerts, setCheckingAlerts] = useState(false);
  const [creatingAlert, setCreatingAlert] = useState(false);
  const { pushToast } = useToast();

  const loadAlerts = useCallback(async () => {
    setLoadingAlerts(true);
    try {
      const res = await apiClient.get<{ alerts: FxRateAlert[] }>('/tools/fx-alerts');
      if (Array.isArray(res?.alerts)) {
        setAlerts(res.alerts);
      }
    } catch {
      // Ignore silently on unauthenticated transitions
    } finally {
      setLoadingAlerts(false);
    }
  }, []);

  const checkAlertsNow = useCallback(
    async (silent = false) => {
      if (!silent) setCheckingAlerts(true);
      try {
        const res = await apiClient.post<{
          triggered_count: number;
          alerts: FxRateAlert[];
        }>(silent ? '/tools/fx-alerts/check' : '/tools/fx-alerts/check?refresh=1');
        if (Array.isArray(res?.alerts)) {
          setAlerts(res.alerts);
        }
        if (!silent) {
          pushToast({
            title:
              res.triggered_count > 0
                ? `${res.triggered_count} FX alert${res.triggered_count === 1 ? '' : 's'} triggered`
                : 'No new FX alert thresholds hit',
            description:
              res.triggered_count > 0
                ? 'Notification added to your bell center.'
                : 'All active targets are still monitoring live rates.',
          });
        }
      } catch {
        if (!silent) {
          pushToast({ title: 'Could not check FX alerts', variant: 'error' });
        }
      } finally {
        if (!silent) setCheckingAlerts(false);
      }
    },
    [pushToast]
  );

  const loadRates = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshingRates(true);
    try {
      const url = forceRefresh ? '/tools/fx-rates?refresh=1' : '/tools/fx-rates';
      const res = await apiClient.get<FxRatesResponse>(url);
      if (res && res.rates) {
        setRatesData(res);
      }
    } catch {
      // Preserve last valid snapshot cleanly
    } finally {
      setLoadingRates(false);
      setRefreshingRates(false);
    }
  }, []);

  useEffect(() => {
    void loadRates(false);
    void loadAlerts();
  }, [loadRates, loadAlerts]);

  useEffect(() => {
    let active = true;
    setLoadingHistory(true);
    apiClient
      .get<FxHistoryResponse>(
        `/tools/fx-history?from=${encodeURIComponent(fromCurrency)}&to=${encodeURIComponent(toCurrency)}&days=${historyDays}`
      )
      .then((res) => {
        if (active) setHistoryData(res);
      })
      .catch(() => {
        if (active) {
          setHistoryData({
            from: fromCurrency,
            to: toCurrency,
            days: historyDays,
            available: false,
            provider: 'Frankfurter (ECB)',
            reason: `Historical feed temporarily unavailable for ${fromCurrency}/${toCurrency}.`,
            points: [],
            summary: null,
          });
        }
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [fromCurrency, toCurrency, historyDays]);

  useEffect(() => {
    let active = true;
    setLoadingSparklines(true);
    apiClient
      .get<FxSparklinesResponse>(
        `/tools/fx-sparklines?from=${encodeURIComponent(fromCurrency)}&days=30`
      )
      .then((res) => {
        if (active) setSparklines(res);
      })
      .catch(() => {
        if (active) setSparklines(null);
      })
      .finally(() => {
        if (active) setLoadingSparklines(false);
      });
    return () => {
      active = false;
    };
  }, [fromCurrency]);

  const numericAmount = useMemo(() => {
    const cleaned = amountInput.replace(/[^0-9.]/g, '');
    const val = Number(cleaned);
    return Number.isFinite(val) && val >= 0 ? val : 0;
  }, [amountInput]);

  const conversion = useMemo(
    () =>
      convertCurrencyAmount({
        amount: numericAmount,
        rates: ratesData.rates,
        from: fromCurrency,
        to: toCurrency,
        spreadBps,
      }),
    [numericAmount, ratesData.rates, fromCurrency, toCurrency, spreadBps]
  );

  const matrixRows = useMemo(
    () =>
      buildTargetConversionMatrix({
        amount: numericAmount,
        rates: ratesData.rates,
        from: fromCurrency,
        spreadBps,
      }),
    [numericAmount, ratesData.rates, fromCurrency, spreadBps]
  );

  const availableCurrencies = useMemo(
    () => TREASURY_CURRENCIES.filter((c) => Number(ratesData.rates[c.code]) > 0),
    [ratesData.rates]
  );

  const handleSwap = () => {
    setSwapCount((c) => c + 1);
    setFromCurrency(toCurrency);
    setToCurrency(fromCurrency);
  };

  const toMeta = getCurrencyMeta(toCurrency);
  const deltaPct = historyData?.summary?.change_pct ?? 0;
  const isUp = deltaPct >= 0;

  const formattedUpdated = useMemo(() => {
    const d = new Date(ratesData.updated_at);
    if (!Number.isFinite(d.getTime())) return ratesData.updated_at.slice(0, 16).replace('T', ' ');
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [ratesData.updated_at]);

  const content = (
    <div data-testid="fx-converter-widget" className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center shrink-0">
            <ArrowLeftRight className="w-4 h-4 text-[#186F50] dark:text-[#54C99A]" />
          </span>
          <div>
            <h2 className="text-base font-semibold tracking-[-0.015em]">
              Multi-Currency FX Converter
            </h2>
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3] flex flex-wrap items-center gap-1.5 mt-0.5">
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  ratesData.is_live && !ratesData.is_stale
                    ? 'bg-[#186F50] dark:bg-[#54C99A]'
                    : 'bg-[#8F610C] dark:bg-[#E6BD72]'
                }`}
              />
              <span>
                {loadingRates
                  ? 'Connecting to live FX feed...'
                  : ratesData.is_live
                    ? `${ratesData.is_stale ? 'Cached' : 'Live'} · ${ratesData.provider}`
                    : 'Reference fallback rates'}
              </span>
              <span>·</span>
              <span className="font-mono-num">Updated {formattedUpdated}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="fx-alerts-toggle"
            aria-expanded={alertsOpen}
            onClick={() => setAlertsOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              alertsOpen
                ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                : 'border-[#E6E6E3] dark:border-[#303030] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
            }`}
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>
              Rate Alerts
              {alerts.filter((a) => a.is_active).length > 0
                ? ` (${alerts.filter((a) => a.is_active).length})`
                : ''}
            </span>
          </button>

          <button
            type="button"
            data-testid="fx-refresh-btn"
            disabled={refreshingRates}
            onClick={() => {
              void loadRates(true).then(() => checkAlertsNow(true));
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingRates ? 'animate-spin' : ''}`} />
            <span>{refreshingRates ? 'Refreshing...' : 'Refresh Rates'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Rate Alert Thresholds Panel */}
      {alertsOpen && (
        <FxRateAlertsPanel
          fromCurrency={fromCurrency}
          toCurrency={toCurrency}
          currentRate={conversion.mid_rate}
          alerts={alerts}
          loading={loadingAlerts}
          checking={checkingAlerts}
          creating={creatingAlert}
          onCreate={async (payload: {
            base_currency: string;
            target_currency: string;
            condition: FxAlertCondition;
            target_rate: number;
            note: string;
          }) => {
            setCreatingAlert(true);
            try {
              const res = await apiClient.post<{ alert: FxRateAlert; triggered_count: number }>(
                '/tools/fx-alerts',
                payload
              );
              setAlerts((prev) => [res.alert, ...prev]);
              pushToast({
                title:
                  res.triggered_count > 0
                    ? 'FX alert created & triggered immediately'
                    : 'FX rate alert created',
                description: `${payload.base_currency}/${payload.target_currency} ${
                  payload.condition === 'above' ? '≥' : '≤'
                } ${formatFxRate(payload.target_rate, payload.target_currency)}`,
              });
              return true;
            } catch {
              pushToast({ title: 'Could not save FX alert', variant: 'error' });
              return false;
            } finally {
              setCreatingAlert(false);
            }
          }}
          onToggleActive={async (alert) => {
            try {
              const res = await apiClient.patch<{ alert: FxRateAlert }>(
                `/tools/fx-alerts/${alert.id}`,
                { is_active: !alert.is_active }
              );
              setAlerts((prev) => prev.map((a) => (a.id === alert.id ? res.alert : a)));
            } catch {
              pushToast({ title: 'Could not update alert status', variant: 'error' });
            }
          }}
          onDelete={async (id) => {
            try {
              await apiClient.delete(`/tools/fx-alerts/${id}`);
              setAlerts((prev) => prev.filter((a) => a.id !== id));
              pushToast({ title: 'FX alert removed' });
            } catch {
              pushToast({ title: 'Could not remove alert', variant: 'error' });
            }
          }}
          onCheckNow={() => checkAlertsNow(false)}
        />
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Converter Controls + Readout + Pair Trend */}
        <div className="lg:col-span-7 space-y-4">
          {/* Amount & Quick Presets */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="fx-amount-input" className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5]">
                Conversion Amount ({fromCurrency})
              </label>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick conversion amount presets">
                {EXECUTIVE_FX_PRESETS.map((val) => {
                  const isActive = Math.abs(numericAmount - val) < 0.005;
                  return (
                    <button
                      key={val}
                      type="button"
                      data-testid={`fx-preset-${val}`}
                      aria-pressed={isActive}
                      onClick={() => setAmountInput(String(val))}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono-num tabular-nums font-medium whitespace-nowrap transition-colors ${
                        isActive
                          ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                          : 'bg-[#F5F5F3] dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:border-[#171717]/40 dark:hover:border-[#F5F5F5]/40'
                      }`}
                    >
                      {formatFxPresetLabel(val, fromCurrency)}
                    </button>
                  );
                })}
                {totalAssetsCents > 0 && (() => {
                  const assetsAmount = Number((totalAssetsCents / 100).toFixed(2));
                  const isActive =
                    fromCurrency === safeDefaultFrom && Math.abs(numericAmount - assetsAmount) < 0.01;
                  return (
                    <button
                      type="button"
                      data-testid="fx-preset-assets"
                      aria-pressed={isActive}
                      onClick={() => {
                        setFromCurrency(safeDefaultFrom);
                        setAmountInput((totalAssetsCents / 100).toFixed(2));
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        isActive
                          ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                          : 'bg-[#F5F5F3] dark:bg-[#222222] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:border-[#171717]/40 dark:hover:border-[#F5F5F5]/40'
                      }`}
                    >
                      Total Assets
                    </button>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
              <input
                id="fx-amount-input"
                data-testid="fx-amount-input"
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="25000"
                className="sm:col-span-4 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm font-mono-num tabular-nums font-medium"
              />

              <AppSelect
                aria-label="From currency"
                data-testid="fx-from-select"
                value={fromCurrency}
                onChange={(e) => setFromCurrency(e.target.value)}
                className="sm:col-span-3 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm font-medium"
              >
                {availableCurrencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.symbol}
                  </option>
                ))}
              </AppSelect>

              <div className="flex justify-center sm:col-span-2">
                <button
                  type="button"
                  data-testid="fx-swap-btn"
                  aria-label={`Swap ${fromCurrency} and ${toCurrency}`}
                  title={`Invert ${fromCurrency}/${toCurrency} pair`}
                  onClick={handleSwap}
                  className="w-10 h-10 rounded-full border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] hover:border-[#186F50] dark:hover:border-[#54C99A] hover:bg-[#186F50]/[0.06] dark:hover:bg-[#54C99A]/[0.08] flex items-center justify-center transition-colors group"
                >
                  <ArrowLeftRight
                    className={`w-4 h-4 text-[#171717] dark:text-[#F5F5F5] group-hover:text-[#186F50] dark:group-hover:text-[#54C99A] transition-transform duration-300 ${
                      swapCount % 2 === 1 ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>
              </div>

              <AppSelect
                aria-label="To currency"
                data-testid="fx-to-select"
                value={toCurrency}
                onChange={(e) => setToCurrency(e.target.value)}
                className="sm:col-span-3 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2.5 text-sm font-medium"
              >
                {availableCurrencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.symbol}
                  </option>
                ))}
              </AppSelect>
            </div>
          </div>

          {/* Desk Spread Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              Execution Spread / FX Desk Markup
            </span>
            <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1">
              {SPREAD_OPTIONS.map((opt) => {
                const active = spreadBps === opt.bps;
                return (
                  <button
                    key={opt.bps}
                    type="button"
                    data-testid={`fx-spread-${opt.bps}`}
                    aria-pressed={active}
                    onClick={() => setSpreadBps(opt.bps)}
                    className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Hero Conversion Readout Card */}
          <div className="rounded-[18px] bg-[#171717] dark:bg-[#191919] text-white p-5 flex flex-wrap items-center justify-between gap-4 border border-[#262626] dark:border-[#303030]">
            <div>
              <p className="text-xs text-[#A3A3A3]">
                Converted Amount ({toMeta.name})
              </p>
              <p
                data-testid="fx-converted-output"
                className="text-3xl font-semibold font-mono-num tabular-nums tracking-tight mt-1"
              >
                {formatFxCurrency(conversion.converted, toCurrency)}
              </p>
              {spreadBps > 0 && conversion.spread_cost > 0 && (
                <p className="text-[11px] text-[#F07878] font-mono-num tabular-nums mt-1">
                  Spread cost ({spreadBps} bps): −{formatFxCurrency(conversion.spread_cost, toCurrency)}
                </p>
              )}
            </div>
            <div className="text-left sm:text-right text-xs text-[#A3A3A3] space-y-1.5">
              <p data-testid="fx-unit-rate" className="font-mono-num tabular-nums text-white font-semibold">
                1 {fromCurrency} = {formatFxRate(conversion.effective_rate, toCurrency)} {toCurrency}
              </p>
              <p className="font-mono-num tabular-nums text-[11px] text-[#A3A3A3]">
                1 {toCurrency} = {formatFxRate(conversion.inverse_rate, fromCurrency)} {fromCurrency}
              </p>
              <button
                type="button"
                data-testid="fx-quick-swap-pill"
                onClick={handleSwap}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 px-3 py-1 text-[11px] font-medium text-white transition-colors"
              >
                <ArrowLeftRight
                  className={`w-3 h-3 transition-transform duration-300 ${
                    swapCount % 2 === 1 ? 'rotate-180' : 'rotate-0'
                  }`}
                />
                <span>Invert {fromCurrency} ↔ {toCurrency}</span>
              </button>
            </div>
          </div>

          {/* Real Historical Pair Trend (Recharts AreaChart) */}
          <div data-testid="fx-history-chart" className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">
                  {fromCurrency}/{toCurrency} Historical Rate Trend
                </span>
                {historyData?.available && historyData.summary && (
                  <span
                    className={`inline-flex items-center gap-0.5 text-[11px] font-mono-num tabular-nums font-semibold ${
                      isUp ? 'text-[#186F50] dark:text-[#54C99A]' : 'text-[#B83232] dark:text-[#F07878]'
                    }`}
                  >
                    {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                    {isUp ? '+' : ''}
                    {deltaPct.toFixed(2)}%
                  </span>
                )}
              </div>

              <div className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1">
                {HISTORY_RANGES.map((days) => (
                  <button
                    key={days}
                    type="button"
                    data-testid={`fx-history-${days}`}
                    aria-pressed={historyDays === days}
                    onClick={() => setHistoryDays(days)}
                    className={`px-2.5 py-0.5 rounded-[8px] text-[11px] font-mono-num font-semibold transition-colors ${
                      historyDays === days
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white'
                    }`}
                  >
                    {days}D
                  </button>
                ))}
              </div>
            </div>

            {loadingHistory ? (
              <div className="h-36 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
            ) : !historyData?.available || historyData.points.length < 2 ? (
              <div className="h-28 rounded-lg border border-dashed border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center px-4 text-center">
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                  {historyData?.reason || 'Historical rate series is unavailable for this pair.'}
                </p>
              </div>
            ) : (
              <>
                <div className="h-36 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={historyData.points} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="fxTrendFill" x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="5%"
                            stopColor={isUp ? (isDark ? '#54C99A' : '#186F50') : isDark ? '#F07878' : '#B83232'}
                            stopOpacity={0.22}
                          />
                          <stop
                            offset="95%"
                            stopColor={isUp ? (isDark ? '#54C99A' : '#186F50') : isDark ? '#F07878' : '#B83232'}
                            stopOpacity={0}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)'}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        axisLine={false}
                        tickLine={false}
                        minTickGap={24}
                        tick={{ fontSize: 10, fill: isDark ? '#A3A3A3' : '#636363' }}
                        tickFormatter={(d) => String(d).slice(5)}
                      />
                      <YAxis
                        domain={['dataMin', 'dataMax']}
                        axisLine={false}
                        tickLine={false}
                        width={58}
                        tick={{ fontSize: 10, fill: isDark ? '#A3A3A3' : '#636363' }}
                        tickFormatter={(v) => formatFxRate(Number(v), toCurrency)}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '10px',
                          border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                          backgroundColor: isDark ? '#171717' : '#FFFFFF',
                          color: isDark ? '#F5F5F5' : '#171717',
                          fontSize: '11px',
                        }}
                        itemStyle={{ color: isDark ? '#F5F5F5' : '#171717' }}
                        labelStyle={{ color: isDark ? '#A3A3A3' : '#636363', fontWeight: 600, marginBottom: 2 }}
                        formatter={(value: unknown) => [
                          `${formatFxRate(Number(value), toCurrency)} ${toCurrency}`,
                          `1 ${fromCurrency}`,
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="rate"
                        stroke={isUp ? (isDark ? '#54C99A' : '#186F50') : isDark ? '#F07878' : '#B83232'}
                        strokeWidth={2}
                        fill="url(#fxTrendFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                {historyData.summary && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3] pt-1 border-t border-[#E6E6E3] dark:border-[#303030]">
                    <div className="flex items-center gap-4 font-mono-num tabular-nums">
                      <span>Low: <strong className="text-[#171717] dark:text-[#F5F5F5]">{formatFxRate(historyData.summary.low_rate, toCurrency)}</strong></span>
                      <span>Avg: <strong className="text-[#171717] dark:text-[#F5F5F5]">{formatFxRate(historyData.summary.avg_rate, toCurrency)}</strong></span>
                      <span>High: <strong className="text-[#171717] dark:text-[#F5F5F5]">{formatFxRate(historyData.summary.high_rate, toCurrency)}</strong></span>
                    </div>
                    <span>ECB via Frankfurter</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Right: Simultaneous Multi-Currency Treasury Board */}
        <div className="lg:col-span-5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
          <div className="px-4 py-3 bg-[#F5F5F3]/70 dark:bg-[#222222]/60 border-b border-[#E6E6E3] dark:border-[#303030] flex items-center justify-between text-xs gap-2">
            <div>
              <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                Multi-Currency Equivalents
              </span>
              <span className="ml-2 text-[10px] text-[#636363] dark:text-[#A3A3A3]">
                30D trend
              </span>
            </div>
            <span className="font-mono-num text-[11px] text-[#636363] dark:text-[#A3A3A3] shrink-0">
              From {formatFxCurrency(numericAmount, fromCurrency)}
            </span>
          </div>
          <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030]" data-testid="fx-matrix-board">
            {matrixRows.map((row) => {
              const isSelected = row.code === toCurrency;
              const spark = sparklines?.series?.[row.code];
              const geom = spark ? buildSparklineGeometry(spark.points, 68, 22, 2) : null;
              const sparkUp = (spark?.change_pct ?? 0) >= 0;
              const strokeColor = sparkUp ? (isDark ? '#54C99A' : '#186F50') : isDark ? '#F07878' : '#B83232';
              const gradId = `fx-spark-${fromCurrency}-${row.code}`;

              return (
                <button
                  key={row.code}
                  type="button"
                  data-testid={`fx-matrix-row-${row.code}`}
                  onClick={() => setToCurrency(row.code)}
                  className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2.5 text-xs transition-colors ${
                    isSelected
                      ? 'bg-[#171717]/[0.05] dark:bg-[#F5F5F5]/[0.06]'
                      : 'hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                        {row.code}
                      </span>
                      <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                        {row.name}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] mt-0.5 truncate">
                      1 {fromCurrency} = {formatFxRate(row.rate, row.code)} {row.code}
                    </p>
                  </div>

                  {/* 30-day inline sparkline */}
                  <div className="hidden sm:flex flex-col items-end justify-center shrink-0 w-[72px]">
                    {loadingSparklines && !spark ? (
                      <div className="w-[68px] h-[22px] rounded bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
                    ) : geom && spark ? (
                      <>
                        <svg
                          data-testid={`fx-sparkline-${row.code}`}
                          width={68}
                          height={22}
                          viewBox="0 0 68 22"
                          className="overflow-visible"
                          aria-label={`${fromCurrency}/${row.code} 30-day trend ${spark.change_pct >= 0 ? '+' : ''}${spark.change_pct.toFixed(2)}%`}
                        >
                          <defs>
                            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.22} />
                              <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <path d={geom.areaPath} fill={`url(#${gradId})`} />
                          <path
                            d={geom.linePath}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={1.5}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <circle cx={geom.lastX} cy={geom.lastY} r={1.8} fill={strokeColor} />
                        </svg>
                        <span
                          className={`text-[10px] font-mono-num tabular-nums leading-none mt-0.5 ${
                            sparkUp
                              ? 'text-[#186F50] dark:text-[#54C99A]'
                              : 'text-[#B83232] dark:text-[#F07878]'
                          }`}
                        >
                          {sparkUp ? '+' : ''}
                          {spark.change_pct.toFixed(2)}%
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] text-[#636363] dark:text-[#A3A3A3]">
                        Spot only
                      </span>
                    )}
                  </div>

                  <div className="text-right shrink-0 min-w-[82px]">
                    <p className="font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5]">
                      {formatFxCurrency(row.converted, row.code)}
                    </p>
                    {isSelected && (
                      <span className="text-[10px] font-medium text-[#186F50] dark:text-[#54C99A]">
                        Selected
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  if (embedded) return content;

  return (
    <MotionCard
      index={5}
      className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6"
    >
      {content}
    </MotionCard>
  );
}
