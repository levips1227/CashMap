import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyPlaidUpdates, resolvePlaidItem, listPlaidItems, listPlaidConnections, updatePlaidMappings } from '../server/plaidStore.js';
import { encryptPlaidToken, decryptPlaidToken, readPlaidUpdates } from '../server/plaidClient.js';
import { filterAndSortReviews } from '../src/components/reviewList.js';

function withDb(fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cashmap-plaid-readiness-'));
  const db = { path:path.join(dir, 'db.json'), state:{ counters:{ plaidImportItems:1, transactions:2 }, plaidConnections:[{ id:1, householdId:1, cursor:'', mappings:{ bank:1, card:2 }, accounts:[] }], plaidImportItems:[], accounts:[{ id:1, householdId:1, trackingType:'cash', openingBalanceDate:'2026-01-01' }, { id:2, householdId:1, trackingType:'credit', openingBalanceDate:'2026-01-01' }], transactions:[{ id:1, householdId:1, accountId:1, toAccountId:2, direction:'transfer', amount:100, date:'2026-02-01', status:'projected' }] } };
  writeFileSync(db.path, JSON.stringify(db.state));
  try { fn(db); } finally { rmSync(dir, { recursive:true, force:true }); }
}
const updates = (added, cursor, removed=[]) => ({ added, modified:[], removed, cursor });

test('both sides of a card payment match the same transfer and retries cannot create duplicates', () => withDb(db => {
  applyPlaidUpdates(db, 1, 1, '', updates([
    { transaction_id:'bank-payment', account_id:'bank', date:'2026-02-01', amount:100, name:'payment' },
    { transaction_id:'card-payment', account_id:'card', date:'2026-02-01', amount:-100, name:'payment' },
  ], 'next'));
  const [bank, card] = db.state.plaidImportItems;
  assert.equal(bank.workflow, 'review');
  assert.equal(card.workflow, 'review');
  resolvePlaidItem(db, 1, 1, bank.id, 'match', { transactionId:1 });
  resolvePlaidItem(db, 1, 1, card.id, 'match', { transactionId:1 });
  assert.equal(db.state.transactions.length, 1);
  assert.equal(db.state.plaidImportItems.filter(item => item.matchedTransactionId === 1).length, 2);
  assert.throws(() => resolvePlaidItem(db, 1, 1, card.id, 'create'), /no longer awaiting review/);
  assert.throws(() => applyPlaidUpdates(db, 1, 1, '', updates([], 'bad')), /Another sync completed/);
  assert.throws(() => resolvePlaidItem(db, 2, 1, card.id, 'ignore'), /not found/);
}));

test('ignored items restore to their previous review state without modifying the ledger', () => withDb(db => {
  applyPlaidUpdates(db, 1, 1, '', updates([{ transaction_id:'ignored-id', account_id:'bank', date:'2026-02-01', amount:5, name:'Shop' }], 'next'));
  const id = db.state.plaidImportItems[0].id;
  const transactions = JSON.stringify(db.state.transactions);
  resolvePlaidItem(db, 1, 1, id, 'ignore');
  assert.equal(db.state.plaidImportItems[0].workflow, 'ignored');
  resolvePlaidItem(db, 1, 1, id, 'restore');
  assert.equal(db.state.plaidImportItems[0].workflow, 'review');
  assert.equal(JSON.stringify(db.state.transactions), transactions);
}));

test('invalid sync is atomic and replaying a transaction does not duplicate it', () => withDb(db => {
  const entry = { transaction_id:'id', account_id:'bank', date:'2026-02-01', amount:5, name:'Shop' };
  const before = readFileSync(db.path, 'utf8');
  assert.throws(() => applyPlaidUpdates(db, 1, 1, '', updates([entry, { ...entry, transaction_id:'' }], 'bad')), /invalid transaction/);
  assert.equal(readFileSync(db.path, 'utf8'), before);
  applyPlaidUpdates(db, 1, 1, '', updates([entry], 'one'));
  applyPlaidUpdates(db, 1, 1, 'one', updates([entry], 'two'));
  assert.equal(db.state.plaidImportItems.length, 1);
  assert.equal(db.state.transactions.length, 1);
}));

test('persistent encryption key permits recovery and a different key cannot decrypt', () => {
  const config = { clientId:'id', secret:'secret', key:'a'.repeat(64), environment:'production' };
  const encrypted = encryptPlaidToken('access-token', config);
  assert.equal(decryptPlaidToken(encrypted, { ...config }), 'access-token');
  assert.throws(() => decryptPlaidToken(encrypted, { ...config, key:'b'.repeat(64) }), /could not be decrypted/);
});

