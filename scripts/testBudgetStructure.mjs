import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { initDb, editBudgetStructure } from '../server/db.js';

const directory = mkdtempSync(path.join(tmpdir(), 'cashmap-structure-'));
try {
  const file = path.join(directory, 'data.json');
  writeFileSync(file, JSON.stringify({
    budgets: [{ id: 1, householdId: 1, category: 'Food', direction: 'expense', group: 'Living', amount: 100 }, { id: 2, householdId: 2, category: 'Food', direction: 'expense', group: 'Living', amount: 200 }],
    transactions: [{ id: 1, householdId: 1, category: 'Food', direction: 'expense', amount: 30 }, { id: 2, householdId: 2, category: 'Food', direction: 'expense', amount: 40 }],
    recurringRules: [{ id: 1, householdId: 1, category: 'Food', direction: 'expense' }, { id: 2, householdId: 1, category: 'Bills', direction: 'expense' }],
    recurringOverrides: [{ id: 1, householdId: 1, ruleId: 1, category: 'Food' }, { id: 2, householdId: 1, ruleId: 2, category: 'Food' }],
    budgetPreferences: [{ id: 1, householdId: 1, mode: 'tracking', groups: ['Living'], categoryOrder: ['expense|food'], hiddenCategories: [] }],
    counters: { budgets: 3 },
  }));
  const db = initDb(file);
  editBudgetStructure(db, 1, { kind: 'category', action: 'rename', name: 'Food', newName: 'Groceries', direction: 'expense' });
  assert.equal(db.state.transactions[0].category, 'Groceries');
  assert.equal(db.state.recurringRules[0].category, 'Groceries');
  assert.equal(db.state.recurringOverrides[0].category, 'Groceries');
  assert.equal(db.state.recurringOverrides[1].category, 'Groceries');
  assert.equal(db.state.transactions[0].amount, 30);
  assert.equal(db.state.transactions[1].category, 'Food');
  assert.deepEqual(db.state.budgetPreferences[0].categoryOrder, ['expense|groceries']);
  const beforeBlockedDelete = readFileSync(file, 'utf8');
  assert.throws(() => editBudgetStructure(db, 1, { kind: 'category', action: 'delete', name: 'Groceries', direction: 'expense' }), /Hide it/);
  assert.equal(readFileSync(file, 'utf8'), beforeBlockedDelete);
  editBudgetStructure(db, 1, { kind: 'group', action: 'rename', name: 'Living', newName: 'Home', categories: ['Groceries', 'Unbudgeted'] });
  assert.equal(db.state.budgets.find((item) => item.id === 1).group, 'Home');
  assert.equal(db.state.budgets.find((item) => item.id === 2).group, 'Living');
  assert.equal(db.state.budgets.find((item) => item.category === 'Unbudgeted').amount, 0);
  assert.deepEqual(db.state.budgetPreferences[0].groups, ['Home']);
  editBudgetStructure(db, 1, { kind: 'group', action: 'delete', name: 'Home', categories: ['Groceries', 'Unbudgeted'] });
  assert.equal(db.state.budgets.find((item) => item.id === 1).group, 'Expenses');
  assert.equal(db.state.budgets.find((item) => item.id === 1).explicitGroup, true);
  assert.equal(db.state.transactions[0].category, 'Groceries');
  editBudgetStructure(db, 1, { kind: 'category', action: 'retype', name: 'Groceries', direction: 'income', newDirection: 'income' });
  assert.equal(db.state.budgets.find((item) => item.id === 1).direction, 'income');
  assert.equal(db.state.transactions[0].direction, 'expense');
  assert.equal(db.state.budgets.find((item) => item.id === 2).direction, 'expense');
  assert.deepEqual(db.state.budgetPreferences[0].categoryOrder, ['income|groceries']);
  editBudgetStructure(db, 1, { kind: 'category', action: 'retype', name: 'New category', direction: 'expense', newDirection: 'expense' });
  assert.equal(db.state.budgets.find((item) => item.category === 'New category').direction, 'expense');
  db.state.budgets.push(
    { id: 20, householdId: 1, category: 'Payroll', direction: 'expense', scope: 'month', month: '2026-12', amount: 0, notes: 'Old note' },
    { id: 21, householdId: 1, category: 'Payroll', direction: 'income', scope: 'month', month: '2026-12', amount: 5800, notes: 'Current note' },
    { id: 22, householdId: 1, category: 'Payroll', direction: 'expense', scope: 'month', month: '2027-01', amount: 6689.5 },
    { id: 23, householdId: 1, category: 'Payroll', direction: 'income', scope: 'month', month: '2027-01', amount: 0 },
  );
  editBudgetStructure(db, 1, { kind: 'category', action: 'retype', name: 'Payroll', direction: 'income', newDirection: 'income' });
  const payroll = db.state.budgets.filter((item) => item.category === 'Payroll');
  assert.deepEqual(payroll.map((item) => [item.month, item.amount, item.direction]), [['2026-12', 5800, 'income'], ['2027-01', 6689.5, 'income']]);
  assert.match(payroll[0].notes, /Old note/);
  db.state.budgets.push({ id: 24, householdId: 1, category: 'Payroll', direction: 'expense', scope: 'month', month: '2026-12', amount: 300 });
  const beforeConflict = readFileSync(file, 'utf8');
  assert.throws(() => editBudgetStructure(db, 1, { kind: 'category', action: 'retype', name: 'Payroll', direction: 'income', newDirection: 'income' }), (error) => error.status === 409 && /2026-12/.test(error.message));
  assert.equal(readFileSync(file, 'utf8'), beforeConflict);
  db.state.budgets.push({ id: 30, householdId: 1, category: 'Bonus', direction: 'income', group: 'Income: Work', amount: 200, scope: 'default' });
  editBudgetStructure(db, 1, { kind: 'group', action: 'delete', name: 'Income: Work', categories: ['Bonus'] });
  assert.equal(db.state.budgets.find((item) => item.id === 30).group, 'Income');
  assert.equal(db.state.budgets.find((item) => item.id === 30).amount, 200);
  console.log('Budget structure and household-isolation checks passed.');
} finally { rmSync(directory, { recursive: true, force: true }); }
