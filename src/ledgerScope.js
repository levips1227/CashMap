export function matchesLedgerScope(entry, scope) {
  if (scope === 'all') return true;
  const types = [entry.account, entry.toAccount].filter(Boolean).map((account) => account.trackingType || 'cash');
  return types.includes(scope === 'cash' ? 'cash' : 'credit');
}
