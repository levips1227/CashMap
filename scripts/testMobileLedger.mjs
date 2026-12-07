import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Render the actual component without a filesystem watcher.
const directory = await mkdtemp(path.resolve('tmp/mobile-ledger-test-'));
const bundle = path.join(directory, 'ledger.mjs');
const output = await build({ entryPoints: ['src/components/MobileTransactionLedger.jsx'], bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic', write: false });
await writeFile(bundle, output.outputFiles[0].text);
try {
  const { default: Ledger } = await import(pathToFileURL(bundle).href);
  const base = { date: '2026-10-23', amount: 42, accountBalanceAfter: 0, totalBalanceAfter: 125, status: 'actual', direction: 'expense', account: { name: 'Checking' } };
  const entries = [
    { ...base, id: 'manual-1', sourceType: 'manual', title: 'Groceries', category: 'Food' },
    { ...base, id: 'recurring-1', sourceType: 'generated', title: 'Rent' },
    { ...base, id: 'opening-1', sourceType: 'opening', title: 'Opening balance', direction: 'opening' },
    { ...base, id: 'transfer-1', sourceType: 'manual', title: 'Transfer', direction: 'transfer', toAccount: { name: 'Savings' } },
  ];
  const props = { entries, sort: { key: 'date', direction: 'asc' }, onSortChange() {}, isSelectable: (e) => e.sourceType !== 'opening', isSelected: (e) => e.id === 'manual-1', onToggle() {}, onEdit() {}, onDelete() {}, statusClassName: () => 'pill primary', directionClassName: () => 'pill' };
  const html = renderToStaticMarkup(React.createElement(Ledger, props));
  assert.equal((html.match(/<article /g) || []).length, 4);
  assert.equal((html.match(/type="checkbox"/g) || []).length, 3);
  assert.equal((html.match(/checked=""/g) || []).length, 1);
  assert.equal((html.match(/>Delete<\/button>/g) || []).length, 2, 'Only manual transactions offer deletion');
  assert.equal((html.match(/>Edit<\/button>/g) || []).length, 3, 'Generated and manual transactions remain editable');
  assert.ok(html.includes('Starting balance'));
  assert.ok(html.includes('Savings'));
  assert.ok(html.includes('$0.00'), 'Zero account balances must remain visible');
  assert.ok(!html.includes('<details'), 'All card information and actions are immediately visible');
  assert.ok(html.includes('Category: Food'));
  assert.ok(html.includes('mobile-transaction-balances'));
  assert.ok(html.includes('Account balance'));
  assert.ok(html.includes('Total cash'));
  const editing = renderToStaticMarkup(React.createElement(Ledger, {
    ...props,
    editingKey: 'manual-1',
    editor: {
      date: React.createElement('input', { 'aria-label': 'Date' }),
      title: React.createElement('input', { 'aria-label': 'Title', defaultValue: 'Groceries' }),
      amount: React.createElement('input', { 'aria-label': 'Amount', defaultValue: '42' }),
      status: React.createElement('select', { 'aria-label': 'Status' }),
      actions: React.createElement('button', null, 'Save'),
    },
  }));
  const editedCard = editing.match(/<article class="mobile-transaction mobile-transaction-editing"[^>]*>.*?<\/article>/)?.[0];
  assert.ok(editedCard?.includes('mobile-ledger-edit-fields'));
  assert.ok(editedCard?.includes('aria-label="Amount"'));
  assert.ok(editedCard?.includes('aria-label="Status"'));
  assert.ok(editedCard?.includes('Account balance'));
  assert.ok(editedCard?.includes('>Save</button>'));
  assert.ok(editing.includes('Rent'));
  const empty = renderToStaticMarkup(React.createElement(Ledger, { ...props, entries: [] }));
  assert.ok(empty.includes('No transactions match'));
  console.log('Mobile ledger checks passed: selection, manual/generated/opening actions, balances, transfers, visible category and balances, and empty results.');
} finally {
  await rm(directory, { recursive: true, force: true });
}
