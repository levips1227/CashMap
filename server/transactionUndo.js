import { randomUUID } from 'node:crypto';
import { getAccountById, restoreTransaction } from './db.js';

const UNDO_WINDOW_MS = 30_000;
const pending = new Map();

export function canUndoTransactionDelete(db, transaction) {
  const { id, householdId, accountId, direction, date } = transaction;
  const account = getAccountById(db, accountId, householdId);
  if (!account || (account.trackingType || 'cash') !== 'cash' || (account.openingBalanceDate && date < account.openingBalanceDate)) return false;
  if (!['income', 'expense'].includes(direction) || transaction.toAccountId || transaction.recurringRuleId || transaction.occurrenceKey || transaction.reconciliationId || transaction.bankExternalId || transaction.bankConnectionId) return false;
  if ([...db.state.plaidImportItems, ...db.state.bankSyncItems].some((item) => item.householdId === householdId && item.matchedTransactionId === id)) return false;
  return !db.state.reconciliations.some((item) => item.householdId === householdId && item.accountId === accountId
    && (item.transactionIds?.includes(id) || (date <= item.statementEndingDate && (!item.statementStartingDate || date >= item.statementStartingDate))));
}

export function registerTransactionUndo(transaction, userId) {
  const token = randomUUID();
  const entry = { transaction, userId, expiresAt: Date.now() + UNDO_WINDOW_MS };
  pending.set(token, entry);
  setTimeout(() => pending.delete(token), UNDO_WINDOW_MS).unref();
  return { token, expiresAt: entry.expiresAt };
}

export function undoTransactionDelete(db, { token, transactionId, householdId, userId }) {
  const entry = pending.get(token);
  if (!entry || entry.expiresAt <= Date.now() || entry.userId !== userId || entry.transaction.id !== transactionId || entry.transaction.householdId !== householdId) return null;
  if (!canUndoTransactionDelete(db, entry.transaction)) return null;
  const transaction = restoreTransaction(db, entry.transaction);
  if (transaction) pending.delete(token);
  return transaction;
}
