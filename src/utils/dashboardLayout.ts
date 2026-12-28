export type DashboardKpiId = 'assets' | 'revenue' | 'expenses' | 'profit' | 'cashflow';

export type DashboardPanelId =
  | 'performance'
  | 'revenue_chart'
  | 'cashflow_chart'
  | 'spending_insights'
  | 'expense_categories'
  | 'distribution'
  | 'recent_activity'
  | 'gmail_sync';

export type KpiColorTheme =
  | 'default'
  | 'obsidian'
  | 'emerald'
  | 'cobalt'
  | 'amber'
  | 'rose'
  | 'violet';

export type KpiSurfaceStyle = 'clean' | 'tinted' | 'accent-bar' | 'solid';

export interface KpiWidgetStyle {
  color: KpiColorTheme;
  surface: KpiSurfaceStyle;
  showSparkline: boolean;
}

export type KpiWidgetSize = 'compact' | 'standard' | 'wide';

export type PanelWidgetSize = 'auto' | 4 | 6 | 8 | 12;

export interface DashboardLayout {
  kpiOrder: DashboardKpiId[];
  panelOrder: DashboardPanelId[];
  hiddenKpis: DashboardKpiId[];
  hiddenPanels: DashboardPanelId[];
  kpiStyles: Partial<Record<DashboardKpiId, KpiWidgetStyle>>;
  kpiSizes: Partial<Record<DashboardKpiId, KpiWidgetSize>>;
  panelSizes: Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>>;
}

export const ALL_KPI_IDS: readonly DashboardKpiId[] = [
  'assets',
  'revenue',
  'expenses',
  'profit',
  'cashflow',
];

export const ALL_PANEL_IDS: readonly DashboardPanelId[] = [
  'performance',
  'revenue_chart',
  'cashflow_chart',
  'spending_insights',
  'expense_categories',
  'distribution',
  'recent_activity',
  'gmail_sync',
];

export const ALL_KPI_COLORS: readonly KpiColorTheme[] = [
  'default',
  'obsidian',
  'emerald',
  'cobalt',
  'amber',
  'rose',
  'violet',
];

export const ALL_KPI_SURFACES: readonly KpiSurfaceStyle[] = [
  'clean',
  'tinted',
  'accent-bar',
  'solid',
];

export const DEFAULT_KPI_STYLE: KpiWidgetStyle = {
  color: 'default',
  surface: 'clean',
  showSparkline: true,
};

export const ALL_KPI_SIZES: readonly KpiWidgetSize[] = ['compact', 'standard', 'wide'];

export const ALL_PANEL_SIZES: readonly Exclude<PanelWidgetSize, 'auto'>[] = [4, 6, 8, 12];

export const KPI_SIZE_OPTIONS: ReadonlyArray<{
  id: KpiWidgetSize;
  shortLabel: string;
  label: string;
}> = [
  { id: 'compact', shortLabel: 'S', label: 'Compact' },
  { id: 'standard', shortLabel: 'M', label: 'Standard' },
  { id: 'wide', shortLabel: 'L', label: 'Wide (2x)' },
];

export const PANEL_SIZE_OPTIONS: ReadonlyArray<{
  id: PanelWidgetSize;
  shortLabel: string;
  label: string;
}> = [
  { id: 'auto', shortLabel: 'Auto', label: 'Auto fit' },
  { id: 4, shortLabel: '1/3', label: 'Compact (4 cols)' },
  { id: 6, shortLabel: '1/2', label: 'Half (6 cols)' },
  { id: 8, shortLabel: '2/3', label: 'Wide (8 cols)' },
  { id: 12, shortLabel: 'Full', label: 'Full row (12 cols)' },
];

export const KPI_LABELS: Record<DashboardKpiId, string> = {
  assets: 'Total Assets',
  revenue: 'Total Revenue',
  expenses: 'Total Expenses',
  profit: 'Net Profit',
  cashflow: 'Cash Flow',
};

export const KPI_DESCRIPTIONS: Record<DashboardKpiId, string> = {
  assets: 'Total liquidity across active vaults & investments',
  revenue: 'Gross inflows across selected period',
  expenses: 'Operating & vendor outflows across period',
  profit: 'Net surplus & operating profit margin',
  cashflow: 'Net cash movement & trailing momentum',
};

export const PANEL_LABELS: Record<DashboardPanelId, string> = {
  performance: 'Financial performance',
  revenue_chart: 'Revenue Analytics',
  cashflow_chart: 'Income vs Expenses Cash Flow',
  spending_insights: 'AI Spending Insights',
  expense_categories: 'Monthly Expenses',
  distribution: 'Financial Distribution',
  recent_activity: 'Recent Activity',
  gmail_sync: 'Gmail Financial Sync',
};

export const PANEL_DESCRIPTIONS: Record<DashboardPanelId, string> = {
  performance: 'Efficiency gauge comparing surplus against operating revenue',
  revenue_chart: 'Period-over-period revenue bars with rolling comparisons',
  cashflow_chart: 'Dual-series inflow vs outflow trend with net trajectory',
  spending_insights: 'Visual cash flow anomaly detection & concise AI brief',
  expense_categories: 'Category spend breakdown donut with share percentages',
  distribution: 'Asset allocation donut across operating, reserves & portfolio',
  recent_activity: 'Latest cleared ledger entries & upcoming scheduled items',
  gmail_sync: 'Synced invoices, bills & receipts imported from Gmail',
};

