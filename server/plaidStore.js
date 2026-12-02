import fs from 'node:fs';

const copy = (value) => JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();
class PlaidReviewError extends Error { constructor(message) { super(message); this.status = 400; } }
function mutate(db, operation) {
  const next = copy(db.state);
  const output = operation(next);
  const temp = `${db.path}.${process.pid}.${Date.now()}.plaid.tmp`;
  try { fs.writeFileSync(temp, JSON.stringify(next, null, 2), { flag: 'wx' }); fs.renameSync(temp, db.path); }
  catch (error) { try { fs.unlinkSync(temp); } catch { /* Nothing left to clean up. */ } throw error; }
  db.state = next;
  return copy(output);
}
const requireConnection = (state, householdId, id) => {
  const item = state.plaidConnections.find((record) => record.householdId === householdId && record.id === Number(id));
  if (!item) throw new Error('Plaid connection was not found.');
  return item;
};
export function listPlaidConnections(db, householdId, environment) {
  return db.state.plaidConnections.filter((item) => item.householdId === householdId && item.environment === environment).map((item) => { const safe = copy(item); delete safe.accessTokenEncrypted; delete safe.cursor; return safe; });
}
export function getPlaidConnection(db, householdId, id) { return copy(requireConnection(db.state, householdId, id)); }
export function listPlaidItems(db, householdId, environment) {
  const ids = new Set(db.state.plaidConnections.filter((item) => item.householdId === householdId && item.environment === environment).map((item) => item.id));
  return db.state.plaidImportItems.filter((item) => item.householdId === householdId && ids.has(item.connectionId)).map((item) => {
    const connection = db.state.plaidConnections.find((entry) => entry.id === item.connectionId);
    return { ...copy(item), accountId: Number(connection?.mappings?.[item.externalAccountId]) || null };
  });
}
export function createPlaidConnection(db, input) {
  return mutate(db, (state) => {
    if (state.plaidConnections.some((item) => item.environment === input.environment && item.itemId === input.itemId)) throw new Error('This Plaid connection is already linked.');
    const id = state.counters.plaidConnections++;
    const record = { id, ...copy(input), mappings: {}, cursor: '', createdAt: now(), updatedAt: now(), lastSyncedAt: null };
    state.plaidConnections.push(record);
    const { accessTokenEncrypted, cursor, ...safe } = record; void accessTokenEncrypted; void cursor;
    return safe;
  });
}
export function updatePlaidMappings(db, householdId, id, mappings) {
  return mutate(db, (state) => {
    const connection = requireConnection(state, householdId, id);
    for (const item of state.plaidImportItems.filter((record) => record.connectionId === connection.id && record.matchedTransactionId)) {
      if (Number(connection.mappings?.[item.externalAccountId] || 0) !== Number(mappings[item.externalAccountId] || 0)) throw new Error('An account with matched transactions cannot be remapped.');
    }
    for (const [externalId, accountId] of Object.entries(mappings)) {
      const remote = connection.accounts.find((item) => item.id === externalId);
      const local = state.accounts.find((item) => item.householdId === householdId && item.id === Number(accountId));
      if (!remote || !local || !['cash', 'credit'].includes(local.trackingType || 'cash')) throw new Error('Choose an existing cash or credit-card account.');
      if ((remote.type === 'credit') !== (local.trackingType === 'credit')) throw new Error('Credit-card accounts must map to credit cards; bank accounts must map to cash accounts.');
      if (state.plaidConnections.some((other) => other.householdId === householdId && other.environment === connection.environment && other.id !== connection.id && Object.values(other.mappings || {}).some((value) => Number(value) === Number(accountId)))) throw new Error('This CashMap account is already mapped to another Plaid connection.');
      if (state.simplefinConnections.some((other) => other.householdId === householdId && Object.values(other.mappings || {}).some((value) => Number(value) === Number(accountId)))) throw new Error('This account is mapped to SimpleFIN. Disconnect or unmap it there before mapping it to Plaid.');
    }
    const numbers = Object.values(mappings).map(Number);
    if (new Set(numbers).size !== numbers.length) throw new Error('Each Plaid account must map to a different CashMap account.');
    connection.mappings = copy(mappings); connection.updatedAt = now();
    return { id: connection.id, mappings: connection.mappings };
  });
}
function signedForAccount(tx, accountId) {
  if (tx.direction === 'transfer') return tx.accountId === accountId ? 1 : tx.toAccountId === accountId ? -1 : 0;
  if (tx.accountId !== accountId) return 0;
  return tx.direction === 'expense' ? 1 : tx.direction === 'income' ? -1 : 0;
}
function businessDays(left, right) {
  const start = new Date(`${left}T00:00:00Z`); const end = new Date(`${right}T00:00:00Z`);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return Infinity;
  const direction = start <= end ? 1 : -1; let count = 0;
  for (let day = new Date(start); day.getTime() !== end.getTime(); day.setUTCDate(day.getUTCDate() + direction)) { if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) count += 1; if (count > 2) break; }
  return count;
}
export function applyPlaidUpdates(db, householdId, connectionId, expectedCursor, updates) {
  return mutate(db, (state) => {
    const connection = requireConnection(state, householdId, connectionId);
    if ((connection.cursor || '') !== (expectedCursor || '')) throw new Error('Another sync completed first; retry to avoid losing updates.');
    const incoming = [...updates.added, ...updates.modified];
    for (const raw of incoming) {
      if (!raw.transaction_id || !raw.account_id || !Number.isFinite(Number(raw.amount)) || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date || '')) throw new Error('Plaid returned an invalid transaction; no updates were saved.');
      const existing = state.plaidImportItems.find((item) => item.connectionId === connection.id && item.externalId === raw.transaction_id);
      const prior = raw.pending_transaction_id ? state.plaidImportItems.find((item) => item.connectionId === connection.id && item.externalId === raw.pending_transaction_id) : null;
      if (prior) { prior.workflow = 'superseded'; prior.supersededBy = raw.transaction_id; prior.updatedAt = now(); }
      const record = existing || { id: state.counters.plaidImportItems++, householdId, connectionId: connection.id, externalId: raw.transaction_id, createdAt: now(), workflow: 'review' };
      const old = existing ? copy(existing) : null;
      Object.assign(record, { externalAccountId: raw.account_id, date: raw.date, title: String(raw.merchant_name || raw.name || 'Bank transaction').slice(0, 250), amount: Math.round(Math.abs(Number(raw.amount)) * 100) / 100, direction: Number(raw.amount) >= 0 ? 'expense' : 'income', pending: Boolean(raw.pending), pendingTransactionId: raw.pending_transaction_id || '', plaidCategory: raw.personal_finance_category?.primary || '', plaidCategoryDetailed: raw.personal_finance_category?.detailed || '', updatedAt: now() });
      if (!existing && prior?.matchedTransactionId) {
        const transaction = state.transactions.find((tx) => tx.householdId === householdId && tx.id === prior.matchedTransactionId);
        const accountId = Number(connection.mappings?.[record.externalAccountId] || 0);
        const sign = record.direction === 'expense' ? 1 : -1;
        record.matchedTransactionId = prior.matchedTransactionId;
        record.resolution = prior.resolution;
        if (!record.pending && transaction && accountId && signedForAccount(transaction, accountId) === sign && Math.abs(Number(transaction.amount) - record.amount) < 0.005) {
          transaction.status = 'cleared'; transaction.clearedOn = record.date; transaction.updatedAt = now(); record.workflow = 'matched';
        } else {
          // Preserve the existing ledger entry when the posted amount or account differs.
          record.workflow = 'changed';
        }
      }
      if (old && old.matchedTransactionId && (old.amount !== record.amount || old.date !== record.date || old.direction !== record.direction || old.externalAccountId !== record.externalAccountId)) record.workflow = 'changed';
      if (!existing) state.plaidImportItems.push(record);
      if (!record.pending && record.workflow === 'review') {
        const accountId = Number(connection.mappings?.[record.externalAccountId] || 0);
        const related = incoming.filter((other) => other.transaction_id !== raw.transaction_id && other.account_id === raw.account_id && !other.pending && Math.abs(Number(other.amount) - Number(raw.amount)) < 0.005 && businessDays(other.date, raw.date) <= 2);
        const transferLike = record.plaidCategory === 'LOAN_PAYMENTS' || record.plaidCategory === 'TRANSFER_IN' || record.plaidCategory === 'TRANSFER_OUT' || (connection.accounts.find((item) => item.id === raw.account_id)?.type === 'credit' && record.direction === 'income');
        const candidates = state.transactions.filter((tx) => tx.householdId === householdId && tx.status !== 'cleared' && !tx.bankExternalId && signedForAccount(tx, accountId) === (record.direction === 'expense' ? 1 : -1) && Math.abs(Number(tx.amount) - record.amount) < 0.005 && businessDays(tx.date, record.date) <= 2 && (!transferLike || tx.direction === 'transfer') && !state.plaidImportItems.some((item) => item.id !== record.id && item.matchedTransactionId === tx.id && item.workflow === 'matched'));
        if (accountId && !related.length && candidates.length === 1) { const tx = candidates[0]; tx.status = 'cleared'; tx.clearedOn = record.date; tx.updatedAt = now(); record.workflow = 'matched'; record.matchedTransactionId = tx.id; record.resolution = 'auto-match'; }
      }
    }
    for (const removed of updates.removed) {
      const item = state.plaidImportItems.find((record) => record.connectionId === connection.id && record.externalId === removed.transaction_id);
      if (item && item.workflow !== 'superseded') { item.workflow = item.matchedTransactionId ? 'removed-linked' : 'removed'; item.updatedAt = now(); }
    }
    connection.cursor = updates.cursor; connection.lastSyncedAt = now(); connection.updatedAt = now();
    return { count: incoming.length, removed: updates.removed.length };
  });
}
export function updatePlaidConnection(db, householdId, id, patch) {
  return mutate(db, (state) => { const connection = requireConnection(state, householdId, id); Object.assign(connection, copy(patch), { updatedAt: now() }); return { id: connection.id }; });
}
export function resolvePlaidItem(db, householdId, connectionId, itemId, action, input = {}) {
  return mutate(db, (state) => {
    const connection = requireConnection(state, householdId, connectionId);
    const item = state.plaidImportItems.find((record) => record.householdId === householdId && record.connectionId === connection.id && record.id === Number(itemId));
    if (!item || !['review', 'changed', 'removed-linked'].includes(item.workflow)) throw new PlaidReviewError('This Plaid item is no longer awaiting review.');
    if (action === 'ignore') { item.workflow = 'ignored'; item.updatedAt = now(); return { itemId: item.id }; }
    if (item.workflow === 'removed-linked') throw new PlaidReviewError('This bank item was removed. Keep the ledger entry or edit it separately.');
    const accountId = Number(connection.mappings?.[item.externalAccountId] || 0);
    const account = state.accounts.find((record) => record.householdId === householdId && record.id === accountId);
    if (!account) throw new PlaidReviewError('Map this Plaid account to a CashMap account first.');
    if (account.trackingType === 'credit' && item.date < account.openingBalanceDate) throw new PlaidReviewError('This item predates the card opening balance. Adjust the opening date or ignore this item.');
    let transaction;
    if (action === 'match') {
      transaction = state.transactions.find((record) => record.householdId === householdId && record.id === Number(input.transactionId));
      const sign = item.direction === 'expense' ? 1 : -1;
      if (!transaction || signedForAccount(transaction, accountId) !== sign || Math.abs(Number(transaction.amount) - item.amount) >= 0.005) throw new PlaidReviewError('Choose a ledger transaction with the same account, direction and amount.');
      if (state.plaidImportItems.some((other) => other.id !== item.id && other.householdId === householdId && other.matchedTransactionId === transaction.id && other.externalAccountId === item.externalAccountId && other.workflow === 'matched')) throw new PlaidReviewError('That ledger transaction is already linked to this account’s bank activity.');
      if (transaction.bankExternalId) throw new PlaidReviewError('That ledger transaction is already linked to another bank import.');
      if (transaction.status === 'cleared' && item.matchedTransactionId !== transaction.id && !state.plaidImportItems.some((other) => other.householdId === householdId && other.matchedTransactionId === transaction.id && other.workflow === 'matched' && other.externalAccountId !== item.externalAccountId)) throw new PlaidReviewError('Choose an uncleared transaction, or the other side of an already matched transfer.');
    } else if (action === 'create' || action === 'transfer') {
      let sourceId = accountId; let destinationId = null; let direction = item.direction;
      if (action === 'transfer') {
        const other = state.accounts.find((record) => record.householdId === householdId && record.id === Number(input.otherAccountId) && record.trackingType !== 'loan');
        if (!other || other.id === accountId) throw new PlaidReviewError('Choose a different cash or credit-card account for the transfer.');
        if (other.trackingType === 'credit' && item.date < other.openingBalanceDate) throw new PlaidReviewError('This item predates the other card opening balance.');
        direction = 'transfer'; sourceId = item.direction === 'expense' ? accountId : other.id; destinationId = item.direction === 'expense' ? other.id : accountId;
      }
      const id = state.counters.transactions++;
      transaction = { id, householdId, date: item.date, title: item.title, amount: item.amount, direction, status: item.pending ? 'projected' : 'cleared', accountId: sourceId, toAccountId: destinationId, category: direction === 'transfer' ? '' : String(input.category || '').trim().slice(0, 120), notes: 'Imported from Plaid', recurringRuleId: null, occurrenceKey: '', clearedOn: item.pending ? null : item.date, reconciliationId: null, createdAt: now(), updatedAt: now() };
      state.transactions.push(transaction);
    } else throw new PlaidReviewError('Choose match, create, transfer, or ignore.');
    if (!item.pending) { transaction.status = 'cleared'; transaction.clearedOn = item.date; transaction.updatedAt = now(); }
    item.workflow = 'matched'; item.matchedTransactionId = transaction.id; item.resolution = action; item.updatedAt = now();
    return { itemId: item.id, transactionId: transaction.id };
  });
}
