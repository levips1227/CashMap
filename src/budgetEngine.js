import { buildCreditPaymentForecasts } from './creditForecast.js';
import { budgetDirection, budgetParent, categoryGroup } from './budgetGroups.js';

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactCurrencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});

const monthFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

const shortDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function toNumber(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

export function formatCurrency(value) {
  return currencyFormatter.format(Number.isFinite(value) ? value : 0);
}

export function formatCurrencyCompact(value) {
  return compactCurrencyFormatter.format(Number.isFinite(value) ? value : 0);
}

export function formatDateLabel(dayKey) {
  const date = toUtcDate(dayKey);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}

export function formatShortDate(dayKey) {
  const date = toUtcDate(dayKey);
  return Number.isNaN(date.getTime()) ? '—' : shortDateFormatter.format(date);
}

export function formatMonthLabel(dayKey) {
  const date = toUtcDate(dayKey);
  return Number.isNaN(date.getTime()) ? '—' : monthFormatter.format(date);
}

export function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function getDefaultDateRange() {
  const today = getTodayKey();
  const date = toUtcDate(today);
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
  return {
    startDate: fromUtcDate(start),
    endDate: fromUtcDate(end),
  };
}

export function toUtcDate(dayKey) {
  return new Date(`${dayKey}T00:00:00Z`);
}

export function fromUtcDate(date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(dayKey, amount) {
  const date = toUtcDate(dayKey);
  date.setUTCDate(date.getUTCDate() + amount);
  return fromUtcDate(date);
}

export function addMonths(dayKey, amount, targetDay = null) {
  const source = toUtcDate(dayKey);
  const day = targetDay ?? source.getUTCDate();
  const base = new Date(Date.UTC(source.getUTCFullYear(), source.getUTCMonth() + amount, 1));
  const lastDay = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(day, lastDay));
  return fromUtcDate(base);
}

export function getMonthKey(dayKey) {
  return String(dayKey || '').slice(0, 7);
}

export function getMonthBounds(monthKey) {
  const startDate = `${monthKey}-01`;
  const start = toUtcDate(startDate);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  return {
    startDate,
    endDate: fromUtcDate(end),
  };
}

function compareDayKeys(left, right) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function entrySequenceRank(entry) {
  if (entry.direction === 'opening' || entry.sourceType === 'opening') return 0;
  if (entry.sourceType === 'manual') return 1;
  if (entry.sourceType === 'generated') return 2;
  return 3;
}

function statusMatches(status, filter) {
  if (filter === 'all') return true;
  if (filter === 'projected') return status === 'projected';
  if (filter === 'actual') return status === 'actual';
  if (filter === 'cleared') return status === 'cleared';
  if (filter === 'actual-cleared') return status === 'actual' || status === 'cleared';
  return true;
}

function buildOccurrenceIdentity(entry) {
  return [
    entry.date,
    String(entry.title || '').trim().toLowerCase(),
    entry.direction,
    roundMoney(Number(entry.amount) || 0).toFixed(2),
    entry.accountId || '',
    entry.toAccountId || '',
  ].join('|');
}

function buildManualMatchSet(transactions) {
  const matchSet = new Set();
  for (const transaction of transactions) {
    matchSet.add(buildOccurrenceIdentity(transaction));
    if (transaction.recurringRuleId && transaction.occurrenceKey) {
      matchSet.add(`rule:${transaction.recurringRuleId}:${transaction.occurrenceKey}`);
    }
  }
  return matchSet;
}

function createOverrideMap(recurringOverrides) {
  const map = new Map();
  for (const item of recurringOverrides) {
    map.set(`${item.ruleId}:${item.occurrenceDate}`, item);
  }
  return map;
}

function sortEntries(entries) {
  return [...entries].sort((left, right) => {
    const dateComparison = compareDayKeys(left.date, right.date);
    if (dateComparison !== 0) return dateComparison;
    const rankComparison = entrySequenceRank(left) - entrySequenceRank(right);
    if (rankComparison !== 0) return rankComparison;
    return String(left.id).localeCompare(String(right.id), undefined, { numeric: true });
  });
}

function firstWeeklyOccurrence(rule) {
  const startDate = toUtcDate(rule.startsOn);
  const targetWeekday = Number.isInteger(rule.weekday) ? rule.weekday : startDate.getUTCDay();
  const currentWeekday = startDate.getUTCDay();
  const delta = (targetWeekday - currentWeekday + 7) % 7;
  startDate.setUTCDate(startDate.getUTCDate() + delta);
  return fromUtcDate(startDate);
}

function firstMonthlyOccurrence(rule) {
  const start = toUtcDate(rule.startsOn);
  const preferredDay = Number.isInteger(rule.monthDay) ? rule.monthDay : start.getUTCDate();
  const currentMonthCandidate = addMonths(rule.startsOn, 0, preferredDay);
  if (compareDayKeys(currentMonthCandidate, rule.startsOn) >= 0) {
    return currentMonthCandidate;
  }
  return addMonths(rule.startsOn, rule.frequencyInterval, preferredDay);
}

function getFirstOccurrence(rule) {
  if (rule.frequencyUnit === 'day') return rule.startsOn;
  if (rule.frequencyUnit === 'week') return firstWeeklyOccurrence(rule);
  return firstMonthlyOccurrence(rule);
}

function getNextOccurrence(dayKey, rule) {
  if (rule.frequencyUnit === 'day') {
    return addDays(dayKey, rule.frequencyInterval);
  }
  if (rule.frequencyUnit === 'week') {
    return addDays(dayKey, rule.frequencyInterval * 7);
  }
  const preferredDay = Number.isInteger(rule.monthDay)
    ? rule.monthDay
    : toUtcDate(rule.startsOn).getUTCDate();
  return addMonths(dayKey, rule.frequencyInterval, preferredDay);
}

export function expandRecurringRules(recurringRules, recurringOverrides, transactions, endDate, startDate = '') {
  const overrideMap = createOverrideMap(recurringOverrides);
  const manualMatchSet = buildManualMatchSet(transactions);
  const generated = [];

  for (const rule of recurringRules) {
    if (rule.status !== 'active') continue;
    let occurrenceDate = getFirstOccurrence(rule);
    let occurrenceIndex = 0;

    for (let guard = 0; guard < 2500; guard += 1) {
      if (compareDayKeys(occurrenceDate, endDate) > 0) break;
      if (rule.endsOn && compareDayKeys(occurrenceDate, rule.endsOn) > 0) break;
      occurrenceIndex += 1;
      if (rule.maxOccurrences && occurrenceIndex > rule.maxOccurrences) break;

      const overrideKey = `${rule.id}:${occurrenceDate}`;
      const override = overrideMap.get(overrideKey);
      if (occurrenceDate >= startDate && override?.action !== 'skip') {
        const occurrence = {
          id: `generated-${rule.id}-${occurrenceDate}`,
          date: occurrenceDate,
          title: override?.action === 'modify' ? override.title : rule.title,
          amount: override?.action === 'modify' ? override.amount : rule.amount,
          direction: rule.direction,
          status: override?.action === 'modify' ? override.status : 'projected',
          accountId: override?.action === 'modify' ? override.accountId : rule.accountId,
          toAccountId: override?.action === 'modify' ? override.toAccountId : rule.toAccountId,
          category: override?.action === 'modify' ? override.category : rule.category,
          notes: override?.action === 'modify' ? override.notes : rule.notes,
          recurringRuleId: rule.id,
          occurrenceKey: `${rule.id}:${occurrenceDate}`,
          sourceType: 'generated',
          isGenerated: true,
          overrideApplied: !!override,
        };

        const dedupeKey = buildOccurrenceIdentity(occurrence);
        const recurringMatchKey = `rule:${rule.id}:${occurrence.occurrenceKey}`;
        if (!manualMatchSet.has(dedupeKey) && !manualMatchSet.has(recurringMatchKey)) {
          generated.push(occurrence);
        }
      }

      occurrenceDate = getNextOccurrence(occurrenceDate, rule);
    }
  }

  return generated;
}

function buildOpeningEntries(accounts) {
  return accounts.map((account) => ({
    id: `opening-${account.id}`,
    date: account.openingBalanceDate,
    title: `${account.name} starting balance`,
    amount: roundMoney(account.openingBalance),
    direction: 'opening',
    status: 'actual',
    accountId: account.id,
    toAccountId: null,
    category: 'Starting Balance',
    notes: account.notes,
    recurringRuleId: null,
    occurrenceKey: `opening:${account.id}:${account.openingBalanceDate}`,
    sourceType: 'opening',
    isGenerated: false,
  }));
}

function applyEntryToBalances(balances, entry) {
  if (entry.direction === 'opening' || entry.direction === 'income') {
    balances[entry.accountId] = roundMoney((balances[entry.accountId] || 0) + entry.amount);
    return;
  }
  if (entry.direction === 'expense') {
    balances[entry.accountId] = roundMoney((balances[entry.accountId] || 0) - entry.amount);
    return;
  }
  if (entry.direction === 'transfer') {
    balances[entry.accountId] = roundMoney((balances[entry.accountId] || 0) - entry.amount);
    balances[entry.toAccountId] = roundMoney((balances[entry.toAccountId] || 0) + (entry.creditPaymentApplied ?? entry.amount));
  }
}

function totalBalanceForAccounts(accounts, balances) {
  return roundMoney(accounts.reduce((sum, account) => sum + (balances[account.id] || 0), 0));
}

function buildSnapshot(accounts, balances, date) {
  const point = {
    date,
    label: formatShortDate(date),
    total: totalBalanceForAccounts(accounts.filter((account) => (account.trackingType || 'cash') === 'cash'), balances),
    balances: {},
  };
  for (const account of accounts) {
    const balance = roundMoney(balances[account.id] || 0);
    point.balances[account.id] = balance;
    point[`account-${account.id}`] = balance;
  }
  return point;
}

function updateMinBalance(trackers, accountId, date, balance) {
  const existing = trackers[accountId];
  if (!existing || balance < existing.amount) {
    trackers[accountId] = { amount: balance, date };
  }
}

export function buildProjection({
  accounts,
  transactions,
  recurringRules,
  recurringOverrides,
  startDate,
  endDate,
  statusFilter = 'all',
  accountFilter = 'all',
  warningThreshold = 150,
  todayKey = getTodayKey(),
}) {
  const ledgerAccounts = accounts.filter((account) => (account.trackingType || 'cash') !== 'loan');
  const cashAccounts = ledgerAccounts.filter((account) => (account.trackingType || 'cash') === 'cash');
  const accountMap = Object.fromEntries(ledgerAccounts.map((account) => [account.id, account]));
  const manualEntries = transactions.map((transaction) => ({
    ...transaction,
    sourceType: 'manual',
    isGenerated: false,
  }));
  const generatedEntries = expandRecurringRules(recurringRules, recurringOverrides, manualEntries, endDate);
  const creditPayments = buildCreditPaymentForecasts({ accounts: ledgerAccounts, entries: [...manualEntries, ...generatedEntries], endDate, today: todayKey });
  const ledger = sortEntries([
    ...buildOpeningEntries(ledgerAccounts),
    ...manualEntries,
    ...generatedEntries,
    ...creditPayments,
  ]).filter((entry) => compareDayKeys(entry.date, endDate) <= 0);

  const balances = Object.fromEntries(ledgerAccounts.map((account) => [account.id, 0]));
  const minBalanceByAccount = {};
  let rangeStartSnapshot = null;
  const snapshotsByDate = new Map();
  const entriesInRange = [];

  for (const entry of ledger) {
    if (entry.direction !== 'opening' && !statusMatches(entry.status, statusFilter)) {
      continue;
    }

    if (compareDayKeys(entry.date, startDate) < 0) {
      applyEntryToBalances(balances, entry);
      if (entry.accountId) {
        updateMinBalance(minBalanceByAccount, entry.accountId, entry.date, balances[entry.accountId] || 0);
      }
      if (entry.toAccountId) {
        updateMinBalance(minBalanceByAccount, entry.toAccountId, entry.date, balances[entry.toAccountId] || 0);
      }
      continue;
    }

    if (!rangeStartSnapshot) {
      rangeStartSnapshot = buildSnapshot(ledgerAccounts, balances, startDate);
      snapshotsByDate.set(startDate, rangeStartSnapshot);
      for (const account of cashAccounts) {
        updateMinBalance(minBalanceByAccount, account.id, startDate, rangeStartSnapshot.balances[account.id] || 0);
      }
    }

    applyEntryToBalances(balances, entry);
    const totalAfter = totalBalanceForAccounts(cashAccounts, balances);
    const enrichedEntry = {
      ...entry,
      account: accountMap[entry.accountId] || null,
      toAccount: entry.toAccountId ? accountMap[entry.toAccountId] || null : null,
      accountBalanceAfter: entry.accountId ? roundMoney(balances[entry.accountId] || 0) : null,
      toAccountBalanceAfter: entry.toAccountId ? roundMoney(balances[entry.toAccountId] || 0) : null,
      totalBalanceAfter: totalAfter,
    };
    entriesInRange.push(enrichedEntry);
    snapshotsByDate.set(entry.date, buildSnapshot(ledgerAccounts, balances, entry.date));
    if (entry.accountId) {
      updateMinBalance(minBalanceByAccount, entry.accountId, entry.date, balances[entry.accountId] || 0);
    }
    if (entry.toAccountId) {
      updateMinBalance(minBalanceByAccount, entry.toAccountId, entry.date, balances[entry.toAccountId] || 0);
    }
  }

  if (!rangeStartSnapshot) {
    rangeStartSnapshot = buildSnapshot(ledgerAccounts, balances, startDate);
    snapshotsByDate.set(startDate, rangeStartSnapshot);
    for (const account of cashAccounts) {
      updateMinBalance(minBalanceByAccount, account.id, startDate, rangeStartSnapshot.balances[account.id] || 0);
    }
  }

  const chartSeries = [];
  let cursor = startDate;
  let currentSnapshot = rangeStartSnapshot;
  while (compareDayKeys(cursor, endDate) <= 0) {
    if (snapshotsByDate.has(cursor)) {
      currentSnapshot = snapshotsByDate.get(cursor);
    } else {
      currentSnapshot = {
        ...currentSnapshot,
        date: cursor,
        label: formatShortDate(cursor),
      };
    }
    chartSeries.push({
      ...currentSnapshot,
      date: cursor,
      label: formatShortDate(cursor),
    });
    cursor = addDays(cursor, 1);
  }

  const visibleEntries = entriesInRange.filter((entry) => {
    if (accountFilter === 'all') return true;
    return entry.accountId === accountFilter || entry.toAccountId === accountFilter;
  });
  // Balances remain the full ledger balances even when the view is filtered.
  const visibleEntriesWithBalances = visibleEntries;

  const totals = {
    income: 0,
    expenses: 0,
    projectedExpenses: 0,
    projectedIncome: 0,
    actualExpenses: 0,
    actualIncome: 0,
  };

  for (const entry of entriesInRange) {
    if (entry.direction === 'income' && (entry.account?.trackingType || 'cash') === 'cash') {
      totals.income += entry.amount;
      if (entry.status === 'projected') totals.projectedIncome += entry.amount;
      if (entry.status === 'actual' || entry.status === 'cleared') totals.actualIncome += entry.amount;
    }
    if (entry.direction === 'expense' && (entry.account?.trackingType || 'cash') === 'cash') {
      totals.expenses += entry.amount;
      if (entry.status === 'projected') totals.projectedExpenses += entry.amount;
      if (entry.status === 'actual' || entry.status === 'cleared') totals.actualExpenses += entry.amount;
    }
    if (entry.direction === 'transfer' && (entry.account?.trackingType || 'cash') === 'cash' && entry.toAccount?.trackingType === 'credit') {
      totals.expenses += entry.amount;
      if (entry.status === 'projected') totals.projectedExpenses += entry.amount;
      if (entry.status === 'actual' || entry.status === 'cleared') totals.actualExpenses += entry.amount;
    }
    if (entry.direction === 'transfer' && entry.account?.trackingType === 'credit' && (entry.toAccount?.trackingType || 'cash') === 'cash') {
      totals.income += entry.amount;
      if (entry.status === 'projected') totals.projectedIncome += entry.amount;
      if (entry.status === 'actual' || entry.status === 'cleared') totals.actualIncome += entry.amount;
    }
  }

  totals.income = roundMoney(totals.income);
  totals.expenses = roundMoney(totals.expenses);
  totals.projectedExpenses = roundMoney(totals.projectedExpenses);
  totals.projectedIncome = roundMoney(totals.projectedIncome);
  totals.actualExpenses = roundMoney(totals.actualExpenses);
  totals.actualIncome = roundMoney(totals.actualIncome);

  const warningStartDate = compareDayKeys(getTodayKey(), startDate) > 0 ? getTodayKey() : startDate;
  const futureMinBalanceByAccount = {};
  if (compareDayKeys(warningStartDate, endDate) <= 0) {
    for (const point of chartSeries) {
      if (compareDayKeys(point.date, warningStartDate) < 0) continue;
      for (const account of cashAccounts) {
        const balance = point.balances[account.id] || 0;
        const existing = futureMinBalanceByAccount[account.id];
        if (!existing || balance < existing.amount) {
          futureMinBalanceByAccount[account.id] = { amount: balance, date: point.date };
        }
      }
    }
  }

  const accountSummaries = cashAccounts.map((account) => {
    const startBalance = rangeStartSnapshot.balances[account.id] || 0;
    const endBalance = chartSeries.length ? chartSeries[chartSeries.length - 1].balances[account.id] || 0 : startBalance;
    const minBalance = minBalanceByAccount[account.id] || { amount: startBalance, date: startDate };
    const futureMinBalance = futureMinBalanceByAccount[account.id] || null;
    const minimumBalance = toNumber(account.minimumBalance, 0);
    const warningBalanceForAccount = toNumber(account.warningBalance, warningThreshold);
    const futureNeedsAttention = futureMinBalance ? futureMinBalance.amount < minimumBalance : false;
    const futureLowCash = futureMinBalance
      ? futureMinBalance.amount >= minimumBalance && futureMinBalance.amount < warningBalanceForAccount
      : false;
    return {
      ...account,
      startBalance: roundMoney(startBalance),
      endBalance: roundMoney(endBalance),
      delta: roundMoney(endBalance - startBalance),
      minBalance: roundMoney(minBalance.amount),
      minBalanceDate: minBalance.date,
      warningMinBalance: futureMinBalance ? roundMoney(futureMinBalance.amount) : null,
      warningMinBalanceDate: futureMinBalance?.date || null,
      needsAttention: futureNeedsAttention,
      lowCash: futureLowCash,
      warningBalance: warningBalanceForAccount,
      minimumBalance,
    };
  });

  const warnings = accountSummaries
    .filter((account) => account.needsAttention || account.lowCash)
    .sort((left, right) => left.minBalance - right.minBalance)
    .map((account) => ({
      accountId: account.id,
      accountName: account.name,
      minBalance: account.warningMinBalance,
      minBalanceDate: account.warningMinBalanceDate,
      severity: account.needsAttention ? 'below-floor' : 'low-cash',
      minimumBalance: account.minimumBalance,
      warningBalance: account.warningBalance,
    }));

  return {
    chartSeries,
    allEntries: entriesInRange,
    visibleEntries: visibleEntriesWithBalances,
    rangeStartSnapshot,
    rangeEndSnapshot: chartSeries.length ? chartSeries[chartSeries.length - 1] : rangeStartSnapshot,
    totals,
    accountSummaries,
    creditAccountSummaries: ledgerAccounts.filter((account) => account.trackingType === 'credit').map((account) => ({ ...account, startBalance: roundMoney(rangeStartSnapshot.balances[account.id] || 0), endBalance: roundMoney((chartSeries.at(-1)?.balances || {})[account.id] || 0) })),
    warnings,
  };
}

const normalizeCategory = (value) => String(value || 'Uncategorized').trim() || 'Uncategorized';
const normalizeCategoryKey = (value) => normalizeCategory(value).toLowerCase();

export function buildBudgetInsights({ budgets, entries, monthKey }) {
  const getBudgetScope = (budget) => budget.scope || 'default';
  const isDefaultBudget = (budget) => getBudgetScope(budget) === 'default';
  const isMonthBudget = (budget) => getBudgetScope(budget) === 'month' && budget.month === monthKey;
  const bucketKeyFor = (direction, category) => `${direction}|${normalizeCategoryKey(category)}`;
  const categoryGroups = new Map();
  const categoryDirections = new Map();
  budgets.forEach((budget) => {
    if (!['income', 'expense'].includes(budget.direction)) return;
    const key = normalizeCategoryKey(budget.category);
    const directions = categoryDirections.get(key) || new Set();
    directions.add(budget.direction);
    categoryDirections.set(key, directions);
    // A category can have monthly amounts without a default budget.
    const bucket = bucketKeyFor(budget.direction, budget.category);
    const previous = categoryGroups.get(bucket);
    if (!previous || budget.explicitGroup || (!previous.explicitGroup && isDefaultBudget(budget))) {
      categoryGroups.set(bucket, budget);
    }
  });
  const totalsByBucket = new Map();
  entries.forEach((entry) => {
    if (!entry.date.startsWith(monthKey)) return;
    const entryDirection = budgetDirection(entry);
    if (!entryDirection) return;
    const directions = categoryDirections.get(normalizeCategoryKey(entry.category));
    const direction = entry.direction === 'transfer'
      ? 'expense'
      : directions?.size === 1 ? [...directions][0] : entryDirection;
    const amount = Number(entry.amount) * (entryDirection === direction ? 1 : -1);
    const bucketKey = bucketKeyFor(direction, entry.category);
    const existing = totalsByBucket.get(bucketKey) || {
      recorded: 0,
      actual: 0,
      projectedOnly: 0,
      totalProjected: 0,
      category: normalizeCategory(entry.category),
      direction,
    };
    if (entry.status !== 'cleared') {
      existing.projectedOnly = roundMoney(existing.projectedOnly + amount);
    } else {
      existing.actual = roundMoney(existing.actual + amount);
    }
    if (entry.status === 'actual' || entry.status === 'cleared') existing.recorded = roundMoney(existing.recorded + amount);
    existing.totalProjected = roundMoney(existing.totalProjected + amount);
    totalsByBucket.set(bucketKey, existing);
  });

  const inferBudgetDirection = (budget) => {
    if (budget.direction === 'income') return 'income';
    return 'expense';
  };

  const defaultBudgetMap = new Map();
  const monthBudgetMap = new Map();
  budgets.forEach((budget) => {
    if (budget.direction !== 'income' && budget.direction !== 'expense') return;
    const direction = inferBudgetDirection(budget);
    const normalizedBudget = { ...budget, direction };
    const key = bucketKeyFor(direction, budget.category);
    if (isDefaultBudget(budget)) {
      defaultBudgetMap.set(key, normalizedBudget);
    } else if (isMonthBudget(budget)) {
      monthBudgetMap.set(key, normalizedBudget);
    }
  });

  const bucketKeys = new Set([
    ...totalsByBucket.keys(),
    ...defaultBudgetMap.keys(),
    ...monthBudgetMap.keys(),
  ]);

  const summaries = [...bucketKeys].map((bucketKey) => {
    const [direction] = bucketKey.split('|');
    const totals = totalsByBucket.get(bucketKey) || {
      actual: 0,
      projectedOnly: 0,
      totalProjected: 0,
      category: '',
      direction,
    };
    const defaultBudget = defaultBudgetMap.get(bucketKey) || null;
    const monthBudget = monthBudgetMap.get(bucketKey) || null;
    const effectiveBudget = monthBudget || defaultBudget;
    const category = normalizeCategory(effectiveBudget?.category || totals.category);
    const amount = roundMoney(toNumber(effectiveBudget?.amount, 0));
    const metadata = categoryGroups.get(bucketKey);
    const group = categoryGroup({ ...metadata, direction, category });
    const parent = budgetParent(group);
    const isGoal = parent !== 'Expenses';
    const hasBudget = !!effectiveBudget && amount > 0;
    const variance = roundMoney(isGoal ? totals.totalProjected - amount : amount - totals.totalProjected);
    const actualVariance = roundMoney(isGoal ? totals.actual - amount : amount - totals.actual);
    const overBudget = hasBudget && !isGoal && totals.totalProjected > amount;
    const goalShort = hasBudget && isGoal && totals.totalProjected < amount;
    const goalMet = hasBudget && isGoal && totals.totalProjected >= amount;
    const unbudgeted = !hasBudget && totals.totalProjected > 0;
    const progressPercent = amount > 0 ? Math.min(999, roundMoney((totals.totalProjected / amount) * 100)) : 0;
    const status = overBudget
      ? 'over'
      : goalShort
        ? 'short'
        : goalMet
          ? 'met'
          : unbudgeted
            ? 'unbudgeted'
            : hasBudget
              ? 'on-track'
              : 'no-activity';
    return {
      id: effectiveBudget?.id ?? null,
      defaultBudgetId: defaultBudget?.id ?? null,
      monthBudgetId: monthBudget?.id ?? null,
      scope: monthBudget ? 'month' : defaultBudget ? 'default' : 'activity',
      month: monthKey,
      category,
      direction,
      parent,
      mode: isGoal ? 'goal' : 'limit',
      amount,
      notes: effectiveBudget?.notes || '',
      group,
      explicitGroup: Boolean(metadata?.explicitGroup),
      carryover: !isGoal && Boolean(effectiveBudget?.carryover),
      recorded: totals.recorded || 0,
      actual: totals.actual,
      projectedOnly: totals.projectedOnly,
      totalProjected: totals.totalProjected,
      remaining: variance,
      actualRemaining: actualVariance,
      hasBudget,
      overBudget,
      incomeShort: goalShort && parent === 'Income',
      goalShort,
      goalMet,
      unbudgeted,
      progressPercent,
      status,
    };
  }).sort((left, right) => {
    if (left.direction !== right.direction) return left.direction === 'income' ? -1 : 1;
    return left.category.localeCompare(right.category);
  });

  const warnings = summaries.filter((summary) => summary.overBudget || summary.goalShort);
  const income = summaries.filter((summary) => summary.parent === 'Income');
  const savings = summaries.filter((summary) => summary.parent === 'Savings');
  const expenses = summaries.filter((summary) => summary.parent === 'Expenses');
  const sum = (rows, field) => roundMoney(rows.reduce((total, row) => total + row[field], 0));
  const totals = {
    budgetedIncome: sum(income, 'amount'),
    budgetedSavings: sum(savings, 'amount'),
    budgetedExpenses: sum(expenses, 'amount'),
    actualIncome: sum(income, 'actual'),
    actualContributions: sum(savings, 'actual'),
    actualExpenses: sum(expenses, 'actual'),
    projectedIncome: sum(income, 'totalProjected'),
    projectedContributions: sum(savings, 'totalProjected'),
    projectedExpenses: sum(expenses, 'totalProjected'),
    warnings: warnings.length,
    unbudgetedExpenses: sum(expenses.filter((row) => row.unbudgeted), 'totalProjected'),
  };
  // Savings contributions reserve budget dollars but are not spending.
  totals.availableToSpend = roundMoney(totals.budgetedIncome - totals.budgetedSavings);
  totals.budgetedRemaining = roundMoney(totals.availableToSpend - totals.budgetedExpenses);
  totals.actualRemaining = roundMoney(totals.actualIncome - totals.actualExpenses);
  totals.projectedRemaining = roundMoney(totals.projectedIncome - totals.projectedExpenses);
  totals.recordedRemaining = roundMoney(sum(income, 'recorded') - sum(expenses, 'recorded'));

  return {
    summaries,
    warnings,
    totals,
  };
}

// Adapted from Actual Budget's tracking/envelope leftover calculations.
function getBudgetBalanceAtMonth({ budgets, transactions, category, direction, monthKey, mode = 'tracking' }) {
  if (direction !== 'expense') return 0;
  const key = String(category || '').trim().toLowerCase();
  const matches = budgets.filter((item) => normalizeCategoryKey(item.category) === key && ['income', 'expense'].includes(item.direction));
  const expense = matches.find((item) => item.direction === direction && item.explicitGroup)
    || matches.find((item) => item.direction === direction);
  if (budgetParent(categoryGroup(expense || { direction, category })) === 'Savings') return 0;
  const ambiguous = new Set(matches.map((item) => item.direction)).size > 1;
  const relevantDates = [
    ...budgets.filter((item) => String(item.category || '').trim().toLowerCase() === key).map((item) => item.month || String(item.createdAt || '').slice(0, 7)),
    ...transactions.filter((item) => String(item.category || '').trim().toLowerCase() === key).map((item) => String(item.date || '').slice(0, 7)),
  ].filter((month) => /^\d{4}-\d{2}$/.test(month) && month <= monthKey).sort();
  if (!relevantDates.length) return 0;
  const start = relevantDates[0];
  const [startYear, startMonth] = start.split('-').map(Number);
  const [endYear, endMonth] = monthKey.split('-').map(Number);
  let available = 0;
  let previousCarryover = false;
  for (let date = new Date(Date.UTC(startYear, startMonth - 1, 1)); date <= new Date(Date.UTC(endYear, endMonth - 1, 1)); date.setUTCMonth(date.getUTCMonth() + 1)) {
    const month = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    const override = budgets.find((item) => item.scope === 'month' && item.month === month && item.direction === direction && String(item.category || '').trim().toLowerCase() === key);
    const ongoing = budgets.find((item) => (item.scope || 'default') === 'default' && item.direction === direction && String(item.category || '').trim().toLowerCase() === key);
    const ongoingStart = String(ongoing?.createdAt || '').slice(0, 7);
    const ongoingIsActive = !ongoingStart || month >= ongoingStart;
    const budgeted = Number(override?.amount ?? (ongoingIsActive ? ongoing?.amount : 0) ?? 0);
    const startingBalance = mode === 'envelope' || previousCarryover ? available : 0;
    const spent = transactions.filter((item) => String(item.date || '').startsWith(month)
      && String(item.category || '').trim().toLowerCase() === key
      && budgetDirection(item) && (!ambiguous || budgetDirection(item) === direction)
      && item.status !== 'void').reduce((sum, item) => sum + Number(item.amount || 0) * (budgetDirection(item) === direction ? 1 : -1), 0);
    available = Math.round((startingBalance + budgeted - spent) * 100) / 100;
    previousCarryover = Boolean(override?.carryover ?? (ongoingIsActive ? ongoing?.carryover : false));
  }
  return available;
}

export function getBudgetCarryover({ budgets, transactions, category, direction, monthKey, mode = 'tracking' }) {
  const [year, month] = monthKey.split('-').map(Number);
  const previousMonth = new Date(Date.UTC(year, month - 2, 1));
  const previousMonthKey = `${previousMonth.getUTCFullYear()}-${String(previousMonth.getUTCMonth() + 1).padStart(2, '0')}`;
  if (mode !== 'envelope') {
    const matches = (item) => item.direction === direction && String(item.category || '').trim().toLowerCase() === String(category || '').trim().toLowerCase();
    const override = budgets.find((item) => matches(item) && item.scope === 'month' && item.month === previousMonthKey);
    const ongoing = budgets.find((item) => matches(item) && (item.scope || 'default') === 'default');
    if (!(override?.carryover ?? ongoing?.carryover)) return 0;
  }
  return getBudgetBalanceAtMonth({ budgets, transactions, category, direction, monthKey: previousMonthKey, mode });
}

export function getBudgetEndingBalance({ budgets, transactions, category, direction = 'expense', monthKey, mode = 'tracking' }) {
  return getBudgetBalanceAtMonth({ budgets, transactions, category, direction, monthKey, mode });
}

export function describeRecurringRule(rule, accountMap) {
  const everyText = rule.frequencyInterval === 1 ? `Every ${rule.frequencyUnit}` : `Every ${rule.frequencyInterval} ${rule.frequencyUnit}s`;
  const parts = [everyText];

  if (rule.frequencyUnit === 'week' && Number.isInteger(rule.weekday)) {
    const weekdayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][rule.weekday];
    parts.push(`on ${weekdayName}`);
  }

  if (rule.frequencyUnit === 'month' && Number.isInteger(rule.monthDay)) {
    parts.push(`on day ${rule.monthDay}`);
  }

  if (rule.maxOccurrences) {
    parts.push(`for ${rule.maxOccurrences} payments`);
  } else if (rule.endsOn) {
    parts.push(`through ${formatDateLabel(rule.endsOn)}`);
  }

  if (rule.direction === 'transfer') {
    const from = accountMap[rule.accountId]?.name || 'Source account';
    const to = accountMap[rule.toAccountId]?.name || 'Destination account';
    parts.push(`from ${from} to ${to}`);
  } else {
    const account = accountMap[rule.accountId]?.name || 'Selected account';
    parts.push(`for ${account}`);
  }

  return parts.join(' ');
}

export function getRulePreview(rule, recurringOverrides, transactions, daysAhead = 180, limit = 6) {
  const endDate = addDays(getTodayKey(), daysAhead);
  return expandRecurringRules([rule], recurringOverrides, transactions, endDate).slice(0, limit);
}
