export function deriveCategoryOptions({ lookups, transactions, recurringRules, budgets }) {
  const categories = new Map();
  const addCategory = (value) => {
    const category = String(value || '').trim();
    if (!category) return;
    const key = category.toLowerCase();
    if (!categories.has(key)) {
      categories.set(key, category);
    }
  };

  (lookups.categorySuggestions || []).forEach(addCategory);
  transactions.forEach((transaction) => addCategory(transaction.category));
  recurringRules.forEach((rule) => addCategory(rule.category));
  budgets.forEach((budget) => addCategory(budget.category));

  return [...categories.values()].sort((left, right) => left.localeCompare(right));
}