export type DashboardPanelCategory = 'chart' | 'activity';

export const PANEL_CATEGORY_MAP: Record<DashboardPanelId, DashboardPanelCategory> = {
  performance: 'chart',
  revenue_chart: 'chart',
  cashflow_chart: 'chart',
  spending_insights: 'chart',
  expense_categories: 'chart',
  distribution: 'chart',
  recent_activity: 'activity',
  gmail_sync: 'activity',
};

export const KPI_COLOR_OPTIONS: ReadonlyArray<{
  id: KpiColorTheme;
  label: string;
  swatch: string;
}> = [
  { id: 'default', label: 'Auto', swatch: 'linear-gradient(135deg, #171717 50%, #F5F5F3 50%)' },
  { id: 'obsidian', label: 'Obsidian', swatch: '#171717' },
  { id: 'emerald', label: 'Emerald', swatch: '#186F50' },
  { id: 'cobalt', label: 'Cobalt', swatch: '#1E40AF' },
  { id: 'amber', label: 'Amber', swatch: '#92600A' },
  { id: 'rose', label: 'Rose', swatch: '#A62B2B' },
  { id: 'violet', label: 'Violet', swatch: '#5B4BB7' },
];

export const KPI_SURFACE_OPTIONS: ReadonlyArray<{
  id: KpiSurfaceStyle;
  label: string;
  description: string;
}> = [
  { id: 'clean', label: 'Clean', description: 'Subtle surface' },
  { id: 'tinted', label: 'Tinted', description: 'Soft color wash' },
  { id: 'accent-bar', label: 'Top bar', description: 'Header stripe' },
  { id: 'solid', label: 'Solid', description: 'Bold filled card' },
];

const COMPACT_PANELS = new Set<DashboardPanelId>(['performance', 'expense_categories', 'distribution']);
const FULL_WIDTH_PANELS = new Set<DashboardPanelId>(['cashflow_chart', 'spending_insights', 'gmail_sync']);

export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayout = {
  kpiOrder: [...ALL_KPI_IDS],
  panelOrder: [...ALL_PANEL_IDS],
  hiddenKpis: [],
  hiddenPanels: [],
  kpiStyles: {},
  kpiSizes: {},
  panelSizes: {},
};

export type DashboardPresetId =
  | 'default'
  | 'executive_treasury'
  | 'risk_monitor'
  | 'personal_wealth';

export interface DashboardPreset {
  id: DashboardPresetId;
  name: string;
  description: string;
  meta: string;
  swatches: readonly [string, string, string];
  layout: DashboardLayout;
}

export const DASHBOARD_PRESETS: readonly DashboardPreset[] = [
  {
    id: 'default',
    name: 'Balanced Overview',
    description: 'Standard layout with all KPIs & panels',
    meta: '5 KPIs · 8 panels',
    swatches: ['#171717', '#186F50', '#E6E6E3'],
    layout: DEFAULT_DASHBOARD_LAYOUT,
  },
  {
    id: 'executive_treasury',
    name: 'Executive Treasury',
    description: 'Cash flow, assets & revenue command',
    meta: '4 KPIs · 8 panels',
    swatches: ['#171717', '#1E40AF', '#186F50'],
    layout: {
      kpiOrder: ['cashflow', 'assets', 'revenue', 'profit', 'expenses'],
      panelOrder: ['revenue_chart', 'performance', 'cashflow_chart', 'spending_insights', 'expense_categories', 'distribution', 'recent_activity', 'gmail_sync'],
      hiddenKpis: ['expenses'],
      hiddenPanels: [],
      kpiStyles: {
        cashflow: { color: 'obsidian', surface: 'solid', showSparkline: true },
        assets: { color: 'cobalt', surface: 'accent-bar', showSparkline: true },
        revenue: { color: 'emerald', surface: 'tinted', showSparkline: true },
      },
      kpiSizes: {},
      panelSizes: {},
    },
  },
  {
    id: 'risk_monitor',
    name: 'Risk Monitor',
    description: 'Outflows, liquidity & live ledger alerts',
    meta: '5 KPIs · 7 panels',
    swatches: ['#9E2A2B', '#92600A', '#171717'],
    layout: {
      kpiOrder: ['expenses', 'cashflow', 'profit', 'assets', 'revenue'],
      panelOrder: ['performance', 'expense_categories', 'cashflow_chart', 'spending_insights', 'recent_activity', 'distribution', 'gmail_sync', 'revenue_chart'],
      hiddenKpis: [],
      hiddenPanels: ['revenue_chart'],
      kpiStyles: {
        expenses: { color: 'rose', surface: 'solid', showSparkline: true },
        cashflow: { color: 'amber', surface: 'accent-bar', showSparkline: true },
        profit: { color: 'amber', surface: 'tinted', showSparkline: true },
        assets: { color: 'obsidian', surface: 'clean', showSparkline: false },
        revenue: { color: 'default', surface: 'clean', showSparkline: false },
      },
      kpiSizes: {},
      panelSizes: {},
    },
  },
  {
    id: 'personal_wealth',
    name: 'Personal Wealth',
    description: 'Net worth growth & capital allocation',
    meta: '4 KPIs · 6 panels',
    swatches: ['#186F50', '#5444AA', '#1E40AF'],
    layout: {
      kpiOrder: ['assets', 'profit', 'cashflow', 'revenue', 'expenses'],
      panelOrder: ['distribution', 'expense_categories', 'performance', 'cashflow_chart', 'spending_insights', 'revenue_chart', 'recent_activity', 'gmail_sync'],
      hiddenKpis: ['expenses'],
      hiddenPanels: ['recent_activity', 'gmail_sync'],
      kpiStyles: {
        assets: { color: 'emerald', surface: 'solid', showSparkline: true },
        profit: { color: 'violet', surface: 'tinted', showSparkline: true },
        cashflow: { color: 'emerald', surface: 'accent-bar', showSparkline: true },
        revenue: { color: 'cobalt', surface: 'clean', showSparkline: false },
      },
      kpiSizes: {},
      panelSizes: {},
    },
  },
];

