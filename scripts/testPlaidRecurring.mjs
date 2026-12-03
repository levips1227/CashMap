import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { savePlaidRecurringStreams, setPlaidRecurringWorkflow } from '../server/plaidStore.js';
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cashmap-recurring-'));
try {
  const db = { path: path.join(directory, 'state.json'), state: { plaidConnections: [{ id: 1, householdId: 1, mappings: { bank: 2 } }] } };
  const stream = { streamId: 'stream-a', externalAccountId: 'bank', transactionIds: ['txn-a'], amount: 25 };
  savePlaidRecurringStreams(db, 1, 1, [stream]);
  assert.equal(db.state.plaidConnections[0].recurringStreams[0].workflow, 'review');
  setPlaidRecurringWorkflow(db, 1, 1, 'stream-a', 'ignored');
  savePlaidRecurringStreams(db, 1, 1, [{ ...stream, amount: 30 }]);
  assert.equal(db.state.plaidConnections[0].recurringStreams[0].workflow, 'ignored');
  assert.equal(db.state.plaidConnections[0].recurringStreams[0].amount, 30);
  savePlaidRecurringStreams(db, 1, 1, []);
  assert.equal(db.state.plaidConnections[0].recurringStreams[0].workflow, 'ignored');
  setPlaidRecurringWorkflow(db, 1, 1, 'stream-a', 'review');
  assert.throws(() => setPlaidRecurringWorkflow(db, 2, 1, 'stream-a', 'ignored'));
  assert.throws(() => setPlaidRecurringWorkflow(db, 1, 1, 'missing', 'ignored'));
  console.log('Plaid recurring review storage checks passed.');
} finally { fs.rmSync(directory, { recursive: true, force: true }); }
