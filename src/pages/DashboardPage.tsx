import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Maximize2,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Send,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient } from '../api/client';
import { wsService } from '../api/websocket';
import { useAuth } from '../context/AuthContext';
import type { AnalyticsOverview, Payment, User } from '../types';
import type { LayoutOutletContext } from '../layouts/DashboardLayout';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { PerformanceGauge } from '../components/PerformanceGauge';
import { AURELIS_EASE, MotionCollapse, MotionSection } from '../components/MotionPrimitives';
import { chunkReferenceCode, formatCents, formatCentsExact } from '../utils/finance';
import { formatDeltaPercent, inferDecimalPlaces } from '../utils/numberAnimation';
import { getExecutiveGreeting, formatExecutiveDate } from '../utils/greeting';
import { useToast } from '../context/ToastContext';
import { DashboardSkeleton } from '../components/Skeletons';
import { EmptyState, PageHeader, StatusBadge } from '../components/DesignPrimitives';
import { LiquidTabs, LiveDownloadButton } from '../components/OpticalGlass';
import { GmailSyncWidget } from '../components/GmailSyncWidget';
import { CashflowAnomalyAssistant } from '../components/CashflowAnomalyAssistant';
import { ExpenseCategoryDonutPanel } from '../components/ExpenseCategoryDonutPanel';
import { CashflowChartPanel } from '../components/CashflowChartPanel';
import { SetupChecklistCard } from '../components/SetupChecklistCard';
import { FxConverterWidget } from '../components/FxConverterWidget';
import { KpiCustomizeModal } from '../components/KpiCustomizeModal';
import { DashboardWidgetsModal } from '../components/DashboardWidgetsModal';
import { ExecutiveSummaryCard } from '../components/ExecutiveSummaryCard';
import { useTheme } from '../context/ThemeContext';
import { useMetricFlash } from '../hooks/usePerceivedPerf';
import {
  ALL_KPI_IDS,
  ALL_PANEL_IDS,
  DASHBOARD_PRESETS,
  DEFAULT_DASHBOARD_LAYOUT,
  DEFAULT_KPI_STYLE,
  KPI_COLOR_OPTIONS,
  KPI_LABELS,
  KPI_SIZE_OPTIONS,
  KPI_SURFACE_OPTIONS,
  PANEL_LABELS,
  PANEL_SIZE_OPTIONS,
  cloneDashboardLayout,
  getActivePresetId,
  getDashboardPresetById,
  getEffectiveKpiSize,
  getEffectiveKpiStyle,
  getEffectivePanelSize,
  getKpiGridClass,
  getKpiWrapperSpanClass,
  getPanelColSpan,
  isDefaultKpiStyle,
  layoutsEqual,
  moveIdByOffset,
  readStoredDashboardLayout,
  reorderIds,
  resolveKpiTheme,
  toggleHiddenId,
  updateKpiSize,
  updateKpiStyle,
  updatePanelSize,
  writeStoredDashboardLayout,
  type DashboardKpiId,
  type DashboardLayout,
  type DashboardPanelId,
  type DashboardPresetId,
  type KpiWidgetSize,
  type KpiWidgetStyle,
  type PanelWidgetSize,
} from '../utils/dashboardLayout';

const SCOPE_TABS = [
  { id: 'all', label: 'Overview' },
  { id: 'current', label: 'Operating' },
  { id: 'savings', label: 'Reserves' },
  { id: 'investment', label: 'Investments' },
];

const RANGE_OPTIONS = [
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: '12M', days: 365 },
];

const REV_PERIODS = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] as const;

const DONUT_COLORS = ['#171717', '#B83232', '#186F50', '#636363', '#8E744B'];
const DONUT_COLORS_DARK = ['#F5F5F5', '#F07878', '#54C99A', '#A3A3A3', '#B69B70'];

const PANEL_COL_SPAN_CLASS: Record<number, string> = {
  4: 'lg:col-span-4',
  5: 'lg:col-span-5',
  6: 'lg:col-span-6',
  7: 'lg:col-span-7',
  8: 'lg:col-span-8',
  12: 'lg:col-span-12',
};

type DragState =
  | { zone: 'kpi'; id: DashboardKpiId }
  | { zone: 'panel'; id: DashboardPanelId }
  | null;

type ResizeState =
  | { zone: 'kpi'; id: DashboardKpiId; previewSize: KpiWidgetSize }
  | { zone: 'panel'; id: DashboardPanelId; previewCols: Exclude<PanelWidgetSize, 'auto'> }
  | null;

