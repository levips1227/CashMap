import fs from 'node:fs';
import { matchesBankItem, recurringMatchCandidates, signedForAccount } from '../src/plaidMatchCandidates.js';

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
  return db.state.plaidConnections.filter((item) => item.householdId === householdId && item.environment === environment).map((item) => { const safe = copy(item); delete safe.accessTokenEncrypted; delete safe.cursor; delete safe.accountCursors; return safe; });
}
export function getPlaidConnection(db, householdId, id) { return copy(requireConnection(db.state, householdId, id)); }
export function listPlaidItems(db, householdId, environment) {
  const connections = new Map(db.state.plaidConnections.filter((item) => item.householdId === householdId && item.environment === environment).map((item) => [item.id, item]));
  return db.state.plaidImportItems.filter((item) => item.householdId === householdId && Number(connections.get(item.connectionId)?.mappings?.[item.externalAccountId])).map((item) => {
    const connection = connections.get(item.connectionId);
    const accountId = Number(connection.mappings[item.externalAccountId]);
    const update = isPostedChange(item) ? postedChange(db.state, item, accountId) : null;
    return { ...copy(item), accountId, ...(update && { updateBlockedReason: update.error || '' }) };
  });
}
export function assertPlaidInstitutionAvailable(db, householdId, environment, institutionId) {
  if (!/^ins_[A-Za-z0-9]+$/.test(institutionId)) throw new Error('Plaid did not provide an institution identifier. Try connecting again.');
  if (db.state.plaidConnections.some((item) => item.householdId === householdId && item.environment === environment && !item.disconnected && item.institutionId === institutionId)) throw new Error('This institution is already connected to this household. Review the existing connection before linking again.');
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
function isPostedChange(item) {
  return item?.workflow === 'changed' && !item.pending && Boolean(item.matchedTransactionId);
}

function postedChange(state, item, accountId) {
  const transaction = state.transactions.find((tx) => tx.householdId === item.householdId && tx.id === item.matchedTransactionId);
  if (!transaction) return { error: 'The linked ledger entry is unavailable.' };
  if (signedForAccount(transaction, accountId) !== (item.direction === 'expense' ? 1 : -1)) {
    return { error: 'The bank account or direction differs from the linked ledger entry.' };
  }
  if (transaction.reconciliationId || state.reconciliations?.some((record) => record.householdId === item.householdId && record.transactionIds?.includes(transaction.id))) {
    return { error: 'Remove the saved reconciliation before updating this entry.' };
  }
  const accountIds = transaction.direction === 'transfer' ? [transaction.accountId, transaction.toAccountId] : [transaction.accountId];
  for (const id of accountIds) {
    const account = state.accounts.find((entry) => entry.householdId === item.householdId && entry.id === id);
    if (!account || account.trackingType === 'loan') return { error: 'A ledger account for this entry is unavailable.' };
    if (account.openingBalanceDate && item.date < account.openingBalanceDate) return { error: 'The posted date is before an account opening balance.' };
  }
  const otherBankLink = transaction.bankExternalId || state.plaidImportItems.some((other) =>
    other.householdId === item.householdId && other.id !== item.id && other.matchedTransactionId === transaction.id
    && !['superseded', 'removed'].includes(other.workflow));
  if (otherBankLink) return { error: 'Another bank item also links to this ledger entry. Review the links before updating.' };
  return { transaction };
}
export function applyPlaidUpdates(db, householdId, connectionId, expectedCursor, updates, accountScope = null) {
  return mutate(db, (state) => {
    const connection = requireConnection(state, householdId, connectionId);
    if (accountScope && connection.disconnected) throw new Error('The connection was disconnected during sync.');
    const cursor = accountScope ? connection.accountCursors?.[accountScope.externalId] : connection.cursor;
    if ((cursor || '') !== (expectedCursor || '')) throw new Error('Another sync completed first; retry to avoid losing updates.');
    if (accountScope && Number(connection.mappings?.[accountScope.externalId]) !== Number(accountScope.localId)) throw new Error('The account mapping changed during sync. Retry sync.');
    const incoming = [...updates.added, ...updates.modified];
    for (const raw of incoming) {
      if (!raw.transaction_id || !raw.account_id || !Number.isFinite(Number(raw.amount)) || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date || '')) throw new Error('Plaid returned an invalid transaction; no updates were saved.');
      if (accountScope && raw.account_id !== accountScope.externalId) throw new Error('Plaid returned activity for a different account; no updates were saved.');
      const existing = state.plaidImportItems.find((item) => item.connectionId === connection.id && item.externalId === raw.transaction_id);
      const prior = raw.pending_transaction_id ? state.plaidImportItems.find((item) => item.connectionId === connection.id && item.externalId === raw.pending_transaction_id) : null;
      const priorWasIgnored = prior?.workflow === 'ignored';
      if (prior) { prior.workflow = 'superseded'; prior.supersededBy = raw.transaction_id; prior.updatedAt = now(); }
      const record = existing || { id: state.counters.plaidImportItems++, householdId, connectionId: connection.id, externalId: raw.transaction_id, createdAt: now(), workflow: 'review' };
      const old = existing ? copy(existing) : null;
      Object.assign(record, { externalAccountId: raw.account_id, date: raw.date, title: String(raw.merchant_name || raw.name || 'Bank transaction').slice(0, 250), amount: Math.round(Math.abs(Number(raw.amount)) * 100) / 100, direction: Number(raw.amount) >= 0 ? 'expense' : 'income', pending: Boolean(raw.pending), pendingTransactionId: raw.pending_transaction_id || '', plaidCategory: raw.personal_finance_category?.primary || '', plaidCategoryDetailed: raw.personal_finance_category?.detailed || '', updatedAt: now() });
      if (!existing && priorWasIgnored && !prior.matchedTransactionId) { record.workflow = 'ignored'; record.ignoredWorkflow = 'review'; }
      if (!existing && prior?.matchedTransactionId) {
        const transaction = state.transactions.find((tx) => tx.householdId === householdId && tx.id === prior.matchedTransactionId);
        const accountId = Number(connection.mappings?.[record.externalAccountId] || 0);
        const sign = record.direction === 'expense' ? 1 : -1;
        record.matchedTransactionId = prior.matchedTransactionId;
        record.resolution = prior.resolution;
        if (!priorWasIgnored && !record.pending && transaction && accountId && signedForAccount(transaction, accountId) === sign && Math.abs(Number(transaction.amount) - record.amount) < 0.005) {
          if (transaction.status !== 'cleared') { transaction.status = 'cleared'; transaction.clearedOn = record.date; transaction.updatedAt = now(); }
          record.workflow = 'matched';
        } else {
          // Preserve the existing ledger entry when the posted amount or account differs.
          record.workflow = 'changed';
        }
        if (priorWasIgnored) { record.workflow = 'ignored'; record.ignoredWorkflow = 'changed'; }
      }
      if (old && old.matchedTransactionId && old.workflow !== 'superseded' && (old.amount !== record.amount || old.date !== record.date || old.direction !== record.direction || old.externalAccountId !== record.externalAccountId || (old.pending && !record.pending))) {
        if (old.workflow === 'ignored') record.ignoredWorkflow = 'changed';
        else record.workflow = 'changed';
      }
      if (!existing) state.plaidImportItems.push(record);
    }
    for (const removed of updates.removed) {
      const item = state.plaidImportItems.find((record) => record.connectionId === connection.id && record.externalId === removed.transaction_id);
      if (accountScope && ((removed.account_id && removed.account_id !== accountScope.externalId) || (item && item.externalAccountId !== accountScope.externalId))) throw new Error('Plaid returned a removal for a different account; no updates were saved.');
      if (item && item.workflow !== 'superseded') { item.workflow = item.matchedTransactionId ? 'removed-linked' : 'removed'; item.updatedAt = now(); }
    }
    if (accountScope) { connection.accountCursors ||= {}; connection.accountCursors[accountScope.externalId] = updates.cursor; }
    else connection.cursor = updates.cursor;
    connection.lastSyncedAt = now(); connection.updatedAt = now();
    return { count: incoming.length, removed: updates.removed.length };
  });
}
export function updatePlaidConnection(db, householdId, id, patch) {
  return mutate(db, (state) => { const connection = requireConnection(state, householdId, id); Object.assign(connection, copy(patch), { updatedAt: now() }); return { id: connection.id }; });
}
export function savePlaidRecurringStreams(db, householdId, id, streams) {
  return mutate(db, (state) => {
    const connection = requireConnection(state, householdId, id);
    if (connection.disconnected) throw new PlaidReviewError('This bank connection is disconnected.');
    const previous = connection.recurringStreams || [];
    const next = streams.map((stream) => ({ ...stream, workflow: previous.find((item) => item.streamId === stream.streamId)?.workflow || 'review' }));
    connection.recurringStreams = [...next, ...previous.filter((item) => item.workflow !== 'review' && !next.some((stream) => stream.streamId === item.streamId))];
    connection.recurringUpdatedAt = now();
    return { count: next.length };
  });
}
export function setPlaidRecurringWorkflow(db, householdId, id, streamId, workflow) {
  return mutate(db, (state) => {
    const connection = requireConnection(state, householdId, id);
    const stream = (connection.recurringStreams || []).find((item) => item.streamId === streamId);
    if (!stream || !['review', 'ignored', 'created'].includes(workflow)) throw new PlaidReviewError('Recurring suggestion was not found.');
    stream.workflow = workflow;
    return { ok: true };
  });
}
export function deletePlaidLinkedTransaction(db, householdId, transactionId) {
  return mutate(db, (state) => {
    const transaction = state.transactions.find((entry) => entry.householdId === householdId && entry.id === Number(transactionId));
    if (!transaction) throw new PlaidReviewError('Transaction was not found.');
    for (const item of state.plaidImportItems.filter((entry) => entry.householdId === householdId && entry.matchedTransactionId === transaction.id)) {
      item.matchedTransactionId = null;
      delete item.resolution;
      if (item.workflow !== 'superseded' && item.workflow !== 'removed') { item.workflow = 'ignored'; item.ignoredWorkflow = 'review'; }
      item.updatedAt = now();
    }
    state.transactions = state.transactions.filter((entry) => entry.id !== transaction.id || entry.householdId !== householdId);
    return { transactionId: transaction.id };
  });
}

