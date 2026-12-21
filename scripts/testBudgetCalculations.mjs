import assert from 'node:assert/strict';
import { buildBudgetInsights, buildProjection, getBudgetCarryover, getBudgetEndingBalance } from '../src/budgetEngine.js';
import { createMonthBudgetPayload } from '../src/components/budget/monthActions.js';
import { deriveCategoryOptions } from '../src/components/budget/categoryOptions.js';
import { reorderGroups } from '../src/components/budget/groupOrder.js';

const accounts = [{ id: 1, trackingType: 'cash', openingBalance: 0, openingBalanceDate: '2026-01-01' }];
const budgets = [
  { id: 1, category: 'Food', direction: 'expense', scope: 'default', amount: 100, createdAt: '2026-01-01' },
  { id: 2, category: 'Food', direction: 'expense', scope: 'month', month: '2026-02', amount: 0 },
];
const transactions = [
  { id: 1, date: '2026-01-10', title: 'Cleared', direction: 'expense', category: 'Food', status: 'cleared', amount: 30, accountId: 1 },
  { id: 2, date: '2026-01-11', title: 'Uncleared', direction: 'expense', category: 'Food', status: 'actual', amount: 20, accountId: 1 },
  { id: 3, date: '2026-01-12', title: 'Transfer', direction: 'transfer', category: 'Food', status: 'cleared', amount: 100, accountId: 1, toAccountId: 2 },
];
const recurringRules = [{ id: 1, status: 'active', startsOn: '2026-01-15', frequencyUnit: 'month', frequencyInterval: 1, monthDay: 15, title: 'Recurring', amount: 10, direction: 'expense', category: 'Food', accountId: 1 }];
const recurringOverrides = [{ ruleId: 1, occurrenceDate: '2026-01-15', action: 'modify', title: 'Changed recurring', amount: 15, accountId: 1, category: 'Food', status: 'projected' }];
const projection = buildProjection({ accounts, transactions, recurringRules, recurringOverrides, startDate: '2026-01-01', endDate: '2026-02-28' });
const january = buildBudgetInsights({ budgets, entries: projection.allEntries, monthKey: '2026-01' });
const food = january.summaries.find((entry) => entry.category === 'Food');
assert.equal(food.actual, 130);
assert.equal(food.projectedOnly, 35);
assert.equal(food.totalProjected, 165);
assert.equal(january.totals.projectedExpenses, 165);
assert.equal(buildBudgetInsights({ budgets, entries: projection.allEntries, monthKey: '2026-02' }).summaries.find((entry) => entry.category === 'Food').amount, 0);
const options = { budgets, transactions: projection.allEntries, category: 'Food', direction: 'expense', monthKey: '2026-02' };
assert.equal(getBudgetCarryover({ ...options, mode: 'tracking' }), 0);
assert.equal(getBudgetCarryover({ ...options, mode: 'envelope' }), -65);
assert.equal(getBudgetEndingBalance({ ...options, mode: 'envelope' }), -75);
const cleared = projection.allEntries.map((entry) => entry.id === 2 ? { ...entry, status: 'cleared' } : entry);
const afterClear = buildBudgetInsights({ budgets, entries: cleared, monthKey: '2026-01' }).summaries.find((entry) => entry.category === 'Food');
assert.equal(afterClear.actual, 150);
assert.equal(afterClear.projectedOnly, 15);
assert.equal(afterClear.totalProjected, 165);
const rows = [{ category: 'Food', direction: 'expense', mode: 'limit', notes: '', group: 'Living', carryover: false }];
const forMarch = { rows, budgets, entries: projection.allEntries, month: '2026-03' };
assert.equal(createMonthBudgetPayload({ ...forMarch, action: 'copy' })[0].amount, 0);
assert.equal(createMonthBudgetPayload({ ...forMarch, month: '2026-02', action: 'copy' })[0].amount, 100);
assert.equal(createMonthBudgetPayload({ ...forMarch, month: '2026-02', action: 'actual' })[0].amount, 130);
assert.equal(createMonthBudgetPayload({ ...forMarch, action: 'zero' })[0].amount, 0);
assert.equal(createMonthBudgetPayload({ ...forMarch, action: 3 })[0].amount, 43.33);
assert.equal(createMonthBudgetPayload({ ...forMarch, action: 6 })[0].amount, 21.67);
assert.equal(createMonthBudgetPayload({ ...forMarch, action: 9 })[0].amount, 14.44);
assert.equal(createMonthBudgetPayload({ ...forMarch, action: 12 })[0].amount, 10.83);
assert.ok(deriveCategoryOptions({ lookups: {}, transactions: [], recurringRules: [], budgets: [{ category: 'New budget category', amount: 0 }] }).includes('New budget category'));
assert.deepEqual(reorderGroups(['Income', 'Living', 'Bills'], 'Income', 'Bills', 'after'), ['Living', 'Bills', 'Income']);
assert.deepEqual(reorderGroups(['Income', 'Living', 'Bills'], 'Bills', 'Income', 'before'), ['Bills', 'Income', 'Living']);
console.log('Budget calculation checks passed.');
