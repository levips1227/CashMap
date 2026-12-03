import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { suggestCategory, suggestCreditAllocation } from '../src/components/plaidSuggestions.js';
import { applyPlaidUpdates, resolvePlaidItem, assertPlaidInstitutionAvailable } from '../server/plaidStore.js';
import { planBulkReviews } from '../src/components/plaidBulkReview.js';

const categories = ['Groceries', 'Dining', 'Shopping', 'Payroll'];
const item = { title:'Fresh Market #1', direction:'expense', plaidCategory:'GENERAL_MERCHANDISE' };
const tx = (title, category, overrides = {}) => ({ title, category, direction:'expense', status:'cleared', ...overrides });

test('history wins over Plaid and normalizes merchant case and punctuation', () => {
  assert.deepEqual(suggestCategory(item, [tx('FRESH MARKET 1', 'Groceries')], categories), { category:'Groceries', source:'History' });
});
test('conflicting merchant history requires a choice', () => {
  assert.deepEqual(suggestCategory(item, [tx('Fresh Market #1', 'Groceries'), tx('Fresh Market #1', 'Dining')], categories), { category:'', source:'Conflicting history' });
});
test('detailed Plaid category falls back only to an available exact category alias', () => {
  assert.deepEqual(suggestCategory({ ...item, plaidCategory:'FOOD_AND_DRINK', plaidCategoryDetailed:'FOOD_AND_DRINK_GROCERIES' }, [], categories), { category:'Groceries', source:'Plaid' });
  assert.equal(suggestCategory({ ...item, plaidCategory:'FOOD_AND_DRINK', plaidCategoryDetailed:'FOOD_AND_DRINK_GROCERIES' }, [], ['Travel']).category, '');
});
test('transfer and loan categories do not get expense suggestions', () => {
  assert.equal(suggestCategory({ ...item, plaidCategory:'TRANSFER_OUT' }, [tx(item.title, 'Groceries')], categories).category, '');
  assert.equal(suggestCategory({ ...item, plaidCategory:'LOAN_PAYMENTS' }, [], categories).category, '');
});
test('history only includes the same direction, posted categories and available categories', () => {
  assert.equal(suggestCategory({ ...item, plaidCategory:'' }, [tx(item.title, 'Groceries', { direction:'income' }), tx(item.title, 'Dining', { status:'projected' }), tx(item.title, 'Deleted')], categories).category, '');
});
test('credit allocation learns recorded choices for the same card and bank name', () => {
  const credit = { title:'PLATINUM RESY CREDIT', direction:'income', accountId:2 };
  const history = [{ id:10, title:'Renamed reward', direction:'income', accountId:2, status:'cleared', statementCreditAllocation:'current' }];
  const links = [{ matchedTransactionId:10, accountId:2, workflow:'matched', title:'Platinum Resy Credit' }];
  assert.deepEqual(suggestCreditAllocation(credit, history, links), { allocation:'current', source:'History' });
  assert.equal(suggestCreditAllocation({ ...credit, accountId:3 }, history, links).allocation, '');
  assert.equal(suggestCreditAllocation(credit, [{ ...history[0], status:'projected' }], links).allocation, '');
  assert.equal(suggestCreditAllocation(credit, [{ ...history[0], statementDate:'2026-11-20' }], links).allocation, '');
  assert.equal(suggestCreditAllocation(credit, [{ ...history[0], statementCreditAllocation:'previous' }], links).allocation, 'previous');
  assert.deepEqual(suggestCreditAllocation(credit, [...history, { ...history[0], id:11, title:'Platinum Resy Credit', statementCreditAllocation:'previous' }], links), { allocation:'', source:'Conflicting history' });
});

test('bulk posting preserves a suggested credit allocation and rejects unresolved conflicts', () => {
  const item = { id:1, accountId:2, workflow:'review', title:'Reward', direction:'income' };
  const choice = { mode:'category', category:'Dining', isCardCredit:true, creditAllocation:'current', creditAllocationExplicit:true };
  const [posted] = planBulkReviews([{ item, decision:choice }], categories);
  assert.equal(posted.payload.statementCreditAllocation, 'current');
  const [conflict] = planBulkReviews([{ item, decision:{ ...choice, creditAllocation:'' } }], categories);
  assert.match(conflict.error, /Choose which statement/);
  assert.equal(conflict.payload, undefined);
});

