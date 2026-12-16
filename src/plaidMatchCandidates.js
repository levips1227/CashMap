import { addDays, expandRecurringRules, toUtcDate } from './budgetEngine.js';

const matchWindowDays = 30;

export function withinMatchWindow(entry, item) {
  return Math.abs(toUtcDate(entry.date) - toUtcDate(item.date)) <= matchWindowDays * 86400000;
}

export function signedForAccount(tx, accountId) {
  if (tx.direction === 'transfer') return tx.accountId === accountId ? 1 : tx.toAccountId === accountId ? -1 : 0;
  if (tx.accountId !== accountId) return 0;
  return tx.direction === 'expense' ? 1 : tx.direction === 'income' ? -1 : 0;
}

export function matchesBankItem(entry, item) {
  const sign = item.direction === 'expense' ? 1 : -1;
  return signedForAccount(entry, item.accountId) === sign && Math.abs(Number(entry.amount) - item.amount) < 0.005;
}

// Generate once for the review queue, independently of the Ledger's filters.
// Only include occurrences that can be saved on both sides of a transfer.
export function recurringMatchCandidates(items, { accounts, transactions, recurringRules = [], recurringOverrides = [] }) {
  const candidates = new Map();
  if (!recurringRules.length) return candidates;
  const ledger = new Map(accounts.filter((account) => account.trackingType !== 'loan').map((account) => [account.id, account]));
  const openOn = (id, date) => ledger.has(id) && !(date < ledger.get(id).openingBalanceDate);
  const reviews = items.filter((item) => item.workflow === 'review' && !item.matchedTransactionId
    && Number.isFinite(toUtcDate(item.date).getTime()) && openOn(item.accountId, item.date));
  if (!reviews.length) return candidates;

  const dates = reviews.map((item) => item.date).sort();
  const start = addDays(dates[0], -matchWindowDays);
  const end = addDays(dates.at(-1), matchWindowDays);
  const occurrences = expandRecurringRules(recurringRules, recurringOverrides, transactions, end, start)
    .filter((entry) => openOn(entry.accountId, entry.date)
      && (entry.direction !== 'transfer' || (entry.toAccountId !== entry.accountId && openOn(entry.toAccountId, entry.date))));
  for (const item of reviews) {
    candidates.set(item.id, occurrences.filter((entry) => matchesBankItem(entry, item) && withinMatchWindow(entry, item)));
  }
  return candidates;
}