export function getDashboardPresetById(id: DashboardPresetId): DashboardPreset | undefined {
  return DASHBOARD_PRESETS.find((preset) => preset.id === id);
}

export function getActivePresetId(layout: DashboardLayout): DashboardPresetId | null {
  for (const preset of DASHBOARD_PRESETS) {
    if (layoutsEqual(layout, preset.layout)) {
      return preset.id;
    }
  }
  return null;
}

export function cloneDashboardLayout(layout: DashboardLayout): DashboardLayout {
  const clonedStyles: Partial<Record<DashboardKpiId, KpiWidgetStyle>> = {};
  for (const id of ALL_KPI_IDS) {
    const s = layout.kpiStyles[id];
    if (s) clonedStyles[id] = { ...s };
  }
  const clonedKpiSizes: Partial<Record<DashboardKpiId, KpiWidgetSize>> = {};
  for (const id of ALL_KPI_IDS) {
    const sz = layout.kpiSizes[id];
    if (sz && sz !== 'standard') clonedKpiSizes[id] = sz;
  }
  const clonedPanelSizes: Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>> = {};
  for (const id of ALL_PANEL_IDS) {
    const psz = layout.panelSizes[id];
    if (psz) clonedPanelSizes[id] = psz;
  }
  return {
    kpiOrder: [...layout.kpiOrder],
    panelOrder: [...layout.panelOrder],
    hiddenKpis: [...layout.hiddenKpis],
    hiddenPanels: [...layout.hiddenPanels],
    kpiStyles: clonedStyles,
    kpiSizes: clonedKpiSizes,
    panelSizes: clonedPanelSizes,
  };
}

function normalizeOrder<T extends string>(raw: unknown, allowed: readonly T[]): T[] {
  const allowedSet = new Set<string>(allowed);
  const result: T[] = [];
  const seen = new Set<string>();

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && allowedSet.has(item) && !seen.has(item)) {
        result.push(item as T);
        seen.add(item);
      }
    }
  }

  for (const id of allowed) {
    if (!seen.has(id)) {
      result.push(id);
    }
  }

  return result;
}

function normalizeHidden<T extends string>(raw: unknown, allowed: readonly T[]): T[] {
  const allowedSet = new Set<string>(allowed);
  const result: T[] = [];
  const seen = new Set<string>();

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && allowedSet.has(item) && !seen.has(item)) {
        result.push(item as T);
        seen.add(item);
      }
    }
  }

  // Always keep at least one item visible in each section
  if (result.length >= allowed.length) {
    return result.slice(0, allowed.length - 1);
  }

  return result;
}

function normalizeKpiStyles(raw: unknown): Partial<Record<DashboardKpiId, KpiWidgetStyle>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const colorSet = new Set<string>(ALL_KPI_COLORS);
  const surfaceSet = new Set<string>(ALL_KPI_SURFACES);
  const input = raw as Record<string, unknown>;
  const result: Partial<Record<DashboardKpiId, KpiWidgetStyle>> = {};

  for (const id of ALL_KPI_IDS) {
    const entry = input[id];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const color =
      typeof obj.color === 'string' && colorSet.has(obj.color)
        ? (obj.color as KpiColorTheme)
        : DEFAULT_KPI_STYLE.color;
    const surface =
      typeof obj.surface === 'string' && surfaceSet.has(obj.surface)
        ? (obj.surface as KpiSurfaceStyle)
        : DEFAULT_KPI_STYLE.surface;
    const showSparkline =
      typeof obj.showSparkline === 'boolean' ? obj.showSparkline : DEFAULT_KPI_STYLE.showSparkline;

    if (
      color !== DEFAULT_KPI_STYLE.color ||
      surface !== DEFAULT_KPI_STYLE.surface ||
      showSparkline !== DEFAULT_KPI_STYLE.showSparkline
    ) {
      result[id] = { color, surface, showSparkline };
    }
  }

  return result;
}

export function getEffectiveKpiStyle(
  kpiStyles: Partial<Record<DashboardKpiId, KpiWidgetStyle>>,
  id: DashboardKpiId
): KpiWidgetStyle {
  return kpiStyles[id] ? { ...kpiStyles[id]! } : { ...DEFAULT_KPI_STYLE };
}

