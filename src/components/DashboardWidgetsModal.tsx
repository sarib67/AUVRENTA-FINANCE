import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  LayoutGrid,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  ALL_PANEL_IDS,
  PANEL_CATEGORY_MAP,
  PANEL_DESCRIPTIONS,
  PANEL_LABELS,
  PANEL_SIZE_OPTIONS,
  cloneDashboardLayout,
  getEffectivePanelSize,
  getPanelPreviewRows,
  layoutsEqual,
  moveIdByOffset,
  reorderIds,
  resetPanelPreferences,
  toggleHiddenId,
  updatePanelSize,
  type DashboardLayout,
  type DashboardPanelId,
} from '../utils/dashboardLayout';
import {
  BACKDROP_ENTER_TRANSITION,
  BACKDROP_EXIT_TRANSITION,
  MODAL_ENTER_TRANSITION,
  MODAL_EXIT_TRANSITION,
} from '../utils/motionCurves';

type FilterTab = 'all' | 'chart' | 'activity';

interface DashboardWidgetsModalProps {
  open: boolean;
  layout: DashboardLayout;
  onClose: () => void;
  onApply: (nextLayout: DashboardLayout) => void;
}

const SPAN_CLASS_MAP: Record<number, string> = {
  4: 'col-span-4',
  5: 'col-span-5',
  6: 'col-span-6',
  7: 'col-span-7',
  8: 'col-span-8',
  12: 'col-span-12',
};

