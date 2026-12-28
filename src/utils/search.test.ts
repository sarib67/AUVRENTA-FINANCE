import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesForgivingSearch, normalizeSearchQuery } from './search';

test('normalizeSearchQuery collapses extra whitespace, casing, and diacritics', () => {
  assert.equal(normalizeSearchQuery('  Café   Treasury   Ops  '), 'cafe treasury ops');
});

test('matchesForgivingSearch supports partial multi-token matching in any order', () => {
  const fields = ['AWS Cloud Services', 'Operating Infrastructure', 'TXN-9941'];
  assert.equal(matchesForgivingSearch('cloud aws', fields), true);
  assert.equal(matchesForgivingSearch('txn   994', fields), true);
  assert.equal(matchesForgivingSearch('payroll missing', fields), false);
  assert.equal(matchesForgivingSearch('   ', fields), true);
});