export function isDefaultKpiStyle(style: KpiWidgetStyle | undefined): boolean {
  if (!style) return true;
  return (
    style.color === DEFAULT_KPI_STYLE.color &&
    style.surface === DEFAULT_KPI_STYLE.surface &&
    style.showSparkline === DEFAULT_KPI_STYLE.showSparkline
  );
}

export function updateKpiStyle(
  kpiStyles: Partial<Record<DashboardKpiId, KpiWidgetStyle>>,
  id: DashboardKpiId,
  patch: Partial<KpiWidgetStyle>
): Partial<Record<DashboardKpiId, KpiWidgetStyle>> {
  const current = getEffectiveKpiStyle(kpiStyles, id);
  const nextStyle: KpiWidgetStyle = {
    color: patch.color ?? current.color,
    surface: patch.surface ?? current.surface,
    showSparkline: patch.showSparkline ?? current.showSparkline,
  };
  const nextMap: Partial<Record<DashboardKpiId, KpiWidgetStyle>> = { ...kpiStyles };
  if (isDefaultKpiStyle(nextStyle)) {
    delete nextMap[id];
  } else {
    nextMap[id] = nextStyle;
  }
  return nextMap;
}

function normalizeKpiSizes(raw: unknown): Partial<Record<DashboardKpiId, KpiWidgetSize>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const allowed = new Set<string>(ALL_KPI_SIZES);
  const input = raw as Record<string, unknown>;
  const result: Partial<Record<DashboardKpiId, KpiWidgetSize>> = {};

  for (const id of ALL_KPI_IDS) {
    const val = input[id];
    if (typeof val === 'string' && allowed.has(val) && val !== 'standard') {
      result[id] = val as KpiWidgetSize;
    }
  }

  return result;
}

function normalizePanelSizes(
  raw: unknown
): Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const allowed = new Set<number>(ALL_PANEL_SIZES);
  const input = raw as Record<string, unknown>;
  const result: Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>> = {};

  for (const id of ALL_PANEL_IDS) {
    const val = input[id];
    if (typeof val === 'number' && allowed.has(val)) {
      result[id] = val as Exclude<PanelWidgetSize, 'auto'>;
    }
  }

  return result;
}

export function getEffectiveKpiSize(
  kpiSizes: Partial<Record<DashboardKpiId, KpiWidgetSize>>,
  id: DashboardKpiId
): KpiWidgetSize {
  return kpiSizes[id] ?? 'standard';
}

export function updateKpiSize(
  kpiSizes: Partial<Record<DashboardKpiId, KpiWidgetSize>>,
  id: DashboardKpiId,
  size: KpiWidgetSize
): Partial<Record<DashboardKpiId, KpiWidgetSize>> {
  const nextMap: Partial<Record<DashboardKpiId, KpiWidgetSize>> = { ...kpiSizes };
  if (size === 'standard') {
    delete nextMap[id];
  } else {
    nextMap[id] = size;
  }
  return nextMap;
}

export function getEffectivePanelSize(
  panelSizes: Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>>,
  id: DashboardPanelId
): PanelWidgetSize {
  return panelSizes[id] ?? 'auto';
}

export function updatePanelSize(
  panelSizes: Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>>,
  id: DashboardPanelId,
  size: PanelWidgetSize
): Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>> {
  const nextMap: Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>> = { ...panelSizes };
  if (size === 'auto') {
    delete nextMap[id];
  } else {
    nextMap[id] = size;
  }
  return nextMap;
}

export function sanitizeDashboardLayout(raw: unknown): DashboardLayout {
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return cloneDashboardLayout(DEFAULT_DASHBOARD_LAYOUT);
    try {
      candidate = JSON.parse(raw);
    } catch {
      return cloneDashboardLayout(DEFAULT_DASHBOARD_LAYOUT);
    }
  }

  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return cloneDashboardLayout(DEFAULT_DASHBOARD_LAYOUT);
  }

  const obj = candidate as Record<string, unknown>;
  const rawPanelOrder = Array.isArray(obj.panelOrder) ? obj.panelOrder : null;
  const panelOrder = normalizeOrder(obj.panelOrder, ALL_PANEL_IDS);
  if (rawPanelOrder && !rawPanelOrder.includes('expense_categories')) {
    const expIdx = panelOrder.indexOf('expense_categories');
    const distIdx = panelOrder.indexOf('distribution');
    if (expIdx !== -1 && distIdx !== -1 && expIdx > distIdx) {
      panelOrder.splice(expIdx, 1);
      panelOrder.splice(distIdx, 0, 'expense_categories');
    }
  }
  if (rawPanelOrder && !rawPanelOrder.includes('cashflow_chart')) {
    const cfIdx = panelOrder.indexOf('cashflow_chart');
    const insightsIdx = panelOrder.indexOf('spending_insights');
    if (cfIdx !== -1 && insightsIdx !== -1 && cfIdx > insightsIdx) {
      panelOrder.splice(cfIdx, 1);
      panelOrder.splice(insightsIdx, 0, 'cashflow_chart');
    }
  }

  return {
    kpiOrder: normalizeOrder(obj.kpiOrder, ALL_KPI_IDS),
    panelOrder,
    hiddenKpis: normalizeHidden(obj.hiddenKpis, ALL_KPI_IDS),
    hiddenPanels: normalizeHidden(obj.hiddenPanels, ALL_PANEL_IDS),
    kpiStyles: normalizeKpiStyles(obj.kpiStyles),
    kpiSizes: normalizeKpiSizes(obj.kpiSizes),
    panelSizes: normalizePanelSizes(obj.panelSizes),
  };
}

