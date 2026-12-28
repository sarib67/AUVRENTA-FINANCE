import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  ExternalLink,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import { useCurrency } from '../context/CurrencyContext';
import { useToast } from '../context/ToastContext';
import { formatCentsExact } from '../utils/finance';
import { formatSignedPct } from '../utils/executiveSummary';
import {
  buildVarianceBreakdownQuery,
  buildVarianceCsv,
  deriveDefaultDirectionForKind,
  filterAndSortVarianceItems,
  formatShortTxDate,
  type VarianceBreakdownResponse,
  type VarianceBreakdownTarget,
  type VarianceSortKey,
} from '../utils/varianceBreakdown';
import {
  BACKDROP_ENTER_TRANSITION,
  BACKDROP_EXIT_TRANSITION,
  MODAL_ENTER_TRANSITION,
  MODAL_EXIT_TRANSITION,
} from '../utils/motionCurves';

interface VarianceBreakdownModalProps {
  target: VarianceBreakdownTarget | null;
  onClose: () => void;
}

export function VarianceBreakdownModal({ target, onClose }: VarianceBreakdownModalProps) {
  const { currency, convertCents } = useCurrency();
  const { pushToast } = useToast();

  const [data, setData] = useState<VarianceBreakdownResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [search, setSearch] = useState('');
  const [direction, setDirection] = useState<'all' | 'inflow' | 'outflow'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<VarianceSortKey>('amount_desc');

  const open = Boolean(target);

  useEffect(() => {
    if (!target) {
      setData(null);
      setErrorMsg('');
      return;
    }

    setSearch('');
    setSortBy('amount_desc');
    setDirection(deriveDefaultDirectionForKind(target.kind));
    setSelectedCategory(target.kind === 'category_spike' && target.category ? target.category : null);

    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const qs = buildVarianceBreakdownQuery(target);
        const res = await apiClient.get<VarianceBreakdownResponse>(
          `/dashboard/variance-breakdown?${qs}`
        );
        if (!cancelled) {
          setData(res);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.detail : 'Unable to load variance line-item breakdown.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [target]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    return filterAndSortVarianceItems(data.items, {
      search,
      direction,
      category: selectedCategory,
      sortBy,
    });
  }, [data, search, direction, selectedCategory, sortBy]);

  const filteredTotalCents = useMemo(() => {
    if (direction === 'inflow') {
      return filteredItems.reduce((s, item) => s + item.amountCents, 0);
    }
    if (direction === 'outflow') {
      return filteredItems.reduce((s, item) => s + item.amountCents, 0);
    }
    return filteredItems.reduce((s, item) => s + item.signedAmountCents, 0);
  }, [filteredItems, direction]);

  const fmtExact = (cents: number) => formatCentsExact(convertCents(cents), currency);

  const handleExportCsv = () => {
    if (!data || !target || filteredItems.length === 0) return;
    const convertedItems = filteredItems.map((item) => ({
      ...item,
      amountCents: convertCents(item.amountCents),
      signedAmountCents: convertCents(item.signedAmountCents),
    }));
    const csv = buildVarianceCsv(data.periodLabel, target.title, convertedItems, currency);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = `${target.monthKey || target.kind}-variance-breakdown`.replace(/[^a-z0-9-_]+/gi, '-');
    a.download = `${slug}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    pushToast({
      title: 'Breakdown exported',
      description: `${filteredItems.length} line item${filteredItems.length === 1 ? '' : 's'} saved to CSV.`,
      variant: 'success',
    });
  };

  const severityLabel =
    target?.severity === 'elevated'
      ? 'Elevated Variance'
      : target?.severity === 'watch'
        ? 'Watch Closely'
        : target?.monthKey
          ? 'Observed Variance'
          : 'Period Variance';

  const severityClass =
    target?.severity === 'elevated'
      ? 'text-[#B83232] dark:text-[#F07878]'
      : target?.severity === 'watch'
        ? 'text-[#8F610C] dark:text-[#E6BD72]'
        : 'text-[#186F50] dark:text-[#54C99A]';

  const deltaIsUnfavorable = (() => {
    if (!data) return false;
    if (data.directionFilter === 'outflow') return data.summary.deltaCents > 0;
    if (data.directionFilter === 'inflow') return data.summary.deltaCents < 0;
    return data.summary.deltaCents < 0;
  })();

  return (
    <AnimatePresence>
      {open && target && (
        <div
          className="fixed inset-0 z-[1100] flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="variance-breakdown-title"
          data-testid="variance-breakdown-modal"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ enter: BACKDROP_ENTER_TRANSITION, exit: BACKDROP_EXIT_TRANSITION } as never}
            onClick={onClose}
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={MODAL_ENTER_TRANSITION}
            className="relative z-10 w-full max-w-5xl max-h-[88vh] flex flex-col rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-start justify-between gap-4 shrink-0">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                  <span className={severityClass}>{severityLabel}</span>
                  <span className="text-[#636363] dark:text-[#A3A3A3]" aria-hidden="true">·</span>
                  <span className="font-mono-num text-[#171717] dark:text-[#F5F5F5]">
                    {data?.periodLabel || target.label}
                  </span>
                  {data?.comparisonLabel && (
                    <>
                      <span className="text-[#636363] dark:text-[#A3A3A3]" aria-hidden="true">·</span>
                      <span className="text-[#636363] dark:text-[#A3A3A3]">
                        {data.comparisonLabel}
                      </span>
                    </>
                  )}
                </div>
                <h2
                  id="variance-breakdown-title"
                  className="text-base sm:text-lg font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5] truncate"
                >
                  {target.title}
                </h2>
                {(target.variancePct !== undefined || target.zScore !== undefined) && (
                  <p className="text-xs font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                    {target.variancePct !== undefined && (
                      <span>{formatSignedPct(target.variancePct)} variance</span>
                    )}
                    {target.zScore !== undefined && (
                      <span> · z-score {target.zScore}</span>
                    )}
                    {target.impactCents !== undefined && (
                      <span> · impact {fmtExact(target.impactCents)}</span>
                    )}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="variance-export-csv-btn"
                  disabled={!data || filteredItems.length === 0}
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3 py-1.5 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#303030] disabled:opacity-40 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  data-testid="variance-modal-close-btn"
                  onClick={onClose}
                  aria-label="Close variance breakdown modal"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] transition-colors"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {loading && !data ? (
                <div className="space-y-4" aria-busy="true">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="h-16 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
                    <div className="h-16 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
                    <div className="h-16 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
                  </div>
                  <div className="h-36 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
                  <div className="h-52 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] animate-pulse" />
                </div>
              ) : errorMsg ? (
                <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] p-5 text-xs text-[#B83232] dark:text-[#F07878]">
                  {errorMsg}
                </div>
              ) : data ? (
                <>
                  {/* 3-Metric Summary Bar */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-[#E6E6E3] dark:border-[#303030]">
                    <div>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        {target.kind === 'revenue_delta'
                          ? 'Total Revenue'
                          : target.kind === 'expenses_delta'
                            ? 'Total Expenses'
                            : data.directionFilter === 'outflow'
                              ? 'Total Outflow'
                              : data.directionFilter === 'inflow'
                                ? 'Total Inflow'
                                : 'Net Cash Flow'}
                      </p>
                      <p className="text-lg font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5] mt-0.5">
                        {fmtExact(data.summary.selectedTotalCents)}
                      </p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5 font-mono-num tabular-nums">
                        In {fmtExact(data.summary.totalInflowCents)} · Out {fmtExact(data.summary.totalOutflowCents)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        {data.mode === 'month' ? 'Peer Monthly Avg' : 'Prior Period Total'}
                      </p>
                      <p className="text-lg font-semibold font-mono-num tabular-nums text-[#171717] dark:text-[#F5F5F5] mt-0.5">
                        {fmtExact(data.summary.baselineAvgCents)}
                      </p>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                        {data.summary.transactionCount} recorded line item{data.summary.transactionCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                        Variance vs Baseline
                      </p>
                      <p
                        className={`text-lg font-semibold font-mono-num tabular-nums mt-0.5 inline-flex items-center gap-1 ${
                          deltaIsUnfavorable
                            ? 'text-[#B83232] dark:text-[#F07878]'
                            : 'text-[#186F50] dark:text-[#54C99A]'
                        }`}
                      >
                        {data.summary.deltaCents >= 0 ? (
                          <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowDownRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{fmtExact(data.summary.deltaCents)}</span>
                      </p>
                      <p className="text-[11px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                        {formatSignedPct(data.summary.variancePct)} {data.comparisonLabel}
                      </p>
                    </div>
                  </div>

                  {/* Category Drivers Breakdown (click to filter) */}
                  {data.categories.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5]">
                          Category Drivers
                          <span className="ml-2 font-normal text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                            Click a category to filter line items
                          </span>
                        </h3>
                        {selectedCategory && (
                          <button
                            type="button"
                            onClick={() => setSelectedCategory(null)}
                            className="text-[11px] font-medium text-[#186F50] dark:text-[#54C99A] hover:underline"
                          >
                            Clear filter ({selectedCategory})
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
                        {data.categories.map((cat) => {
                          const isSelected =
                            selectedCategory?.toLowerCase() === cat.category.toLowerCase();
                          const barWidth = Math.max(4, Math.min(100, cat.sharePct));
                          const isOutflow = cat.direction === 'outflow';
                          return (
                            <button
                              key={`${cat.direction}-${cat.category}`}
                              type="button"
                              data-testid={`variance-category-filter-${cat.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                              onClick={() =>
                                setSelectedCategory((cur) =>
                                  cur?.toLowerCase() === cat.category.toLowerCase()
                                    ? null
                                    : cat.category
                                )
                              }
                              aria-pressed={isSelected}
                              className={`text-left rounded-xl px-3 py-2 border transition-colors ${
                                isSelected
                                  ? 'border-[#186F50] dark:border-[#54C99A] bg-[#F2F8F5] dark:bg-[#1E2A24]'
                                  : 'border-[#E6E6E3] dark:border-[#303030] hover:bg-[#F8F8F6] dark:hover:bg-[#222222]'
                              }`}
                            >
                              <div className="flex items-baseline justify-between gap-2 text-xs">
                                <span className="font-medium text-[#171717] dark:text-[#F5F5F5] truncate">
                                  {cat.category}
                                  <span className="ml-1.5 font-normal text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                                    ({cat.txCount})
                                  </span>
                                </span>
                                <span className="font-mono-num tabular-nums text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] shrink-0">
                                  {fmtExact(cat.totalCents)} · {cat.sharePct.toFixed(1)}%
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 rounded-full bg-[#ECECE8] dark:bg-[#2B2B2B] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    isOutflow
                                      ? 'bg-[#B83232]/80 dark:bg-[#F07878]/80'
                                      : 'bg-[#186F50]/85 dark:bg-[#54C99A]/85'
                                  }`}
                                  style={{ width: `${barWidth}%` }}
                                />
                              </div>
                              <div className="mt-1 flex items-center justify-between text-[10px] font-mono-num tabular-nums text-[#636363] dark:text-[#A3A3A3]">
                                <span>Baseline avg {fmtExact(cat.baselineAvgCents)}</span>
                                <span
                                  className={
                                    isOutflow
                                      ? cat.deltaCents > 0
                                        ? 'text-[#B83232] dark:text-[#F07878]'
                                        : 'text-[#186F50] dark:text-[#54C99A]'
                                      : cat.deltaCents < 0
                                        ? 'text-[#B83232] dark:text-[#F07878]'
                                        : 'text-[#186F50] dark:text-[#54C99A]'
                                  }
                                >
                                  {cat.deltaCents >= 0 ? '+' : ''}
                                  {fmtExact(cat.deltaCents)} vs avg
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Line-Item Controls */}
                  <div className="pt-2 border-t border-[#E6E6E3] dark:border-[#303030] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="relative flex-1 min-w-[200px] max-w-sm">
                        <Search
                          className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          data-testid="variance-search-input"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="Search line item, ref, category, or account..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] text-xs text-[#171717] dark:text-[#F5F5F5] placeholder:text-[#636363] dark:placeholder:text-[#8E8E8E] focus:outline-none focus:border-[#186F50] dark:focus:border-[#54C99A]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div
                          className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-0.5"
                          role="group"
                          aria-label="Filter line items by cash flow direction"
                        >
                          {(
                            [
                              { id: 'all', label: `All (${data.summary.transactionCount})` },
                              { id: 'outflow', label: `Outflow (${data.summary.outflowCount})` },
                              { id: 'inflow', label: `Inflow (${data.summary.inflowCount})` },
                            ] as const
                          ).map((opt) => {
                            const active = direction === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                data-testid={`variance-direction-${opt.id}`}
                                onClick={() => setDirection(opt.id)}
                                aria-pressed={active}
                                className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium whitespace-nowrap transition-colors ${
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

                        <label className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          <SlidersHorizontal className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <select
                            data-testid="variance-sort-select"
                            aria-label="Sort line items"
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value as VarianceSortKey)}
                            className="bg-transparent text-[#171717] dark:text-[#F5F5F5] font-medium focus:outline-none cursor-pointer"
                          >
                            <option value="amount_desc" className="bg-white dark:bg-[#191919]">
                              Largest amount
                            </option>
                            <option value="date_desc" className="bg-white dark:bg-[#191919]">
                              Newest date
                            </option>
                            <option value="title_asc" className="bg-white dark:bg-[#191919]">
                              Name (A–Z)
                            </option>
                          </select>
                        </label>
                      </div>
                    </div>

                    {/* Line-Item Table */}
                    <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
                      <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 bg-[#F8F8F6] dark:bg-[#222222] border-b border-[#E6E6E3] dark:border-[#303030] text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                            <tr>
                              <th className="py-2.5 px-3 font-medium whitespace-nowrap">Date</th>
                              <th className="py-2.5 px-3 font-medium">Line Item &amp; Ref</th>
                              <th className="py-2.5 px-3 font-medium whitespace-nowrap">Category · Account</th>
                              <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                              <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Share</th>
                              <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
                            {filteredItems.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={6}
                                  className="py-8 px-4 text-center text-xs text-[#636363] dark:text-[#A3A3A3]"
                                >
                                  No ledger line items match the active filters.
                                </td>
                              </tr>
                            ) : (
                              filteredItems.map((item) => {
                                const isInflow = item.direction === 'inflow';
                                return (
                                  <tr
                                    key={item.id}
                                    data-testid="variance-line-item-row"
                                    className="hover:bg-[#F8F8F6] dark:hover:bg-[#202020] transition-colors"
                                  >
                                    <td className="py-2.5 px-3 font-mono-num tabular-nums whitespace-nowrap text-[#636363] dark:text-[#A3A3A3]">
                                      {formatShortTxDate(item.occurredAt)}
                                    </td>
                                    <td className="py-2.5 px-3 min-w-[200px]">
                                      <p className="font-medium text-[#171717] dark:text-[#F5F5F5]">
                                        {item.title}
                                      </p>
                                      <p className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3] truncate max-w-[280px]">
                                        {item.referenceCode}
                                        {item.paymentMethod ? ` · ${item.paymentMethod}` : ''}
                                      </p>
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <p className="text-[#171717] dark:text-[#F5F5F5]">{item.category}</p>
                                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                                        {item.accountName}
                                      </p>
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap capitalize text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                                      {item.status}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-[11px] text-[#636363] dark:text-[#A3A3A3] whitespace-nowrap">
                                      {item.sharePct.toFixed(1)}%
                                    </td>
                                    <td
                                      className={`py-2.5 px-3 text-right font-mono-num tabular-nums font-semibold whitespace-nowrap ${
                                        isInflow
                                          ? 'text-[#186F50] dark:text-[#54C99A]'
                                          : 'text-[#B83232] dark:text-[#F07878]'
                                      }`}
                                    >
                                      {isInflow ? '+' : '-'}
                                      {fmtExact(item.amountCents)}
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            {/* Footer */}
            {data && (
              <div className="px-6 py-3 border-t border-[#E6E6E3] dark:border-[#303030] bg-[#FAF9F7] dark:bg-[#141414] flex flex-wrap items-center justify-between gap-3 text-[11px] shrink-0">
                <div className="text-[#636363] dark:text-[#A3A3A3] font-mono-num tabular-nums">
                  Showing <span className="text-[#171717] dark:text-[#F5F5F5] font-medium">{filteredItems.length}</span> of{' '}
                  {data.summary.transactionCount} items · Subtotal{' '}
                  <span className="text-[#171717] dark:text-[#F5F5F5] font-semibold">
                    {fmtExact(filteredTotalCents)}
                  </span>
                </div>
                <Link
                  to="/transactions"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 font-medium text-[#186F50] dark:text-[#54C99A] hover:underline"
                >
                  <span>Open full transactions ledger</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </Link>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
