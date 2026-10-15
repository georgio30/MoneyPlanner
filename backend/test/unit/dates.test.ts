import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, addMonths, addMonthsToMonth, daysBetween, isValidDate, monthRange, nextOccurrence, occurrencesUntil,
} from '../../src/lib/dates.js';

test('isValidDate rejects impossible dates', () => {
  assert.equal(isValidDate('2026-10-14'), true);
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2026-02-29'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('not-a-date'), false);
  assert.equal(isValidDate('2026-1-01'), false);
});

test('day arithmetic crosses months and years', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-01-01', '2026-12-31'), 364);
  assert.equal(daysBetween('2026-03-10', '2026-03-01'), -9);
});

test('monthly schedules keep their anchor day', () => {
  assert.equal(addMonths('2026-01-31', 1, 31), '2026-02-28');
  assert.equal(addMonths('2026-02-28', 1, 31), '2026-03-31');
  assert.equal(addMonths('2024-01-31', 1, 31), '2024-02-29');
  assert.equal(nextOccurrence('2026-11-30', 'quarterly', 30), '2027-02-28');
  assert.equal(nextOccurrence('2024-02-29', 'yearly', 29), '2025-02-28');
  assert.equal(nextOccurrence('2026-10-14', 'weekly'), '2026-10-21');
});

test('month helpers', () => {
  assert.equal(addMonthsToMonth('2026-01', -1), '2025-12');
  assert.equal(addMonthsToMonth('2026-11', 14), '2028-01');
  assert.deepEqual(monthRange('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
});

test('occurrencesUntil lists every due date in range', () => {
  assert.deepEqual(occurrencesUntil('2026-01-31', 'monthly', '2026-05-01', 31), [
    '2026-01-31',
    '2026-02-28',
    '2026-03-31',
    '2026-04-30',
  ]);
  assert.deepEqual(occurrencesUntil('2026-06-01', 'monthly', '2026-05-01'), []);
});
