import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyPlaidUpdates, resolvePlaidItem, deletePlaidLinkedTransaction, listPlaidItems } from '../server/plaidStore.js';

function withDb(fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cashmap-plaid-lifecycle-'));
  const db = { path:path.join(dir, 'db.json'), state:{ counters:{ plaidImportItems:1, transactions:2 }, plaidConnections:[{ id:1, householdId:1, cursor:'', mappings:{ bank:1, card:2 }, accounts:[] }], plaidImportItems:[], accounts:[{ id:1, householdId:1, trackingType:'cash', openingBalanceDate:'2026-01-01' }, { id:2, householdId:1, trackingType:'credit', openingBalanceDate:'2026-01-01' }], transactions:[{ id:1, householdId:1, accountId:1, amount:50, direction:'expense', date:'2026-02-01', status:'actual', title:'Existing' }] } };
  writeFileSync(db.path, JSON.stringify(db.state));
  try { fn(db); } finally { rmSync(dir, { recursive:true, force:true }); }
}
const raw = (id, extra={}) => ({ transaction_id:id, account_id:'bank', date:'2026-02-01', amount:50, name:'Bank name', ...extra });
const sync = (db, data, old='', next='next') => applyPlaidUpdates(db, 1, 1, old, { added:data, modified:[], removed:[], cursor:next });

test('matching a scheduled bill saves it once, even when the charge posts a day later', () => withDb(db => {
  db.state.recurringRules = [{ id:7, householdId:1, accountId:1, direction:'expense', title:'Phone bill', amount:50,
    category:'Utilities', notes:'Monthly', startsOn:'2026-01-31', frequencyUnit:'month', frequencyInterval:1, status:'active' }];
  db.state.recurringOverrides = [];
  sync(db, [raw('charge'), raw('another')]);
  const payload = { occurrenceKey:'7:2026-01-31' };
  assert.equal(db.state.transactions.length, 1);
  const { transactionId } = resolvePlaidItem(db, 1, 1, 1, 'match', payload);
  const saved = db.state.transactions.find((entry) => entry.id === transactionId);
  assert.equal(saved.occurrenceKey, payload.occurrenceKey);
  assert.equal(saved.recurringRuleId, 7);
  assert.equal(saved.category, 'Utilities');
  assert.equal(saved.date, '2026-01-31');
  assert.equal(saved.status, 'cleared');
  assert.equal(saved.clearedOn, '2026-02-01');
  assert.equal(db.state.plaidImportItems[0].matchedTransactionId, transactionId);
  assert.throws(() => resolvePlaidItem(db, 1, 1, 2, 'match', payload), /no longer available/);
  assert.equal(db.state.transactions.length, 2);
}));

test('undo restores the same ignore and a skipped confirmation cannot ignore a linked item', () => withDb(db => {
  sync(db, [raw('item')]);
  const ignored = resolvePlaidItem(db, 1, 1, 1, 'ignore', { onlyUnlinked: true });
  assert.ok(ignored.updatedAt);
  assert.throws(() => resolvePlaidItem(db, 1, 1, 1, 'restore', { expectedUpdatedAt: 'stale' }), /changed after it was ignored/);
  assert.equal(db.state.plaidImportItems[0].workflow, 'ignored');
  resolvePlaidItem(db, 1, 1, 1, 'restore', { expectedUpdatedAt: ignored.updatedAt });
  resolvePlaidItem(db, 1, 1, 1, 'match', { transactionId: 1 });
  db.state.plaidImportItems[0].workflow = 'changed';
  assert.throws(() => resolvePlaidItem(db, 1, 1, 1, 'ignore', { onlyUnlinked: true }), /now linked/);
  assert.equal(db.state.plaidImportItems[0].matchedTransactionId, 1);
}));

test('unmatch retains the existing ledger transaction and returns the bank item to review', () => withDb(db => {
  sync(db, [raw('match')]);
  resolvePlaidItem(db, 1, 1, 1, 'match', { transactionId:1 });
  resolvePlaidItem(db, 1, 1, 1, 'unmatch');
  assert.equal(db.state.transactions.length, 1);
  assert.equal(db.state.plaidImportItems[0].workflow, 'review');
  assert.equal(db.state.plaidImportItems[0].matchedTransactionId, null);
}));

test('posting uses the edited name; unpost removes only its created entry', () => withDb(db => {
  sync(db, [raw('post')]);
  resolvePlaidItem(db, 1, 1, 1, 'create', { category:'Food', title:'Edited name' });
  assert.equal(db.state.transactions.find((item) => item.id === 2).title, 'Edited name');
  assert.equal(db.state.plaidImportItems[0].title, 'Bank name');
  resolvePlaidItem(db, 1, 1, 1, 'unpost');
  assert.deepEqual(db.state.transactions.map((item) => item.id), [1]);
  assert.equal(db.state.plaidImportItems[0].workflow, 'review');
}));