export function reorderIds<T extends string>(ids: readonly T[], fromId: T, toId: T): T[] {
  if (fromId === toId) return [...ids];
  const fromIdx = ids.indexOf(fromId);
  const toIdx = ids.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1) return [...ids];

  const next = [...ids];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function moveIdByOffset<T extends string>(ids: readonly T[], id: T, delta: -1 | 1): T[] {
  const idx = ids.indexOf(id);
  if (idx === -1) return [...ids];
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= ids.length) return [...ids];
  return reorderIds(ids, id, ids[targetIdx]);
}

export function toggleHiddenId<T extends string>(
  hidden: readonly T[],
  id: T,
  allIds: readonly T[]
): T[] {
  const isCurrentlyHidden = hidden.includes(id);
  if (isCurrentlyHidden) {
    return hidden.filter((item) => item !== id);
  }
  const visibleCount = allIds.length - hidden.length;
  if (visibleCount <= 1) {
    return [...hidden];
  }
  return [...hidden, id];
}

export function layoutsEqual(a: DashboardLayout, b: DashboardLayout): boolean {
  if (
    a.kpiOrder.length !== b.kpiOrder.length ||
    a.panelOrder.length !== b.panelOrder.length ||
    a.hiddenKpis.length !== b.hiddenKpis.length ||
    a.hiddenPanels.length !== b.hiddenPanels.length ||
    !a.kpiOrder.every((id, i) => id === b.kpiOrder[i]) ||
    !a.panelOrder.every((id, i) => id === b.panelOrder[i]) ||
    !a.hiddenKpis.every((id, i) => id === b.hiddenKpis[i]) ||
    !a.hiddenPanels.every((id, i) => id === b.hiddenPanels[i])
  ) {
    return false;
  }

  for (const id of ALL_KPI_IDS) {
    const sa = getEffectiveKpiStyle(a.kpiStyles, id);
    const sb = getEffectiveKpiStyle(b.kpiStyles, id);
    if (sa.color !== sb.color || sa.surface !== sb.surface || sa.showSparkline !== sb.showSparkline) {
      return false;
    }
    if (getEffectiveKpiSize(a.kpiSizes, id) !== getEffectiveKpiSize(b.kpiSizes, id)) {
      return false;
    }
  }

  for (const id of ALL_PANEL_IDS) {
    if (getEffectivePanelSize(a.panelSizes, id) !== getEffectivePanelSize(b.panelSizes, id)) {
      return false;
    }
  }

  return true;
}

export function resetKpiPreferences(layout: DashboardLayout): DashboardLayout {
  return {
    ...cloneDashboardLayout(layout),
    kpiOrder: [...ALL_KPI_IDS],
    hiddenKpis: [],
    kpiStyles: {},
    kpiSizes: {},
  };
}

export function resetPanelPreferences(layout: DashboardLayout): DashboardLayout {
  return {
    ...cloneDashboardLayout(layout),
    panelOrder: [...ALL_PANEL_IDS],
    hiddenPanels: [],
    panelSizes: {},
  };
}

export interface PanelPreviewCell {
  id: DashboardPanelId;
  span: number;
}

/**
 * Packs visible dashboard panels into 12-column wireframe rows matching the
 * exact CSS Grid auto-placement used on the live dashboard.
 */
export function getPanelPreviewRows(
  visiblePanels: readonly DashboardPanelId[],
  panelSizes?: Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>>
): PanelPreviewCell[][] {
  const rows: PanelPreviewCell[][] = [];
  let currentRow: PanelPreviewCell[] = [];
  let usedCols = 0;

  for (const id of visiblePanels) {
    const span = Math.min(12, Math.max(4, getPanelColSpan(id, visiblePanels, panelSizes)));
    if (currentRow.length > 0 && usedCols + span > 12) {
      rows.push(currentRow);
      currentRow = [];
      usedCols = 0;
    }
    currentRow.push({ id, span });
    usedCols += span;
    if (usedCols >= 12) {
      rows.push(currentRow);
      currentRow = [];
      usedCols = 0;
    }
  }

  if (currentRow.length > 0) {
    rows.push(currentRow);
  }
  return rows;
}

export interface ResolvedKpiTheme {
  isInverted: boolean;
  containerClass: string;
  labelClass: string;
  mutedClass: string;
  iconClass: string;
  dividerClass: string;
  gripClass: string;
  controlButtonClass: string;
  deltaPositiveClass: string;
  deltaNegativeClass: string;
  accentBarClass: string | null;
  sparkPositiveHex: string;
  sparkNegativeHex: string;
}

