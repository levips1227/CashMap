// Suggestions are advisory: they never modify or post a transaction by themselves.
export function normalizeMerchant(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

const aliases = [
  ['FOOD_AND_DRINK_GROCERIES', ['groceries', 'grocery', 'food']],
  ['FOOD_AND_DRINK_RESTAURANT', ['restaurants', 'restaurant', 'dining']],
  ['FOOD_AND_DRINK_FAST_FOOD', ['restaurants', 'restaurant', 'dining', 'fast food']],
  ['FOOD_AND_DRINK_COFFEE', ['coffee', 'restaurants', 'dining']],
  ['FOOD_AND_DRINK', ['food']],
  ['TRANSPORTATION_GAS', ['gas', 'fuel', 'gasoline']],
  ['TRANSPORTATION', ['transportation', 'transport']],
  ['RENT_AND_UTILITIES_RENT', ['rent', 'rent / mortgage', 'housing']],
  ['RENT_AND_UTILITIES', ['utilities']],
  ['GENERAL_SERVICES_INSURANCE', ['insurance']],
  ['GENERAL_MERCHANDISE', ['shopping']],
  ['ENTERTAINMENT', ['entertainment']],
  ['MEDICAL', ['medical', 'healthcare', 'health']],
  ['INCOME_WAGES', ['payroll', 'wages', 'income']],
  ['INCOME_INTEREST_EARNED', ['interest income', 'interest']],
  ['BANK_FEES', ['bank fees', 'fees']],
];

export function suggestCategory(item, transactions, categories) {
  if (/^(TRANSFER_|LOAN_PAYMENTS)/.test(item.plaidCategory || '')) return { category: '', source: '' };
  const merchant = normalizeMerchant(item.title);
  const available = new Map(categories.map((category) => [normalizeMerchant(category), category]));
  if (merchant && merchant !== 'bank transaction') {
    const counts = new Map();
    for (const entry of transactions) {
      if (entry.direction !== item.direction || entry.status === 'projected' || normalizeMerchant(entry.title) !== merchant || !entry.category) continue;
      const category = available.get(normalizeMerchant(entry.category));
      if (category) counts.set(category, (counts.get(category) || 0) + 1);
    }
    if (counts.size === 1) return { category: counts.keys().next().value, source: 'History' };
    if (counts.size > 1) return { category: '', source: 'Conflicting history' };
  }
  const detailed = item.plaidCategoryDetailed || '';
  const primary = item.plaidCategory || '';
  if ((primary === 'INCOME') !== (item.direction === 'income')) return { category:'', source:'' };
  const mapping = aliases.find(([key]) => detailed === key) || aliases.find(([key]) => primary === key);
  if (!mapping) return { category: '', source: '' };
  for (const alias of mapping[1]) {
    const category = available.get(normalizeMerchant(alias));
    if (category) return { category, source: 'Plaid' };
  }
  return { category: '', source: '' };
}

// Learn from recorded allocations on the same card, and require a choice
// when previous transactions have used both statement allocations.
export function suggestCreditAllocation(item, transactions, items = []) {
  if (item.direction !== 'income' || !item.accountId) return { allocation:'', source:'' };
  const merchant = normalizeMerchant(item.title);
  if (!merchant || merchant === 'bank transaction') return { allocation:'', source:'' };
  const choices = new Set();
  const bankNamesByTransaction = new Map();
  for (const link of items) {
    if (!link.matchedTransactionId || link.accountId !== item.accountId || link.workflow === 'superseded') continue;
    const names = bankNamesByTransaction.get(link.matchedTransactionId) || [];
    names.push(link.title);
    bankNamesByTransaction.set(link.matchedTransactionId, names);
  }
  for (const entry of transactions) {
    if (entry.accountId !== item.accountId || entry.direction !== 'income' || entry.status === 'projected' || entry.statementDate) continue;
    const allocation = entry.statementCreditAllocation;
    if (!['current', 'previous'].includes(allocation)) continue;
    const bankNames = bankNamesByTransaction.get(entry.id) || [];
    if (![entry.title, ...bankNames].some((name) => normalizeMerchant(name) === merchant)) continue;
    choices.add(allocation);
  }
  if (choices.size === 1) return { allocation:[...choices][0], source:'History' };
  if (choices.size > 1) return { allocation:'', source:'Conflicting history' };
  return { allocation:'', source:'' };
}