test('posted tip updates the existing pending ledger entry and keeps its details and link', () => withDb(db => {
  sync(db, [raw('pending', { pending:true })]);
  const { transactionId } = resolvePlaidItem(db, 1, 1, 1, 'create', { category:'Dining', title:'Dinner with guests' });
  const pending = db.state.transactions.find(({ id }) => id === transactionId);
  assert.equal(pending.status, 'projected');
  sync(db, [raw('posted', { pending_transaction_id:'pending', amount:61, date:'2026-02-02' })], 'next', 'posted');
  const posted = listPlaidItems(db, 1, undefined).find(({ id }) => id === 2);
  assert.equal(posted.workflow, 'changed');
  assert.equal(posted.updateBlockedReason, '');
  assert.throws(() => resolvePlaidItem(db, 1, 1, 2, 'update', { expectedUpdatedAt:'stale' }), /Refresh the list/);
  assert.throws(() => resolvePlaidItem(db, 1, 1, 2, 'update', { expectedTransactionUpdatedAt:'stale' }), /ledger entry has changed/);
  resolvePlaidItem(db, 1, 1, 2, 'update', { expectedUpdatedAt:posted.updatedAt, expectedTransactionUpdatedAt:pending.updatedAt });
  const cleared = db.state.transactions.find(({ id }) => id === transactionId);
  assert.deepEqual({ ...cleared, updatedAt:pending.updatedAt }, { ...pending, amount:61, date:'2026-02-02', status:'cleared', clearedOn:'2026-02-02' });
  assert.equal(db.state.transactions.length, 2);
  assert.equal(db.state.plaidImportItems[0].workflow, 'superseded');
  assert.equal(db.state.plaidImportItems[1].workflow, 'matched');
  assert.equal(db.state.plaidImportItems[1].resolution, 'create');
  assert.throws(() => resolvePlaidItem(db, 1, 1, 2, 'update'), /no longer the posted change/);
}));

test('same-ID posting becomes updateable and a saved reconciliation guards the ledger', () => withDb(db => {
  sync(db, [raw('bank', { pending:true })]);
  const { transactionId } = resolvePlaidItem(db, 1, 1, 1, 'create', { category:'Dining' });
  assert.throws(() => resolvePlaidItem(db, 1, 1, 1, 'update'), /no longer the posted change/);
  applyPlaidUpdates(db, 1, 1, 'next', { added:[], modified:[raw('bank', { pending:false })], removed:[], cursor:'posted' });
  assert.equal(db.state.plaidImportItems[0].workflow, 'changed');
  db.state.reconciliations = [{ householdId:1, transactionIds:[transactionId] }];
  assert.match(listPlaidItems(db, 1, undefined)[0].updateBlockedReason, /reconciliation/);
  assert.throws(() => resolvePlaidItem(db, 1, 1, 1, 'update'), /reconciliation/);
  assert.equal(db.state.transactions.find(({ id }) => id === transactionId).status, 'projected');
}));

test('deleting a linked transfer ignores every active bank side and restores each to review', () => withDb(db => {
  sync(db, [raw('bank-transfer'), raw('card-transfer', { account_id:'card', amount:-50 })]);
  db.state.transactions[0] = { ...db.state.transactions[0], direction:'transfer', toAccountId:2 };
  resolvePlaidItem(db, 1, 1, 1, 'match', { transactionId:1 });
  resolvePlaidItem(db, 1, 1, 2, 'match', { transactionId:1 });
  deletePlaidLinkedTransaction(db, 1, 1);
  assert.equal(db.state.transactions.length, 0);
  assert.deepEqual(db.state.plaidImportItems.map((item) => [item.workflow, item.matchedTransactionId]), [['ignored', null], ['ignored', null]]);
  resolvePlaidItem(db, 1, 1, 1, 'restore');
  assert.equal(db.state.plaidImportItems[0].workflow, 'review');
}));

test('a pending ignored item stays ignored when posted by the bank', () => withDb(db => {
  sync(db, [raw('pending', { pending:true })]);
  resolvePlaidItem(db, 1, 1, 1, 'ignore');
  sync(db, [raw('posted', { pending_transaction_id:'pending' })], 'next', 'later');
  assert.deepEqual(db.state.plaidImportItems.map((item) => item.workflow), ['superseded', 'ignored']);
  resolvePlaidItem(db, 1, 1, 2, 'restore');
  assert.equal(db.state.plaidImportItems[1].workflow, 'review');
}));

test('unposting a linked transfer returns both bank sides to review', () => withDb(db => {
  sync(db, [raw('bank-transfer'), raw('card-transfer', { account_id:'card', amount:-50 })]);
  resolvePlaidItem(db, 1, 1, 1, 'transfer', { otherAccountId:2, title:'Payment' });
  resolvePlaidItem(db, 1, 1, 2, 'match', { transactionId:2 });
  resolvePlaidItem(db, 1, 1, 1, 'unpost');
  assert.deepEqual(db.state.transactions.map((item) => item.id), [1]);
  assert.deepEqual(db.state.plaidImportItems.map((item) => [item.workflow, item.matchedTransactionId]), [['review', null], ['review', null]]);
}));

test('an ignored changed pending match remains ignored when the posted item arrives', () => withDb(db => {
  sync(db, [raw('pending-linked', { pending:true })]);
  resolvePlaidItem(db, 1, 1, 1, 'match', { transactionId:1 });
  db.state.plaidImportItems[0].workflow = 'changed';
  resolvePlaidItem(db, 1, 1, 1, 'ignore');
  sync(db, [raw('posted-linked', { pending_transaction_id:'pending-linked' })], 'next', 'later');
  assert.equal(db.state.plaidImportItems[1].workflow, 'ignored');
  assert.equal(db.state.plaidImportItems[1].matchedTransactionId, 1);
  resolvePlaidItem(db, 1, 1, 2, 'restore');
  assert.equal(db.state.plaidImportItems[1].workflow, 'changed');
}));

test('posting a card credit preserves its chosen allocation as history', () => withDb(db => {
  sync(db, [raw('resy', { account_id:'card', amount:-50, name:'Platinum Resy Credit' })]);
  resolvePlaidItem(db, 1, 1, 1, 'create', { category:'Dining', statementCreditAllocation:'current' });
  const transaction = db.state.transactions.find((item) => item.id === 2);
  assert.equal(transaction.statementCreditAllocation, 'current');
}));