// Recompute the occurrence inside the same mutation as the bank link. A saved,
// skipped or rescheduled occurrence must never create a second ledger entry.
function saveRecurringMatch(state, item, accountId, input) {
  if (typeof input.occurrenceKey !== 'string' || input.transactionId != null) {
    throw new PlaidReviewError('Choose a single matching transaction.');
  }
  const { householdId } = item;
  const belongs = (record) => record.householdId === householdId;
  const candidates = recurringMatchCandidates([{ ...item, accountId }], {
    accounts: state.accounts.filter(belongs),
    transactions: state.transactions.filter(belongs),
    recurringRules: state.recurringRules.filter((rule) => belongs(rule) && input.occurrenceKey.startsWith(`${rule.id}:`)),
    recurringOverrides: state.recurringOverrides.filter(belongs),
  });
  const occurrence = candidates.get(item.id)?.find((entry) => entry.occurrenceKey === input.occurrenceKey);
  if (!occurrence) throw new PlaidReviewError('This recurring transaction is no longer available to match. Refresh the review list.');

  const { date, title, amount, direction, status, toAccountId, category, notes, recurringRuleId, occurrenceKey } = occurrence;
  const timestamp = now();
  const transaction = {
    id: state.counters.transactions++, householdId, date, title, amount, direction, status,
    accountId: occurrence.accountId, toAccountId: toAccountId ?? null, category, notes, recurringRuleId, occurrenceKey,
    statementCreditAllocation: 'previous', statementDate: null, clearedOn: null, reconciliationId: null,
    createdAt: timestamp, updatedAt: timestamp,
  };
  state.transactions.push(transaction);
  return transaction;
}

