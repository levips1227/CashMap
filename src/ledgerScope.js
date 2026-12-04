export function matchesLedgerScope(entry, scope) {
  if (scope === 'all') return true;
  const types = [entry.account, entry.toAccount].filter(Boolean).map((account) => account.trackingType || 'cash');
  return types.includes(scope === 'cash' ? 'cash' : 'credit');
}

export function matchesLedgerSearch(entry, terms, formatters) {
  if (!terms.length) return true;
  const searchable = [
    entry.title, entry.category, entry.notes, entry.account?.name, entry.toAccount?.name,
    entry.status, entry.direction, entry.date, formatters.date(entry.date),
    entry.amount, formatters.currency(entry.amount),
  ].filter((value) => value != null).join(' ').toLowerCase();
  return terms.every((term) => searchable.includes(term));
}
