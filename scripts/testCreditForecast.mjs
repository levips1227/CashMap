import assert from 'node:assert/strict';
import { buildProjection, buildBudgetInsights } from '../src/budgetEngine.js';
import { matchesLedgerScope } from '../src/ledgerScope.js';

const cash = { id: 1, name: 'Checking', trackingType: 'cash', openingBalance: 1000, openingBalanceDate: '2026-12-01', isActive: true };
const card = { id: 2, name: 'Card', trackingType: 'credit', openingBalance: 0, openingBalanceDate: '2026-12-01', isActive: true, creditDetails: { statementDay: 15, dueDay: 10, paymentAccountId: 1, minimumEstimate: 200, weekendAdjustment: 'none' } };
const base = { accounts: [cash, card], recurringRules: [], recurringOverrides: [], startDate: '2026-12-01', endDate: '2027-01-31', todayKey: '2026-12-16' };
const charge = (amount, status = 'cleared') => ({ id: 11, date: '2026-12-05', title: 'Groceries', amount, status, direction: 'expense', accountId: 2, category: 'Food' });
const project = (transactions) => buildProjection({ ...base, transactions });
const low = project([charge(100)]);
assert.equal(low.allEntries.find((entry) => entry.sourceType === 'credit-payment').amount, 100);
assert.equal(low.allEntries.find((entry) => entry.sourceType === 'credit-payment').creditPaymentApplied, 100);
assert.equal(low.rangeEndSnapshot.total, 900);
assert.equal(low.rangeEndSnapshot.balances[2], 0);
assert.equal(buildBudgetInsights({ budgets: [], entries: low.allEntries, monthKey: '2026-12' }).summaries.find((row) => row.category === 'Food').actual, 100);
const high = project([charge(275, 'projected')]);
assert.equal(high.allEntries.find((entry) => entry.sourceType === 'credit-payment').amount, 275);
assert.equal(high.rangeEndSnapshot.total, 725);
const paid = project([charge(100), { id: 12, date: '2027-01-05', title: 'Card payment', amount: 200, status: 'actual', direction: 'transfer', accountId: 1, toAccountId: 2 }]);
assert.equal(paid.allEntries.filter((entry) => entry.sourceType === 'credit-payment').some((entry) => entry.date === '2027-01-10'), false);
assert.equal(paid.rangeEndSnapshot.total, 800);
const adjusted = buildProjection({ ...base, accounts: [cash, { ...card, creditDetails: { ...card.creditDetails, weekendAdjustment: 'next' } }], transactions: [charge(100)] });
assert.equal(adjusted.allEntries.find((entry) => entry.sourceType === 'credit-payment').date, '2027-01-11');
const previousWeekday = buildProjection({ ...base, accounts: [cash, { ...card, creditDetails: { ...card.creditDetails, weekendAdjustment: 'previous' } }], transactions: [charge(100)] });
assert.equal(previousWeekday.allEntries.find((entry) => entry.sourceType === 'credit-payment').date, '2027-01-08');
const laterCycle = buildProjection({ ...base, endDate: '2027-03-31', transactions: [charge(275), { id: 13, date: '2027-01-20', title: 'Fuel', amount: 50, status: 'projected', direction: 'expense', accountId: 2, category: 'Fuel' }] });
const payments = laterCycle.allEntries.filter((entry) => entry.sourceType === 'credit-payment');
assert.equal(payments.find((entry) => entry.date === '2027-01-10').amount, 275);
assert.equal(payments.find((entry) => entry.date === '2027-03-10').amount, 200);
assert.equal(payments.find((entry) => entry.date === '2027-03-10').creditPaymentApplied, 50);
const filtered = buildProjection({ ...base, accountFilter: 2, transactions: [charge(100), { id: 14, date: '2026-12-06', title: 'Other cash expense', amount: 25, status: 'actual', direction: 'expense', accountId: 1 }] });
assert.equal(filtered.visibleEntries.find((entry) => entry.date === '2027-01-10').totalBalanceAfter, 875);
const purchaseEntry = low.allEntries.find((entry) => entry.id === 11);
const paymentEntry = low.allEntries.find((entry) => entry.sourceType === 'credit-payment');
assert.equal(matchesLedgerScope(purchaseEntry, 'cash'), false);
assert.equal(matchesLedgerScope(purchaseEntry, 'credit'), true);
assert.equal(matchesLedgerScope(paymentEntry, 'cash'), true);
assert.equal(matchesLedgerScope(paymentEntry, 'credit'), true);
const partial = project([charge(275), { id: 15, date: '2027-01-05', title: 'Partial payment', amount: 50, status: 'actual', direction: 'transfer', accountId: 1, toAccountId: 2 }]);
assert.equal(partial.allEntries.find((entry) => entry.sourceType === 'credit-payment').amount, 225);
const withOpeningDebt = buildProjection({ ...base, accounts: [cash, { ...card, openingBalance: -100 }], transactions: [charge(275)] });
assert.equal(withOpeningDebt.allEntries.find((entry) => entry.sourceType === 'credit-payment').amount, 375);
const lastDayCard = { ...card, creditDetails: { ...card.creditDetails, statementDay: 31, dueDay: 15 } };
const shortMonth = buildProjection({ ...base, accounts: [cash, lastDayCard], startDate: '2027-02-01', endDate: '2027-03-31', todayKey: '2027-02-20', transactions: [{ ...charge(250), date: '2027-02-28' }] });
assert.equal(shortMonth.allEntries.find((entry) => entry.date === '2027-03-15' && entry.sourceType === 'credit-payment').amount, 250);
const cycleCard = { ...card, openingBalanceDate: '2026-10-01', creditDetails: { ...card.creditDetails, statementDay: 20, dueDay: 15, minimumEstimate: 1200 } };
const cycleCash = { ...cash, openingBalanceDate: '2026-10-01' };
const cycleTransactions = [
  { ...charge(979.41), date: '2026-11-10' },
  { ...charge(35.73), id: 21, title: 'Refund', date: '2026-11-23', direction: 'income' },
  { ...charge(80), id: 22, title: 'New purchase', date: '2026-11-25' },
];
const cycle = buildProjection({ ...base, accounts: [cycleCash, cycleCard], transactions: cycleTransactions, startDate: '2026-11-01', endDate: '2027-01-31', todayKey: '2026-11-26' });
const cyclePayments = cycle.allEntries.filter((entry) => entry.sourceType === 'credit-payment');
assert.equal(cyclePayments.find((entry) => entry.date === '2026-12-15').amount, 943.68);
assert.equal(cyclePayments.find((entry) => entry.date === '2027-01-15').creditPaymentApplied, 80, 'New purchases belong to the next cycle and the refund is not counted twice');
assert.equal(cyclePayments.find((entry) => entry.date === '2026-12-15').toAccountBalanceAfter, -80, 'The payment leaves post-close purchases on the card');
const creditAfterDue = buildProjection({ ...base, accounts: [cycleCash, cycleCard], transactions: [cycleTransactions[0], { ...cycleTransactions[1], date: '2026-12-16' }], startDate: '2026-11-01', endDate: '2027-02-28', todayKey: '2026-11-26' });
assert.equal(creditAfterDue.allEntries.find((entry) => entry.sourceType === 'credit-payment' && entry.date === '2026-12-15').amount, 979.41, 'Credits after the due date do not reduce the earlier transfer');
const paidWithCredit = buildProjection({ ...base, accounts: [cycleCash, cycleCard], transactions: [...cycleTransactions, { id: 23, date: '2026-12-01', title: 'Payment', amount: 100, status: 'cleared', direction: 'transfer', accountId: 1, toAccountId: 2 }], startDate: '2026-11-01', endDate: '2027-01-31', todayKey: '2026-12-02' });
assert.equal(paidWithCredit.allEntries.find((entry) => entry.sourceType === 'credit-payment' && entry.date === '2026-12-15').amount, 843.68);
const futureStatement = buildProjection({ ...base, transactions: [charge(100)], todayKey: '2026-12-10' });
assert.equal(futureStatement.allEntries.find((entry) => entry.sourceType === 'credit-payment').amount, 200, 'Open statements retain the placeholder estimate');
// Reproduce the supplied card balances while distinguishing credits that the
// issuer applies to different statements. Ignored items are not ledger entries.
const issuerCard = { ...cycleCard, openingBalance: -1733.85, openingBalanceDate: '2026-10-22', creditDetails: { ...cycleCard.creditDetails, dueDay:16, minimumEstimate:0 } };
const issuerEntries = [
  { ...charge(910.48), id:31, date:'2026-11-20', title:'Net statement activity' },
  { id:32, date:'2026-11-17', title:'Previous payment', amount:1664.92, status:'cleared', direction:'transfer', accountId:1, toAccountId:2 },
  { ...charge(1135.94), id:33, date:'2026-11-22', title:'New statement purchases' },
  { ...charge(35.73), id:34, date:'2026-11-23', title:'Refunds', direction:'income' },
  { ...charge(100), id:35, date:'2026-11-24', title:'Resy credit', direction:'income', statementCreditAllocation:'current' },
];
const issuerProjection = buildProjection({ ...base, accounts:[cycleCash, issuerCard], transactions:issuerEntries, startDate:'2026-10-22', endDate:'2027-01-31', todayKey:'2026-12-03' });
const issuerPayments = issuerProjection.allEntries.filter((entry) => entry.sourceType === 'credit-payment');
assert.equal(issuerPayments.find((entry) => entry.date === '2026-12-16').amount, 943.68);
assert.equal(issuerPayments.find((entry) => entry.date === '2027-01-16').amount, 1035.94);
assert.equal(issuerPayments[0].forecastBreakdown.creditsAfterClose, 35.73);
assert.ok(issuerPayments[0].forecastBreakdown.entries.some((entry) => entry.title === 'Resy credit' && entry.forecastRole === 'Credit kept in next statement'));
// With a 21st closing day, the November 21 purchase is included in the
// earlier statement; together with the $100 credit this yields $933.68.
const shiftedCycle = buildProjection({ ...base, accounts:[cycleCash, { ...issuerCard, creditDetails:{ ...issuerCard.creditDetails, statementDay:21 } }], transactions:[issuerEntries[0], issuerEntries[1], { ...charge(90), id:36, date:'2026-11-21' }, { ...issuerEntries[3] }, { ...issuerEntries[4], statementCreditAllocation:'previous' }], startDate:'2026-10-22', endDate:'2026-12-31', todayKey:'2026-12-03' });
assert.equal(shiftedCycle.allEntries.find((entry) => entry.sourceType === 'credit-payment' && entry.date === '2026-12-16').amount, 933.68);
const correctedCard = { ...issuerCard, creditDetails: { ...issuerCard.creditDetails, statementDay:21, statementWeekendAdjustment:'previous', statementClosingDates:['2026-10-22','2026-11-20'], weekendAdjustment:'next' } };
const exactCycle = buildProjection({ ...base, accounts:[cycleCash, correctedCard], transactions:issuerEntries, startDate:'2026-10-22', endDate:'2027-01-31', todayKey:'2026-12-03' });
const exactPayments = exactCycle.allEntries.filter((entry) => entry.sourceType === 'credit-payment');
assert.equal(exactPayments.find((entry) => entry.date === '2026-12-16').amount, 943.68);
assert.equal(exactPayments.find((entry) => entry.date === '2026-12-16').statementStart, '2026-10-23');
assert.equal(exactPayments.find((entry) => entry.date === '2026-12-16').statementEnd, '2026-11-20');
assert.equal(exactPayments.find((entry) => entry.date === '2027-01-18').amount, 1035.94);
const weekendCard = { ...correctedCard, creditDetails:{ ...correctedCard.creditDetails, statementClosingDates:[] } };
const weekendCycle = buildProjection({ ...base, accounts:[cycleCash, weekendCard], transactions:issuerEntries, startDate:'2026-10-22', endDate:'2026-12-31', todayKey:'2026-12-03' });
assert.equal(weekendCycle.allEntries.find((entry) => entry.sourceType === 'credit-payment').statementEnd, '2026-11-20');
const adjustedPurchase = { ...charge(90), id:37, title:'Boundary purchase', date:'2026-11-20', statementDate:'2026-11-21' };
const withBoundary = buildProjection({ ...base, accounts:[cycleCash, correctedCard], transactions:[...issuerEntries, adjustedPurchase], startDate:'2026-10-22', endDate:'2027-01-31', todayKey:'2026-12-03' });
assert.equal(withBoundary.allEntries.find((entry) => entry.sourceType === 'credit-payment' && entry.date === '2026-12-16').amount, 943.68, 'A statement-date override moves a purchase into the following statement');
assert.equal(withBoundary.allEntries.find((entry) => entry.sourceType === 'credit-payment' && entry.date === '2027-01-18').amount, 1125.94);
const withoutBoundary = buildProjection({ ...base, accounts:[cycleCash, correctedCard], transactions:[...issuerEntries, { ...adjustedPurchase, statementDate:null }], startDate:'2026-10-22', endDate:'2027-01-31', todayKey:'2026-12-03' });
assert.equal(withBoundary.allEntries.find((entry) => entry.id === 37).accountBalanceAfter, withoutBoundary.allEntries.find((entry) => entry.id === 37).accountBalanceAfter, 'The statement override must not alter ledger balances');
const shiftedCredit = buildProjection({ ...base, accounts:[cycleCash, correctedCard], transactions:[...issuerEntries.slice(0, 4), { ...issuerEntries[4], statementCreditAllocation:'previous', statementDate:'2026-11-24' }], startDate:'2026-10-22', endDate:'2027-01-31', todayKey:'2026-12-03' });
assert.equal(shiftedCredit.allEntries.find((entry) => entry.sourceType === 'credit-payment' && entry.date === '2026-12-16').amount, 943.68, 'An explicit statement date takes precedence over automatic credit allocation');
console.log('Credit-card forecast and cash-flow checks passed.');