const SOLID_COLOR_CLASSES: Record<Exclude<KpiColorTheme, 'default'>, string> = {
  obsidian: 'bg-[#171717] dark:bg-[#191919] text-white border-[#262626] dark:border-[#303030]',
  emerald: 'bg-[#186F50] dark:bg-[#145B42] text-white border-[#186F50] dark:border-[#247D5C]',
  cobalt: 'bg-[#1E40AF] dark:bg-[#1E3A8A] text-white border-[#1E40AF] dark:border-[#2563EB]',
  amber: 'bg-[#8F590A] dark:bg-[#7A4B08] text-white border-[#8F590A] dark:border-[#B47719]',
  rose: 'bg-[#9E2A2B] dark:bg-[#822324] text-white border-[#9E2A2B] dark:border-[#C03E3F]',
  violet: 'bg-[#5444AA] dark:bg-[#463791] text-white border-[#5444AA] dark:border-[#6F5EC9]',
};

const TINTED_COLOR_CLASSES: Record<Exclude<KpiColorTheme, 'default'>, string> = {
  obsidian: 'bg-[#E9E9E5] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5] border-[#D0D0CB] dark:border-[#3E3E3E]',
  emerald: 'bg-[#ECF7F2] dark:bg-[#132620] text-[#171717] dark:text-[#F5F5F5] border-[#B7E1D0] dark:border-[#234C3E]',
  cobalt: 'bg-[#EEF3FD] dark:bg-[#131E33] text-[#171717] dark:text-[#F5F5F5] border-[#C2D4F8] dark:border-[#253C63]',
  amber: 'bg-[#FBF5E8] dark:bg-[#292114] text-[#171717] dark:text-[#F5F5F5] border-[#EBD5A7] dark:border-[#533F20]',
  rose: 'bg-[#FCEDED] dark:bg-[#2A1718] text-[#171717] dark:text-[#F5F5F5] border-[#F0C4C4] dark:border-[#54292B]',
  violet: 'bg-[#F3F1FC] dark:bg-[#1F1B33] text-[#171717] dark:text-[#F5F5F5] border-[#D2CAF4] dark:border-[#3B3361]',
};

const ACCENT_BORDER_CLASSES: Record<Exclude<KpiColorTheme, 'default'>, string> = {
  obsidian: 'border-[#171717]/30 dark:border-white/30',
  emerald: 'border-[#186F50]/40 dark:border-[#54C99A]/40',
  cobalt: 'border-[#1E40AF]/35 dark:border-[#60A5FA]/40',
  amber: 'border-[#92600A]/35 dark:border-[#E6BD72]/40',
  rose: 'border-[#A62B2B]/35 dark:border-[#F07878]/40',
  violet: 'border-[#5B4BB7]/35 dark:border-[#A78BFA]/40',
};

const ACCENT_BAR_CLASSES: Record<Exclude<KpiColorTheme, 'default'>, string> = {
  obsidian: 'bg-[#171717] dark:bg-[#F5F5F5]',
  emerald: 'bg-[#186F50] dark:bg-[#54C99A]',
  cobalt: 'bg-[#1E40AF] dark:bg-[#60A5FA]',
  amber: 'bg-[#92600A] dark:bg-[#E6BD72]',
  rose: 'bg-[#A62B2B] dark:bg-[#F07878]',
  violet: 'bg-[#5B4BB7] dark:bg-[#A78BFA]',
};

const LIGHT_ACCENT_HEX: Record<Exclude<KpiColorTheme, 'default'>, string> = {
  obsidian: '#171717',
  emerald: '#186F50',
  cobalt: '#1E40AF',
  amber: '#92600A',
  rose: '#A62B2B',
  violet: '#5B4BB7',
};

const LIGHT_ACCENT_TEXT: Record<Exclude<KpiColorTheme, 'default'>, string> = {
  obsidian: 'text-[#171717] dark:text-[#F5F5F5]',
  emerald: 'text-[#186F50] dark:text-[#54C99A]',
  cobalt: 'text-[#1E40AF] dark:text-[#60A5FA]',
  amber: 'text-[#8F590A] dark:text-[#E6BD72]',
  rose: 'text-[#9E2A2B] dark:text-[#F07878]',
  violet: 'text-[#5444AA] dark:text-[#A78BFA]',
};

