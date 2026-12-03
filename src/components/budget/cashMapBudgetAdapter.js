/**
 * Maps CashMap's budget rows to the CategoryGroup / Category shape consumed by
 * Actual Budget's budget-table architecture. CashMap remains the source of
 * truth; month cells are calculated from CashMap budgets and ledger entries.
 */
export function toActualCategoryGroups(rows, orderedGroupNames) {
  return orderedGroupNames.map((groupName, groupIndex) => {
    const direction = groupName === 'Income' || groupName.startsWith('Income: ') ? 'income' : 'expense';
    const categories = rows
      .filter((row) => row.direction === direction && ((row.group || (direction === 'income' ? 'Income' : 'Expenses')) === groupName))
      .map((row, sortOrder) => ({
        id: row.rowId,
        name: row.category,
        group: `cashmap-group-${groupIndex}`,
        is_income: row.direction === 'income',
        hidden: false,
        sort_order: sortOrder,
        budget_scope: row.scope,
        carryover: Boolean(row.carryover),
        cashMapRow: row,
      }));

    return {
      id: `cashmap-group-${groupIndex}`,
      name: groupName,
      is_income: direction === 'income',
      hidden: false,
      sort_order: groupIndex,
      categories,
    };
  });
}
