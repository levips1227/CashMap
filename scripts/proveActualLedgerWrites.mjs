import * as api from '@actual-app/api';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';

const [sourceDir, outputDir] = process.argv.slice(2);
if (!sourceDir || !outputDir || !existsSync(sourceDir)) throw new Error('Usage: node scripts/proveActualLedgerWrites.mjs <rehearsal-dir> <new-output-dir>');
if (existsSync(outputDir) && readdirSync(outputDir).length) throw new Error('Output directory must be empty.');
mkdirSync(outputDir, { recursive: true });
cpSync(sourceDir, outputDir, { recursive: true, force: false });
await api.init({ dataDir: outputDir });
try {
  const budget = (await api.getBudgets()).find(item => item.name === 'CashMap Household 1');
  assert.ok(budget, 'Expected imported household budget');
  await api.loadBudget(budget.id);
  const account = (await api.getAccounts())[0];
  const category = (await api.getCategories()).find(item => !item.is_income && !item.hidden);
  assert.ok(account && category, 'Expected an account and expense category');
  const date = '2026-05-20';
  const before = (await api.getTransactions(account.id, date, date)).length;
  await api.addTransactions(account.id, [{ date, amount: -12345, category: category.id, imported_id: 'cashmap-isolated-write-proof', cleared: false }]);
  let rows = await api.getTransactions(account.id, date, date);
  const id = rows.find(row => row.imported_id === 'cashmap-isolated-write-proof')?.id;
  assert.ok(id);
  assert.equal(rows.length, before + 1);
  assert.equal(rows.find(row => row.id === id)?.amount, -12345);
  await api.updateTransaction(id, { amount: -12500, cleared: true });
  rows = await api.getTransactions(account.id, date, date);
  assert.equal(rows.find(row => row.id === id)?.amount, -12500);
  assert.equal(rows.find(row => row.id === id)?.cleared, true);
  await api.deleteTransaction(id);
  await api.loadBudget(budget.id);
  rows = await api.getTransactions(account.id, date, date);
  assert.equal(rows.length, before);
  assert.ok(!rows.some(row => row.id === id));
  console.log('Actual API transaction create, read, update, clear and delete passed in an isolated copy.');
} finally {
  await api.shutdown();
}
