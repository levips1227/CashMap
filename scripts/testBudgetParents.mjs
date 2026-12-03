import { build } from 'esbuild';
import { writeFile, unlink } from 'node:fs/promises';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const output = await build({ entryPoints:['src/components/budget/ActualBudgetTable.jsx'], bundle:true, packages:'external', format:'esm', platform:'node', jsx:'automatic', write:false });
const file = './tmp/budget-table-check.mjs';
await writeFile(file, output.outputFiles[0].text);
try {
 const { default: Table } = await import('../tmp/budget-table-check.mjs');
 const mk=(name, direction, group, amount)=>({cashMapRow:{rowId:name,category:name,direction,group}, amount});
 const income=mk('Salary','income','Income',100), bonus=mk('Bonus','income','Income: Work',20), food=mk('Food','expense','Expenses',30);
 const groups=[{id:'i',name:'Income',is_income:true,categories:[income]},{id:'w',name:'Income: Work',is_income:true,categories:[bonus]},{id:'e',name:'Expenses',is_income:false,categories:[food]}];
 const summaries=groups.flatMap(g=>g.categories.map(x=>({...x.cashMapRow,amount:x.amount,actual:0,projectedOnly:0})));
 const props={categoryGroups:groups,totalGroups:groups,monthSpecs:[{month:'2026-12',insights:{summaries}}],budgets:[],transactions:[],accounts:[],mode:'tracking',collapsedGroups:[],hiddenGroups:[],hiddenCategories:[],groupOptions:groups.map(g=>g.name)};
 const html=renderToStaticMarkup(React.createElement(Table,props));
 assert.match(html,/Add category to Expenses/); assert.match(html,/\$120\.00/); assert.match(html,/\$30\.00/); assert.ok(html.indexOf('Bonus') < html.indexOf('Options for group Expenses')); assert.ok(html.indexOf('Options for group Expenses') < html.indexOf('Food'));
 const collapsed=renderToStaticMarkup(React.createElement(Table,{...props,collapsedGroups:['Income','Expenses']}));
 assert.doesNotMatch(collapsed,/Options for Bonus/); assert.doesNotMatch(collapsed,/Options for Food/); assert.match(collapsed,/Options for group Expenses/);
 console.log('Budget parent, totals, and collapse rendering checks passed.');
} finally { await unlink(file); }
