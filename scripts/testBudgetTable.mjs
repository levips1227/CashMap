import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
  const { default: Table } = await server.ssrLoadModule('/src/components/budget/ActualBudgetTable.jsx');
  const food = { rowId: 'food', category: 'Food', direction: 'expense', group: 'Living', mode: 'limit' };
  const income = { rowId: 'pay', category: 'Pay', direction: 'income', group: 'Income', mode: 'goal' };
  const groups = [{ id: 'income', name: 'Income', categories: [{ cashMapRow: income }] }, { id: 'living', name: 'Living', categories: [{ cashMapRow: food }] }];
  const summaries = [{ category: 'Food', direction: 'expense', amount: 100, actual: 30, projectedOnly: 20, totalProjected: 50 }, { category: 'Pay', direction: 'income', amount: 300, actual: 200, projectedOnly: 0, totalProjected: 200 }];
  const noop = () => {};
  const html = renderToStaticMarkup(React.createElement(Table, { categoryGroups: groups, totalGroups: groups, monthSpecs: [{ month: '2026-12', insights: { summaries } }], budgets: [], transactions: [], accounts: [], mode: 'tracking', collapsedGroups: [], hiddenGroups: [], hiddenCategories: [], groupOptions: ['Income', 'Living'], onToggleGroup: noop, onRowChange: noop, onSaveAmount: noop, onMonthAction: noop, onGroupChange: noop, onAddGroup: noop, onAddCategory: noop, onEditGroup: noop, onEditCategory: noop, onHideGroup: noop, onHideCategory: noop, onReorderGroup: noop, onReorderCategory: noop, onMoveCategory: noop, onSortGroup: noop }));
  assert.match(html, /Drag to reorder Income/);
  assert.match(html, /cleared activity for Food in 2026-12/);
  assert.match(html, /Expense categories total/);
  assert.match(html, /\$100\.00/);
  assert.match(html, /\$30\.00/);
  assert.match(html, /\$20\.00/);
  assert.match(html, /\$50\.00/);
  console.log('Budget table rendering checks passed.');
} finally { await server.close(); }