export function DashboardWidgetsModal({
  open,
  layout,
  onClose,
  onApply,
}: DashboardWidgetsModalProps) {
  const [draft, setDraft] = useState<DashboardLayout>(() => cloneDashboardLayout(layout));
  const [selectedId, setSelectedId] = useState<DashboardPanelId>(
    () => layout.panelOrder[0] ?? 'performance'
  );
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [draggedId, setDraggedId] = useState<DashboardPanelId | null>(null);
  const [dragOverId, setDragOverId] = useState<DashboardPanelId | null>(null);
  const draggedRef = useRef<DashboardPanelId | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(cloneDashboardLayout(layout));
      setSelectedId(
        layout.panelOrder.find((id) => !layout.hiddenPanels.includes(id)) ??
          layout.panelOrder[0] ??
          'performance'
      );
      setFilterTab('all');
      setDraggedId(null);
      setDragOverId(null);
      draggedRef.current = null;
    }
  }, [open, layout]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const visibleOrder = useMemo(
    () => draft.panelOrder.filter((id) => !draft.hiddenPanels.includes(id)),
    [draft.panelOrder, draft.hiddenPanels]
  );

  const previewRows = useMemo(
    () => getPanelPreviewRows(visibleOrder, draft.panelSizes),
    [visibleOrder, draft.panelSizes]
  );

  const filteredOrder = useMemo(() => {
    if (filterTab === 'all') return draft.panelOrder;
    return draft.panelOrder.filter((id) => PANEL_CATEGORY_MAP[id] === filterTab);
  }, [draft.panelOrder, filterTab]);

  const isDirty = !layoutsEqual(draft, layout);
  const isPanelsDefault = layoutsEqual(draft, resetPanelPreferences(draft));
  const hasHiddenPanels = draft.hiddenPanels.length > 0;
  const chartCount = ALL_PANEL_IDS.filter((id) => PANEL_CATEGORY_MAP[id] === 'chart').length;
  const activityCount = ALL_PANEL_IDS.filter((id) => PANEL_CATEGORY_MAP[id] === 'activity').length;

  const handleDropOnRow = (targetId: DashboardPanelId, rawPayload?: string) => {
    const payloadId =
      rawPayload && ALL_PANEL_IDS.includes(rawPayload as DashboardPanelId)
        ? (rawPayload as DashboardPanelId)
        : null;
    const sourceId = payloadId ?? draggedRef.current ?? draggedId;
    if (!sourceId || sourceId === targetId) return;
    setDraft((prev) => ({
      ...prev,
      panelOrder: reorderIds(prev.panelOrder, sourceId, targetId),
    }));
  };

  const handleNudge = (id: DashboardPanelId, delta: -1 | 1) => {
    setDraft((prev) => ({
      ...prev,
      panelOrder: moveIdByOffset(prev.panelOrder, id, delta),
    }));
  };

  const handleToggleVisible = (id: DashboardPanelId) => {
    setDraft((prev) => ({
      ...prev,
      hiddenPanels: toggleHiddenId(prev.hiddenPanels, id, ALL_PANEL_IDS),
    }));
  };

  const handleShowAll = () => {
    setDraft((prev) => ({
      ...prev,
      hiddenPanels: [],
    }));
  };

  const selectedSize = getEffectivePanelSize(draft.panelSizes, selectedId);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="widgets-customize-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ enter: BACKDROP_ENTER_TRANSITION, exit: BACKDROP_EXIT_TRANSITION } as never}
          onClick={onClose}
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
        >
          <motion.div
            key="widgets-customize-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="widgets-customize-modal-title"
            data-testid="widgets-customize-modal"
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
                <h2
                  id="widgets-customize-modal-title"
                  className="text-base font-semibold tracking-[-0.015em]"
                >
                  Customize Chart &amp; Dashboard Widgets
                </h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Drag rows to rearrange dashboard order, toggle widget visibility, and adjust desktop column widths.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close chart widgets settings"
                className="rounded-lg p-2 text-[#636363] hover:bg-[#F5F5F3] dark:text-[#A3A3A3] dark:hover:bg-[#2A2A2A] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {/* Live 12-Column Grid Wireframe Preview */}
              <div className="rounded-xl bg-[#FAFAF8] dark:bg-[#151515] border border-[#E6E6E3] dark:border-[#303030] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#171717] dark:text-[#F5F5F5]">
                    <LayoutGrid className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" aria-hidden="true" />
                    <span>
                      Live Grid Preview ({visibleOrder.length}/{ALL_PANEL_IDS.length} visible)
                    </span>
                  </span>
                  <span className="text-[#636363] dark:text-[#A3A3A3]">
                    Top → bottom on desktop
                  </span>
                </div>

                <div className="space-y-1.5" data-testid="widgets-modal-grid-preview">
                  {previewRows.map((row, rowIdx) => (
                    <div key={`row-${rowIdx}`} className="grid grid-cols-12 gap-1.5">
                      {row.map((cell) => {
                        const isSelected = selectedId === cell.id;
                        const spanClass = SPAN_CLASS_MAP[cell.span] ?? 'col-span-6';
                        return (
                          <button
                            key={`cell-${cell.id}`}
                            type="button"
                            onClick={() => setSelectedId(cell.id)}
                            className={`${spanClass} rounded-lg border px-2.5 py-1.5 text-left text-[11px] flex items-center justify-between gap-1.5 min-w-0 transition-colors ${
                              isSelected
                                ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                                : 'bg-white dark:bg-[#1E1E1E] text-[#171717] dark:text-[#F5F5F5] border-[#E6E6E3] dark:border-[#303030] hover:border-[#186F50]/60 dark:hover:border-[#54C99A]/60'
                            }`}
                          >
                            <span className="font-medium truncate">{PANEL_LABELS[cell.id]}</span>
                            <span className="font-mono-num text-[10px] opacity-65 shrink-0">
                              {cell.span}/12
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {/* Filter Tabs & Quick Show All */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Filter dashboard widgets"
                  className="inline-flex items-center gap-0.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] p-1"
                >
                  {(
                    [
                      { key: 'all', label: `All (${ALL_PANEL_IDS.length})` },
                      { key: 'chart', label: `Charts (${chartCount})` },
                      { key: 'activity', label: `Activity (${activityCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={filterTab === tab.key}
                      onClick={() => setFilterTab(tab.key)}
                      className={`px-3 py-1 rounded-[8px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
                        filterTab === tab.key
                          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                          : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {hasHiddenPanels && (
                  <button
                    type="button"
                    data-testid="widgets-modal-show-all-btn"
                    onClick={handleShowAll}
                    className="text-xs font-medium text-[#186F50] dark:text-[#54C99A] hover:underline whitespace-nowrap"
                  >
                    Show all ({draft.hiddenPanels.length} hidden)
                  </button>
                )}
              </div>

              {/* Drag-and-Drop Reorder List */}
              <div
                className="space-y-2"
                role="list"
                aria-label="Dashboard chart widgets order"
              >
                {filteredOrder.map((id) => {
                  const fullIdx = draft.panelOrder.indexOf(id);
                  const isHidden = draft.hiddenPanels.includes(id);
                  const isSelected = selectedId === id;
                  const isDragging = draggedId === id;
                  const isDropTarget = dragOverId === id && draggedId !== id;
                  const canHide = isHidden || visibleOrder.length > 1;
                  const size = getEffectivePanelSize(draft.panelSizes, id);
                  const categoryLabel =
                    PANEL_CATEGORY_MAP[id] === 'chart' ? 'Chart' : 'Activity';

                  return (
                    <div
                      key={id}
                      role="listitem"
                      draggable
                      data-testid={`widgets-modal-row-${id}`}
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
                        <GripVertical
                          className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] shrink-0"
                          aria-hidden="true"
                        />
                        <span className="w-6 h-6 rounded-md bg-[#F5F5F3] dark:bg-[#2A2A2A] text-[11px] font-mono-num font-semibold flex items-center justify-center shrink-0">
                          {fullIdx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-sm">
                            <span className="font-semibold truncate">{PANEL_LABELS[id]}</span>
                            <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3] shrink-0">
                              {categoryLabel}
                              {isHidden ? ' · Hidden' : ''}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                            {PANEL_DESCRIPTIONS[id]}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                        <span className="hidden sm:inline text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3] mr-1">
                          {size === 'auto' ? 'Auto' : `${size}/12`}
                        </span>

                        <button
                          type="button"
                          disabled={fullIdx <= 0}
                          onClick={() => handleNudge(id, -1)}
                          aria-label={`Move ${PANEL_LABELS[id]} up`}
                          data-testid={`widgets-modal-up-${id}`}
                          className="w-7 h-7 rounded-lg border border-[#E6E6E3] dark:border-[#303030] inline-flex items-center justify-center hover:bg-[#F5F5F3] dark:hover:bg-[#2A2A2A] disabled:opacity-30 transition-colors"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={fullIdx >= draft.panelOrder.length - 1}
                          onClick={() => handleNudge(id, 1)}
                          aria-label={`Move ${PANEL_LABELS[id]} down`}
                          data-testid={`widgets-modal-down-${id}`}
                          className="w-7 h-7 rounded-lg border border-[#E6E6E3] dark:border-[#303030] inline-flex items-center justify-center hover:bg-[#F5F5F3] dark:hover:bg-[#2A2A2A] disabled:opacity-30 transition-colors"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canHide}
                          onClick={() => handleToggleVisible(id)}
                          aria-label={
                            isHidden
                              ? `Show ${PANEL_LABELS[id]}`
                              : `Hide ${PANEL_LABELS[id]}`
                          }
                          aria-pressed={!isHidden}
                          data-testid={`widgets-modal-visibility-${id}`}
                          title={
                            canHide
                              ? isHidden
                                ? 'Show widget on dashboard'
                                : 'Hide widget from dashboard'
                              : 'At least one dashboard widget must remain visible'
                          }
                          className={`w-7 h-7 rounded-lg border inline-flex items-center justify-center transition-colors disabled:opacity-30 ${
                            isHidden
                              ? 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]'
                              : 'border-[#186F50]/35 dark:border-[#54C99A]/35 bg-[#186F50]/10 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]'
                          }`}
                        >
                          {isHidden ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Selected Widget Width Controls */}
              <div className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/60 dark:bg-[#222222] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-semibold truncate">
                    Column Width: {PANEL_LABELS[selectedId]}
                  </p>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                    Auto pairs adjacent widgets cleanly across 12 desktop columns.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {PANEL_SIZE_OPTIONS.map((opt) => {
                    const active = selectedSize === opt.id;
                    return (
                      <button
                        key={`widget-size-${opt.id}`}
                        type="button"
                        aria-pressed={active}
                        data-testid={`widgets-modal-size-${opt.id}`}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            panelSizes: updatePanelSize(prev.panelSizes, selectedId, opt.id),
                          }))
                        }
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium border whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                            : 'bg-white dark:bg-[#191919] text-[#636363] dark:text-[#A3A3A3] border-[#E6E6E3] dark:border-[#303030]'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-3 bg-[#F5F5F3]/40 dark:bg-[#222222]/50">
              <button
                type="button"
                disabled={isPanelsDefault}
                data-testid="widgets-modal-reset-btn"
                onClick={() => setDraft((prev) => resetPanelPreferences(prev))}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white disabled:opacity-40 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset widgets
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
                  data-testid="widgets-modal-apply-btn"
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