export function resolvePlaidItem(db, householdId, connectionId, itemId, action, input = {}) {
  return mutate(db, (state) => {
    const connection = requireConnection(state, householdId, connectionId);
    const item = state.plaidImportItems.find((record) => record.householdId === householdId && record.connectionId === connection.id && record.id === Number(itemId));
    if (action === 'update') {
      if (!isPostedChange(item) || (input.expectedUpdatedAt && input.expectedUpdatedAt !== item.updatedAt)) {
        throw new PlaidReviewError('This item is no longer the posted change you reviewed. Refresh the list first.');
      }
      const accountId = Number(connection.mappings?.[item.externalAccountId] || 0);
      const { transaction, error } = postedChange(state, item, accountId);
      if (error) throw new PlaidReviewError(error);
      if (input.expectedTransactionUpdatedAt && input.expectedTransactionUpdatedAt !== transaction.updatedAt) {
        throw new PlaidReviewError('The linked ledger entry has changed. Refresh the list before updating it.');
      }
      const updatedAt = now();
      Object.assign(transaction, { amount: item.amount, date: item.date, status: 'cleared', clearedOn: item.date, updatedAt });
      Object.assign(item, { workflow: 'matched', updatedAt });
      return { itemId: item.id, transactionId: transaction.id };
    }
    if (item && ['matched', 'changed', 'removed-linked'].includes(item.workflow) && ['unmatch', 'unpost'].includes(action)) {
      if (!item.matchedTransactionId) throw new PlaidReviewError('This bank item is not linked to a transaction.');
      if (action === 'unpost' && !['create', 'transfer'].includes(item.resolution)) throw new PlaidReviewError('Only a transaction posted from this bank item can be unposted.');
      if (action === 'unmatch' && item.resolution && item.resolution !== 'match') throw new PlaidReviewError('Use unpost for a transaction created from the bank item.');
      const transactionId = item.matchedTransactionId;
      const related = state.plaidImportItems.filter((entry) => entry.householdId === householdId && entry.matchedTransactionId === transactionId && (action === 'unpost' || entry.id === item.id || (entry.workflow === 'superseded' && entry.connectionId === item.connectionId && entry.externalAccountId === item.externalAccountId)));
      for (const linked of related) {
        linked.matchedTransactionId = null;
        delete linked.resolution;
        if (linked.workflow === 'removed-linked') linked.workflow = 'removed';
        else if (linked.workflow !== 'superseded' && linked.workflow !== 'removed') linked.workflow = 'review';
        linked.updatedAt = now();
      }
      if (action === 'unpost') state.transactions = state.transactions.filter((entry) => entry.householdId !== householdId || entry.id !== transactionId);
      return { itemId: item.id, transactionId };
    }
    if (action === 'restore') {
      if (!item || item.workflow !== 'ignored' || (input.expectedUpdatedAt && item.updatedAt !== input.expectedUpdatedAt)) {
        throw new PlaidReviewError('This bank item changed after it was ignored. Check its current status in Review.');
      }
      item.workflow = item.ignoredWorkflow || (item.matchedTransactionId ? 'changed' : 'review');
      delete item.ignoredWorkflow;
      item.updatedAt = now();
      return { itemId: item.id };
    }
    if (!item || !['review', 'changed', 'removed-linked'].includes(item.workflow)) throw new PlaidReviewError('This Plaid item is no longer awaiting review.');
    if (action === 'ignore') {
      if (input.onlyUnlinked && (item.workflow !== 'review' || item.matchedTransactionId)) {
        throw new PlaidReviewError('This bank item has changed or is now linked. Review it again before ignoring.');
      }
      item.ignoredWorkflow = item.workflow;
      item.workflow = 'ignored';
      item.updatedAt = now();
      return { itemId: item.id, updatedAt: item.updatedAt };
    }
    if (item.workflow === 'removed-linked') throw new PlaidReviewError('This bank item was removed. Keep the ledger entry or edit it separately.');
    const accountId = Number(connection.mappings?.[item.externalAccountId] || 0);
    const account = state.accounts.find((record) => record.householdId === householdId && record.id === accountId);
    if (!account) throw new PlaidReviewError('Map this Plaid account to a CashMap account first.');
    let transaction;
    if (action === 'match') {
      transaction = Object.hasOwn(input, 'occurrenceKey')
        ? saveRecurringMatch(state, item, accountId, input)
        : state.transactions.find((record) => record.householdId === householdId && record.id === Number(input.transactionId));
      if (!transaction || !matchesBankItem(transaction, { ...item, accountId })) throw new PlaidReviewError('Choose a ledger transaction with the same account, direction and amount.');
      if (state.plaidImportItems.some((other) => other.id !== item.id && other.householdId === householdId && other.matchedTransactionId === transaction.id && other.externalAccountId === item.externalAccountId && other.workflow === 'matched')) throw new PlaidReviewError('That ledger transaction is already linked to this account’s bank activity.');
      if (transaction.bankExternalId) throw new PlaidReviewError('That ledger transaction is already linked to another bank import.');
    } else if (action === 'create' || action === 'transfer') {
      if (account.openingBalanceDate && item.date < account.openingBalanceDate) throw new PlaidReviewError('This item predates the account opening balance. Adjust the opening date or ignore this item.');
      if (item.matchedTransactionId || item.workflow !== 'review') throw new PlaidReviewError('This bank item is already linked to a ledger entry; review that entry instead.');
      let sourceId = accountId; let destinationId = null; let direction = item.direction;
      if (action === 'transfer') {
        const other = state.accounts.find((record) => record.householdId === householdId && record.id === Number(input.otherAccountId) && record.trackingType !== 'loan');
        if (!other || other.id === accountId) throw new PlaidReviewError('Choose a different cash or credit-card account for the transfer.');
        if (other.openingBalanceDate && item.date < other.openingBalanceDate) throw new PlaidReviewError('This item predates the other account opening balance.');
        direction = 'transfer'; sourceId = item.direction === 'expense' ? accountId : other.id; destinationId = item.direction === 'expense' ? other.id : accountId;
      }
      const allocation = input.statementCreditAllocation ?? 'previous';
      if (!['previous', 'current'].includes(allocation)) throw new PlaidReviewError('Choose a valid credit statement allocation.');
      const id = state.counters.transactions++;
      transaction = { id, householdId, date: item.date, title: String(input.title ?? item.title).trim().slice(0, 250) || item.title, amount: item.amount, direction, status: item.pending ? 'projected' : 'cleared', accountId: sourceId, toAccountId: destinationId, category: direction === 'transfer' ? '' : String(input.category || '').trim().slice(0, 120), statementCreditAllocation: allocation, notes: 'Imported from Plaid', recurringRuleId: null, occurrenceKey: '', clearedOn: item.pending ? null : item.date, reconciliationId: null, createdAt: now(), updatedAt: now() };
      state.transactions.push(transaction);
    } else throw new PlaidReviewError('Choose match, create, transfer, or ignore.');
    if (!item.pending && transaction.status !== 'cleared') { transaction.status = 'cleared'; transaction.clearedOn = item.date; transaction.updatedAt = now(); }
    item.workflow = 'matched'; item.matchedTransactionId = transaction.id; item.resolution = action; item.updatedAt = now();
    return { itemId: item.id, transactionId: transaction.id };
  });
}
