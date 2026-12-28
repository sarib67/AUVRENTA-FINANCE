export interface RawExpenseCategory {
  category: string;
  amount_cents: number;
}

export interface ExpenseDonutSlice {
  category: string;
  amountCents: number;
  percentage: number;
  formattedShare: string;
  lightColor: string;
  darkColor: string;
  isOtherGroup?: boolean;
  groupedCategories?: string[];
}

export interface ExpenseDonutModel {
  slices: ExpenseDonutSlice[];
  totalCents: number;
  categoryCount: number;
  topCategory: ExpenseDonutSlice | null;
}

export const EXPENSE_DONUT_PALETTE_LIGHT = [
  '#171717', // Obsidian Ink
  '#A58A60', // Aurelis Warm Bronze
  '#186F50', // Deep Emerald
  '#2B5B9E', // Executive Cobalt
  '#C84B4B', // Editorial Crimson
  '#6B7280', // Cool Slate
] as const;

export const EXPENSE_DONUT_PALETTE_DARK = [
  '#F5F5F5', // Soft Ivory
  '#B69B70', // Burnished Gold
  '#54C99A', // Mint Emerald
  '#60A5FA', // Sky Cobalt
  '#F07878', // Warm Coral
  '#929292', // Muted Ash
] as const;

export function formatExpenseShare(percentage: number): string {
  if (!Number.isFinite(percentage) || percentage <= 0) return '0%';
  if (percentage < 1) return '<1%';
  if (percentage >= 99.95) return '100%';
  return `${percentage.toFixed(1)}%`;
}

export function normalizeExpenseCategoryLabel(category: string): string {
  const trimmed = (category || '').trim();
  return trimmed.length > 0 ? trimmed : 'Uncategorized';
}

/**
 * Normalizes, merges, sorts, and builds clean Recharts donut slices from
 * raw expense category ledger totals. Caps visible slices at `maxSlices`
 * by grouping trailing categories into an "Other" bucket while preserving
 * exact total spend and category counts.
 */
export function buildExpenseDonutModel(
  rawCategories: readonly RawExpenseCategory[],
  maxSlices = 5
): ExpenseDonutModel {
  const safeMax = Math.max(2, Math.floor(maxSlices));
  const merged = new Map<string, { category: string; amountCents: number }>();

  for (const item of rawCategories) {
    if (!item || typeof item.amount_cents !== 'number' || !Number.isFinite(item.amount_cents)) {
      continue;
    }
    const cents = Math.round(item.amount_cents);
    if (cents <= 0) continue;

    const label = normalizeExpenseCategoryLabel(item.category);
    const key = label.toLowerCase();
    const existing = merged.get(key);
    if (existing) {
      existing.amountCents += cents;
    } else {
      merged.set(key, { category: label, amountCents: cents });
    }
  }

  const sorted = Array.from(merged.values()).sort((a, b) => {
    if (b.amountCents !== a.amountCents) return b.amountCents - a.amountCents;
    return a.category.localeCompare(b.category);
  });

  if (sorted.length === 0) {
    return {
      slices: [],
      totalCents: 0,
      categoryCount: 0,
      topCategory: null,
    };
  }

  const totalCents = sorted.reduce((sum, entry) => sum + entry.amountCents, 0);
  const categoryCount = sorted.length;

  let groupedEntries: Array<{
    category: string;
    amountCents: number;
    isOtherGroup?: boolean;
    groupedCategories?: string[];
  }>;

  if (sorted.length <= safeMax) {
    groupedEntries = sorted;
  } else {
    const headCount = safeMax - 1;
    const head = sorted.slice(0, headCount);
    const tail = sorted.slice(headCount);
    const tailCents = tail.reduce((sum, entry) => sum + entry.amountCents, 0);
    groupedEntries = [
      ...head,
      {
        category: 'Other',
        amountCents: tailCents,
        isOtherGroup: true,
        groupedCategories: tail.map((t) => t.category),
      },
    ];
  }

  const slices: ExpenseDonutSlice[] = groupedEntries.map((entry, idx) => {
    const percentage = totalCents > 0 ? (entry.amountCents / totalCents) * 100 : 0;
    const lightColor = entry.isOtherGroup
      ? EXPENSE_DONUT_PALETTE_LIGHT[EXPENSE_DONUT_PALETTE_LIGHT.length - 1]
      : EXPENSE_DONUT_PALETTE_LIGHT[idx % (EXPENSE_DONUT_PALETTE_LIGHT.length - 1)];
    const darkColor = entry.isOtherGroup
      ? EXPENSE_DONUT_PALETTE_DARK[EXPENSE_DONUT_PALETTE_DARK.length - 1]
      : EXPENSE_DONUT_PALETTE_DARK[idx % (EXPENSE_DONUT_PALETTE_DARK.length - 1)];

    return {
      category: entry.category,
      amountCents: entry.amountCents,
      percentage,
      formattedShare: formatExpenseShare(percentage),
      lightColor,
      darkColor,
      ...(entry.isOtherGroup ? { isOtherGroup: true, groupedCategories: entry.groupedCategories } : {}),
    };
  });

  return {
    slices,
    totalCents,
    categoryCount,
    topCategory: slices[0] ?? null,
  };
}
