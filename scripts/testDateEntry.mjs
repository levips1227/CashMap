import test from 'node:test';
import assert from 'node:assert/strict';
import { isCompleteDate } from '../src/components/dateValidation.js';
import { formatDateLabel, formatMonthLabel, formatShortDate } from '../src/budgetEngine.js';

test('incomplete date values and partial years do not enter projection calculations', () => {
  for (const value of ['', '0', '0000-09-01', '0020-09-01', '2026-00-01', '2026-02-30']) assert.equal(isCompleteDate(value), false, value);
  assert.equal(isCompleteDate('2026-09-01'), true);
  assert.equal(isCompleteDate('2024-02-29'), true);
  assert.equal(isCompleteDate('2026-09', 'month'), true);
  assert.equal(isCompleteDate('0000-09', 'month'), false);
});

test('date labels safely handle temporarily empty values', () => {
  assert.equal(formatDateLabel(''), '—');
  assert.equal(formatMonthLabel(''), '—');
  assert.equal(formatShortDate(''), '—');
});
