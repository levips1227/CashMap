import assert from 'node:assert/strict';
import { buildCreditStatementReview, shiftStatementDate } from '../src/components/budget/creditStatementReview.js';
import { getCreditStatementPeriod } from '../src/creditForecast.js';
const card = { statementDay:21, statementWeekendAdjustment:'previous', statementClosingDates:['2026-10-22','2026-11-20'] };
assert.deepEqual(getCreditStatementPeriod(card, '2026-11'), { start:'2026-10-23', end:'2026-11-20' });
const entries = [
  { id:1, date:'2026-11-20', accountId:2, direction:'expense', amount:90, status:'cleared', title:'Purchase' },
  { id:2, date:'2026-11-21', accountId:2, direction:'income', amount:10, status:'cleared', title:'Credit', statementDate:'2026-11-20' },
  { id:3, date:'2026-11-17', accountId:1, toAccountId:2, direction:'transfer', amount:50, status:'cleared', title:'Payment' },
  { id:4, date:'2026-11-20', accountId:2, direction:'expense', amount:999, status:'projected', title:'Projected' },
  { id:5, date:'2026-11-21', accountId:2, direction:'expense', amount:20, status:'actual', title:'Following cycle' },
];
const input = { transactions:entries, accountId:2, start:'2026-10-23', end:'2026-11-20' };
const review = buildCreditStatementReview(input);
assert.equal(review.total, -30);
assert.deepEqual(review.entries.filter((entry) => entry.inStatement).map((entry) => entry.id), [3,1,2]);
assert.equal(review.entries.find((entry) => entry.id === 5).inStatement, false);
assert.ok(!review.entries.some((entry) => entry.id === 4));
assert.equal(buildCreditStatementReview({ ...input, excludedIds:[1] }).total, 60);
const moved = buildCreditStatementReview({ ...input, transactions:entries.map((entry) => entry.id === 1 ? { ...entry, statementDate:'2026-11-21' } : entry) });
assert.equal(moved.total, 60);
assert.equal(moved.entries.find((entry) => entry.id === 1).date, '2026-11-20');
assert.equal(shiftStatementDate('2026-11-20', 1), '2026-11-21');
console.log('Credit statement review checks passed.');
