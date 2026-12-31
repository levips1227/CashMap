import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { filterAndSortReviews } from '../src/components/reviewList.js';
const directory = await mkdtemp(path.resolve('tmp/plaid-review-test-'));
try {
 const bundle = path.join(directory, 'review.mjs');
 const output = await build({ entryPoints:['src/components/PlaidReview.jsx'], bundle:true, packages:'external', format:'esm', platform:'node', jsx:'automatic', define:{ 'import.meta.env.VITE_API_BASE':'""' }, write:false });
 await writeFile(bundle, output.outputFiles[0].text);
 const { default: Review } = await import(pathToFileURL(bundle).href);
 const items = [{ id:1, connectionId:1, date:'2026-01-01', title:'Bank shop', amount:10, direction:'expense', accountId:1, workflow:'review' }, { id:2, connectionId:1, date:'2026-01-02', title:'Bank match', amount:20, direction:'expense', accountId:1, workflow:'matched', resolution:'match', matchedTransactionId:5 }];
 const html = renderToStaticMarkup(React.createElement(Review, { items, accounts:[{id:1,name:'Checking'}], transactions:[{id:5,title:'My entry',amount:20,direction:'expense',accountId:1}], categories:['Food'], accountFilter:'all', groups:['Income','Expenses'] }));
 assert.match(html, /Name for Bank shop/);
 assert.match(html, /Ignore selected/);
 assert.match(html, /Matched and posted transactions/);
 assert.match(html, /My entry/);
 assert.match(html, /Unmatch/);
 assert.match(html, /Refresh transactions/);
 assert.match(html, />Import file</);
 assert.equal(filterAndSortReviews([{ accountId:1, toAccountId:2, title:'Card payment', date:'2026-12-01' }], [{ id:1, name:'Checking' }, { id:2, name:'Apple Card' }], { accountFilter:'2' }).length, 1);
 const rule = { id:7, title:'Scheduled bill', amount:10, direction:'expense', accountId:1, startsOn:'2025-12-01', frequencyUnit:'month', frequencyInterval:1, status:'active' };
 const reviewBill = (transactions, recurringOverrides = []) => renderToStaticMarkup(React.createElement(Review, {
   items:[items[0]], accounts:[{id:1,name:'Checking'}], transactions, recurringRules:[rule], recurringOverrides,
   categories:['Food'], accountFilter:'all', groups:['Income','Expenses'],
 }));
 const projected = reviewBill([]);
 assert.match(projected, /2026-01-01 · Scheduled bill/);
 assert.match(projected, /<button[^>]*class="primary-button">Match<\/button>/);
 const saved = { ...rule, id:9, recurringRuleId:7, occurrenceKey:'7:2026-01-01', date:'2026-01-01', status:'projected', title:'Saved bill' };
 assert.match(reviewBill([saved]), /2026-01-01 · Saved bill/);
 assert.match(reviewBill([{ ...saved, recurringRuleId:null, occurrenceKey:'' }]), /Choose a match \(2 suggested\)/);
 assert.doesNotMatch(reviewBill([], [{ ruleId:7, occurrenceDate:'2026-01-01', action:'skip' }]), /Scheduled bill/);
 const posted = { ...items[0], pending:false, workflow:'changed', amount:12, matchedTransactionId:5 };
 const entry = { id:5, title:'My dinner', amount:10, direction:'expense', date:'2026-01-01', accountId:1, status:'projected' };
 const changeHtml = renderToStaticMarkup(React.createElement(Review, { items:[posted], accounts:[{ id:1, name:'Checking' }], transactions:[entry], categories:['Food'], accountFilter:'all', groups:['Income','Expenses'] }));
 assert.match(changeHtml, /<button[^>]*class="primary-button">Update<\/button>/);
 assert.doesNotMatch(changeHtml, />Post<\/button>/);
 assert.match(changeHtml, /Ledger: \$10\.00/);
 const removed = { ...items[0], workflow:'removed-linked', matchedTransactionId:5, resolution:'create' };
 const removedHtml = renderToStaticMarkup(React.createElement(Review, { items:[removed], accounts:[{ id:1, name:'Checking' }], transactions:[entry], categories:['Food'], accountFilter:'all', groups:['Income','Expenses'] }));
 assert.match(removedHtml, /Remove entry/);
 assert.match(removedHtml, /Keep entry/);
 const creditItems = [{ id:3, connectionId:1, date:'2026-12-01', title:'Platinum Resy Credit', amount:25, direction:'income', accountId:2, workflow:'review' }];
 const creditHistory = [{ id:10, title:'Platinum Resy Credit', amount:100, direction:'income', accountId:2, status:'cleared', category:'Dining', statementCreditAllocation:'current' }];
 const creditHtml = renderToStaticMarkup(React.createElement(Review, { items:creditItems, accounts:[{id:2,name:'Card',trackingType:'credit'}], transactions:creditHistory, categories:['Dining'], accountFilter:'all', groups:['Income','Expenses'] }));
 assert.match(creditHtml, /Credit allocation for Platinum Resy Credit/);
 assert.match(creditHtml, /Suggested from credit history/);
 assert.match(creditHtml, /value="current" selected/);
 const appleCsvItem = { id:'apple-1-1-0', importSource:'apple-card-csv', accountId:2, externalAccountId:'apple-card-2', date:'2026-12-15', title:'Apple Services', amount:26.55, direction:'expense', category:'Other', workflow:'review' };
 const appleCsvHtml = renderToStaticMarkup(React.createElement(Review, { householdId:1, items:[appleCsvItem], accounts:[{ id:2, name:'Apple Card', trackingType:'credit' }], transactions:[], categories:['Other'], accountFilter:'all', groups:['Income','Expenses'], canRefresh:false }));
 assert.match(appleCsvHtml, /File import/);
 assert.match(appleCsvHtml, /Name for Apple Services/);
 const conflictHistory = [...creditHistory, { ...creditHistory[0], id:11, statementCreditAllocation:'previous', statementCreditAllocationExplicit:true }];
 const conflictHtml = renderToStaticMarkup(React.createElement(Review, { items:creditItems, accounts:[{id:2,name:'Card',trackingType:'credit'}], transactions:conflictHistory, categories:['Dining'], accountFilter:'all', groups:['Income','Expenses'] }));
 assert.match(conflictHtml, /Previous choices differ; choose a statement/);
 assert.match(conflictHtml, /Choose statement/);

 console.log('Plaid review rendering checks passed.');
} finally { await rm(directory, { recursive:true, force:true }); }
