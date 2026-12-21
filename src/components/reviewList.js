export function filterAndSortReviews(items, accounts, { search = '', accountFilter = 'all', sortKey = 'date', sortDirection = 'desc' } = {}) {
  const names = new Map(accounts.map((account) => [Number(account.id), account.name || '']));
  const query = search.trim().toLocaleLowerCase();
  const accountNames = (item) => [names.get(Number(item.accountId)), names.get(Number(item.toAccountId))].filter(Boolean).join(' ');
  const value = (item) => sortKey === 'name' ? item.title || '' : sortKey === 'account' ? accountNames(item) : item.date || '';
  return items.filter((item) => (accountFilter === 'all' || Number(item.accountId) === Number(accountFilter) || Number(item.toAccountId) === Number(accountFilter)) && `${item.title || ''} ${item.date || ''} ${accountNames(item)}`.toLocaleLowerCase().includes(query))
    .slice().sort((a, b) => value(a).localeCompare(value(b), undefined, { sensitivity:'base', numeric:true }) * (sortDirection === 'asc' ? 1 : -1) || Number(a.id) - Number(b.id));
}
