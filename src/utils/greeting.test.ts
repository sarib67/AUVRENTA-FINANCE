import test from 'node:test';
import assert from 'node:assert/strict';
import { formatExecutiveDate, getExecutiveGreeting } from './greeting';

test('getExecutiveGreeting returns time-aware salutation with first name', () => {
  const morning = new Date(2026, 11, 23, 9, 15);
  const afternoon = new Date(2026, 11, 23, 14, 30);
  const evening = new Date(2026, 11, 23, 20, 45);

  assert.deepEqual(getExecutiveGreeting(morning, 'Aria Mercer'), {
    salutation: 'Good morning',
    firstName: 'Aria',
    headline: 'Good morning, Aria',
  });
  assert.equal(getExecutiveGreeting(afternoon, 'Jordan Vance-Cole').headline, 'Good afternoon, Jordan');
  assert.equal(getExecutiveGreeting(evening, '   ').headline, 'Good evening');
  assert.equal(getExecutiveGreeting(evening, null).headline, 'Good evening');
});

test('formatExecutiveDate formats weekday, short month, and day cleanly', () => {
  const sample = new Date(2026, 11, 23, 12, 0);
  assert.equal(formatExecutiveDate(sample), 'Wednesday, Dec 23');
});
