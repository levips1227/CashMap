import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyPlaidUpdates, resolvePlaidItem } from '../server/plaidStore.js';
import { encryptPlaidToken, decryptPlaidToken, readPlaidUpdates } from '../server/plaidClient.js';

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
