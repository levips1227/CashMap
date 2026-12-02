import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestMatches } from '../src/components/plaidMatching.js';

test('same-day payroll is suggested and selected despite Plaid transfer classification and a different name', () => {
  const item = { date:'2026-09-04', title:'Direct Deposit Payroll', plaidCategory:'TRANSFER_IN' };
  const entries = [{ id:1, date:'2026-08-28', title:'Payroll', direction:'income' }, { id:2, date:'2026-09-04', title:'Payroll', direction:'income' }];
  const result = suggestMatches(item, entries);
  assert.deepEqual(result.suggested.map((entry) => entry.id), [2]);
  assert.equal(result.confidentMatch, '2');
});

test('multiple same-day matches remain unselected, with exact dates ranked first', () => {
  const item = { date:'2026-09-04', title:'Payroll' };
  const entries = [{ id:1, date:'2026-09-05', title:'Payroll', direction:'income' }, { id:2, date:'2026-09-04', title:'Pay', direction:'income' }, { id:3, date:'2026-09-04', title:'Other', direction:'income' }];
  const result = suggestMatches(item, entries);
  assert.deepEqual(result.suggested.map((entry) => entry.id), [2, 3, 1]);
  assert.equal(result.confidentMatch, '');
});

test('transfer-like entries on other dates remain restricted to transfers', () => {
  const item = { date:'2026-09-04', title:'Payment', plaidCategory:'LOAN_PAYMENTS' };
  const entries = [{ id:1, date:'2026-09-03', direction:'expense' }, { id:2, date:'2026-09-03', direction:'transfer' }];
  assert.deepEqual(suggestMatches(item, entries).suggested.map((entry) => entry.id), [2]);
});
