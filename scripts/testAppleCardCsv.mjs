import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { isAppleCardCsv, parseAppleCardCsv } from '../src/appleCardCsv.js';
import { buildImportedTransactionsFromWorkbook } from '../src/transactionImport.js';

const csv = [
  'Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By',
  '12/15/2026,12/15/2026,APPLE.COM/BILL,Apple Services,Other,Purchase,26.55,Levi Smith',
  '12/14/2026,12/15/2026,STORE CREDIT,Store,Groceries,Refund,-8.25,Levi Smith',
  '12/10/2026,12/10/2026,PAYMENT,Payment,,Payment,-100.00,Levi Smith',
].join('\n');
const file = new File([csv], 'Apple Card Transactions.csv', { type:'text/csv' });
const accounts = [
  { id:1, name:'Checking', trackingType:'cash' },
  { id:2, name:'Apple Card', trackingType:'credit', creditDetails:{ paymentAccountId:1 } },
];

assert.equal(await isAppleCardCsv(file), true);
const rows = await parseAppleCardCsv(file, accounts, 2);
assert.equal(rows.length, 3);
assert.deepEqual(rows[0], {
  date:'2026-12-15', title:'Apple Services', direction:'expense', status:'cleared', amount:26.55,
  accountId:2, toAccountId:null, category:'Other', notes:'Purchased by: Levi Smith · Clearing date: 2026-12-15',
});
assert.equal(rows[1].direction, 'income');
assert.equal(rows[1].amount, 8.25);
assert.equal(rows[2].direction, 'transfer');
assert.equal(rows[2].accountId, 1);
assert.equal(rows[2].toAccountId, 2);
const standardFile = new File(['Date,Title,Direction,Status,Amount,Account,To Account,Category,Notes\n12/01/2026,Payee,expense,actual,12.50,Checking,,Food,Test import'], 'CashMap transactions.csv', { type:'text/csv' });
const standardRows = await buildImportedTransactionsFromWorkbook(standardFile, accounts);
assert.deepEqual(standardRows[0], { date:'2026-12-01', title:'Payee', direction:'expense', status:'actual', amount:12.5, accountId:1, toAccountId:null, category:'Food', notes:'Test import' });
console.log('Apple Card and standard transaction import mapping checks passed.');
