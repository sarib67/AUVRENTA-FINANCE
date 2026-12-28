import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiClient } from '../api/client';
import { useAuth } from './AuthContext';
import { FALLBACK_REFERENCE_RATES, type FxRatesResponse } from '../utils/fxConverter';
import {
  BASE_LEDGER_CURRENCY,
  GLOBAL_CURRENCY_STORAGE_KEY,
  convertCentsToBase as convertCentsToBaseMath,
  convertCentsValue,
  convertMajorValue,
  getConversionRate,
  normalizeGlobalCurrency,
  type GlobalDisplayCurrency,
} from '../utils/currencyConversion';

interface CurrencyContextValue {
  currency: GlobalDisplayCurrency;
  baseCurrency: GlobalDisplayCurrency;
  setCurrency: (next: GlobalDisplayCurrency) => void;
  rates: Record<string, number>;
  rateFromBase: number;
  isLiveRates: boolean;
  rateUpdatedAt: string | null;
  refreshRates: () => Promise<void>;
  convertCents: (cents: number) => number;
  convertUnits: (units: number) => number;
  convertCentsBackToBase: (displayCents: number) => number;
  getRateFor: (code: GlobalDisplayCurrency) => number;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

function readStoredCurrency(): GlobalDisplayCurrency {
  if (typeof window === 'undefined') return BASE_LEDGER_CURRENCY;
  try {
    return normalizeGlobalCurrency(window.localStorage.getItem(GLOBAL_CURRENCY_STORAGE_KEY));
  } catch {
    return BASE_LEDGER_CURRENCY;
  }
}

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [currency, setCurrencyState] = useState<GlobalDisplayCurrency>(() => readStoredCurrency());
  const [rates, setRates] = useState<Record<string, number>>(FALLBACK_REFERENCE_RATES);
  const [isLiveRates, setIsLiveRates] = useState(false);
  const [rateUpdatedAt, setRateUpdatedAt] = useState<string | null>(null);

  const loadRates = useCallback(async (force = false) => {
    try {
      const res = await apiClient.get<FxRatesResponse>(force ? '/tools/fx-rates?refresh=1' : '/tools/fx-rates');
      if (res?.rates && typeof res.rates === 'object' && Number(res.rates.USD) > 0) {
        setRates({ ...FALLBACK_REFERENCE_RATES, ...res.rates });
        setIsLiveRates(Boolean(res.is_live));
        setRateUpdatedAt(res.updated_at || null);
      }
    } catch {
      // Keep FALLBACK_REFERENCE_RATES silently when offline or unauthenticated
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadRates(false);
  }, [user, loadRates]);

  const setCurrency = useCallback((next: GlobalDisplayCurrency) => {
    const normalized = normalizeGlobalCurrency(next);
    setCurrencyState(normalized);
    try {
      window.localStorage.setItem(GLOBAL_CURRENCY_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const rateFromBase = useMemo(
    () => getConversionRate(rates, currency, BASE_LEDGER_CURRENCY),
    [rates, currency]
  );

  const convertCents = useCallback(
    (cents: number) => convertCentsValue(cents, rateFromBase),
    [rateFromBase]
  );

  const convertUnits = useCallback(
    (units: number) => convertMajorValue(units, rateFromBase),
    [rateFromBase]
  );

  const convertCentsBackToBase = useCallback(
    (displayCents: number) => convertCentsToBaseMath(displayCents, rateFromBase),
    [rateFromBase]
  );

  const getRateFor = useCallback(
    (code: GlobalDisplayCurrency) => getConversionRate(rates, code, BASE_LEDGER_CURRENCY),
    [rates]
  );

  const value = useMemo<CurrencyContextValue>(
    () => ({
      currency,
      baseCurrency: BASE_LEDGER_CURRENCY,
      setCurrency,
      rates,
      rateFromBase,
      isLiveRates,
      rateUpdatedAt,
      refreshRates: () => loadRates(true),
      convertCents,
      convertUnits,
      convertCentsBackToBase,
      getRateFor,
    }),
    [
      currency,
      setCurrency,
      rates,
      rateFromBase,
      isLiveRates,
      rateUpdatedAt,
      loadRates,
      convertCents,
      convertUnits,
      convertCentsBackToBase,
      getRateFor,
    ]
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    return {
      currency: BASE_LEDGER_CURRENCY,
      baseCurrency: BASE_LEDGER_CURRENCY,
      setCurrency: () => undefined,
      rates: FALLBACK_REFERENCE_RATES,
      rateFromBase: 1,
      isLiveRates: false,
      rateUpdatedAt: null,
      refreshRates: async () => undefined,
      convertCents: (cents: number) => cents,
      convertUnits: (units: number) => units,
      convertCentsBackToBase: (displayCents: number) => displayCents,
      getRateFor: (code: GlobalDisplayCurrency) =>
        getConversionRate(FALLBACK_REFERENCE_RATES, code, BASE_LEDGER_CURRENCY),
    };
  }
  return ctx;
}