export function resolveKpiTheme(
  cardId: DashboardKpiId,
  style: KpiWidgetStyle | undefined
): ResolvedKpiTheme {
  const effective = style ?? DEFAULT_KPI_STYLE;
  const resolvedColor: Exclude<KpiColorTheme, 'default'> | 'default' =
    effective.color === 'default'
      ? cardId === 'assets'
        ? 'obsidian'
        : 'default'
      : effective.color;

  const isFeaturedAuto = effective.color === 'default' && cardId === 'assets' && effective.surface === 'clean';
  const isSolid = effective.surface === 'solid' || isFeaturedAuto;

  if (isSolid && resolvedColor !== 'default') {
    const isDarkObsidian = resolvedColor === 'obsidian';
    return {
      isInverted: true,
      containerClass: SOLID_COLOR_CLASSES[resolvedColor],
      labelClass: 'text-white/80',
      mutedClass: 'text-white/75',
      iconClass: 'text-white/75',
      dividerClass: 'border-white/15 text-white/90',
      gripClass: isDarkObsidian ? 'text-[#54C99A]' : 'text-white',
      controlButtonClass: 'hover:bg-white/15 text-white',
      deltaPositiveClass: isDarkObsidian ? 'text-[#54C99A]' : 'text-white',
      deltaNegativeClass: isDarkObsidian ? 'text-[#F6A5A5]' : 'text-white',
      accentBarClass: null,
      sparkPositiveHex: isDarkObsidian ? '#54C99A' : '#FFFFFF',
      sparkNegativeHex: isDarkObsidian ? '#F07878' : 'rgba(255,255,255,0.85)',
    };
  }

  // Fallback for "solid" on a non-featured card with color === 'default'
  if (effective.surface === 'solid' && resolvedColor === 'default') {
    return {
      isInverted: true,
      containerClass: SOLID_COLOR_CLASSES.obsidian,
      labelClass: 'text-white/80',
      mutedClass: 'text-white/75',
      iconClass: 'text-white/75',
      dividerClass: 'border-white/15 text-white/90',
      gripClass: 'text-[#54C99A]',
      controlButtonClass: 'hover:bg-white/15 text-white',
      deltaPositiveClass: 'text-[#54C99A]',
      deltaNegativeClass: 'text-[#F6A5A5]',
      accentBarClass: null,
      sparkPositiveHex: '#54C99A',
      sparkNegativeHex: '#F07878',
    };
  }

  const baseColor = resolvedColor === 'default' ? null : resolvedColor;

  if (effective.surface === 'tinted' && baseColor) {
    return {
      isInverted: false,
      containerClass: TINTED_COLOR_CLASSES[baseColor],
      labelClass: LIGHT_ACCENT_TEXT[baseColor],
      mutedClass: 'text-[#555555] dark:text-[#B5B5B5]',
      iconClass: LIGHT_ACCENT_TEXT[baseColor],
      dividerClass: 'border-[#171717]/10 dark:border-white/12 text-[#333333] dark:text-[#D4D4D4]',
      gripClass: LIGHT_ACCENT_TEXT[baseColor],
      controlButtonClass: 'hover:bg-black/8 dark:hover:bg-white/12 text-[#171717] dark:text-[#F5F5F5]',
      deltaPositiveClass: 'text-[#186F50] dark:text-[#54C99A]',
      deltaNegativeClass: 'text-[#B83232] dark:text-[#F07878]',
      accentBarClass: null,
      sparkPositiveHex: LIGHT_ACCENT_HEX[baseColor],
      sparkNegativeHex: '#B83232',
    };
  }

  if (effective.surface === 'accent-bar') {
    const barColor = baseColor ?? 'emerald';
    return {
      isInverted: false,
      containerClass: `bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] ${
        baseColor ? ACCENT_BORDER_CLASSES[baseColor] : 'border-[#E6E6E3] dark:border-[#303030]'
      } hover:border-[#171717]/30 dark:hover:border-white/25`,
      labelClass: baseColor ? LIGHT_ACCENT_TEXT[baseColor] : 'text-[#636363] dark:text-[#A3A3A3]',
      mutedClass: 'text-[#636363] dark:text-[#A3A3A3]',
      iconClass: baseColor ? LIGHT_ACCENT_TEXT[baseColor] : 'text-[#636363] dark:text-[#A3A3A3]',
      dividerClass: 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]',
      gripClass: LIGHT_ACCENT_TEXT[barColor],
      controlButtonClass: 'hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] text-[#171717] dark:text-[#F5F5F5]',
      deltaPositiveClass: 'text-[#186F50] dark:text-[#54C99A]',
      deltaNegativeClass: 'text-[#B83232] dark:text-[#F07878]',
      accentBarClass: ACCENT_BAR_CLASSES[barColor],
      sparkPositiveHex: LIGHT_ACCENT_HEX[barColor],
      sparkNegativeHex: '#B83232',
    };
  }

  // Clean style (with optional colored label/spark accent when user picks a color)
  return {
    isInverted: false,
    containerClass: `bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] ${
      baseColor ? ACCENT_BORDER_CLASSES[baseColor] : 'border-[#E6E6E3] dark:border-[#303030]'
    } hover:border-[#171717]/30 dark:hover:border-white/25`,
    labelClass: baseColor ? LIGHT_ACCENT_TEXT[baseColor] : 'text-[#636363] dark:text-[#A3A3A3]',
    mutedClass: 'text-[#636363] dark:text-[#A3A3A3]',
    iconClass: baseColor ? LIGHT_ACCENT_TEXT[baseColor] : 'text-[#636363] dark:text-[#A3A3A3]',
    dividerClass: 'border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3]',
    gripClass: baseColor ? LIGHT_ACCENT_TEXT[baseColor] : 'text-[#186F50] dark:text-[#54C99A]',
    controlButtonClass: 'hover:bg-[#E9E9E5] dark:hover:bg-[#2A2A2A] text-[#171717] dark:text-[#F5F5F5]',
    deltaPositiveClass: 'text-[#186F50] dark:text-[#54C99A]',
    deltaNegativeClass: 'text-[#B83232] dark:text-[#F07878]',
    accentBarClass: null,
    sparkPositiveHex: baseColor ? LIGHT_ACCENT_HEX[baseColor] : '#186F50',
    sparkNegativeHex: '#B83232',
  };
}

