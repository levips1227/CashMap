import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const directory = await mkdtemp(path.resolve('tmp/statement-review-test-'));
try {
  const bundle = path.join(directory, 'review.mjs');
  const output = await build({ entryPoints:['src/components/CreditStatementReview.jsx'], bundle:true, packages:'external', format:'esm', platform:'node', jsx:'automatic', define:{ 'import.meta.env.VITE_API_BASE':'""' }, write:false });
  await writeFile(bundle, output.outputFiles[0].text);
  const { default: Review } = await import(pathToFileURL(bundle).href);
  const accounts = [{id:2,name:'Card',trackingType:'credit',creditDetails:{statementDay:21,statementWeekendAdjustment:'previous',statementClosingDates:['2026-10-22','2026-11-20']}}];
  const transactions = [{id:1,accountId:2,date:'2026-11-20',direction:'expense',amount:90,status:'cleared',title:'Purchase',reconciliationId:3}];
  const initialReconciliation = {id:3,accountId:2,statementStartingDate:'2026-10-23',statementEndingDate:'2026-11-20',openingBalance:0,closingBalance:-90,transactionIds:[1]};
  const html = renderToStaticMarkup(React.createElement(Review, {accounts,transactions,initialReconciliation}));
  assert.match(html, /Review a statement/);
  assert.match(html, /Purchase/);
  assert.match(html, /Remove its saved reconciliation before moving/);
  assert.match(html, /2026-10-23/);
  assert.match(html, /Save period dates for forecasts/);
  assert.match(html, /Close statement review/);
  const closed = renderToStaticMarkup(React.createElement(Review, {accounts, transactions}));
  assert.match(closed, /Review a statement<\/button>/);
  assert.doesNotMatch(closed, /Statement opening balance/);

  console.log('Credit statement review rendering checks passed.');
} finally { await rm(directory, {recursive:true,force:true}); }
