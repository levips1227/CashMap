export function filterAndSortReviews(items, accounts, { search = '', accountFilter = 'all', sortKey = 'date', sortDirection = 'desc' } = {}) {
  const names = new Map(accounts.map((account) => [Number(account.id), account.name || '']));
  const query = search.trim().toLocaleLowerCase();
  const value = (item) => sortKey === 'name' ? item.title || '' : sortKey === 'account' ? names.get(Number(item.accountId)) || '' : item.date || '';
  return items.filter((item) => (accountFilter === 'all' || Number(item.accountId) === Number(accountFilter)) && `${item.title || ''} ${item.date || ''} ${names.get(Number(item.accountId)) || ''}`.toLocaleLowerCase().includes(query))
    .slice().sort((a, b) => value(a).localeCompare(value(b), undefined, { sensitivity:'base', numeric:true }) * (sortDirection === 'asc' ? 1 : -1) || Number(a.id) - Number(b.id));
}
