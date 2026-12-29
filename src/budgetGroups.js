// Keep the existing Savings group key and expense direction for ledger and budget records.
export const budgetParents = ['Income', 'Savings', 'Expenses'];

export function budgetDirection(entry, accounts) {
  if (entry.direction === 'income' || entry.direction === 'expense') return entry.direction;
  if (entry.direction !== 'transfer' || String(entry.category || '').trim().toLowerCase() === 'transfer') return null;
  const from = entry.account || accounts?.get(entry.accountId);
  const to = entry.toAccount || accounts?.get(entry.toAccountId);
  return from?.trackingType === 'credit' || to?.trackingType === 'credit' ? null : 'expense';
}

export function budgetParent(group) {
  if (group === 'Income' || group?.startsWith('Income: ')) return 'Income';
  if (group === 'Savings' || group?.startsWith('Savings: ')) return 'Savings';
  return 'Expenses';
}

export function groupLabel(group) {
  return group === 'Savings' ? 'Savings & Investments' : group.replace(/^(Income|Savings): /, '');
}

export function groupOptionLabel(group) {
  return group.startsWith('Savings: ') ? group : groupLabel(group);
}

export function subgroupName(parent, name) {
  return parent === 'Expenses' ? name : `${parent}: ${name}`;
}

export function orderedBudgetGroups(names) {
  const children = [...new Set(names)].filter((name) => !budgetParents.includes(name));
  return budgetParents.flatMap((parent) => [parent, ...children.filter((name) => budgetParent(name) === parent)]);
}

export function categoryGroup({ direction, category, group, explicitGroup }) {
  if (direction === 'income') return budgetParent(group) === 'Income' ? group : 'Income';
  if (group && (group !== 'Other' || explicitGroup)) return group;
  if (/\b(savings?|emergency fund|reserve)\b/i.test(category)) return 'Savings';
  return /\b(rent|mortgage|utility|water|power|electric|gas|internet|cell|phone|insurance|tax|loan|bill)\b/i.test(category)
    ? 'Bills' : 'Usual Expenses';
}
