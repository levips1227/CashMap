const round = (value) => Math.round((Number(value) || 0) * 100) / 100;
const date = (key) => new Date(`${key}T00:00:00Z`);
const key = (value) => value.toISOString().slice(0, 10);
function monthDay(year, month, day) {
  const first = new Date(Date.UTC(year, month, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, last)));
}
function shiftDay(input, count) { const result = date(input); result.setUTCDate(result.getUTCDate() + count); return key(result); }
function adjustWeekend(input, rule) {
  const result = date(input);
  if (rule === 'next' || rule === 'previous') {
    const step = rule === 'next' ? 1 : -1;
    while (result.getUTCDay() === 0 || result.getUTCDay() === 6) result.setUTCDate(result.getUTCDate() + step);
  }
  return key(result);
}

// A forecast is a cash reservation, not another budget expense. Only the
// known statement amount is credited to the card's projected balance.
export function buildCreditPaymentForecasts({ accounts, entries, endDate, today }) {
  const result = [];
  const cards = accounts.filter((account) => account.trackingType === 'credit' && account.isActive !== false && account.creditDetails?.paymentAccountId);
  for (const card of cards) {
    const details = card.creditDetails;
    const source = accounts.find((account) => account.id === details.paymentAccountId && (account.trackingType || 'cash') === 'cash');
    if (!source) continue;
    const now = date(today);
    const end = date(endDate);
    const lastOffset = Math.min(1200, (end.getUTCFullYear() - now.getUTCFullYear()) * 12 + end.getUTCMonth() - now.getUTCMonth() + 1);
    const projectedPayments = [];
    for (let offset = -1; offset <= lastOffset; offset += 1) {
      const close = key(monthDay(now.getUTCFullYear(), now.getUTCMonth() + offset, details.statementDay));
      const previousClose = key(monthDay(now.getUTCFullYear(), now.getUTCMonth() + offset - 1, details.statementDay));
      const dueRaw = monthDay(now.getUTCFullYear(), now.getUTCMonth() + offset + (details.dueDay <= details.statementDay ? 1 : 0), details.dueDay);
      const due = adjustWeekend(key(dueRaw), details.weekendAdjustment);
      if (due < today || due > endDate || due < card.openingBalanceDate) continue;
      const balanceDate = close < card.openingBalanceDate ? card.openingBalanceDate : close;
      const charges = entries.filter((entry) => entry.accountId === card.id && entry.date >= card.openingBalanceDate && entry.date <= balanceDate && (entry.direction === 'expense' || entry.direction === 'income')).reduce((sum, entry) => sum + (entry.direction === 'expense' ? entry.amount : -entry.amount), 0);
      const previousDue = adjustWeekend(key(monthDay(now.getUTCFullYear(), now.getUTCMonth() + offset - 1 + (details.dueDay <= details.statementDay ? 1 : 0), details.dueDay)), details.weekendAdjustment);
      const cardPayments = entries.filter((entry) => entry.direction === 'transfer' && accounts.some((account) => account.id === entry.accountId && (account.trackingType || 'cash') === 'cash') && entry.toAccountId === card.id && entry.date >= card.openingBalanceDate);
      const paidBeforeClose = cardPayments.filter((entry) => entry.date <= balanceDate).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      const priorForecasts = projectedPayments.filter((entry) => entry.date <= balanceDate).reduce((sum, entry) => sum + entry.creditPaymentApplied, 0);
      const knownDue = Math.max(0, round(-Number(card.openingBalance || 0) + charges - paidBeforeClose - priorForecasts));
      const paymentsInWindow = cardPayments.filter((entry) => entry.date > previousDue && entry.date <= due).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      const paymentsAfterClose = cardPayments.filter((entry) => entry.date > balanceDate && entry.date <= due).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      // Credits after the statement closes can reduce the unpaid statement,
      // while purchases after closing belong to a later statement. The
      // reduced forecast is carried forward so the credit is not used twice.
      const creditsAfterClose = entries.filter((entry) => entry.accountId === card.id && entry.direction === 'income' && entry.date > balanceDate && entry.date <= due).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      const remainingKnownDue = Math.max(0, round(knownDue - paymentsAfterClose - creditsAfterClose));
      const placeholder = close < today ? 0 : round(Number(details.minimumEstimate || 0) - paymentsInWindow);
      const amount = Math.max(0, placeholder, remainingKnownDue);
      if (!amount) continue;
      const forecast = { id: `credit-payment-${card.id}-${close}`, date: due, title: `${card.name} estimated payment`, amount, direction: 'transfer', status: 'projected', accountId: source.id, toAccountId: card.id, category: '', notes: `Statement ${shiftDay(previousClose, 1)} to ${close}; ${close < today ? 'Closed statement' : `Open statement; estimate floor ${round(details.minimumEstimate)}`}.`, sourceType: 'credit-payment', isGenerated: true, creditPaymentApplied: remainingKnownDue, statementStart: shiftDay(previousClose, 1), statementEnd: close };
      result.push(forecast); projectedPayments.push(forecast);
    }
  }
  return result;
}
