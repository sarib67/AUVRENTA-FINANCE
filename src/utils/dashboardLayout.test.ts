import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_KPI_IDS,
  ALL_PANEL_IDS,
  DASHBOARD_PRESETS,
  DEFAULT_DASHBOARD_LAYOUT,
  DEFAULT_KPI_STYLE,
  KPI_DESCRIPTIONS,
  KPI_LABELS,
  PANEL_CATEGORY_MAP,
  PANEL_DESCRIPTIONS,
  cloneDashboardLayout,
  getActivePresetId,
  getDashboardPresetById,
  getEffectiveKpiSize,
  getEffectivePanelSize,
  getKpiGridClass,
  getKpiWrapperSpanClass,
  getPanelColSpan,
  getPanelPreviewRows,
  layoutsEqual,
  moveIdByOffset,
  reorderIds,
  resetKpiPreferences,
  resetPanelPreferences,
  resolveKpiTheme,
  sanitizeDashboardLayout,
  toggleHiddenId,
  updateKpiSize,
  updateKpiStyle,
  updatePanelSize,
  type DashboardLayout,
} from './dashboardLayout.ts';

describe('Dashboard widget layout helpers', () => {
  it('returns default layout for empty, invalid, or malformed inputs', () => {
    assert.ok(layoutsEqual(sanitizeDashboardLayout(''), DEFAULT_DASHBOARD_LAYOUT));
    assert.ok(layoutsEqual(sanitizeDashboardLayout('{bad-json'), DEFAULT_DASHBOARD_LAYOUT));
    assert.ok(layoutsEqual(sanitizeDashboardLayout(null), DEFAULT_DASHBOARD_LAYOUT));
    assert.ok(layoutsEqual(sanitizeDashboardLayout([]), DEFAULT_DASHBOARD_LAYOUT));
  });

  it('deduplicates, removes unknown IDs, and appends missing default widgets', () => {
    const sanitized = sanitizeDashboardLayout(
      JSON.stringify({
        kpiOrder: ['cashflow', 'unknown_kpi', 'cashflow', 'assets'],
        panelOrder: ['recent_activity', 'bad_panel'],
        hiddenKpis: ['profit', 'profit', 'nope'],
        hiddenPanels: [...ALL_PANEL_IDS],
      })
    );

    assert.deepEqual(sanitized.kpiOrder, ['cashflow', 'assets', 'revenue', 'expenses', 'profit']);
    assert.deepEqual(sanitized.panelOrder, ['recent_activity', 'performance', 'revenue_chart', 'cashflow_chart', 'spending_insights', 'expense_categories', 'distribution', 'gmail_sync']);
    assert.deepEqual(sanitized.hiddenKpis, ['profit']);
    // Must keep at least one panel visible
    assert.equal(sanitized.hiddenPanels.length, ALL_PANEL_IDS.length - 1);

    // Legacy 6-panel layout without expense_categories or cashflow_chart migrates both cleanly
    const legacy6 = sanitizeDashboardLayout(
      JSON.stringify({
        panelOrder: ['performance', 'revenue_chart', 'spending_insights', 'distribution', 'recent_activity', 'gmail_sync'],
      })
    );
    assert.deepEqual(legacy6.panelOrder, [...ALL_PANEL_IDS]);

    // Legacy 7-panel layout without cashflow_chart places it before spending_insights
    const legacy7 = sanitizeDashboardLayout(
      JSON.stringify({
        panelOrder: ['performance', 'revenue_chart', 'spending_insights', 'expense_categories', 'distribution', 'recent_activity', 'gmail_sync'],
      })
    );
    assert.deepEqual(legacy7.panelOrder, [...ALL_PANEL_IDS]);
  });

  it('reorders and nudges widget IDs without mutating original arrays', () => {
    const original = [...ALL_KPI_IDS];
    const reordered = reorderIds(original, 'cashflow', 'assets');
    assert.deepEqual(reordered, ['cashflow', 'assets', 'revenue', 'expenses', 'profit']);
    assert.deepEqual(original, [...ALL_KPI_IDS]);

    assert.deepEqual(moveIdByOffset(original, 'assets', -1), original);
    assert.deepEqual(moveIdByOffset(original, 'cashflow', 1), original);
    assert.deepEqual(moveIdByOffset(original, 'revenue', 1), ['assets', 'expenses', 'revenue', 'profit', 'cashflow']);
  });

  it('refuses to hide the final visible widget in a section', () => {
    const hiddenFour = ['assets', 'revenue', 'expenses', 'profit'] as const;
    const attempted = toggleHiddenId(hiddenFour, 'cashflow', ALL_KPI_IDS);
    assert.deepEqual(attempted, [...hiddenFour]);

    const restored = toggleHiddenId(hiddenFour, 'revenue', ALL_KPI_IDS);
    assert.deepEqual(restored, ['assets', 'expenses', 'profit']);
  });

  it('balances 12-column analytics panel spans cleanly for all pair combinations', () => {
    // Default compact+wide pairs separated by full-width spending_insights and trailing full-width gmail_sync
    assert.equal(getPanelColSpan('performance', ALL_PANEL_IDS), 5);
    assert.equal(getPanelColSpan('revenue_chart', ALL_PANEL_IDS), 7);
    assert.equal(getPanelColSpan('cashflow_chart', ALL_PANEL_IDS), 12);
    assert.equal(getPanelColSpan('spending_insights', ALL_PANEL_IDS), 12);
    assert.equal(getPanelColSpan('expense_categories', ALL_PANEL_IDS), 6);
    assert.equal(getPanelColSpan('distribution', ALL_PANEL_IDS), 6);
    assert.equal(getPanelColSpan('recent_activity', ALL_PANEL_IDS), 12);
    assert.equal(getPanelColSpan('gmail_sync', ALL_PANEL_IDS), 12);

    // Two compact panels side-by-side split evenly
    const compactPair = ['performance', 'distribution', 'revenue_chart', 'recent_activity'] as const;
    assert.equal(getPanelColSpan('performance', compactPair), 6);
    assert.equal(getPanelColSpan('distribution', compactPair), 6);
    assert.equal(getPanelColSpan('revenue_chart', compactPair), 6);
    assert.equal(getPanelColSpan('recent_activity', compactPair), 6);

    // Single trailing panel stretches full width
    const oddList = ['performance', 'revenue_chart', 'recent_activity'] as const;
    assert.equal(getPanelColSpan('recent_activity', oddList), 12);
  });

  it('sanitizes per-widget color, surface style, and sparkline preferences strictly', () => {
    const sanitized = sanitizeDashboardLayout({
      kpiStyles: {
        revenue: { color: 'emerald', surface: 'solid', showSparkline: false },
        expenses: { color: 'neon-invalid', surface: 'glass-invalid', showSparkline: 'nope' },
        profit: { color: 'default', surface: 'clean', showSparkline: true },
        unknown_widget: { color: 'rose', surface: 'tinted', showSparkline: false },
      },
    });

    assert.deepEqual(sanitized.kpiStyles.revenue, {
      color: 'emerald',
      surface: 'solid',
      showSparkline: false,
    });
    // Invalid defaults collapse cleanly so layout JSON stays minimal
    assert.equal(sanitized.kpiStyles.expenses, undefined);
    assert.equal(sanitized.kpiStyles.profit, undefined);
    assert.equal((sanitized.kpiStyles as Record<string, unknown>).unknown_widget, undefined);
  });

  it('updates and resets widget styles and compares layouts including styles', () => {
    const styles1 = updateKpiStyle({}, 'cashflow', { color: 'cobalt', surface: 'tinted' });
    assert.deepEqual(styles1.cashflow, { color: 'cobalt', surface: 'tinted', showSparkline: true });

    const layoutWithStyle = { ...DEFAULT_DASHBOARD_LAYOUT, kpiStyles: styles1 };
    assert.equal(layoutsEqual(layoutWithStyle, DEFAULT_DASHBOARD_LAYOUT), false);

    const resetStyles = updateKpiStyle(styles1, 'cashflow', DEFAULT_KPI_STYLE);
    assert.equal(resetStyles.cashflow, undefined);
    assert.equal(layoutsEqual({ ...DEFAULT_DASHBOARD_LAYOUT, kpiStyles: resetStyles }, DEFAULT_DASHBOARD_LAYOUT), true);
  });

  it('resolves distinct high-contrast themes for solid, tinted, accent-bar, and clean styles', () => {
    const autoAssets = resolveKpiTheme('assets', undefined);
    assert.equal(autoAssets.isInverted, true);

    const autoRevenue = resolveKpiTheme('revenue', undefined);
    assert.equal(autoRevenue.isInverted, false);
    assert.equal(autoRevenue.accentBarClass, null);

    const emeraldSolid = resolveKpiTheme('revenue', { color: 'emerald', surface: 'solid', showSparkline: true });
    assert.equal(emeraldSolid.isInverted, true);
    assert.match(emeraldSolid.containerClass, /#186F50/);

    const cobaltTinted = resolveKpiTheme('profit', { color: 'cobalt', surface: 'tinted', showSparkline: true });
    assert.equal(cobaltTinted.isInverted, false);
    assert.match(cobaltTinted.containerClass, /#EEF3FD/);

    const amberBar = resolveKpiTheme('expenses', { color: 'amber', surface: 'accent-bar', showSparkline: false });
    assert.ok(amberBar.accentBarClass);
    assert.match(amberBar.accentBarClass!, /#92600A/);
  });

  it('defines valid, compact, uniquely identifiable preset dashboard layouts', () => {
    const requiredIds = ['default', 'executive_treasury', 'risk_monitor', 'personal_wealth'] as const;
    for (const id of requiredIds) {
      const preset = getDashboardPresetById(id);
      assert.ok(preset, `missing preset ${id}`);

      const sanitized = sanitizeDashboardLayout(JSON.stringify(preset.layout));
      assert.ok(layoutsEqual(sanitized, preset.layout), `preset ${id} drifted after sanitization`);
      assert.ok(JSON.stringify(sanitized).length < 1500, `preset ${id} exceeds API byte limit`);
      assert.ok(preset.layout.hiddenKpis.length < ALL_KPI_IDS.length);
      assert.ok(preset.layout.hiddenPanels.length < ALL_PANEL_IDS.length);
      assert.equal(getActivePresetId(cloneDashboardLayout(preset.layout)), id);
    }

    assert.equal(DASHBOARD_PRESETS.length, 4);
    assert.equal(
      getActivePresetId({
        ...DEFAULT_DASHBOARD_LAYOUT,
        kpiOrder: reorderIds(ALL_KPI_IDS, 'revenue', 'assets'),
      }),
      null
    );
  });

  it('sanitizes and updates KPI and analytics panel sizes with auto-pair balancing', () => {
    const sanitized = sanitizeDashboardLayout({
      kpiSizes: {
        assets: 'wide',
        revenue: 'compact',
        expenses: 'standard',
        profit: 'mega-invalid',
        fake_kpi: 'wide',
      },
      panelSizes: {
        performance: 4,
        revenue_chart: 8,
        distribution: 12,
        recent_activity: 99,
      },
    });

    assert.deepEqual(sanitized.kpiSizes, { assets: 'wide', revenue: 'compact' });
    assert.deepEqual(sanitized.panelSizes, { performance: 4, revenue_chart: 8, distribution: 12 });

    // Panel auto neighbor complements an explicit 4-col sibling to 8 cols
    const pairedAuto = getPanelColSpan('revenue_chart', ALL_PANEL_IDS, { performance: 4 });
    assert.equal(pairedAuto, 8);

    // Explicit panel size overrides automatic sizing
    assert.equal(getPanelColSpan('performance', ALL_PANEL_IDS, { performance: 12 }), 12);

    // KPI size update toggles grid class cleanly when a wide or compact widget exists
    assert.match(getKpiGridClass(ALL_KPI_IDS, {}), /items-stretch/);
    const compactSizes = updateKpiSize({}, 'revenue', 'compact');
    assert.match(getKpiGridClass(ALL_KPI_IDS, compactSizes), /items-start/);
    const wideSizes = updateKpiSize({}, 'assets', 'wide');
    assert.equal(getEffectiveKpiSize(wideSizes, 'assets'), 'wide');
    assert.match(getKpiGridClass(ALL_KPI_IDS, wideSizes), /lg:grid-cols-10/);
    assert.match(getKpiGridClass(ALL_KPI_IDS, wideSizes), /items-start/);
    assert.match(getKpiWrapperSpanClass('wide', true), /lg:col-span-4/);
    assert.match(getKpiWrapperSpanClass('standard', true), /lg:col-span-2/);

    // Resetting to standard / auto collapses entries cleanly
    const backToStd = updateKpiSize(wideSizes, 'assets', 'standard');
    assert.deepEqual(backToStd, {});
    const panelSized = updatePanelSize({}, 'revenue_chart', 12);
    assert.equal(getEffectivePanelSize(panelSized, 'revenue_chart'), 12);
    assert.deepEqual(updatePanelSize(panelSized, 'revenue_chart', 'auto'), {});

    assert.equal(layoutsEqual({ ...DEFAULT_DASHBOARD_LAYOUT, kpiSizes: wideSizes }, DEFAULT_DASHBOARD_LAYOUT), false);
    assert.equal(layoutsEqual({ ...DEFAULT_DASHBOARD_LAYOUT, panelSizes: panelSized }, DEFAULT_DASHBOARD_LAYOUT), false);
  });

  it('resets KPI order, visibility, styles, and sizes without discarding panel customization', () => {
    for (const id of ALL_KPI_IDS) {
      assert.ok(KPI_LABELS[id]);
      assert.ok(KPI_DESCRIPTIONS[id].length > 10);
    }

    const custom: DashboardLayout = {
      kpiOrder: ['cashflow', 'profit', 'expenses', 'revenue', 'assets'],
      panelOrder: ['recent_activity', 'performance', 'revenue_chart', 'cashflow_chart', 'spending_insights', 'expense_categories', 'distribution', 'gmail_sync'],
      hiddenKpis: ['expenses'],
      hiddenPanels: ['gmail_sync'],
      kpiStyles: { cashflow: { color: 'emerald', surface: 'solid', showSparkline: false } },
      kpiSizes: { cashflow: 'wide' },
      panelSizes: { performance: 4 },
    };

    const reset = resetKpiPreferences(custom);
    assert.deepEqual(reset.kpiOrder, [...ALL_KPI_IDS]);
    assert.deepEqual(reset.hiddenKpis, []);
    assert.deepEqual(reset.kpiStyles, {});
    assert.deepEqual(reset.kpiSizes, {});
    // Panels must stay intact
    assert.deepEqual(reset.panelOrder, custom.panelOrder);
    assert.deepEqual(reset.hiddenPanels, custom.hiddenPanels);
    assert.deepEqual(reset.panelSizes, custom.panelSizes);
  });

  it('resets only panel preferences without modifying KPI settings', () => {
    const custom: DashboardLayout = {
      kpiOrder: ['cashflow', 'assets', 'revenue', 'profit', 'expenses'],
      panelOrder: ['gmail_sync', 'distribution', 'revenue_chart', 'performance', 'cashflow_chart', 'spending_insights', 'expense_categories', 'recent_activity'],
      hiddenKpis: ['expenses'],
      hiddenPanels: ['gmail_sync', 'recent_activity'],
      kpiStyles: { cashflow: { color: 'emerald', surface: 'solid', showSparkline: true } },
      kpiSizes: { cashflow: 'wide' },
      panelSizes: { revenue_chart: 8, performance: 4 },
    };

    const reset = resetPanelPreferences(custom);
    assert.deepEqual(reset.panelOrder, [...ALL_PANEL_IDS]);
    assert.deepEqual(reset.hiddenPanels, []);
    assert.deepEqual(reset.panelSizes, {});
    // KPI settings remain untouched
    assert.deepEqual(reset.kpiOrder, custom.kpiOrder);
    assert.deepEqual(reset.hiddenKpis, custom.hiddenKpis);
    assert.deepEqual(reset.kpiStyles, custom.kpiStyles);
    assert.deepEqual(reset.kpiSizes, custom.kpiSizes);
  });

  it('packs visible panels into 12-column preview rows and defines metadata for all panels', () => {
    for (const id of ALL_PANEL_IDS) {
      assert.ok(PANEL_DESCRIPTIONS[id].length > 10);
      assert.ok(PANEL_CATEGORY_MAP[id] === 'chart' || PANEL_CATEGORY_MAP[id] === 'activity');
    }

    const rows = getPanelPreviewRows(
      ['revenue_chart', 'performance', 'cashflow_chart', 'expense_categories', 'distribution'],
      { revenue_chart: 8, performance: 4 }
    );
    assert.deepEqual(rows, [
      [
        { id: 'revenue_chart', span: 8 },
        { id: 'performance', span: 4 },
      ],
      [{ id: 'cashflow_chart', span: 12 }],
      [
        { id: 'expense_categories', span: 6 },
        { id: 'distribution', span: 6 },
      ],
    ]);
  });
});
