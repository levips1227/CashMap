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
 console.log('Plaid review rendering checks passed.');
} finally { await rm(directory, { recursive:true, force:true }); }
