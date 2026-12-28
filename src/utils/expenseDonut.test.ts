import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildExpenseDonutModel,
  formatExpenseShare,
  normalizeExpenseCategoryLabel,
} from './expenseDonut';

describe('expenseDonut utilities', () => {
  it('returns an empty model when there are no positive expense categories', () => {
    const empty = buildExpenseDonutModel([]);
    assert.deepEqual(empty.slices, []);
    assert.equal(empty.totalCents, 0);
    assert.equal(empty.categoryCount, 0);
    assert.equal(empty.topCategory, null);

    const invalidOnly = buildExpenseDonutModel([
      { category: 'Housing', amount_cents: 0 },
      { category: 'Subscriptions', amount_cents: -500 },
      { category: 'Invalid', amount_cents: Number.NaN },
    ]);
    assert.deepEqual(invalidOnly.slices, []);
    assert.equal(invalidOnly.totalCents, 0);
  });

  it('merges duplicate category names case-insensitively and sorts descending by amount', () => {
    const model = buildExpenseDonutModel([
      { category: ' subscriptions ', amount_cents: 12000 },
      { category: 'Housing', amount_cents: 250000 },
      { category: 'Subscriptions', amount_cents: 8000 },
      { category: 'Investments', amount_cents: 100000 },
      { category: '', amount_cents: 30000 },
    ]);

    assert.equal(model.totalCents, 400000);
    assert.equal(model.categoryCount, 4);
    assert.deepEqual(
      model.slices.map((s) => [s.category, s.amountCents, s.formattedShare]),
      [
        ['Housing', 250000, '62.5%'],
        ['Investments', 100000, '25.0%'],
        ['Uncategorized', 30000, '7.5%'],
        ['subscriptions', 20000, '5.0%'],
      ]
    );
    assert.equal(model.topCategory?.category, 'Housing');
    assert.equal(normalizeExpenseCategoryLabel('   '), 'Uncategorized');
  });

  it('groups long-tail categories into an Other slice while preserving total spend', () => {
    const model = buildExpenseDonutModel(
      [
        { category: 'Payroll', amount_cents: 3120000 },
        { category: 'Facilities', amount_cents: 1840000 },
        { category: 'Legal & Compliance', amount_cents: 1150000 },
        { category: 'Operations', amount_cents: 684000 },
        { category: 'Client Relations', amount_cents: 425000 },
        { category: 'Subscriptions', amount_cents: 150000 },
        { category: 'Software', amount_cents: 131000 },
      ],
      5
    );

    assert.equal(model.categoryCount, 7);
    assert.equal(model.slices.length, 5);
    assert.equal(model.totalCents, 7500000);

    const otherSlice = model.slices[4];
    assert.equal(otherSlice.category, 'Other');
    assert.equal(otherSlice.isOtherGroup, true);
    assert.deepEqual(otherSlice.groupedCategories, [
      'Client Relations',
      'Subscriptions',
      'Software',
    ]);
    assert.equal(otherSlice.amountCents, 706000);

    const sliceSum = model.slices.reduce((acc, s) => acc + s.amountCents, 0);
    assert.equal(sliceSum, model.totalCents);
  });

  it('formats edge percentages cleanly', () => {
    assert.equal(formatExpenseShare(0), '0%');
    assert.equal(formatExpenseShare(0.42), '<1%');
    assert.equal(formatExpenseShare(43.24), '43.2%');
    assert.equal(formatExpenseShare(100), '100%');
  });
});