/**
 * Computes balanced 12-column spans for visible analytics panels,
 * honoring explicit per-panel user sizes while keeping adjacent pairs harmonious.
 */
export function getPanelColSpan(
  panelId: DashboardPanelId,
  visiblePanels: readonly DashboardPanelId[],
  panelSizes?: Partial<Record<DashboardPanelId, Exclude<PanelWidgetSize, 'auto'>>>
): number {
  const explicit = panelSizes?.[panelId];
  if (explicit) return explicit;

  if (FULL_WIDTH_PANELS.has(panelId)) return 12;

  // Segment visible panels into contiguous runs split by default full-width panels
  // so adjacent pairs always balance to 12 columns with zero orphan half-rows.
  let segmentStart = 0;
  let segmentEnd = visiblePanels.length;
  const rawIdx = visiblePanels.indexOf(panelId);
  if (rawIdx === -1) return 6;

  for (let i = rawIdx - 1; i >= 0; i--) {
    const id = visiblePanels[i];
    if (FULL_WIDTH_PANELS.has(id) && !panelSizes?.[id]) {
      segmentStart = i + 1;
      break;
    }
  }
  for (let i = rawIdx + 1; i < visiblePanels.length; i++) {
    const id = visiblePanels[i];
    if (FULL_WIDTH_PANELS.has(id) && !panelSizes?.[id]) {
      segmentEnd = i;
      break;
    }
  }

  const segment = visiblePanels.slice(segmentStart, segmentEnd);
  const idx = rawIdx - segmentStart;

  const isLastUnpaired = segment.length % 2 === 1 && idx === segment.length - 1;
  if (isLastUnpaired) {
    const prev = idx > 0 ? segment[idx - 1] : undefined;
    const prevExplicit = prev ? panelSizes?.[prev] : undefined;
    if (prevExplicit && prevExplicit < 12) {
      return Math.max(4, 12 - prevExplicit);
    }
    return 12;
  }

  const pairStart = idx % 2 === 0 ? idx : idx - 1;
  const first = segment[pairStart];
  const second = segment[pairStart + 1];
  if (!second) return 12;

  const siblingId = first === panelId ? second : first;
  const siblingExplicit = panelSizes?.[siblingId];
  if (siblingExplicit === 12) return 12;
  if (siblingExplicit && siblingExplicit < 12) {
    return 12 - siblingExplicit;
  }

  const firstCompact = COMPACT_PANELS.has(first);
  const secondCompact = COMPACT_PANELS.has(second);

  if (firstCompact && secondCompact) return 6;
  if (!firstCompact && !secondCompact) return 6;
  return COMPACT_PANELS.has(panelId) ? 5 : 7;
}

export function getKpiGridClass(
  visibleIds: readonly DashboardKpiId[],
  kpiSizes?: Partial<Record<DashboardKpiId, KpiWidgetSize>>
): string {
  const hasWideCard = visibleIds.some((id) => kpiSizes?.[id] === 'wide');
  const hasCustomSize = visibleIds.some((id) => {
    const sz = kpiSizes?.[id];
    return sz === 'compact' || sz === 'wide';
  });
  const alignClass = hasCustomSize ? 'items-start' : 'items-stretch';
  if (hasWideCard) {
    return `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-10 gap-4 ${alignClass}`;
  }
  const visibleCount = visibleIds.length;
  if (visibleCount <= 1) return `grid grid-cols-1 gap-4 ${alignClass}`;
  if (visibleCount === 2) return `grid grid-cols-1 sm:grid-cols-2 gap-4 ${alignClass}`;
  if (visibleCount === 3) return `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 ${alignClass}`;
  if (visibleCount === 4) return `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 ${alignClass}`;
  return `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 ${alignClass}`;
}

export function getKpiWrapperSpanClass(
  size: KpiWidgetSize,
  hasWideCard: boolean
): string {
  if (!hasWideCard) return '';
  return size === 'wide' ? 'sm:col-span-2 lg:col-span-4' : 'lg:col-span-2';
}

export function getDashboardLayoutStorageKey(userId: number | undefined): string {
  return `aurelis_dashboard_layout_v1:${userId ?? 'anon'}`;
}

export function readStoredDashboardLayout(userId: number | undefined, serverJson?: string): DashboardLayout {
  if (serverJson && serverJson.trim()) {
    return sanitizeDashboardLayout(serverJson);
  }
  if (typeof window === 'undefined') {
    return cloneDashboardLayout(DEFAULT_DASHBOARD_LAYOUT);
  }
  try {
    const raw = window.localStorage.getItem(getDashboardLayoutStorageKey(userId));
    if (raw) return sanitizeDashboardLayout(raw);
  } catch {
    // Ignore storage read restrictions
  }
  return cloneDashboardLayout(DEFAULT_DASHBOARD_LAYOUT);
}

export function writeStoredDashboardLayout(userId: number | undefined, layout: DashboardLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getDashboardLayoutStorageKey(userId), JSON.stringify(sanitizeDashboardLayout(layout)));
  } catch {
    // Ignore storage write restrictions
  }
}
