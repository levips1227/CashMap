const round = (value) => Math.round((Number(value) || 0) * 100) / 100;
const statementDate = (entry) => entry.statementDate || entry.date;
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

function statementClose(year, month, details) {
  const nominal = monthDay(year, month, details.statementDay);
  const monthKey = key(nominal).slice(0, 7);
  const actual = (details.statementClosingDates || []).find((value) => String(value).slice(0, 7) === monthKey);
  return actual || adjustWeekend(key(nominal), details.statementWeekendAdjustment);
}

export function getCreditStatementPeriod(details, month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const [year, monthNumber] = month.split('-').map(Number);
  if (monthNumber < 1 || monthNumber > 12 || !details?.statementDay) return null;
  const end = statementClose(year, monthNumber - 1, details);
  const previous = statementClose(year, monthNumber - 2, details);
  return { start:shiftDay(previous, 1), end };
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
      const close = statementClose(now.getUTCFullYear(), now.getUTCMonth() + offset, details);
      const previousClose = statementClose(now.getUTCFullYear(), now.getUTCMonth() + offset - 1, details);
      const dueRaw = monthDay(now.getUTCFullYear(), now.getUTCMonth() + offset + (details.dueDay <= details.statementDay ? 1 : 0), details.dueDay);
      const due = adjustWeekend(key(dueRaw), details.weekendAdjustment);
      if (due < today || due > endDate || due < card.openingBalanceDate) continue;
      const balanceDate = close < card.openingBalanceDate ? card.openingBalanceDate : close;
      const chargeEntries = entries.filter((entry) => entry.accountId === card.id && entry.date >= card.openingBalanceDate && statementDate(entry) <= balanceDate && (entry.direction === 'expense' || entry.direction === 'income'));
      const charges = chargeEntries.reduce((sum, entry) => sum + (entry.direction === 'expense' ? entry.amount : -entry.amount), 0);
      const previousDue = adjustWeekend(key(monthDay(now.getUTCFullYear(), now.getUTCMonth() + offset - 1 + (details.dueDay <= details.statementDay ? 1 : 0), details.dueDay)), details.weekendAdjustment);
      const cardPayments = entries.filter((entry) => entry.direction === 'transfer' && accounts.some((account) => account.id === entry.accountId && (account.trackingType || 'cash') === 'cash') && entry.toAccountId === card.id && entry.date >= card.openingBalanceDate);
      const earlierPayments = cardPayments.filter((entry) => entry.date <= balanceDate);
      const paidBeforeClose = earlierPayments.reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      const priorForecasts = projectedPayments.filter((entry) => entry.date <= balanceDate).reduce((sum, entry) => sum + entry.creditPaymentApplied, 0);
      const knownDue = Math.max(0, round(-Number(card.openingBalance || 0) + charges - paidBeforeClose - priorForecasts));
      const paymentsInWindow = cardPayments.filter((entry) => entry.date > previousDue && entry.date <= due).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      const laterPayments = cardPayments.filter((entry) => entry.date > balanceDate && entry.date <= due);
      const paymentsAfterClose = laterPayments.reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      // Credits after the statement closes can reduce the unpaid statement,
      // while purchases after closing belong to a later statement. The
      // reduced forecast is carried forward so the credit is not used twice.
      const laterCardCredits = entries.filter((entry) => entry.accountId === card.id && entry.direction === 'income' && entry.date >= card.openingBalanceDate && statementDate(entry) > balanceDate && statementDate(entry) <= due);
      const laterCredits = laterCardCredits.filter((entry) => !entry.statementDate && entry.statementCreditAllocation !== 'current');
      const currentCycleCredits = laterCardCredits.filter((entry) => entry.statementDate || entry.statementCreditAllocation === 'current');
      const creditsAfterClose = laterCredits.reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
      const remainingKnownDue = Math.max(0, round(knownDue - paymentsAfterClose - creditsAfterClose));
      const placeholder = close < today ? 0 : round(Number(details.minimumEstimate || 0) - paymentsInWindow);
      const amount = Math.max(0, placeholder, remainingKnownDue);
      if (!amount) continue;
      const forecast = { id: `credit-payment-${card.id}-${close}`, date: due, title: `${card.name} estimated payment`, amount, direction: 'transfer', status: 'projected', accountId: source.id, toAccountId: card.id, category: '', notes: `Statement ${shiftDay(previousClose, 1)} to ${close}; ${close < today ? 'Closed statement' : `Open statement; estimate floor ${round(details.minimumEstimate)}`}.`, sourceType: 'credit-payment', isGenerated: true, creditPaymentApplied: remainingKnownDue, forecastBreakdown: { openingDate: card.openingBalanceDate, openingDebt: round(-Number(card.openingBalance || 0)), balanceDate, charges: round(charges), paidBeforeClose: round(paidBeforeClose), priorForecasts: round(priorForecasts), knownDue, paymentsAfterClose: round(paymentsAfterClose), creditsAfterClose: round(creditsAfterClose), placeholder: Math.max(0, placeholder), entries: [...chargeEntries.map((entry) => ({ ...entry, forecastRole: 'Statement activity' })), ...earlierPayments.map((entry) => ({ ...entry, forecastRole: 'Payment before closing' })), ...laterPayments.map((entry) => ({ ...entry, forecastRole: 'Payment after closing' })), ...laterCredits.map((entry) => ({ ...entry, forecastRole: 'Credit applied to this payment' })), ...currentCycleCredits.map((entry) => ({ ...entry, forecastRole: 'Credit kept in next statement' }))].sort((left, right) => left.date.localeCompare(right.date)) }, statementStart: shiftDay(previousClose, 1), statementEnd: close };
      result.push(forecast); projectedPayments.push(forecast);
    }
  }
  return result;
}