test('sync preserves detailed category in the isolated store', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cashmap-plaid-category-'));
  try {
    const db = { path:path.join(dir, 'db.json'), state:{ counters:{ plaidImportItems:1 }, plaidConnections:[{ id:1, householdId:1, cursor:'', mappings:{}, accounts:[] }], plaidImportItems:[], transactions:[] } };
    writeFileSync(db.path, JSON.stringify(db.state));
    applyPlaidUpdates(db, 1, 1, '', { added:[{ transaction_id:'test', account_id:'bank', date:'2026-01-01', amount:12, name:'Shop', personal_finance_category:{ primary:'FOOD_AND_DRINK', detailed:'FOOD_AND_DRINK_GROCERIES' } }], modified:[], removed:[], cursor:'next' });
    assert.equal(db.state.plaidImportItems[0].plaidCategoryDetailed, 'FOOD_AND_DRINK_GROCERIES');
    assert.equal(db.state.transactions.length, 0);
  } finally { rmSync(dir, { recursive:true, force:true }); }
});
test('bulk processing rejects duplicate matches and preserves exceptional items for review', () => {
  const bankItem = { accountId:1, workflow:'review', title:'Shop' };
  const match = { mode:'match', matchId:'4', candidates:[{ id:4 }] };
  const plan = planBulkReviews([
    { item:{ ...bankItem, id:1 }, decision:match },
    { item:{ ...bankItem, id:2 }, decision:match },
    { item:{ ...bankItem, id:3, plaidCategory:'TRANSFER_OUT' }, decision:{ mode:'category', category:'Groceries' } },
    { item:{ ...bankItem, id:4, workflow:'changed' }, decision:{ mode:'category', category:'Groceries' } },
    { item:{ ...bankItem, id:5 }, decision:{ mode:'category', category:'Groceries' } },
  ], categories);
  assert.ok(plan.slice(0, 4).every((entry) => entry.error && !entry.payload));
  assert.deepEqual(plan[4].payload, { action:'create', category:'Groceries', title:'Shop' });
});
test('card opening date prevents a historical import with a clear validation error and no mutation', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cashmap-card-review-'));
  try {
    const db = { path:path.join(dir, 'db.json'), state:{ counters:{ transactions:1 }, plaidConnections:[{ id:1, householdId:1, mappings:{ bank:2 } }], accounts:[{ id:2, householdId:1, trackingType:'credit', openingBalanceDate:'2026-12-01' }], plaidImportItems:[{ id:1, householdId:1, connectionId:1, externalAccountId:'bank', workflow:'review', date:'2026-11-25', title:'Airline', amount:500, direction:'expense' }], transactions:[] } };
    writeFileSync(db.path, JSON.stringify(db.state));
    const original = JSON.stringify(db.state);
    assert.throws(() => resolvePlaidItem(db, 1, 1, 1, 'create', { category:'Travel' }), (error) => error.status === 400 && /predates the account opening balance/.test(error.message));
    assert.equal(JSON.stringify(db.state), original);
    const planned = planBulkReviews([{ item:{ ...db.state.plaidImportItems[0], accountId:2 }, account:db.state.accounts[0], decision:{ mode:'category', category:'Travel' } }], ['Travel']);
    assert.match(planned[0].error, /before this account's opening balance/);
    db.state.accounts[0].openingBalanceDate = '2026-01-01';
    resolvePlaidItem(db, 1, 1, 1, 'create', { category:'Travel' });
    assert.equal(db.state.transactions.length, 1);
    assert.equal(db.state.plaidImportItems[0].workflow, 'matched');
    assert.throws(() => resolvePlaidItem(db, 1, 1, 1, 'create', { category:'Travel' }), /no longer awaiting review/);
    assert.equal(db.state.transactions.length, 1);
  } finally { rmSync(dir, { recursive:true, force:true }); }
});
for (const changed of [false, true]) {
  test(`pending-to-posted keeps its ledger link${changed ? ' when the amount changes' : ''}`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cashmap-pending-'));
    try {
      const db = { path:path.join(dir, 'db.json'), state:{ counters:{ plaidImportItems:2 }, plaidConnections:[{ id:1, householdId:1, cursor:'old', mappings:{ bank:2 }, accounts:[] }], plaidImportItems:[{ id:1, householdId:1, connectionId:1, externalId:'pending-id', externalAccountId:'bank', workflow:'matched', matchedTransactionId:5, resolution:'create' }], transactions:[{ id:5, householdId:1, accountId:2, direction:'expense', amount:10, status:'projected' }] } };
      writeFileSync(db.path, JSON.stringify(db.state));
      applyPlaidUpdates(db, 1, 1, 'old', { added:[{ transaction_id:'posted-id', pending_transaction_id:'pending-id', account_id:'bank', date:'2026-01-02', amount:changed ? 12 : 10, name:'Shop', pending:false }], modified:[], removed:[{ transaction_id:'pending-id' }], cursor:'next' });
      const posted = db.state.plaidImportItems.find((record) => record.externalId === 'posted-id');
      assert.equal(posted.matchedTransactionId, 5);
      assert.equal(posted.workflow, changed ? 'changed' : 'matched');
      assert.equal(db.state.transactions.length, 1);
      assert.equal(db.state.transactions[0].status, changed ? 'projected' : 'cleared');
      assert.equal(db.state.transactions[0].amount, 10);
    } finally { rmSync(dir, { recursive:true, force:true }); }
  });
}

