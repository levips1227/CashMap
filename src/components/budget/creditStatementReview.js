const round = (value) => Math.round((Number(value) || 0) * 100) / 100;
export function shiftStatementDate(value, days) {
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function statementActivityDate(entry, accountId) {
  return entry.accountId === accountId && ['income', 'expense'].includes(entry.direction) ? (entry.statementDate || entry.date) : entry.date;
}
export function statementActivityAmount(entry, accountId) {
  if (entry.direction === 'transfer') return entry.toAccountId === accountId ? Number(entry.amount) : -Number(entry.amount);
  return (entry.direction === 'income' ? 1 : -1) * Number(entry.amount);
}
export function buildCreditStatementReview({ transactions, accountId, start, end, excludedIds = [], requiredIds = [] }) {
  if (!start || !end || start > end || !accountId) return { entries:[], total:0 };
  const minimum = shiftStatementDate(start, -31);
  const maximum = shiftStatementDate(end, 31);
  const entries = transactions.filter((entry) => (entry.accountId === accountId || entry.toAccountId === accountId) && entry.status !== 'projected').map((entry) => {
    const date = statementActivityDate(entry, accountId);
    return { ...entry, statementActivityDate:date, inStatement: date >= start && date <= end, signedAmount:statementActivityAmount(entry, accountId) };
  }).filter((entry) => requiredIds.includes(entry.id) || (entry.statementActivityDate >= minimum && entry.statementActivityDate <= maximum) || (entry.date >= minimum && entry.date <= maximum)).sort((a,b) => a.statementActivityDate.localeCompare(b.statementActivityDate) || a.id - b.id);
  return { entries, total:round(entries.filter((entry) => entry.inStatement && !excludedIds.includes(entry.id)).reduce((sum, entry) => sum + entry.signedAmount, 0)) };
}
