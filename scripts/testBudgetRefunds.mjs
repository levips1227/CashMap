import assert from 'node:assert/strict';
import { buildBudgetInsights, getBudgetEndingBalance } from '../src/budgetEngine.js';
const budgets = [{ category: 'Food', direction: 'expense', amount: 100, scope: 'default', createdAt: '2026-12-01' }, { category: 'Salary', direction: 'income', amount: 500, scope: 'default' }];
const entries = [{ category: 'Food', direction: 'expense', amount: 80, status: 'cleared', date: '2026-12-02' }, { category: 'Food', direction: 'income', amount: 25, status: 'cleared', date: '2026-12-03' }, { category: 'Salary', direction: 'expense', amount: 10, status: 'projected', date: '2026-12-04' }];
const result = buildBudgetInsights({ budgets, entries, monthKey: '2026-12' });
assert.equal(result.summaries.find((item) => item.category === 'Food').actual, 55);
assert.equal(result.summaries.find((item) => item.category === 'Salary').projectedOnly, -10);
assert.equal(result.summaries.length, 2);
assert.equal(getBudgetEndingBalance({ budgets, transactions: entries, category: 'Food', direction: 'expense', monthKey: '2026-12' }), 45);
console.log('Refund and opposite-flow budget checks passed.');

const sharedBudgets = [{ category: 'Other', direction: 'expense', amount: 100, scope: 'default', createdAt: '2026-12-01' }, { category: 'Other', direction: 'income', amount: 200, scope: 'default', createdAt: '2026-12-01' }];
const sharedEntries = [{ category: 'Other', direction: 'expense', amount: 80, status: 'cleared', date: '2026-12-02' }, { category: 'Other', direction: 'income', amount: 25, status: 'cleared', date: '2026-12-03' }];
const sharedResult = buildBudgetInsights({ budgets: sharedBudgets, entries: sharedEntries, monthKey: '2026-12' });
assert.equal(sharedResult.summaries.find((item) => item.direction === 'expense').actual, 80);
assert.equal(sharedResult.summaries.find((item) => item.direction === 'income').actual, 25);
assert.equal(getBudgetEndingBalance({ budgets: sharedBudgets, transactions: sharedEntries, category: 'Other', direction: 'expense', monthKey: '2026-12' }), 20);
console.log('Shared category name checks passed.');
