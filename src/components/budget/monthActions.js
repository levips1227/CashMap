import { buildBudgetInsights } from '../../budgetEngine.js';

function shiftMonth(monthKey, delta) {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

// Actual's month menu applies the operation to categories in the target month.
// CashMap averages cleared activity, excluding projections and transfers.
export function createMonthBudgetPayload({ rows, budgets, entries, month, action }) {
  const insight = (monthKey) => buildBudgetInsights({ budgets, entries, monthKey });
  const prior = insight(shiftMonth(month, -1));
  const history = typeof action === 'number' ? Array.from({ length: action }, (_, index) => insight(shiftMonth(month, -index - 1))) : [];
  return rows.map((row) => {
    const find = (result) => result.summaries.find((item) => item.direction === row.direction && item.category.trim().toLowerCase() === row.category.trim().toLowerCase());
    const existing = budgets.find((item) => item.scope === 'month' && item.month === month && item.direction === row.direction && item.category.trim().toLowerCase() === row.category.trim().toLowerCase());
    const amount = action === 'copy' ? (find(prior)?.amount || 0) : action === 'actual' ? (find(prior)?.actual || 0) : action === 'zero' ? 0 : Math.round(history.reduce((sum, result) => sum + (find(result)?.actual || 0), 0) / action * 100) / 100;
    return { id: existing?.id, scope: 'month', month, category: row.category, direction: row.direction, mode: row.mode, amount, notes: existing?.notes ?? row.notes, group: existing?.group ?? row.group, explicitGroup: existing?.explicitGroup ?? row.explicitGroup, carryover: existing?.carryover ?? row.carryover };
  });
}
