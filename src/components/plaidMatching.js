import { normalizeMerchant } from './plaidSuggestions.js';
import { withinMatchWindow } from '../plaidMatchCandidates.js';

export function matchPayload(entry) {
  return entry.isGenerated
    ? { action: 'match', occurrenceKey: entry.occurrenceKey }
    : { action: 'match', transactionId: entry.id };
}

export function suggestMatches(item, candidates) {
  const transferLike = /^(TRANSFER_|LOAN_PAYMENTS)/.test(item.plaidCategory || '');
  const suggested = candidates.filter((entry) => {
    return withinMatchWindow(entry, item) && (entry.date === item.date || !transferLike || entry.direction === 'transfer');
  }).sort((a, b) => {
    const distance = (entry) => Math.abs(Date.parse(`${entry.date}T00:00:00Z`) - Date.parse(`${item.date}T00:00:00Z`));
    const sameName = (entry) => normalizeMerchant(entry.title) === normalizeMerchant(item.title) ? 1 : 0;
    return distance(a) - distance(b) || sameName(b) - sameName(a) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
  });
  const exact = suggested.filter((entry) => entry.date === item.date);
  const confidentMatch = exact.length === 1 ? String(exact[0].id) : '';
  return { suggested, confidentMatch };
}