test('Plaid sync leaves existing transactions unchanged until reviewed, and matches a cleared entry without changing it', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cashmap-review-existing-'));
  try {
    const tx = { id:5, householdId:1, accountId:2, direction:'expense', amount:10, date:'2026-01-02', status:'cleared', clearedOn:'2026-01-03', category:'Groceries', title:'Existing purchase' };
    const db = { path:path.join(dir, 'db.json'), state:{ counters:{ plaidImportItems:1 }, plaidConnections:[{ id:1, householdId:1, cursor:'', mappings:{ bank:2 }, accounts:[] }], accounts:[{ id:2, householdId:1, trackingType:'cash', openingBalanceDate:'2026-01-01' }], plaidImportItems:[], transactions:[tx] } };
    writeFileSync(db.path, JSON.stringify(db.state));
    const before = JSON.stringify(tx);
    applyPlaidUpdates(db, 1, 1, '', { added:[{ transaction_id:'bank-id', account_id:'bank', date:'2026-01-02', amount:10, name:'Shop' }], modified:[], removed:[], cursor:'next' });
    assert.equal(JSON.stringify(db.state.transactions[0]), before);
    assert.equal(db.state.plaidImportItems[0].workflow, 'review');
    resolvePlaidItem(db, 1, 1, db.state.plaidImportItems[0].id, 'match', { transactionId:5 });
    assert.equal(JSON.stringify(db.state.transactions[0]), before);
    assert.equal(db.state.plaidImportItems[0].matchedTransactionId, 5);
  } finally { rmSync(dir, { recursive:true, force:true }); }
});

test('cash opening date blocks historical imports without changing the ledger', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cashmap-opening-cash-'));
  try {
    const db = { path:path.join(dir, 'db.json'), state:{ counters:{ transactions:1 }, plaidConnections:[{ id:1, householdId:1, mappings:{ bank:2 } }], accounts:[{ id:2, householdId:1, trackingType:'cash', openingBalanceDate:'2026-02-01' }], plaidImportItems:[{ id:1, householdId:1, connectionId:1, externalAccountId:'bank', workflow:'review', date:'2026-01-01', title:'Shop', amount:10, direction:'expense' }], transactions:[] } };
    writeFileSync(db.path, JSON.stringify(db.state));
    const before = JSON.stringify(db.state);
    assert.throws(() => resolvePlaidItem(db, 1, 1, 1, 'create', { category:'Shopping' }), /predates the account opening balance/);
    assert.equal(JSON.stringify(db.state), before);
  } finally { rmSync(dir, { recursive:true, force:true }); }
});


test('duplicate institution is rejected before exchanging a new public token', () => {
  const db = { state:{ plaidConnections:[{ householdId:1, environment:'production', institutionId:'ins_100' }] } };
  assert.throws(() => assertPlaidInstitutionAvailable(db, 1, 'production', 'ins_100'), /already connected/);
  assert.doesNotThrow(() => assertPlaidInstitutionAvailable(db, 1, 'production', 'ins_101'));
  assert.doesNotThrow(() => assertPlaidInstitutionAvailable(db, 2, 'production', 'ins_100'));
  assert.throws(() => assertPlaidInstitutionAvailable(db, 1, 'production', ''), /did not provide/);
});
