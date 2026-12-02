import { normalizeMerchant } from './plaidSuggestions.js';

export function suggestMatches(item, candidates) {
  const transferLike = /^(TRANSFER_|LOAN_PAYMENTS)/.test(item.plaidCategory || '');
  const suggested = candidates.filter((entry) => {
    const days = Math.abs(Date.parse(`${entry.date}T00:00:00Z`) - Date.parse(`${item.date}T00:00:00Z`)) / 86400000;
    return Number.isFinite(days) && days <= 30 && (entry.date === item.date || !transferLike || entry.direction === 'transfer');
  }).sort((a, b) => {
    const distance = (entry) => Math.abs(Date.parse(`${entry.date}T00:00:00Z`) - Date.parse(`${item.date}T00:00:00Z`));
    const sameName = (entry) => normalizeMerchant(entry.title) === normalizeMerchant(item.title) ? 1 : 0;
    return distance(a) - distance(b) || sameName(b) - sameName(a) || Number(a.id) - Number(b.id);
  });
  const exact = suggested.filter((entry) => entry.date === item.date);
  const confidentMatch = exact.length === 1 ? String(exact[0].id) : '';
  return { suggested, confidentMatch };
}