function Sparkline({
  points,
  positive = true,
  positiveHex = '#186F50',
  negativeHex = '#B83232',
  className = 'w-11 xl:w-12 h-6',
}: {
  points: number[];
  positive?: boolean;
  positiveHex?: string;
  negativeHex?: string;
  className?: string;
}) {
  const safePoints = points.length >= 2 ? points : [0, 0];
  const min = Math.min(...safePoints);
  const max = Math.max(...safePoints);
  const isFlat = max === min;
  const allZero = isFlat && max === 0;
  const span = isFlat ? 1 : max - min;
  const coords = safePoints
    .map((p, idx) => {
      const x = (idx / (safePoints.length - 1)) * 100;
      const y = isFlat ? (allZero ? 22 : 15) : 26 - ((p - min) / span) * 20;
      return `${x},${y}`;
    })
    .join(' ');
  const stroke = allZero ? 'rgba(133, 133, 133, 0.45)' : positive ? positiveHex : negativeHex;

  return (
    <svg viewBox="0 0 100 30" className={`${className} shrink-0`} aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

export function DashboardPage() {
  const { user, updateUserLocal } = useAuth();
  const { resolvedTheme } = useTheme();
  const currency = user?.currency_preference || 'USD';
  const currencyPrefix = currency === 'INR' ? '₹' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  const { accounts, selectedScope, setSelectedScope } = useOutletContext<LayoutOutletContext>();
  const [rangeDays, setRangeDays] = useState(30);
  const [revPeriod, setRevPeriod] = useState<(typeof REV_PERIODS)[number]>('monthly');
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [monthlyExpenseData, setMonthlyExpenseData] = useState<{
    by_category: Array<{ category: string; amount_cents: number }>;
    expenses_delta_pct: number;
  } | null>(null);
  const [revSeries, setRevSeries] = useState<Array<{ label: string; current: number; previous: number }>>([]);
  const [upcomingPayments, setUpcomingPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  // Widget customization state
  const [layout, setLayout] = useState<DashboardLayout>(() =>
    readStoredDashboardLayout(user?.id, user?.dashboard_layout_json)
  );
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [kpiModalOpen, setKpiModalOpen] = useState(false);
  const [widgetsModalOpen, setWidgetsModalOpen] = useState(false);
  const [stylingKpiId, setStylingKpiId] = useState<DashboardKpiId | null>(null);
  const [presetsMenuOpen, setPresetsMenuOpen] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [dragging, setDragging] = useState<DragState>(null);
  const [dragOver, setDragOver] = useState<DragState>(null);
  const [resizing, setResizing] = useState<ResizeState>(null);
  const draggingRef = useRef<DragState>(null);
  const layoutRef = useRef<DashboardLayout>(layout);
  layoutRef.current = layout;
  const lastUserIdRef = useRef<number | undefined>(user?.id);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const presetsMenuRef = useRef<HTMLDivElement | null>(null);
  const panelsGridRef = useRef<HTMLDivElement | null>(null);

  const navigate = useNavigate();
  const { pushToast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  // Sync layout cleanly if the active user changes or server user data arrives
  useEffect(() => {
    if (lastUserIdRef.current !== user?.id) {
      lastUserIdRef.current = user?.id;
      setLayout(readStoredDashboardLayout(user?.id, user?.dashboard_layout_json));
    } else if (user?.dashboard_layout_json && !isCustomizing && !saveTimerRef.current) {
      const serverLayout = readStoredDashboardLayout(user.id, user.dashboard_layout_json);
      setLayout((prev) => (layoutsEqual(prev, serverLayout) ? prev : serverLayout));
    }
  }, [user?.id, user?.dashboard_layout_json, isCustomizing]);

  useEffect(() => {
    if (!presetsMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (presetsMenuRef.current && !presetsMenuRef.current.contains(event.target as Node)) {
        setPresetsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPresetsMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [presetsMenuOpen]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const persistLayout = useCallback(
    (nextLayout: DashboardLayout, immediateToast?: string, options?: { immediate?: boolean }) => {
      setLayout(nextLayout);
      writeStoredDashboardLayout(user?.id, nextLayout);

      if (!user) return;
      setSaveState('saving');
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      const json = JSON.stringify(nextLayout);
      const commitSave = async () => {
        saveTimerRef.current = null;
        try {
          const res = await apiClient.put<{ user: User }>('/users/profile', {
            dashboard_layout_json: json,
          });
          updateUserLocal(res.user);
          setSaveState('saved');
          if (immediateToast) {
            pushToast({ title: immediateToast, variant: 'success' });
          }
          setTimeout(() => {
            setSaveState((cur) => (cur === 'saved' ? 'idle' : cur));
          }, 1800);
        } catch {
          setSaveState('idle');
          pushToast({
            title: 'Layout saved locally',
            description: 'Could not sync your dashboard arrangement right now.',
            variant: 'error',
          });
        }
      };

      if (options?.immediate) {
        void commitSave();
      } else {
        saveTimerRef.current = setTimeout(() => {
          void commitSave();
        }, 180);
      }
    },
    [user, updateUserLocal, pushToast]
  );

  const flashSignature = `${selectedScope}-${rangeDays}-${overview?.kpis.total_assets_cents ?? 0}-${overview?.kpis.total_revenue_cents ?? 0}`;
  const metricsFlashing = useMetricFlash(flashSignature);

  const loadData = useCallback(async () => {
    try {
      const [ov, rev, payRes, exp30Res] = await Promise.all([
        apiClient.get<AnalyticsOverview>(`/analytics/overview?days=${rangeDays}&scope=${encodeURIComponent(selectedScope)}`),
        apiClient.get<{ series: Array<{ label: string; current: number; previous: number }> }>(
          `/analytics/revenue?period=${revPeriod}&days=${rangeDays}&scope=${encodeURIComponent(selectedScope)}`
        ),
        apiClient.get<{ payments: Payment[] }>('/payments').catch(() => ({ payments: [] as Payment[] })),
        rangeDays === 30
          ? Promise.resolve(null)
          : apiClient
              .get<{
                by_category: Array<{ category: string; amount_cents: number }>;
                expenses_delta_pct: number;
              }>(`/analytics/expenses?days=30&scope=${encodeURIComponent(selectedScope)}`)
              .catch(() => null),
      ]);
      setOverview(ov);
      setMonthlyExpenseData(
        exp30Res ?? {
          by_category: ov.expense_by_category,
          expenses_delta_pct: ov.kpis.expenses_delta_pct,
        }
      );
      setRevSeries(rev.series);
      const upcoming = (payRes.payments || [])
        .filter((p) => {
          if (['completed', 'cancelled', 'failed', 'refunded', 'reversed'].includes(p.status)) {
            return false;
          }
          return (
            p.status === 'scheduled' ||
            p.status === 'paused' ||
            p.status === 'awaiting_approval' ||
            p.status === 'pending' ||
            p.payment_type === 'scheduled' ||
            p.payment_type === 'recurring'
          );
        })
        .sort((a, b) => (a.scheduled_date || '').localeCompare(b.scheduled_date || ''))
        .slice(0, 3);
      setUpcomingPayments(upcoming);
      setLastUpdated(new Date());
    } catch {
      pushToast({ title: 'Could not load overview metrics', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [rangeDays, revPeriod, selectedScope, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const u1 = wsService.subscribe('transaction.created', loadData);
    const u2 = wsService.subscribe('transaction.updated', loadData);
    const u3 = wsService.subscribe('account.balance_updated', loadData);
    const u4 = wsService.subscribe('payment.created', loadData);
    const u5 = wsService.subscribe('payment.status_changed', loadData);
    const onLedgerUpdate = () => {
      void loadData();
    };
    window.addEventListener('aurelis:ledger-updated', onLedgerUpdate);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      window.removeEventListener('aurelis:ledger-updated', onLedgerUpdate);
    };
  }, [loadData]);

  const isDefaultLayout = useMemo(() => layoutsEqual(layout, DEFAULT_DASHBOARD_LAYOUT), [layout]);
  const activePresetId = useMemo(() => getActivePresetId(layout), [layout]);
  const activePreset = useMemo(
    () => (activePresetId ? getDashboardPresetById(activePresetId) ?? null : null),
    [activePresetId]
  );

  const visibleKpiIds = useMemo(
    () => layout.kpiOrder.filter((id) => !layout.hiddenKpis.includes(id)),
    [layout.kpiOrder, layout.hiddenKpis]
  );

  const visiblePanelIds = useMemo(
    () => layout.panelOrder.filter((id) => !layout.hiddenPanels.includes(id)),
    [layout.panelOrder, layout.hiddenPanels]
  );

  if (loading && !overview) {
    return <DashboardSkeleton />;
  }

  const k = overview?.kpis;
  const isDark = resolvedTheme === 'dark';
  const donutPalette = isDark ? DONUT_COLORS_DARK : DONUT_COLORS;

  const kpiDefinitions: Record<
    DashboardKpiId,
    {
      id: DashboardKpiId;
      title: string;
      valueCents: number;
      deltaPct: number;
      sublabel: string;
      cta: string;
      route: string;
      spark: number[];
      featured: boolean;
    }
  > = {
    assets: {
      id: 'assets',
      title: 'Total Assets',
      valueCents: k?.total_assets_cents ?? 0,
      deltaPct: k?.assets_delta_pct ?? 0,
      sublabel: 'vs prior period',
      cta: 'View details',
      route: '/accounts',
      spark: k?.sparklines?.assets ?? [0, 0, 0, 0, 0, 0, 0],
      featured: true,
    },
    revenue: {
      id: 'revenue',
      title: 'Total Revenue',
      valueCents: k?.total_revenue_cents ?? 0,
      deltaPct: k?.revenue_delta_pct ?? 0,
      sublabel: `${formatCents(k?.yearly_revenue_cents ?? 0, currency, true)} · annualized`,
      cta: 'See analytics',
      route: '/analytics?metric=revenue',
      spark: k?.sparklines?.revenue ?? [0, 0, 0, 0, 0, 0, 0],
      featured: false,
    },
    expenses: {
      id: 'expenses',
      title: 'Total Expenses',
      valueCents: k?.total_expenses_cents ?? 0,
      deltaPct: k?.expenses_delta_pct ?? 0,
      sublabel: 'vs prior period',
      cta: 'See breakdown',
      route: '/analytics?metric=expenses',
      spark: k?.sparklines?.expenses ?? [0, 0, 0, 0, 0, 0, 0],
      featured: false,
    },
    profit: {
      id: 'profit',
      title: 'Net Profit',
      valueCents: k?.net_profit_cents ?? 0,
      deltaPct: k?.profit_delta_pct ?? 0,
      sublabel: `${k?.profit_margin_pct ?? 0}% profit margin`,
      cta: 'See P&L',
      route: '/analytics?metric=profit',
      spark: k?.sparklines?.profit ?? [0, 0, 0, 0, 0, 0, 0],
      featured: false,
    },
    cashflow: {
      id: 'cashflow',
      title: 'Cash Flow',
      valueCents: k?.net_cashflow_cents ?? 0,
      deltaPct: k?.cashflow_delta_pct ?? 0,
      sublabel: `In ${formatCents(k?.incoming_cash_cents ?? 0, currency, true)} · Out ${formatCents(k?.outgoing_cash_cents ?? 0, currency, true)}`,
      cta: 'See cash flow',
      route: '/analytics?metric=cashflow',
      spark: k?.sparklines?.cashflow ?? [0, 0, 0, 0, 0, 0, 0],
      featured: false,
    },
  };

  const handleKpiDrop = (targetId: DashboardKpiId, rawPayload?: string) => {
    let sourceId: DashboardKpiId | null =
      dragging?.zone === 'kpi'
        ? dragging.id
        : draggingRef.current?.zone === 'kpi'
          ? draggingRef.current.id
          : null;
    if (!sourceId && rawPayload?.startsWith('kpi:')) {
      const candidate = rawPayload.slice(4) as DashboardKpiId;
      if (ALL_KPI_IDS.includes(candidate)) sourceId = candidate;
    }
    if (!sourceId || sourceId === targetId) return;
    const next: DashboardLayout = {
      ...layout,
      kpiOrder: reorderIds(layout.kpiOrder, sourceId, targetId),
    };
    persistLayout(next);
  };

  const handlePanelDrop = (targetId: DashboardPanelId, rawPayload?: string) => {
    let sourceId: DashboardPanelId | null =
      dragging?.zone === 'panel'
        ? dragging.id
        : draggingRef.current?.zone === 'panel'
          ? draggingRef.current.id
          : null;
    if (!sourceId && rawPayload?.startsWith('panel:')) {
      const candidate = rawPayload.slice(6) as DashboardPanelId;
      if (ALL_PANEL_IDS.includes(candidate)) sourceId = candidate;
    }
    if (!sourceId || sourceId === targetId) return;
    const next: DashboardLayout = {
      ...layout,
      panelOrder: reorderIds(layout.panelOrder, sourceId, targetId),
    };
    persistLayout(next);
  };

  const handleMoveKpi = (id: DashboardKpiId, delta: -1 | 1) => {
    const visibleIdx = visibleKpiIds.indexOf(id);
    const swapTarget = visibleKpiIds[visibleIdx + delta];
    if (!swapTarget) return;
    persistLayout({
      ...layout,
      kpiOrder: reorderIds(layout.kpiOrder, id, swapTarget),
    });
  };

  const handleMovePanel = (id: DashboardPanelId, delta: -1 | 1) => {
    const visibleIdx = visiblePanelIds.indexOf(id);
    const swapTarget = visiblePanelIds[visibleIdx + delta];
    if (!swapTarget) {
      persistLayout({
        ...layout,
        panelOrder: moveIdByOffset(layout.panelOrder, id, delta),
      });
      return;
    }
    persistLayout({
      ...layout,
      panelOrder: reorderIds(layout.panelOrder, id, swapTarget),
    });
  };

  const handleToggleKpiVisibility = (id: DashboardKpiId) => {
    const nextHidden = toggleHiddenId(layout.hiddenKpis, id, ALL_KPI_IDS);
    if (nextHidden.length === layout.hiddenKpis.length) {
      pushToast({ title: 'Keep at least one summary card visible', variant: 'info' });
      return;
    }
    if (stylingKpiId === id && nextHidden.includes(id)) {
      setStylingKpiId(null);
    }
    persistLayout({ ...layout, hiddenKpis: nextHidden });
  };

  const handleTogglePanelVisibility = (id: DashboardPanelId) => {
    const nextHidden = toggleHiddenId(layout.hiddenPanels, id, ALL_PANEL_IDS);
    if (nextHidden.length === layout.hiddenPanels.length) {
      pushToast({ title: 'Keep at least one analytics panel visible', variant: 'info' });
      return;
    }
    persistLayout({ ...layout, hiddenPanels: nextHidden });
  };

  const handleUpdateKpiStyle = (id: DashboardKpiId, patch: Partial<KpiWidgetStyle>) => {
    persistLayout({
      ...layout,
      kpiStyles: updateKpiStyle(layout.kpiStyles, id, patch),
    });
  };

  const handleUpdateKpiSize = (id: DashboardKpiId, size: KpiWidgetSize) => {
    persistLayout({
      ...layoutRef.current,
      kpiSizes: updateKpiSize(layoutRef.current.kpiSizes, id, size),
    });
  };

  const handleUpdatePanelSize = (id: DashboardPanelId, size: PanelWidgetSize) => {
    persistLayout({
      ...layoutRef.current,
      panelSizes: updatePanelSize(layoutRef.current.panelSizes, id, size),
    });
  };

  const handleResetKpiCard = (id: DashboardKpiId) => {
    persistLayout({
      ...layout,
      kpiStyles: updateKpiStyle(layout.kpiStyles, id, DEFAULT_KPI_STYLE),
      kpiSizes: updateKpiSize(layout.kpiSizes, id, 'standard'),
    });
  };

  const startKpiResize = (
    e: React.PointerEvent<HTMLButtonElement>,
    cardId: DashboardKpiId,
    currentSize: KpiWidgetSize
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const host = e.currentTarget.closest('[data-testid^="kpi-widget-"]') as HTMLElement | null;
    if (host) host.draggable = false;
    const startX = e.clientX;
    const tiers: KpiWidgetSize[] = ['compact', 'standard', 'wide'];
    const startIdx = Math.max(0, tiers.indexOf(currentSize));
    let latestSize: KpiWidgetSize = currentSize;
    setResizing({ zone: 'kpi', id: cardId, previewSize: currentSize });

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const stepDelta = dx >= 0 ? Math.floor((dx + 22) / 56) : -Math.floor((-dx + 22) / 56);
      const nextIdx = Math.max(0, Math.min(tiers.length - 1, startIdx + stepDelta));
      const nextSize = tiers[nextIdx];
      if (nextSize !== latestSize) {
        latestSize = nextSize;
        setResizing({ zone: 'kpi', id: cardId, previewSize: nextSize });
        setLayout((prev) => ({ ...prev, kpiSizes: updateKpiSize(prev.kpiSizes, cardId, nextSize) }));
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (host) host.draggable = true;
      setResizing(null);
      if (latestSize !== currentSize) {
        handleUpdateKpiSize(cardId, latestSize);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startPanelResize = (
    e: React.PointerEvent<HTMLButtonElement>,
    panelId: DashboardPanelId,
    currentCols: number
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const host = e.currentTarget.closest('[data-testid^="panel-widget-"]') as HTMLElement | null;
    if (host) host.draggable = false;
    const startX = e.clientX;
    const gridWidth = panelsGridRef.current?.getBoundingClientRect().width || 1100;
    const colWidth = gridWidth / 12;
    const stops: Exclude<PanelWidgetSize, 'auto'>[] = [4, 6, 8, 12];
    const nearestStop = (rawCols: number): Exclude<PanelWidgetSize, 'auto'> =>
      stops.reduce((best, stop) =>
        Math.abs(stop - rawCols) < Math.abs(best - rawCols) ? stop : best
      , 6);

    let latestCols = nearestStop(currentCols);
    setResizing({ zone: 'panel', id: panelId, previewCols: latestCols });

    const onMove = (ev: PointerEvent) => {
      const dxCols = (ev.clientX - startX) / Math.max(colWidth, 40);
      const nextCols = nearestStop(currentCols + dxCols);
      if (nextCols !== latestCols) {
        latestCols = nextCols;
        setResizing({ zone: 'panel', id: panelId, previewCols: nextCols });
        setLayout((prev) => ({ ...prev, panelSizes: updatePanelSize(prev.panelSizes, panelId, nextCols) }));
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (host) host.draggable = true;
      setResizing(null);
      if (latestCols !== currentCols) {
        handleUpdatePanelSize(panelId, latestCols);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleResetLayout = () => {
    setStylingKpiId(null);
    setPresetsMenuOpen(false);
    setDragging(null);
    setDragOver(null);
    if (layoutsEqual(layout, DEFAULT_DASHBOARD_LAYOUT)) return;
    persistLayout(
      cloneDashboardLayout(DEFAULT_DASHBOARD_LAYOUT),
      'Default layout & widget colors restored',
      { immediate: true }
    );
  };

  const handleApplyPreset = (presetId: DashboardPresetId) => {
    const preset = getDashboardPresetById(presetId);
    if (!preset) return;
    setPresetsMenuOpen(false);
    if (stylingKpiId && preset.layout.hiddenKpis.includes(stylingKpiId)) {
      setStylingKpiId(null);
    }
    if (layoutsEqual(layout, preset.layout)) return;
    persistLayout(cloneDashboardLayout(preset.layout), `Applied ${preset.name} layout`);
  };

  const renderPanelContent = (panelId: DashboardPanelId, span: number) => {
    switch (panelId) {
      case 'performance':
        return (
          <PerformanceGauge
            score={overview?.health.score ?? 0}
            trendPoints={overview?.health.trend_points ?? 0}
            tierLabel={overview?.health.tierLabel ?? 'No activity yet'}
            targetAchievementPct={overview?.health.targetAchievementPct ?? 0}
            monthlyPerformancePct={overview?.health.monthly_performance_pct ?? 0}
          />
        );
      case 'revenue_chart': {
        const hasRevActivity = revSeries.some((p) => p.current !== 0 || p.previous !== 0);
        return (
          <div className="h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.015em]">Revenue Analytics</h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Current period vs previous period · {formatCentsExact(k?.total_revenue_cents ?? 0, currency)}
                </p>
              </div>
              <div className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030]">
                {REV_PERIODS.map((p) => {
                  const selected = revPeriod === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setRevPeriod(p)}
                      className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold capitalize transition-colors ${
                        selected
                          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
                          : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`${span === 12 ? 'h-[280px]' : span <= 4 ? 'h-[220px]' : 'h-[245px]'} w-full`}>
              {!hasRevActivity ? (
                <div className="h-full rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
                  <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                    No revenue transactions recorded yet
                  </p>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-sm">
                    Create an account and record an income transaction to populate real-time {revPeriod} revenue bars.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate((overview?.accounts_count ?? 0) === 0 ? '/accounts' : '/transactions')}
                    className="mt-3 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity"
                  >
                    {(overview?.accounts_count ?? 0) === 0 ? 'Add First Account' : 'Record Income'}
                  </button>
                </div>
              ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.07)'}
                  />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: isDark ? '#A3A3A3' : '#636363' }}
                    tickFormatter={(v) => `${currencyPrefix}${Math.round(v / 1000)}k`}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(23,23,23,0.04)' }}
                    contentStyle={{
                      borderRadius: '12px',
                      border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                      backgroundColor: isDark ? '#171717' : '#FFFFFF',
                      color: isDark ? '#F5F5F5' : '#171717',
                      fontSize: '12px',
                    }}
                    formatter={(value, name) => [
                      formatCentsExact(Math.round(Number(value || 0) * 100), currency),
                      name === 'current' ? 'Current Period' : 'Previous Period',
                    ]}
                  />
                  <Bar
                    dataKey="previous"
                    fill={isDark ? '#525252' : '#D4D4CE'}
                    fillOpacity={0.75}
                    radius={[5, 5, 0, 0]}
                    barSize={16}
                    animationDuration={220}
                  />
                  <Bar
                    dataKey="current"
                    fill={isDark ? '#F5F5F5' : '#171717'}
                    radius={[5, 5, 0, 0]}
                    barSize={16}
                    animationDuration={220}
                  />
                  <Line
                    type="monotone"
                    dataKey="current"
                    stroke={isDark ? '#54C99A' : '#186F50'}
                    strokeWidth={2}
                    dot={false}
                    animationDuration={220}
                  />
                </BarChart>
              </ResponsiveContainer>
              )}
            </div>
          </div>
        );
      }
      case 'cashflow_chart':
        return (
          <CashflowChartPanel
            currency={currency}
            scope={selectedScope}
            defaultRangeDays={rangeDays}
            span={span}
            isDark={isDark}
            onNavigateAnalytics={() => navigate('/analytics?metric=cashflow')}
            onNavigateTransactions={() => navigate('/transactions')}
          />
        );
      case 'expense_categories':
        return (
          <ExpenseCategoryDonutPanel
            monthlyCategories={monthlyExpenseData?.by_category ?? overview?.expense_by_category ?? []}
            monthlyDeltaPct={monthlyExpenseData?.expenses_delta_pct ?? overview?.kpis.expenses_delta_pct}
            activeRangeCategories={overview?.expense_by_category ?? []}
            activeRangeDays={rangeDays}
            currency={currency}
            span={span}
            isDark={isDark}
            onNavigateTransactions={() => navigate('/transactions')}
          />
        );
      case 'distribution': {
        const distItems = overview?.distribution || [];
        return (
          <div className="h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.015em]">Financial Distribution</h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Capital allocation across inflows, reserves &amp; liabilities
                </p>
              </div>
            </div>

            {distItems.length === 0 ? (
              <div className="min-h-[200px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex flex-col items-center justify-center text-center px-6">
                <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
                  No balances or cash flows recorded yet
                </p>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1 max-w-xs">
                  Add accounts, holdings, or ledger transactions to inspect your allocation mix.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/accounts')}
                  className="mt-3 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Open Accounts
                </button>
              </div>
            ) : (
            <div className={`grid grid-cols-1 ${span >= 6 ? 'sm:grid-cols-2' : ''} items-center gap-4`}>
              <div className="h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={distItems}
                      dataKey="value_cents"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={3}
                      isAnimationActive={false}
                    >
                      {distItems.map((entry, idx) => (
                        <Cell key={entry.name} fill={donutPalette[idx % donutPalette.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: `1px solid ${isDark ? '#303030' : '#E6E6E3'}`,
                        backgroundColor: isDark ? '#171717' : '#FFFFFF',
                        color: isDark ? '#F5F5F5' : '#171717',
                        fontSize: '12px',
                      }}
                      formatter={(val) => formatCentsExact(Number(val || 0), currency)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2.5">
                {distItems.map((item, idx) => (
                  <div key={item.name} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-[#636363] dark:text-[#A3A3A3]">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: donutPalette[idx % donutPalette.length] }}
                      />
                      {item.name}
                    </span>
                    <span className="font-mono-num font-medium text-[#171717] dark:text-[#F5F5F5]">
                      {formatCents(item.value_cents, currency, true)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            )}
          </div>
        );
      }
      case 'recent_activity':
        return (
          <div className="h-full rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.015em]">Recent Activity</h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Live ledger entries synced over WebSocket
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/transactions')}
                className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4"
              >
                View all transactions
              </button>
            </div>

            <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {(overview?.recent_activity || []).length === 0 ? (
                <p className="py-8 text-center text-xs text-[#636363] dark:text-[#A3A3A3]">No activity recorded in this scope.</p>
              ) : (
                (overview?.recent_activity || []).map((tx) => {
                  const isCredit = tx.type === 'income' || tx.type === 'deposit';
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => navigate('/transactions')}
                      className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/60 -mx-2 px-2 rounded-xl transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5] truncate">
                          {tx.title}
                        </p>
                        <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5 truncate">
                          {tx.account_name} · {tx.category} · {chunkReferenceCode(tx.reference_code)} · {tx.occurred_at.slice(0, 10)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-sm font-mono-num font-semibold ${
                            isCredit
                              ? 'text-[#186F50] dark:text-[#54C99A]'
                              : 'text-[#171717] dark:text-[#F5F5F5]'
                          }`}
                        >
                          {isCredit ? '+' : '-'}
                          {formatCentsExact(tx.amount_cents, currency)}
                        </p>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] capitalize">{tx.status}</p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      case 'spending_insights':
        return <CashflowAnomalyAssistant scope={selectedScope} dashboardMode span={span} />;
      case 'gmail_sync':
        return <GmailSyncWidget accounts={accounts} currency={currency} span={span} />;
    }
  };

  const scopedAccountsCount =
    selectedScope === 'all'
      ? accounts.length
      : accounts.filter((a) => String(a.id) === selectedScope || a.account_type === selectedScope).length;
  const activeScopeLabel =
    SCOPE_TABS.find((t) => t.id === selectedScope)?.label ||
    accounts.find((a) => String(a.id) === selectedScope)?.name ||
    'Overview';

  return (
    <div className="space-y-6">
      {/* Executive Welcome Header */}
      <MotionSection className="flex flex-col gap-4">
        <PageHeader
          kicker={
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{getExecutiveGreeting(new Date(), user?.full_name).headline}</span>
              <span className="text-[#E6E6E3] dark:text-[#303030]" aria-hidden="true">·</span>
              <span className="text-[#636363] dark:text-[#A3A3A3] font-medium normal-case tracking-normal">
                {formatExecutiveDate()}
              </span>
            </span>
          }
          title="Financial Overview"
          subtitle="Consolidated liquidity, performance velocity, and treasury controls across your workspace."
          actions={
            <>
              <button
                type="button"
                data-testid="dashboard-quick-transfer-btn"
                onClick={() => window.dispatchEvent(new CustomEvent('aurelis:open-quick-transfer'))}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border border-[#171717] dark:border-[#F5F5F5] px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 btn-tactile"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Quick Transfer</span>
              </button>
              <LiveDownloadButton
                endpoint="/analytics/export"
                filename={`auvrenta-financial-overview-${new Date().toISOString().slice(0, 10)}.csv`}
                label="Export"
                variant="glass"
              />
            </>
          }
        />

        {/* Scope, Horizon & Layout Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
            <LiquidTabs
              tabs={SCOPE_TABS}
              value={selectedScope}
              onChange={setSelectedScope}
              layoutId="dashboard-scope-tabs"
              size="sm"
            />

            {/* Date range selector (unified rounded-xl segmented tray) */}
            <div className="inline-flex flex-wrap items-center gap-1 p-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030]">
              <Calendar className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] ml-2 mr-1" />
              {RANGE_OPTIONS.map((opt) => {
                const selected = rangeDays === opt.days;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRangeDays(opt.days)}
                    className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors btn-tactile ${
                      selected
                        ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] shadow-xs'
                        : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <span className="hidden 2xl:inline-flex items-center gap-1.5 text-xs text-[#636363] dark:text-[#A3A3A3]">
              <Clock className="w-3.5 h-3.5" />
              Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">

            {/* One-Click Dashboard Layout Presets Menu */}
            <div className="relative" ref={presetsMenuRef}>
              <button
                type="button"
                data-testid="dashboard-presets-trigger"
                aria-haspopup="menu"
                aria-expanded={presetsMenuOpen}
                onClick={() => setPresetsMenuOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap btn-tactile ${
                  presetsMenuOpen
                    ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                    : 'bg-white dark:bg-[#191919] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>{activePreset && activePreset.id !== 'default' ? activePreset.name : 'Presets'}</span>
                <ChevronDown className={`w-3.5 h-3.5 opacity-70 transition-transform ${presetsMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              <AnimatePresence>
                {presetsMenuOpen && (
                  <motion.div
                    role="menu"
                    aria-label="Dashboard layout presets"
                    data-testid="dashboard-presets-menu"
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: AURELIS_EASE }}
                    className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 z-40 w-[min(320px,calc(100vw-2rem))] rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-[0_18px_48px_rgba(18,18,18,0.14)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.45)] p-2 space-y-1"
                  >
                    <div className="px-2.5 pt-1.5 pb-1 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]">
                        Layout presets
                      </span>
                      <span className="text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                        One-click apply
                      </span>
                    </div>

                    {DASHBOARD_PRESETS.map((preset) => {
                      const isActive = activePresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isActive}
                          data-testid={`preset-option-${preset.id}`}
                          onClick={() => handleApplyPreset(preset.id)}
                          className={`w-full rounded-xl px-2.5 py-2.5 text-left flex items-start gap-2.5 border transition-colors ${
                            isActive
                              ? 'bg-[#F5F5F3] dark:bg-[#222222] border-[#171717]/25 dark:border-white/25'
                              : 'border-transparent hover:bg-[#F5F5F3]/80 dark:hover:bg-[#222222]/80'
                          }`}
                        >
                          <span className="flex items-center -space-x-1 pt-1 shrink-0" aria-hidden="true">
                            {preset.swatches.map((hex, i) => (
                              <span
                                key={`${preset.id}-dot-${i}`}
                                className="w-3 h-3 rounded-full border border-white dark:border-[#191919] shadow-2xs"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#171717] dark:text-[#F5F5F5] truncate">
                                {preset.name}
                              </span>
                              {isActive && (
                                <Check className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A] shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] leading-snug mt-0.5">
                              {preset.description}
                            </p>
                            <p className="text-[10px] font-medium text-[#808080] dark:text-[#8E8E8E] mt-1">
                              {preset.meta}
                            </p>
                          </div>
                        </button>
                      );
                    })}

                    <div className="pt-1.5 mt-1 border-t border-[#E6E6E3] dark:border-[#303030]">
                      <button
                        type="button"
                        data-testid="preset-reset-default"
                        disabled={isDefaultLayout}
                        onClick={handleResetLayout}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset layout &amp; colors</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              data-testid="dashboard-kpi-settings-btn"
              onClick={() => {
                setPresetsMenuOpen(false);
                setKpiModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222] transition-colors whitespace-nowrap btn-tactile"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>KPI Settings</span>
            </button>

            <button
              type="button"
              data-testid="dashboard-widgets-settings-btn"
              onClick={() => {
                setPresetsMenuOpen(false);
                setWidgetsModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222] transition-colors whitespace-nowrap btn-tactile"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Chart Widgets</span>
            </button>

            <button
              type="button"
              data-testid="dashboard-customize-toggle"
              aria-pressed={isCustomizing}
              onClick={() => {
                setPresetsMenuOpen(false);
                setIsCustomizing((prev) => {
                  const next = !prev;
                  if (!next) setStylingKpiId(null);
                  return next;
                });
                setDragging(null);
                setDragOver(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap btn-tactile ${
                isCustomizing
                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                  : 'bg-white dark:bg-[#191919] border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222]'
              }`}
            >
              {isCustomizing ? <Check className="w-3.5 h-3.5" /> : <SlidersHorizontal className="w-3.5 h-3.5" />}
              <span>{isCustomizing ? 'Done' : 'Customize'}</span>
            </button>
            <AnimatePresence>
              {!isDefaultLayout && !isCustomizing && (
                <motion.button
                  key="quick-reset-btn"
                  type="button"
                  data-testid="dashboard-quick-reset"
                  title="Restore default dashboard layout and widget colors"
                  aria-label="Reset dashboard layout and widget colors"
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94 }}
                  transition={{ duration: 0.16, ease: AURELIS_EASE }}
                  onClick={handleResetLayout}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:border-[#B83232]/40 hover:text-[#B83232] dark:hover:border-[#F07878]/40 dark:hover:text-[#F07878] transition-colors whitespace-nowrap btn-tactile"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </motion.button>
              )}
            </AnimatePresence>
            <button
              type="button"
              onClick={() => navigate('/analytics')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2 text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5]/60 dark:hover:bg-[#222222] transition-colors whitespace-nowrap btn-tactile"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Full analytics</span>
            </button>
          </div>
        </div>

        {/* Customize Mode Toolbar */}
        <MotionCollapse open={isCustomizing}>
          <div
            data-testid="dashboard-customize-bar"
            className="rounded-[18px] bg-white dark:bg-[#191919] border border-dashed border-[#171717]/25 dark:border-white/25 px-4 py-3 flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <GripVertical className="w-4 h-4 text-[#186F50] dark:text-[#54C99A] shrink-0" />
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                  <span className="font-semibold text-[#171717] dark:text-[#F5F5F5]">Customize layout:</span>{' '}
                  Drag widgets to reorder, drag corner handles or size controls to resize, and style or hide individual cards.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <AnimatePresence mode="wait">
                  {saveState !== 'idle' && (
                    <motion.span
                      key={saveState}
                      initial={{ opacity: 0, y: 2 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]"
                    >
                      {saveState === 'saving' ? 'Saving…' : 'Saved'}
                    </motion.span>
                  )}
                </AnimatePresence>

                <button
                  type="button"
                  data-testid="dashboard-customize-kpi-modal-btn"
                  onClick={() => setKpiModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3 py-1.5 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#303030] transition-colors whitespace-nowrap"
                >
                  <GripVertical className="w-3 h-3" />
                  <span>KPI modal</span>
                </button>

                <button
                  type="button"
                  data-testid="dashboard-customize-widgets-modal-btn"
                  onClick={() => setWidgetsModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3 py-1.5 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#303030] transition-colors whitespace-nowrap"
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span>Widgets modal</span>
                </button>

                <button
                  type="button"
                  data-testid="dashboard-styles-toggle"
                  aria-pressed={Boolean(stylingKpiId)}
                  onClick={() =>
                    setStylingKpiId((prev) => (prev ? null : visibleKpiIds[0] ?? 'assets'))
                  }
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                    stylingKpiId
                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                      : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#303030]'
                  }`}
                >
                  <Palette className="w-3 h-3" />
                  <span>Widget styles</span>
                </button>

                <button
                  type="button"
                  data-testid="dashboard-reset-layout"
                  disabled={isDefaultLayout}
                  onClick={handleResetLayout}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3 py-1.5 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:bg-[#E9E9E5] dark:hover:bg-[#303030] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset default</span>
                </button>
              </div>
            </div>

            {/* Quick Layout Presets Strip */}
            <div
              data-testid="dashboard-preset-strip"
              className="pt-3 border-t border-[#E6E6E3] dark:border-[#303030] space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]">
                  <LayoutGrid className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                  <span>Quick presets</span>
                </span>
                <span className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                  {activePreset ? activePreset.name : 'Custom layout'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {DASHBOARD_PRESETS.map((preset) => {
                  const isActive = activePresetId === preset.id;
                  return (
                    <button
                      key={`strip-${preset.id}`}
                      type="button"
                      data-testid={`customize-preset-${preset.id}`}
                      aria-pressed={isActive}
                      onClick={() => handleApplyPreset(preset.id)}
                      className={`rounded-xl px-3 py-2.5 text-left border transition-all flex flex-col gap-1 ${
                        isActive
                          ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                          : 'bg-[#F5F5F3]/75 dark:bg-[#222222]/75 text-[#171717] dark:text-[#F5F5F5] border-[#E6E6E3] dark:border-[#303030] hover:border-[#171717]/35 dark:hover:border-white/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{preset.name}</span>
                        <span className="flex items-center -space-x-1 shrink-0" aria-hidden="true">
                          {preset.swatches.map((hex, i) => (
                            <span
                              key={`strip-${preset.id}-dot-${i}`}
                              className={`w-2.5 h-2.5 rounded-full border ${
                                isActive ? 'border-[#171717] dark:border-[#F5F5F5]' : 'border-white dark:border-[#222222]'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                      </div>
                      <p
                        className={`text-[11px] leading-snug ${
                          isActive ? 'text-white/75 dark:text-[#171717]/70' : 'text-[#636363] dark:text-[#A3A3A3]'
                        }`}
                      >
                        {preset.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Inline Widget Color & Visual Style Inspector */}
            <MotionCollapse open={Boolean(stylingKpiId)}>
              {stylingKpiId && (() => {
                const activeStyle = getEffectiveKpiStyle(layout.kpiStyles, stylingKpiId);
                const activeSize = getEffectiveKpiSize(layout.kpiSizes, stylingKpiId);
                const isCardDefault = isDefaultKpiStyle(layout.kpiStyles[stylingKpiId]) && activeSize === 'standard';
                return (
                  <div
                    data-testid="dashboard-style-inspector"
                    className="pt-3 border-t border-[#E6E6E3] dark:border-[#303030] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5] mr-1">
                          <Palette className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                          Style card:
                        </span>
                        {visibleKpiIds.map((id) => {
                          const selected = stylingKpiId === id;
                          return (
                            <button
                              key={`style-tab-${id}`}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setStylingKpiId(id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                selected
                                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                                  : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] border-[#E6E6E3] dark:border-[#303030] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                              }`}
                            >
                              {KPI_LABELS[id]}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid="style-reset-card"
                          disabled={isCardDefault}
                          onClick={() => handleResetKpiCard(stylingKpiId)}
                          className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] disabled:opacity-40 underline underline-offset-4"
                        >
                          Reset card
                        </button>
                        <button
                          type="button"
                          aria-label="Close style inspector"
                          onClick={() => setStylingKpiId(null)}
                          className="w-6 h-6 rounded-lg inline-flex items-center justify-center hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] text-[#636363] dark:text-[#A3A3A3]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                      {/* Color Theme Swatches */}
                      <div className="lg:col-span-6 space-y-2">
                        <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                          Color theme
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {KPI_COLOR_OPTIONS.map((opt) => {
                            const selected = activeStyle.color === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                data-testid={`style-color-${opt.id}`}
                                aria-label={`${opt.label} color theme`}
                                aria-pressed={selected}
                                title={opt.label}
                                onClick={() => handleUpdateKpiStyle(stylingKpiId, { color: opt.id })}
                                className={`group relative flex items-center gap-1.5 rounded-lg pl-1.5 pr-2 py-1 border text-[11px] font-medium transition-all ${
                                  selected
                                    ? 'border-[#171717] dark:border-[#F5F5F5] bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] ring-1 ring-[#171717]/20 dark:ring-white/25'
                                    : 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3] hover:border-[#171717]/40 dark:hover:border-white/30'
                                }`}
                              >
                                <span
                                  className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/20 shrink-0 inline-flex items-center justify-center"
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

                      {/* Visual Surface Style */}
                      <div className="lg:col-span-4 space-y-2">
                        <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                          Visual style
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {KPI_SURFACE_OPTIONS.map((opt) => {
                            const selected = activeStyle.surface === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                data-testid={`style-surface-${opt.id}`}
                                aria-pressed={selected}
                                onClick={() => handleUpdateKpiStyle(stylingKpiId, { surface: opt.id })}
                                className={`rounded-xl px-2 py-2 border text-left transition-all ${
                                  selected
                                    ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                                    : 'bg-[#F5F5F3]/70 dark:bg-[#222222]/70 text-[#171717] dark:text-[#F5F5F5] border-[#E6E6E3] dark:border-[#303030] hover:border-[#171717]/35 dark:hover:border-white/30'
                                }`}
                              >
                                <p className="text-[11px] font-semibold leading-tight">{opt.label}</p>
                                <p
                                  className={`text-[10px] mt-0.5 leading-tight ${
                                    selected ? 'text-white/75 dark:text-[#171717]/70' : 'text-[#636363] dark:text-[#A3A3A3]'
                                  }`}
                                >
                                  {opt.description}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Trendline / Sparkline Visibility & Widget Size */}
                      <div className="lg:col-span-2 space-y-2">
                        <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                          Size &amp; trendline
                        </p>
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-3 gap-1">
                            {KPI_SIZE_OPTIONS.map((opt) => {
                              const selected = activeSize === opt.id;
                              return (
                                <button
                                  key={`inspector-size-${opt.id}`}
                                  type="button"
                                  data-testid={`inspector-size-${opt.id}`}
                                  aria-pressed={selected}
                                  title={opt.label}
                                  onClick={() => handleUpdateKpiSize(stylingKpiId, opt.id)}
                                  className={`rounded-lg py-1 text-[11px] font-semibold border transition-colors ${
                                    selected
                                      ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] border-[#171717] dark:border-[#F5F5F5]'
                                      : 'bg-[#F5F5F3]/70 dark:bg-[#222222]/70 text-[#636363] dark:text-[#A3A3A3] border-[#E6E6E3] dark:border-[#303030] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                                  }`}
                                >
                                  {opt.shortLabel}
                                </button>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            role="switch"
                            data-testid="style-sparkline-toggle"
                            aria-checked={activeStyle.showSparkline}
                            onClick={() =>
                              handleUpdateKpiStyle(stylingKpiId, { showSparkline: !activeStyle.showSparkline })
                            }
                            className={`w-full flex items-center justify-between rounded-xl px-2.5 py-1.5 border text-[11px] font-medium transition-colors ${
                              activeStyle.showSparkline
                                ? 'border-[#186F50]/30 bg-[#186F50]/10 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]'
                                : 'border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3]/70 dark:bg-[#222222]/70 text-[#636363] dark:text-[#A3A3A3]'
                            }`}
                          >
                            <span>Sparkline</span>
                            <span
                              className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                                activeStyle.showSparkline
                                  ? 'bg-[#186F50] dark:bg-[#54C99A] justify-end'
                                  : 'bg-[#D4D4CF] dark:bg-[#444444] justify-start'
                              }`}
                            >
                              <span className="w-3 h-3 rounded-full bg-white dark:bg-[#171717] shadow-xs" />
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </MotionCollapse>

            {(layout.hiddenKpis.length > 0 || layout.hiddenPanels.length > 0) && (
              <div className="pt-2.5 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                  Hidden widgets:
                </span>
                {layout.hiddenKpis.map((id) => (
                  <button
                    key={`restore-kpi-${id}`}
                    type="button"
                    onClick={() => handleToggleKpiVisibility(id)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:border-[#186F50] dark:hover:border-[#54C99A] transition-colors"
                  >
                    <Plus className="w-3 h-3 text-[#186F50] dark:text-[#54C99A]" />
                    <span>{KPI_LABELS[id]}</span>
                  </button>
                ))}
                {layout.hiddenPanels.map((id) => (
                  <button
                    key={`restore-panel-${id}`}
                    type="button"
                    onClick={() => handleTogglePanelVisibility(id)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] font-medium text-[#171717] dark:text-[#F5F5F5] hover:border-[#186F50] dark:hover:border-[#54C99A] transition-colors"
                  >
                    <Plus className="w-3 h-3 text-[#186F50] dark:text-[#54C99A]" />
                    <span>{PANEL_LABELS[id]}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </MotionCollapse>
      </MotionSection>

      {/* Executive Focal Row: Consolidated Balance Hero + Quick Actions + Upcoming Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch" data-testid="dashboard-executive-hero">
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.28, delay: 0, ease: AURELIS_EASE }}
          whileHover={prefersReducedMotion ? undefined : { y: -2, transition: { duration: 0.18, ease: AURELIS_EASE } }}
          className="lg:col-span-7 aurelis-card aurelis-card-interactive relative overflow-hidden p-6 flex flex-col justify-between gap-5"
        >
          <div className="aurelis-accent-hairline" aria-hidden="true" />
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8E744B] dark:text-[#D5BE97]">
                Consolidated Balance · {activeScopeLabel}
              </span>
              <div className="mt-2 flex flex-wrap items-baseline gap-3">
                <div className="text-[30px] sm:text-[38px] font-semibold tracking-[-0.03em] leading-none text-[#171717] dark:text-[#F5F5F5] font-mono-num">
                  <AnimatedNumber
                    value={k?.total_assets_cents ?? 0}
                    easing="easeOutExpo"
                    formatter={(v) => formatCentsExact(Math.round(v), currency)}
                  />
                </div>
                <StatusBadge
                  tone={(k?.assets_delta_pct ?? 0) >= 0 ? 'success' : 'danger'}
                >
                  {formatDeltaPercent(k?.assets_delta_pct ?? 0, inferDecimalPlaces(k?.assets_delta_pct ?? 0))}
                </StatusBadge>
              </div>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-2">
                {scopedAccountsCount} active {scopedAccountsCount === 1 ? 'account' : 'accounts'} · {rangeDays}-day horizon · {currency} ledger
              </p>
            </div>
          </div>

          {/* Inline Liquidity Summary */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3 py-3.5 border-y border-[#E6E6E3] dark:border-[#303030]">
            <div className="min-w-0">
              <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Inflow ({rangeDays}D)</span>
              <span className="block text-xs sm:text-base font-semibold font-mono-num text-[#186F50] dark:text-[#54C99A] mt-0.5 whitespace-nowrap">
                +{formatCents(k?.incoming_cash_cents ?? 0, currency, true)}
              </span>
            </div>
            <div className="min-w-0">
              <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Outflow ({rangeDays}D)</span>
              <span className="block text-xs sm:text-base font-semibold font-mono-num text-[#171717] dark:text-[#F5F5F5] mt-0.5 whitespace-nowrap">
                -{formatCents(k?.outgoing_cash_cents ?? 0, currency, true)}
              </span>
            </div>
            <div className="min-w-0">
              <span className="block text-[11px] text-[#636363] dark:text-[#A3A3A3]">Operating Margin</span>
              <span className="block text-xs sm:text-base font-semibold font-mono-num text-[#171717] dark:text-[#F5F5F5] mt-0.5 whitespace-nowrap">
                {k?.profit_margin_pct ?? 0}%
              </span>
            </div>
          </div>

          {/* Executive Quick Actions */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => navigate('/payments?tab=send')}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-2.5 text-xs font-semibold hover:opacity-90 transition-opacity btn-tactile"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Money</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/payments?tab=receive')}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] px-3 py-2.5 text-xs font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] transition-colors btn-tactile"
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>Receive</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/transactions')}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] px-3 py-2.5 text-xs font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] transition-colors btn-tactile"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Entry</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/accounts')}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] text-[#171717] dark:text-[#F5F5F5] px-3 py-2.5 text-xs font-medium hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] transition-colors btn-tactile"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Accounts</span>
            </button>
          </div>
        </motion.div>

        {/* Upcoming Payments Card */}
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.28, delay: 0.045, ease: AURELIS_EASE }}
          whileHover={prefersReducedMotion ? undefined : { y: -2, transition: { duration: 0.18, ease: AURELIS_EASE } }}
          className="lg:col-span-5 aurelis-card aurelis-card-interactive p-6 flex flex-col justify-between gap-4"
          data-testid="dashboard-upcoming-payments"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.015em] text-[#171717] dark:text-[#F5F5F5]">
                Upcoming Payments
              </h2>
              <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                Scheduled settlements &amp; pending disbursements
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/payments?tab=scheduled')}
              className="text-xs font-medium text-[#171717] dark:text-[#F5F5F5] hover:underline underline-offset-4 shrink-0"
            >
              Manage
            </button>
          </div>

          {upcomingPayments.length === 0 ? (
            <EmptyState
              className="py-6 px-4 border-dashed"
              icon={<CalendarClock className="w-4 h-4" />}
              title="No upcoming payments scheduled"
              description="Schedule recurring vendor payouts or future settlements from Payments."
              actions={
                <button
                  type="button"
                  onClick={() => navigate('/payments?tab=send')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Schedule Payment</span>
                </button>
              }
            />
          ) : (
            <div className="divide-y divide-[#E6E6E3] dark:divide-[#303030]">
              {upcomingPayments.map((pay) => {
                const badgeTone =
                  pay.status === 'awaiting_approval'
                    ? 'warning'
                    : pay.status === 'paused'
                      ? 'neutral'
                      : 'premium';
                const statusLabel =
                  pay.status === 'awaiting_approval'
                    ? 'Needs Approval'
                    : pay.status === 'paused'
                      ? 'Paused'
                      : pay.payment_type === 'recurring'
                        ? `Recurring · ${pay.frequency}`
                        : 'Scheduled';
                return (
                  <button
                    key={pay.id}
                    type="button"
                    onClick={() => navigate('/payments?tab=scheduled')}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F3]/60 dark:hover:bg-[#222222]/60 -mx-2 px-2 rounded-xl transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#171717] dark:text-[#F5F5F5] truncate">
                        {pay.recipient_name}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-[11px] font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                          {pay.scheduled_date || 'Pending date'}
                        </span>
                        <StatusBadge tone={badgeTone}>{statusLabel}</StatusBadge>
                      </div>
                    </div>
                    <span className="text-sm font-semibold font-mono-num text-[#171717] dark:text-[#F5F5F5] shrink-0">
                      {formatCentsExact(pay.amount_cents, pay.currency || currency)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </motion.div>
      </div>

      {/* Guided Workspace Setup Checklist (auto-hides once all 5 milestones complete or dismissed) */}
      <SetupChecklistCard accounts={accounts} overview={overview} />

      {/* Toggleable AI Executive Summary (Financial Variances & Drawdown Risks) */}
      <ExecutiveSummaryCard scope={selectedScope} rangeDays={rangeDays} />

      {/* Interactive Reorderable & Resizable Summary KPI Cards */}
      {(() => {
        const hasWideKpi = visibleKpiIds.some((id) => getEffectiveKpiSize(layout.kpiSizes, id) === 'wide');
        return (
          <div
            data-testid="dashboard-kpi-grid"
            data-tour="dashboard-overview"
            className={getKpiGridClass(visibleKpiIds, layout.kpiSizes)}
          >
            {visibleKpiIds.map((cardId, index) => {
              const card = kpiDefinitions[cardId];
              const widgetStyle = getEffectiveKpiStyle(layout.kpiStyles, card.id);
              const widgetSize = getEffectiveKpiSize(layout.kpiSizes, card.id);
              const theme = resolveKpiTheme(card.id, widgetStyle);
              const isPositive = card.id === 'expenses' ? card.deltaPct <= 0 : card.deltaPct >= 0;
              const isDraggedCard = dragging?.zone === 'kpi' && dragging.id === card.id;
              const isDropTarget = dragOver?.zone === 'kpi' && dragOver.id === card.id && !isDraggedCard;
              const isResizingCard = resizing?.zone === 'kpi' && resizing.id === card.id;
              const isBeingStyled = isCustomizing && stylingKpiId === card.id;
              const canMoveLeft = index > 0;
              const canMoveRight = index < visibleKpiIds.length - 1;
              const canHide = visibleKpiIds.length > 1;

              const sizeSpacingClass =
                widgetSize === 'compact'
                  ? 'min-h-[138px] p-4'
                  : widgetSize === 'wide'
                    ? 'min-h-[186px] p-6'
                    : 'min-h-[164px] p-5';

              const cardClasses = `group relative overflow-hidden text-left rounded-[18px] border transition-[transform,box-shadow,border-color,opacity] duration-200 flex flex-col justify-between w-full ${sizeSpacingClass} ${
                metricsFlashing ? 'metric-flash-active' : ''
              } ${theme.containerClass} ${
                isCustomizing ? 'cursor-grab active:cursor-grabbing border-dashed select-none' : 'btn-tactile aurelis-card-interactive'
              } ${isDraggedCard ? 'opacity-45 scale-[0.98]' : ''} ${
                isDropTarget || isResizingCard
                  ? 'ring-2 ring-[#186F50] border-[#186F50] dark:ring-[#54C99A] dark:border-[#54C99A]'
                  : isBeingStyled
                    ? 'ring-2 ring-[#171717] dark:ring-[#F5F5F5]'
                    : ''
              }`;

              const inner = (
                <>
                  {theme.accentBarClass && (
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-0 top-0 h-[3.5px] ${theme.accentBarClass}`}
                    />
                  )}

                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-medium min-w-0 ${theme.labelClass}`}>
                      {isCustomizing && (
                        <GripVertical className={`w-3.5 h-3.5 shrink-0 ${theme.gripClass}`} aria-hidden="true" />
                      )}
                      <span className="truncate">{card.title}</span>
                    </span>

                    {isCustomizing ? (
                      <div
                        className="inline-flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {KPI_SIZE_OPTIONS.map((opt) => {
                          const active = widgetSize === opt.id;
                          return (
                            <button
                              key={`kpi-size-${card.id}-${opt.id}`}
                              type="button"
                              data-testid={`kpi-size-${card.id}-${opt.id}`}
                              aria-label={`Set ${card.title} size to ${opt.label}`}
                              aria-pressed={active}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdateKpiSize(card.id, opt.id);
                              }}
                              className={`h-5 px-1.5 rounded text-[10px] font-semibold transition-colors ${
                                active
                                  ? theme.isInverted
                                    ? 'bg-white/25 text-white'
                                    : 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                                  : theme.controlButtonClass
                              }`}
                            >
                              {opt.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <ArrowUpRight
                        className={`w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${theme.iconClass}`}
                      />
                    )}
                  </div>

                  <div className="my-3 flex items-end justify-between gap-2">
                    <div
                      className={`${
                        widgetSize === 'wide'
                          ? 'text-[21px] xl:text-[23px]'
                          : widgetSize === 'compact'
                            ? 'text-[16px] xl:text-[17px]'
                            : 'text-[17px] xl:text-[18px] 2xl:text-[20px]'
                      } font-semibold tracking-tight leading-none font-mono-num whitespace-nowrap`}
                    >
                      <AnimatedNumber
                        value={card.valueCents}
                        delayMs={index * 55}
                        easing="easeOutExpo"
                        formatter={(v) => formatCents(Math.round(v), currency)}
                      />
                    </div>
                    {widgetStyle.showSparkline && (
                      <Sparkline
                        points={card.spark}
                        positive={isPositive}
                        positiveHex={theme.sparkPositiveHex}
                        negativeHex={theme.sparkNegativeHex}
                        className={widgetSize === 'wide' ? 'w-20 h-7' : widgetSize === 'compact' ? 'w-9 h-5' : 'w-11 xl:w-12 h-6'}
                      />
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span
                        className={`inline-flex items-center gap-0.5 font-medium tabular-nums ${
                          card.deltaPct === 0
                            ? theme.mutedClass
                            : isPositive
                              ? theme.deltaPositiveClass
                              : theme.deltaNegativeClass
                        }`}
                      >
                        {card.deltaPct === 0 ? (
                          <Minus className="w-3 h-3" />
                        ) : card.deltaPct > 0 ? (
                          <TrendingUp className="w-3 h-3" />
                        ) : (
                          <TrendingDown className="w-3 h-3" />
                        )}
                        <AnimatedNumber
                          value={card.deltaPct}
                          delayMs={index * 55}
                          durationMs={640}
                          easing="easeOutCubic"
                          formatter={(v) => formatDeltaPercent(v, inferDecimalPlaces(card.deltaPct))}
                        />
                      </span>
                      <span className={`truncate ${theme.mutedClass}`}>
                        {card.sublabel}
                      </span>
                    </div>

                    {isCustomizing ? (
                      <div className={`pt-2 border-t flex items-center justify-between gap-1.5 pr-4 ${theme.dividerClass}`}>
                        <button
                          type="button"
                          data-testid={`kpi-style-btn-${card.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setStylingKpiId((prev) => (prev === card.id ? null : card.id));
                          }}
                          aria-label={`Customize ${card.title} color and style`}
                          aria-pressed={isBeingStyled}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            isBeingStyled
                              ? theme.isInverted
                                ? 'bg-white/25 text-white'
                                : 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                              : theme.controlButtonClass
                          }`}
                        >
                          <Palette className="w-3 h-3" />
                          <span>{isBeingStyled ? 'Editing' : 'Style'}</span>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={!canMoveLeft}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveKpi(card.id, -1);
                            }}
                            aria-label={`Move ${card.title} left`}
                            className={`w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors disabled:opacity-30 ${theme.controlButtonClass}`}
                          >
                            <ArrowLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={!canMoveRight}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveKpi(card.id, 1);
                            }}
                            aria-label={`Move ${card.title} right`}
                            className={`w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors disabled:opacity-30 ${theme.controlButtonClass}`}
                          >
                            <ArrowRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={!canHide}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleKpiVisibility(card.id);
                            }}
                            aria-label={`Hide ${card.title}`}
                            className={`w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors disabled:opacity-30 ${theme.controlButtonClass}`}
                          >
                            <EyeOff className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className={`pt-2 border-t text-[11px] font-medium flex items-center justify-between ${theme.dividerClass}`}>
                        <span>{card.cta}</span>
                        <ArrowRight className="w-3 h-3 opacity-70 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    )}
                  </div>

                  {isCustomizing && (
                    <button
                      type="button"
                      data-resize-handle="true"
                      data-testid={`kpi-resize-handle-${card.id}`}
                      aria-label={`Drag to resize ${card.title}`}
                      title="Drag horizontally to resize card"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const host = e.currentTarget.closest('[data-testid^="kpi-widget-"]') as HTMLElement | null;
                        if (host) host.draggable = false;
                      }}
                      onPointerDown={(e) => startKpiResize(e, card.id, widgetSize)}
                      onClick={(e) => e.stopPropagation()}
                      className={`absolute bottom-1.5 right-1.5 w-5 h-5 rounded-md inline-flex items-center justify-center cursor-ew-resize touch-none transition-colors ${theme.controlButtonClass}`}
                    >
                      <Maximize2 className="w-3 h-3 rotate-90 opacity-75" />
                    </button>
                  )}

                  {isResizingCard && (
                    <span className="absolute top-2.5 right-2.5 rounded-lg bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-2 py-0.5 text-[10px] font-semibold shadow-sm pointer-events-none">
                      {KPI_SIZE_OPTIONS.find((o) => o.id === resizing.previewSize)?.label}
                    </span>
                  )}
                </>
              );

              const kpiSpanClass = getKpiWrapperSpanClass(widgetSize, hasWideKpi);

              return (
                <motion.div
                  key={card.id}
                  layout
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    opacity: { duration: 0.28, delay: Math.min(index, 5) * 0.04, ease: AURELIS_EASE },
                    y: { duration: 0.28, delay: Math.min(index, 5) * 0.04, ease: AURELIS_EASE },
                    layout: { duration: 0.26, ease: AURELIS_EASE },
                  }}
                  whileHover={isCustomizing ? undefined : { y: -3 }}
                  className={`flex ${kpiSpanClass}`}
                >
                  <div
                    draggable={isCustomizing && !resizing}
                    data-testid={`kpi-widget-${card.id}`}
                    data-widget-size={widgetSize}
                    onDragStart={(e) => {
                      if (!isCustomizing || resizing || (e.target as HTMLElement | null)?.closest('[data-resize-handle="true"]')) {
                        e.preventDefault();
                        return;
                      }
                      e.dataTransfer.setData('text/plain', `kpi:${card.id}`);
                      e.dataTransfer.effectAllowed = 'move';
                      const nextDrag: DragState = { zone: 'kpi', id: card.id };
                      draggingRef.current = nextDrag;
                      setDragging(nextDrag);
                    }}
                    onDragOver={(e) => {
                      const activeZone = dragging?.zone ?? draggingRef.current?.zone;
                      if (!isCustomizing || (activeZone && activeZone !== 'kpi')) return;
                      e.preventDefault();
                      if (dragOver?.zone !== 'kpi' || dragOver.id !== card.id) {
                        setDragOver({ zone: 'kpi', id: card.id });
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOver?.zone === 'kpi' && dragOver.id === card.id) {
                        setDragOver(null);
                      }
                    }}
                    onDrop={(e) => {
                      if (!isCustomizing) return;
                      e.preventDefault();
                      const rawPayload = e.dataTransfer?.getData('text/plain');
                      handleKpiDrop(card.id, rawPayload);
                      draggingRef.current = null;
                      setDragging(null);
                      setDragOver(null);
                    }}
                    onDragEnd={() => {
                      draggingRef.current = null;
                      setDragging(null);
                      setDragOver(null);
                    }}
                    className="w-full flex"
                  >
                    {isCustomizing ? (
                      <div className={cardClasses} aria-label={`${card.title} summary widget`}>
                        {inner}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigate(card.route)}
                        className={cardClasses}
                      >
                        {inner}
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        );
      })()}

      {/* Reorderable & Resizable Analytics Panels (12-column grid) */}
      <div
        ref={panelsGridRef}
        data-testid="dashboard-panels-grid"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
      >
        {visiblePanelIds.map((panelId, index) => {
          const span = getPanelColSpan(panelId, visiblePanelIds, layout.panelSizes);
          const panelSize = getEffectivePanelSize(layout.panelSizes, panelId);
          const spanClass = PANEL_COL_SPAN_CLASS[span] || 'lg:col-span-6';
          const isDraggedPanel = dragging?.zone === 'panel' && dragging.id === panelId;
          const isDropTarget = dragOver?.zone === 'panel' && dragOver.id === panelId && !isDraggedPanel;
          const isResizingPanel = resizing?.zone === 'panel' && resizing.id === panelId;
          const canMovePrev = index > 0;
          const canMoveNext = index < visiblePanelIds.length - 1;
          const canHide = visiblePanelIds.length > 1;

          return (
            <motion.div
              key={panelId}
              layout
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                opacity: { duration: 0.32, delay: 0.08 + index * 0.04, ease: AURELIS_EASE },
                y: { duration: 0.32, delay: 0.08 + index * 0.04, ease: AURELIS_EASE },
                layout: { duration: 0.28, ease: AURELIS_EASE },
              }}
              className={`${spanClass} flex flex-col`}
            >
              <div
                draggable={isCustomizing && !resizing}
                data-testid={`panel-widget-${panelId}`}
                data-panel-span={span}
                onDragStart={(e) => {
                  if (!isCustomizing || resizing || (e.target as HTMLElement | null)?.closest('[data-resize-handle="true"]')) {
                    e.preventDefault();
                    return;
                  }
                  e.dataTransfer.setData('text/plain', `panel:${panelId}`);
                  e.dataTransfer.effectAllowed = 'move';
                  const nextDrag: DragState = { zone: 'panel', id: panelId };
                  draggingRef.current = nextDrag;
                  setDragging(nextDrag);
                }}
                onDragOver={(e) => {
                  const activeZone = dragging?.zone ?? draggingRef.current?.zone;
                  if (!isCustomizing || (activeZone && activeZone !== 'panel')) return;
                  e.preventDefault();
                  if (dragOver?.zone !== 'panel' || dragOver.id !== panelId) {
                    setDragOver({ zone: 'panel', id: panelId });
                  }
                }}
                onDragLeave={() => {
                  if (dragOver?.zone === 'panel' && dragOver.id === panelId) {
                    setDragOver(null);
                  }
                }}
                onDrop={(e) => {
                  if (!isCustomizing) return;
                  e.preventDefault();
                  const rawPayload = e.dataTransfer?.getData('text/plain');
                  handlePanelDrop(panelId, rawPayload);
                  draggingRef.current = null;
                  setDragging(null);
                  setDragOver(null);
                }}
                onDragEnd={() => {
                  draggingRef.current = null;
                  setDragging(null);
                  setDragOver(null);
                }}
                className={`relative flex-1 flex flex-col rounded-[18px] transition-[box-shadow,border-color,opacity] duration-200 ${
                  isCustomizing
                    ? 'ring-1 ring-dashed ring-[#171717]/25 dark:ring-white/25 p-1.5 bg-[#E9E9E5]/45 dark:bg-[#191919]/60 cursor-grab active:cursor-grabbing'
                    : ''
                } ${isDraggedPanel ? 'opacity-45 scale-[0.985]' : ''} ${
                  isDropTarget || isResizingPanel ? 'ring-2 ring-[#186F50] dark:ring-[#54C99A]' : ''
                }`}
              >
                {isCustomizing && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 mb-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#171717] dark:text-[#F5F5F5]">
                      <GripVertical className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" aria-hidden="true" />
                      <span>{PANEL_LABELS[panelId]}</span>
                      <span className="text-[10px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                        · {span}/12 cols
                      </span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex items-center gap-0.5 rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-0.5">
                        {PANEL_SIZE_OPTIONS.map((opt) => {
                          const active = panelSize === opt.id;
                          return (
                            <button
                              key={`panel-size-${panelId}-${opt.id}`}
                              type="button"
                              data-testid={`panel-size-${panelId}-${opt.id}`}
                              aria-label={`Resize ${PANEL_LABELS[panelId]} to ${opt.label}`}
                              aria-pressed={active}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdatePanelSize(panelId, opt.id);
                              }}
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                                active
                                  ? 'bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717]'
                                  : 'text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5]'
                              }`}
                            >
                              {opt.shortLabel}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!canMovePrev}
                          onClick={() => handleMovePanel(panelId, -1)}
                          aria-label={`Move ${PANEL_LABELS[panelId]} earlier`}
                          className="w-6 h-6 rounded-md inline-flex items-center justify-center bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-35 transition-colors"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={!canMoveNext}
                          onClick={() => handleMovePanel(panelId, 1)}
                          aria-label={`Move ${PANEL_LABELS[panelId]} later`}
                          className="w-6 h-6 rounded-md inline-flex items-center justify-center bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-35 transition-colors"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={!canHide}
                          onClick={() => handleTogglePanelVisibility(panelId)}
                          aria-label={`Hide ${PANEL_LABELS[panelId]}`}
                          className="w-6 h-6 rounded-md inline-flex items-center justify-center bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] hover:bg-[#F5F5F3] dark:hover:bg-[#222222] disabled:opacity-35 text-[#636363] dark:text-[#A3A3A3] transition-colors"
                        >
                          <EyeOff className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex-1 min-w-0">{renderPanelContent(panelId, span)}</div>

                {isCustomizing && (
                  <button
                    type="button"
                    data-resize-handle="true"
                    data-testid={`panel-resize-handle-${panelId}`}
                    aria-label={`Drag to resize ${PANEL_LABELS[panelId]}`}
                    title="Drag horizontally to resize panel"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const host = e.currentTarget.closest('[data-testid^="panel-widget-"]') as HTMLElement | null;
                      if (host) host.draggable = false;
                    }}
                    onPointerDown={(e) => startPanelResize(e, panelId, span)}
                    onClick={(e) => e.stopPropagation()}
                    className="hidden lg:inline-flex absolute bottom-2.5 right-2.5 w-6 h-6 rounded-lg items-center justify-center bg-white/90 dark:bg-[#222222]/90 border border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#F5F5F5] shadow-xs cursor-ew-resize touch-none transition-colors"
                  >
                    <Maximize2 className="w-3 h-3 rotate-90" />
                  </button>
                )}

                {isResizingPanel && (
                  <span className="absolute top-2.5 right-2.5 rounded-lg bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-2.5 py-1 text-[10px] font-semibold shadow-sm pointer-events-none">
                    {resizing.previewCols}/12 columns
                  </span>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Real-Time Multi-Currency Exchange Rate Converter */}
      <FxConverterWidget
        defaultFrom={currency}
        totalAssetsCents={overview?.kpis.total_assets_cents ?? 0}
      />

      {/* Drag-and-Drop KPI Metric Cards Settings Modal */}
      <KpiCustomizeModal
        open={kpiModalOpen}
        layout={layout}
        currency={currency}
        metrics={{
          assets: { valueCents: kpiDefinitions.assets.valueCents, deltaPct: kpiDefinitions.assets.deltaPct },
          revenue: { valueCents: kpiDefinitions.revenue.valueCents, deltaPct: kpiDefinitions.revenue.deltaPct },
          expenses: { valueCents: kpiDefinitions.expenses.valueCents, deltaPct: kpiDefinitions.expenses.deltaPct },
          profit: { valueCents: kpiDefinitions.profit.valueCents, deltaPct: kpiDefinitions.profit.deltaPct },
          cashflow: { valueCents: kpiDefinitions.cashflow.valueCents, deltaPct: kpiDefinitions.cashflow.deltaPct },
        }}
        onClose={() => setKpiModalOpen(false)}
        onApply={(nextLayout) => {
          persistLayout(nextLayout, 'KPI cards updated', { immediate: true });
        }}
      />

      {/* Drag-and-Drop Chart & Dashboard Widgets Settings Modal */}
      <DashboardWidgetsModal
        open={widgetsModalOpen}
        layout={layout}
        onClose={() => setWidgetsModalOpen(false)}
        onApply={(nextLayout) => {
          persistLayout(nextLayout, 'Chart widgets updated', { immediate: true });
        }}
      />
    </div>
  );
}
