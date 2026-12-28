import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  Palette,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ALL_KPI_IDS,
  KPI_COLOR_OPTIONS,
  KPI_DESCRIPTIONS,
  KPI_LABELS,
  KPI_SIZE_OPTIONS,
  KPI_SURFACE_OPTIONS,
  cloneDashboardLayout,
  getEffectiveKpiSize,
  getEffectiveKpiStyle,
  layoutsEqual,
  moveIdByOffset,
  reorderIds,
  resetKpiPreferences,
  resolveKpiTheme,
  toggleHiddenId,
  updateKpiSize,
  updateKpiStyle,
  type DashboardKpiId,
  type DashboardLayout,
} from '../utils/dashboardLayout';
import { formatCents } from '../utils/finance';
import {
  BACKDROP_ENTER_TRANSITION,
  BACKDROP_EXIT_TRANSITION,
  MODAL_ENTER_TRANSITION,
  MODAL_EXIT_TRANSITION,
} from '../utils/motionCurves';

export interface KpiModalMetricSummary {
  valueCents: number;
  deltaPct: number;
}

interface KpiCustomizeModalProps {
  open: boolean;
  layout: DashboardLayout;
  currency: string;
  metrics?: Partial<Record<DashboardKpiId, KpiModalMetricSummary>>;
  onClose: () => void;
  onApply: (nextLayout: DashboardLayout) => void;
}

