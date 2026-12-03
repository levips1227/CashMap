import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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
 const creditItems = [{ id:3, connectionId:1, date:'2026-12-01', title:'Platinum Resy Credit', amount:25, direction:'income', accountId:2, workflow:'review' }];
 const creditHistory = [{ id:10, title:'Platinum Resy Credit', amount:100, direction:'income', accountId:2, status:'cleared', category:'Dining', statementCreditAllocation:'current' }];
 const creditHtml = renderToStaticMarkup(React.createElement(Review, { items:creditItems, accounts:[{id:2,name:'Card',trackingType:'credit'}], transactions:creditHistory, categories:['Dining'], accountFilter:'all', groups:['Income','Expenses'] }));
 assert.match(creditHtml, /Credit allocation for Platinum Resy Credit/);
 assert.match(creditHtml, /Suggested from credit history/);
 assert.match(creditHtml, /value="current" selected/);
 const conflictHistory = [...creditHistory, { ...creditHistory[0], id:11, statementCreditAllocation:'previous', statementCreditAllocationExplicit:true }];
 const conflictHtml = renderToStaticMarkup(React.createElement(Review, { items:creditItems, accounts:[{id:2,name:'Card',trackingType:'credit'}], transactions:conflictHistory, categories:['Dining'], accountFilter:'all', groups:['Income','Expenses'] }));
 assert.match(conflictHtml, /Previous choices differ; choose a statement/);
 assert.match(conflictHtml, /Choose statement/);

 console.log('Plaid review rendering checks passed.');
} finally { await rm(directory, { recursive:true, force:true }); }
