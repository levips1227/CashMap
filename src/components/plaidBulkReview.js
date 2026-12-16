import { matchPayload } from './plaidMatching.js';

export function planBulkReviews(planned, categories) {
  const matchCounts = new Map();
  for (const { decision } of planned) if (decision.mode === 'match' && decision.matchId) matchCounts.set(decision.matchId, (matchCounts.get(decision.matchId) || 0) + 1);
  return planned.map(({ item, decision, account }) => {
    let error = ''; let payload;
    const title = String(decision.title ?? item.title ?? '').trim();
    if (!item.accountId) error = 'Map its bank account first.';
    else if (decision.mode !== 'match' && account?.openingBalanceDate && item.date < account.openingBalanceDate) error = `Dated before this account's opening balance (${account.openingBalanceDate}). Edit the account's opening date and balance first.`;
    else if (item.workflow !== 'review' || item.matchedTransactionId) error = 'Review this changed or removed item individually.';
    else if (decision.mode === 'match') {
      const match = decision.candidates.find((entry) => String(entry.id) === decision.matchId);
      if (!match) error = 'Choose a matching transaction.';
      else if (matchCounts.get(decision.matchId) > 1) error = 'More than one selected item points to the same match.';
      else payload = matchPayload(match);
    } else if (decision.mode === 'transfer') {
      if (!decision.otherAccount) error = 'Select a transfer account.';
      else payload = { action:'transfer', otherAccountId:Number(decision.otherAccount), title };
    } else if (/^(TRANSFER_|LOAN_PAYMENTS)/.test(item.plaidCategory || '')) error = 'Possible transfer or loan payment; review individually.';
    else if (!categories.includes(decision.category)) error = 'Choose a category.';
    else if (decision.isCardCredit && !['current', 'previous'].includes(decision.creditAllocation)) error = 'Choose which statement receives the credit.';
    else payload = { action:'create', category:decision.category, title, ...(decision.isCardCredit ? { statementCreditAllocation:decision.creditAllocation } : {}) };
    return { item, payload, error };
  });
}