test('pagination mutation restarts from the original cursor without applying partial pages', async () => {
  let calls = 0;
  const request = async (_config, _endpoint, payload) => {
    calls += 1;
    if (calls === 1) { assert.equal(payload.cursor, 'original'); return { added:[{ transaction_id:'partial' }], next_cursor:'partial', has_more:true }; }
    if (calls === 2) { const error = new Error('retry'); error.code='TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION'; throw error; }
    assert.equal(payload.cursor, 'original'); return { added:[{ transaction_id:'complete' }], next_cursor:'done', has_more:false };
  };
  const result = await readPlaidUpdates({}, 'token', 'original', request);
  assert.deepEqual(result.added, [{ transaction_id:'complete' }]);
  assert.equal(result.cursor, 'done');
});

test('mapped accounts use separate cursors, replay legacy items once, and hide unmapped items', () => withDb(db => {
  const connection = db.state.plaidConnections[0];
  connection.environment = 'sandbox'; connection.cursor = 'legacy-item-cursor';
  connection.accounts = [{ id:'bank', type:'depository' }, { id:'card', type:'credit' }];
  connection.mappings = { bank:1 };
  db.state.simplefinConnections = [];
  const bank = { transaction_id:'bank-tx', account_id:'bank', date:'2026-02-01', amount:5, name:'Shop' };
  const card = { transaction_id:'card-tx', account_id:'card', date:'2026-02-02', amount:8, name:'Cafe' };
  applyPlaidUpdates(db, 1, 1, 'legacy-item-cursor', updates([bank, card], 'legacy-next'));
  assert.equal(listPlaidItems(db, 1, 'sandbox').length, 1);
  applyPlaidUpdates(db, 1, 1, '', updates([bank], 'bank-cursor'), { externalId:'bank', localId:1 });
  assert.equal(db.state.plaidImportItems.length, 2);
  assert.equal(db.state.plaidConnections[0].cursor, 'legacy-next');
  assert.equal(db.state.plaidConnections[0].accountCursors.bank, 'bank-cursor');
  assert.ok(!('accountCursors' in listPlaidConnections(db, 1, 'sandbox')[0]));
  assert.throws(() => applyPlaidUpdates(db, 1, 1, '', updates([card], 'bad'), { externalId:'card', localId:2 }), /mapping changed/);
  updatePlaidMappings(db, 1, 1, { bank:1, card:2 });
  applyPlaidUpdates(db, 1, 1, '', updates([card], 'card-cursor'), { externalId:'card', localId:2 });
  assert.equal(db.state.plaidImportItems.length, 2);
  assert.equal(listPlaidItems(db, 1, 'sandbox').length, 2);
  assert.throws(() => applyPlaidUpdates(db, 1, 1, 'bank-cursor', updates([card], 'bad'), { externalId:'bank', localId:1 }), /different account/);
  assert.equal(db.state.plaidConnections[0].accountCursors.bank, 'bank-cursor');
}));

test('account sync requests start without the old cursor and pass the account in options', async () => {
  const seen = [];
  const request = async (_config, _endpoint, payload) => { seen.push(payload); return { added:[], next_cursor:'next', has_more:false }; };
  await readPlaidUpdates({}, 'token', '', request, 'bank');
  assert.equal(seen[0].options.account_id, 'bank');
  assert.ok(!('cursor' in seen[0]));
});

test('review filter and sorting use the selected account and stable ordering', () => {
  const accounts = [{ id:1, name:'Checking' }, { id:2, name:'Card' }];
  const rows = [{ id:1, accountId:1, title:'Zoo', date:'2026-01-02' }, { id:2, accountId:2, title:'Apple', date:'2026-01-01' }, { id:3, accountId:2, title:'Bakery', date:'2026-01-03' }];
  assert.deepEqual(filterAndSortReviews(rows, accounts, { accountFilter:'2', sortKey:'name', sortDirection:'asc' }).map((item) => item.id), [2, 3]);
  assert.deepEqual(filterAndSortReviews(rows, accounts, { sortKey:'date', sortDirection:'desc' }).map((item) => item.id), [3, 1, 2]);
  assert.deepEqual(filterAndSortReviews(rows, accounts, { sortKey:'account', sortDirection:'asc' }).map((item) => item.id), [2, 3, 1]);
});
