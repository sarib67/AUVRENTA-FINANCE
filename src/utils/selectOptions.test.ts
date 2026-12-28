import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeDropdownMenuPosition,
  findFirstEnabledOptionIndex,
  findLastEnabledOptionIndex,
  findNextEnabledOptionIndex,
  findTypeaheadOptionIndex,
  type AppSelectOption,
} from './selectOptions.ts';

describe('selectOptions helpers', () => {
  const sample: AppSelectOption[] = [
    { value: 'current', label: 'Current / Checking' },
    { value: 'savings', label: 'Savings / Reserve', disabled: true },
    { value: 'investment', label: 'Investment' },
    { value: 'fixed_deposit', label: 'Fixed Deposit' },
    { value: 'credit', label: 'Credit Line' },
  ];

  it('skips disabled options when navigating forward and backward', () => {
    assert.equal(findFirstEnabledOptionIndex(sample), 0);
    assert.equal(findLastEnabledOptionIndex(sample), 4);
    assert.equal(findNextEnabledOptionIndex(sample, 0, 1), 2);
    assert.equal(findNextEnabledOptionIndex(sample, 2, -1), 0);
    assert.equal(findNextEnabledOptionIndex(sample, 4, 1), 0);
    assert.equal(findNextEnabledOptionIndex(sample, 0, -1), 4);
  });

  it('matches typeahead prefixes case-insensitively and skips disabled items', () => {
    assert.equal(findTypeaheadOptionIndex(sample, 'inv', 0), 2);
    assert.equal(findTypeaheadOptionIndex(sample, 'sav', 0), -1); // disabled
    assert.equal(findTypeaheadOptionIndex(sample, 'cre', 2), 4);
    assert.equal(findTypeaheadOptionIndex(sample, 'c', 4), 0); // wraps around
  });

  it('opens upward near bottom of viewport and clamps horizontally inside mobile viewports', () => {
    const posBottom = computeDropdownMenuPosition({
      triggerRect: { top: 120, bottom: 160, left: 40, width: 240 },
      viewport: { width: 1440, height: 900 },
      optionCount: 5,
    });
    assert.equal(posBottom.placement, 'bottom');
    assert.equal(posBottom.top, 166);
    assert.equal(posBottom.left, 40);
    assert.equal(posBottom.width, 240);

    const posTop = computeDropdownMenuPosition({
      triggerRect: { top: 760, bottom: 800, left: 300, width: 120 },
      viewport: { width: 390, height: 844 },
      optionCount: 5,
    });
    assert.equal(posTop.placement, 'top');
    assert.ok(posTop.top < 760);
    assert.ok(posTop.left + posTop.width <= 380);
  });
});