export function KpiCustomizeModal({
  open,
  layout,
  currency,
  metrics,
  onClose,
  onApply,
}: KpiCustomizeModalProps) {
  const [draft, setDraft] = useState<DashboardLayout>(() => cloneDashboardLayout(layout));
  const [selectedId, setSelectedId] = useState<DashboardKpiId>(() => layout.kpiOrder[0] ?? 'assets');
  const [draggedId, setDraggedId] = useState<DashboardKpiId | null>(null);
  const [dragOverId, setDragOverId] = useState<DashboardKpiId | null>(null);
  const draggedRef = useRef<DashboardKpiId | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(cloneDashboardLayout(layout));
      setSelectedId(layout.kpiOrder.find((id) => !layout.hiddenKpis.includes(id)) ?? layout.kpiOrder[0] ?? 'assets');
      setDraggedId(null);
      setDragOverId(null);
      draggedRef.current = null;
    }
  }, [open, layout]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const visibleOrder = draft.kpiOrder.filter((id) => !draft.hiddenKpis.includes(id));
  const isDirty = !layoutsEqual(draft, layout);
  const isKpiDefault = layoutsEqual(draft, resetKpiPreferences(draft));

  const selectedStyle = getEffectiveKpiStyle(draft.kpiStyles, selectedId);
  const selectedSize = getEffectiveKpiSize(draft.kpiSizes, selectedId);

  const handleDropOnRow = (targetId: DashboardKpiId, rawPayload?: string) => {
    const payloadId =
      rawPayload && ALL_KPI_IDS.includes(rawPayload as DashboardKpiId)
        ? (rawPayload as DashboardKpiId)
        : null;
    const sourceId = payloadId ?? draggedRef.current ?? draggedId;
    if (!sourceId || sourceId === targetId) return;
    setDraft((prev) => ({
      ...prev,
      kpiOrder: reorderIds(prev.kpiOrder, sourceId, targetId),
    }));
  };

  const handleNudge = (id: DashboardKpiId, delta: -1 | 1) => {
    setDraft((prev) => ({
      ...prev,
      kpiOrder: moveIdByOffset(prev.kpiOrder, id, delta),
    }));
  };

  const handleToggleVisible = (id: DashboardKpiId) => {
    setDraft((prev) => ({
      ...prev,
      hiddenKpis: toggleHiddenId(prev.hiddenKpis, id, ALL_KPI_IDS),
    }));
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="kpi-customize-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ enter: BACKDROP_ENTER_TRANSITION, exit: BACKDROP_EXIT_TRANSITION } as never}
          onClick={onClose}
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
        >
          <motion.div
            key="kpi-customize-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kpi-customize-modal-title"
            data-testid="kpi-customize-modal"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ enter: MODAL_ENTER_TRANSITION, exit: MODAL_EXIT_TRANSITION } as never}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[90vh] rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-[0_24px_64px_rgba(0,0,0,0.22)] flex flex-col overflow-hidden my-auto"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#E6E6E3] dark:border-[#303030] flex items-start justify-between gap-3">
              <div>
                <h2 id="kpi-customize-modal-title" className="text-base font-semibold tracking-[-0.015em]">
                  Customize KPI Metric Cards
                </h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Drag cards to reorder them, toggle visibility, and tune color, size, and sparklines.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close KPI customization settings"
                className="rounded-lg p-2 text-[#636363] hover:bg-[#F5F5F3] dark:text-[#A3A3A3] dark:hover:bg-[#2A2A2A] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {/* Live Dashboard Order Strip */}
              <div className="rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    Visible Dashboard Order ({visibleOrder.length}/{ALL_KPI_IDS.length})
                  </span>
                  <span className="text-[#636363] dark:text-[#A3A3A3]">Left → Right on desktop</span>
                </div>
                <div className="flex flex-wrap gap-1.5" data-testid="kpi-modal-order-preview">
                  {visibleOrder.map((id, idx) => {
                    const style = getEffectiveKpiStyle(draft.kpiStyles, id);
                    const size = getEffectiveKpiSize(draft.kpiSizes, id);
                    const isSelected = selectedId === id;
                    const theme = resolveKpiTheme(id, style);
                    return (
                      <button
                        key={`preview-${id}`}
                        type="button"
                        onClick={() => setSelectedId(id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                          isSelected
                            ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                            : 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border-[#E6E6E3] dark:border-[#303030]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: theme.sparkPositiveHex }}
                          aria-hidden="true"
                        />
                        <span className="font-mono-num opacity-70">{idx + 1}.</span>
                        <span>{KPI_LABELS[id]}</span>
                        {size !== 'standard' && (
                          <span className="text-[10px] opacity-75">
                            {size === 'wide' ? 'L' : 'S'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Drag-and-Drop Reorder List */}
              <div className="space-y-2" role="list" aria-label="KPI metric cards order">
                {draft.kpiOrder.map((id, idx) => {
                  const isHidden = draft.hiddenKpis.includes(id);
                  const isSelected = selectedId === id;
                  const isDragging = draggedId === id;
                  const isDropTarget = dragOverId === id && draggedId !== id;
                  const canHide = isHidden || visibleOrder.length > 1;
                  const metric = metrics?.[id];
                  const style = getEffectiveKpiStyle(draft.kpiStyles, id);
                  const size = getEffectiveKpiSize(draft.kpiSizes, id);

                  return (
                    <div
                      key={id}
                      role="listitem"
                      draggable
                      data-testid={`kpi-modal-row-${id}`}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', id);
                        e.dataTransfer.effectAllowed = 'move';
                        draggedRef.current = id;
                        setDraggedId(id);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverId !== id) setDragOverId(id);
                      }}
                      onDragLeave={() => {
                        if (dragOverId === id) setDragOverId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const raw = e.dataTransfer?.getData('text/plain');
                        handleDropOnRow(id, raw);
                        draggedRef.current = null;
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      onDragEnd={() => {
                        draggedRef.current = null;
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      className={`rounded-xl border px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 transition-all cursor-grab active:cursor-grabbing ${
                        isDropTarget
                          ? 'ring-2 ring-[#186F50] dark:ring-[#54C99A] border-[#186F50] dark:border-[#54C99A] bg-[#186F50]/8 dark:bg-[#54C99A]/10'
                          : isSelected
                            ? 'border-[#171717]/40 dark:border-white/35 bg-[#F5F5F3]/80 dark:bg-[#222222]'
                            : 'border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] hover:border-[#171717]/25 dark:hover:border-white/25'
                      } ${isDragging ? 'opacity-45 scale-[0.99]' : ''} ${isHidden ? 'opacity-65' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <GripVertical className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] shrink-0" aria-hidden="true" />
                        <span className="w-6 h-6 rounded-md bg-[#F5F5F3] dark:bg-[#2A2A2A] text-[11px] font-mono-num font-semibold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold truncate">{KPI_LABELS[id]}</span>
                            {isHidden && (
                              <span className="rounded-lg bg-[#F5F5F3] dark:bg-[#2A2A2A] px-2 py-0.5 text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                                Hidden
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                            {KPI_DESCRIPTIONS[id]}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                        {metric && (
                          <span className="hidden md:inline-block text-xs font-mono-num font-medium text-[#474747] dark:text-[#D4D4D4] mr-1">
                            {formatCents(metric.valueCents, currency)}
                          </span>
                        )}

                        <span className="hidden sm:inline-flex items-center rounded-md bg-[#F5F5F3] dark:bg-[#222222] px-1.5 py-0.5 text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3] capitalize">
                          {style.surface === 'accent-bar' ? 'Top bar' : style.surface} · {size === 'wide' ? 'L' : size === 'compact' ? 'S' : 'M'}
                        </span>

                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleNudge(id, -1)}
                          aria-label={`Move ${KPI_LABELS[id]} up`}
                          data-testid={`kpi-modal-up-${id}`}
                          className="w-7 h-7 rounded-lg border border-[#E6E6E3] dark:border-[#303030] inline-flex items-center justify-center hover:bg-[#F5F5F3] dark:hover:bg-[#2A2A2A] disabled:opacity-30 transition-colors"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draft.kpiOrder.length - 1}
                          onClick={() => handleNudge(id, 1)}
                          aria-label={`Move ${KPI_LABELS[id]} down`}
                          data-testid={`kpi-modal-down-${id}`}
                          className="w-7 h-7 rounded-lg border border-[#E6E6E3] dark:border-[#303030] inline-flex items-center justify-center hover:bg-[#F5F5F3] dark:hover:bg-[#2A2A2A] disabled:opacity-30 transition-colors"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canHide}
                          onClick={() => handleToggleVisible(id)}
                          aria-label={isHidden ? `Show ${KPI_LABELS[id]}` : `Hide ${KPI_LABELS[id]}`}
                          aria-pressed={!isHidden}
                          data-testid={`kpi-modal-visibility-${id}`}
                          title={canHide ? (isHidden ? 'Show card on dashboard' : 'Hide card from dashboard') : 'At least one KPI card must remain visible'}
                          className={`w-7 h-7 rounded-lg border inline-flex items-center justify-center transition-colors disabled:opacity-30 ${
                            isHidden
                              ? 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]'
                              : 'border-[#186F50]/35 dark:border-[#54C99A]/35 bg-[#186F50]/10 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]'
                          }`}
                        >
                          {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Per-Card Appearance & Size Controls */}
              <div
                data-testid="kpi-modal-style-panel"
                className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/60 dark:bg-[#222222] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <Palette className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                    <span>Styling: {KPI_LABELS[selectedId]}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {KPI_SIZE_OPTIONS.map((opt) => {
                      const active = selectedSize === opt.id;
                      return (
                        <button
                          key={`modal-size-${opt.id}`}
                          type="button"
                          aria-pressed={active}
                          data-testid={`kpi-modal-size-${opt.id}`}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              kpiSizes: updateKpiSize(prev.kpiSizes, selectedId, opt.id),
                            }))
                          }
                          className={`rounded-lg px-2 py-1 text-[11px] font-medium border transition-colors ${
                            active
                              ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                              : 'bg-white dark:bg-[#191919] text-[#636363] dark:text-[#A3A3A3] border-[#E6E6E3] dark:border-[#303030]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                  <div className="md:col-span-6 space-y-1.5">
                    <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Color theme</p>
                    <div className="flex flex-wrap gap-1.5">
                      {KPI_COLOR_OPTIONS.map((opt) => {
                        const selected = selectedStyle.color === opt.id;
                        return (
                          <button
                            key={`modal-color-${opt.id}`}
                            type="button"
                            aria-pressed={selected}
                            data-testid={`kpi-modal-color-${opt.id}`}
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                kpiStyles: updateKpiStyle(prev.kpiStyles, selectedId, { color: opt.id }),
                              }))
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl pl-1.5 pr-2.5 py-1 border text-[11px] font-medium transition-colors ${
                              selected
                                ? 'border-[#171717] dark:border-[#F5F5F5] bg-white dark:bg-[#2A2A2A] text-[#171717] dark:text-white'
                                : 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]'
                            }`}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0 inline-flex items-center justify-center"
                              style={{ background: opt.swatch }}
                            >
                              {selected && opt.id !== 'default' && (
                                <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />
                              )}
                            </span>
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="md:col-span-4 space-y-1.5">
                    <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Surface style</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {KPI_SURFACE_OPTIONS.map((opt) => {
                        const selected = selectedStyle.surface === opt.id;
                        return (
                          <button
                            key={`modal-surface-${opt.id}`}
                            type="button"
                            aria-pressed={selected}
                            data-testid={`kpi-modal-surface-${opt.id}`}
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                kpiStyles: updateKpiStyle(prev.kpiStyles, selectedId, { surface: opt.id }),
                              }))
                            }
                            className={`rounded-lg px-2 py-1.5 text-[11px] font-medium border text-left transition-colors ${
                              selected
                                ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                                : 'bg-white dark:bg-[#191919] text-[#171717] dark:text-[#E5E5E5] border-[#E6E6E3] dark:border-[#303030]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="md:col-span-2 space-y-1.5">
                    <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">Sparkline</p>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={selectedStyle.showSparkline}
                      data-testid="kpi-modal-sparkline-toggle"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          kpiStyles: updateKpiStyle(prev.kpiStyles, selectedId, {
                            showSparkline: !selectedStyle.showSparkline,
                          }),
                        }))
                      }
                      className={`w-full rounded-lg px-2.5 py-2 border text-[11px] font-medium inline-flex items-center justify-between transition-colors ${
                        selectedStyle.showSparkline
                          ? 'border-[#186F50]/40 dark:border-[#54C99A]/40 bg-[#186F50]/10 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]'
                          : 'border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] text-[#636363] dark:text-[#A3A3A3]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        {selectedStyle.showSparkline ? 'Shown' : 'Off'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-3 bg-[#F5F5F3]/40 dark:bg-[#222222]/50">
              <button
                type="button"
                disabled={isKpiDefault}
                data-testid="kpi-modal-reset-btn"
                onClick={() => setDraft((prev) => resetKpiPreferences(prev))}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white disabled:opacity-40 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset KPIs
              </button>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#2A2A2A]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="kpi-modal-apply-btn"
                  onClick={() => {
                    onApply(draft);
                    onClose();
                  }}
                  className="rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] px-4 py-2 text-xs font-medium hover:opacity-90"
                >
                  {isDirty ? 'Apply changes' : 'Done'}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
