import React, { useEffect, useState } from 'react';
import { BellRing, Pause, Play, RefreshCw, Trash2 } from 'lucide-react';
import { formatFxRate } from '../utils/fxConverter';
import {
  formatRelativeTime,
  suggestAlertTargetRate,
  type FxAlertCondition,
  type FxRateAlert,
} from '../utils/fxAlerts';
import { AppSelect } from './AppSelect';

interface FxRateAlertsPanelProps {
  fromCurrency: string;
  toCurrency: string;
  currentRate: number;
  alerts: FxRateAlert[];
  loading: boolean;
  checking: boolean;
  creating: boolean;
  onCreate: (payload: {
    base_currency: string;
    target_currency: string;
    condition: FxAlertCondition;
    target_rate: number;
    note: string;
  }) => Promise<boolean>;
  onToggleActive: (alert: FxRateAlert) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onCheckNow: () => Promise<void>;
}

export function FxRateAlertsPanel({
  fromCurrency,
  toCurrency,
  currentRate,
  alerts,
  loading,
  checking,
  creating,
  onCreate,
  onToggleActive,
  onDelete,
  onCheckNow,
}: FxRateAlertsPanelProps) {
  const [condition, setCondition] = useState<FxAlertCondition>('above');
  const [targetInput, setTargetInput] = useState(() =>
    String(suggestAlertTargetRate(currentRate, 'above'))
  );
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setTargetInput(String(suggestAlertTargetRate(currentRate, condition)));
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromCurrency, toCurrency, condition]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (fromCurrency === toCurrency) {
      setError('Select two different currencies to set a rate alert.');
      return;
    }
    const parsed = Number(targetInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a valid positive target exchange rate.');
      return;
    }
    const ok = await onCreate({
      base_currency: fromCurrency,
      target_currency: toCurrency,
      condition,
      target_rate: parsed,
      note: note.trim(),
    });
    if (ok) {
      setNote('');
    }
  };

  return (
    <div
      data-testid="fx-alerts-panel"
      className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/50 dark:bg-[#222222]/40 p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellRing className="w-4 h-4 text-[#8F610C] dark:text-[#E6BD72]" />
          <div>
            <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Currency Rate Alert Thresholds
            </h3>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              Get instant bell and toast notifications when live spot rates cross your targets.
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="fx-alerts-check-btn"
          disabled={checking}
          onClick={() => void onCheckNow()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-[11px] font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#2A2A2A] disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'Checking...' : 'Check Now'}</span>
        </button>
      </div>

      {/* Create Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
      >
        <div className="sm:col-span-3 space-y-1">
          <label className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
            Pair · Live {formatFxRate(currentRate, toCurrency)}
          </label>
          <div className="rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs font-mono-num font-semibold">
            {fromCurrency}/{toCurrency}
          </div>
        </div>

        <div className="sm:col-span-2 space-y-1">
          <label htmlFor="fx-alert-condition" className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
            Trigger
          </label>
          <AppSelect
            id="fx-alert-condition"
            data-testid="fx-alert-condition"
            value={condition}
            onChange={(e) => setCondition(e.target.value as FxAlertCondition)}
            className="w-full rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-2 text-xs font-medium"
          >
            <option value="above">Above ≥</option>
            <option value="below">Below ≤</option>
          </AppSelect>
        </div>

        <div className="sm:col-span-2 space-y-1">
          <label htmlFor="fx-alert-target" className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
            Target Rate
          </label>
          <input
            id="fx-alert-target"
            data-testid="fx-alert-target"
            type="number"
            step="any"
            min="0"
            value={targetInput}
            onChange={(e) => setTargetInput(e.target.value)}
            className="w-full rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-2 text-xs font-mono-num tabular-nums font-medium"
          />
        </div>

        <div className="sm:col-span-3 space-y-1">
          <label htmlFor="fx-alert-note" className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
            Memo (optional)
          </label>
          <input
            id="fx-alert-note"
            data-testid="fx-alert-note"
            type="text"
            maxLength={160}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Lock Q1 supplier payment"
            className="w-full rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-xs"
          />
        </div>

        <div className="sm:col-span-2">
          <button
            type="submit"
            data-testid="fx-alert-submit"
            disabled={creating}
            className="w-full rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-3 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            {creating ? 'Saving...' : 'Set Alert'}
          </button>
        </div>
      </form>

      {error && (
        <p className="text-xs text-[#B83232] dark:text-[#F07878]">{error}</p>
      )}

      {/* Existing Alerts */}
      {loading ? (
        <div className="h-14 rounded-lg bg-white/70 dark:bg-[#191919]/60 animate-pulse" />
      ) : alerts.length === 0 ? (
        <p className="text-xs text-[#636363] dark:text-[#A3A3A3] py-1">
          No rate alerts configured yet. Create a threshold above to monitor {fromCurrency}/{toCurrency} automatically.
        </p>
      ) : (
        <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030] rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
          {alerts.map((alert) => {
            const comparator = alert.condition === 'above' ? '≥' : '≤';
            const isActive = Boolean(alert.is_active);
            const isMet = Boolean(alert.is_currently_met);
            const distanceAbs = Math.abs(alert.distance_pct ?? 0);

            return (
              <div
                key={alert.id}
                data-testid={`fx-alert-row-${alert.id}`}
                className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        !isActive
                          ? 'bg-[#A3A3A3]'
                          : isMet
                            ? 'bg-[#8F610C] dark:bg-[#E6BD72]'
                            : 'bg-[#186F50] dark:bg-[#54C99A]'
                      }`}
                    />
                    <span className="font-semibold font-mono-num">
                      {alert.base_currency}/{alert.target_currency} {comparator}{' '}
                      {formatFxRate(alert.target_rate, alert.target_currency)}
                    </span>
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-lg ${
                        !isActive
                          ? 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3]'
                          : isMet
                            ? 'bg-[#8F610C]/12 dark:bg-[#E6BD72]/15 text-[#8F610C] dark:text-[#E6BD72]'
                            : 'bg-[#186F50]/12 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]'
                      }`}
                    >
                      {!isActive ? 'Paused' : isMet ? 'Target Met' : `${distanceAbs.toFixed(2)}% away`}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] font-mono-num pl-4">
                    Live: {formatFxRate(alert.current_rate ?? 0, alert.target_currency)} {alert.target_currency}
                    {alert.note ? ` · ${alert.note}` : ''}
                    {alert.last_triggered_at
                      ? ` · Triggered ${formatRelativeTime(alert.last_triggered_at)}`
                      : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={isActive ? 'Pause alert' : 'Resume alert'}
                    title={isActive ? 'Pause alert' : 'Resume alert'}
                    onClick={() => void onToggleActive(alert)}
                    className="p-1.5 rounded-lg border border-[#E6E6E3] dark:border-[#303030] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                  >
                    {isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete alert"
                    title="Delete alert"
                    onClick={() => void onDelete(alert.id)}
                    className="p-1.5 rounded-lg border border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3] hover:text-[#B83232] dark:hover:text-[#F07878] hover:border-[#B83232]/40 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
