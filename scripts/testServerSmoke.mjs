import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import net from 'node:net';

// Exercise production Express/auth against disposable data, never the local database.
const directory = await mkdtemp(path.join(tmpdir(), 'cashmap-smoke-'));
const password = randomBytes(24).toString('hex');
const probe = net.createServer();
probe.listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(port), NODE_ENV: 'production', DB_PATH: path.join(directory, 'db.json'),
    JWT_SECRET: randomBytes(32).toString('hex'), ADMIN_USERNAME: 'SmokeAdmin', ADMIN_PASSWORD: password,
    RESET_ADMIN_ON_START: 'false', COOKIE_SECURE: 'false' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
server.stdout.on('data', chunk => { output += chunk; });
server.stderr.on('data', chunk => { output += chunk; });
try {
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(output);
    try {
      const response = await fetch(`${base}/api/health`);
      assert.deepEqual(await response.json(), { ok: true });
      ready = true;
      break;
    } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.ok(ready, `Server did not start: ${output}`);
  const frontend = await fetch(base);
  assert.equal(frontend.status, 200);
  assert.match(frontend.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.match(frontend.headers.get('strict-transport-security') || '', /max-age=31536000/);
  assert.equal(frontend.headers.get('x-powered-by'), null);
  assert.equal(frontend.headers.get('x-content-type-options'), 'nosniff');
  const invalid = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'SmokeAdmin', password: 'wrong' }) });
  assert.equal(invalid.status, 401);
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'SmokeAdmin', password }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.ok(cookie);
  assert.equal((await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie.split(';')[0] } })).status, 200);
  const headers = { Cookie: cookie.split(';')[0], 'Content-Type': 'application/json' };
  const createHousehold = await fetch(`${base}/api/households`, { method: 'POST', headers, body: JSON.stringify({ name: 'Disposable test household' }) });
  assert.equal(createHousehold.status, 201);
  const createdHousehold = await createHousehold.json();
  const dailySync = (householdId) => fetch(`${base}/api/bank/plaid/sync-daily`, { method:'POST', headers, body:JSON.stringify({ householdId }) });
  const wrongHousehold = await dailySync(createdHousehold.household.id + 1000);
  assert.equal(wrongHousehold.status, 400);
  const noConnections = await dailySync(createdHousehold.household.id);
  assert.equal(noConnections.status, 200, await noConnections.clone().text());
  assert.equal((await noConnections.json()).attempted, 0);

  const putBudgets = async (budgets) => {
    const result = await fetch(`${base}/api/budgets/bulk`, { method: 'POST', headers, body: JSON.stringify({ budgets }) });
    assert.equal(result.status, 200, await result.clone().text());
    return result.json();
  };
  const initial = await putBudgets([{ scope: 'default', category: 'Food', direction: 'expense', mode: 'limit', amount: 100, group: 'Living', carryover: true }]);
  assert.equal(initial.budgets[0].group, 'Living');
  assert.equal(initial.budgets[0].carryover, true);
  const next = await putBudgets([{ scope: 'month', month: '2026-02', category: 'Food', direction: 'expense', mode: 'limit', amount: 0, group: 'Living', carryover: true }]);
  assert.equal(next.budgets.length, 2);
  assert.equal(next.budgets.find((budget) => budget.scope === 'default').amount, 100);
  assert.equal(next.budgets.find((budget) => budget.scope === 'month').amount, 0);
  const invalidBatch = await fetch(`${base}/api/budgets/bulk`, { method: 'POST', headers, body: JSON.stringify({ budgets: [
    { scope: 'month', month: '2026-03', category: 'Food', direction: 'expense', mode: 'limit', amount: 50 },
    { scope: 'month', month: 'not-a-month', category: 'Food', direction: 'expense', mode: 'limit', amount: 10 },
  ] }) });
  assert.equal(invalidBatch.ok, false);
  const unchanged = await fetch(`${base}/api/budgets`, { headers });
  assert.equal((await unchanged.json()).budgets.length, 2);
  const prefUpdate = await fetch(`${base}/api/budget/preferences`, { method: 'PUT', headers, body: JSON.stringify({ mode: 'tracking', groups: ['Living', 'Bills'], hiddenGroups: ['Bills'], categoryOrder: ['expense|food'] }) });
  assert.equal(prefUpdate.status, 200);
  const prefRoundTrip = await fetch(`${base}/api/budget/preferences`, { headers });
  assert.deepEqual((await prefRoundTrip.json()).preferences.hiddenGroups, ['Bills']);
  const rename = await fetch(`${base}/api/budget/structure`, { method: 'POST', headers, body: JSON.stringify({ kind: 'category', action: 'rename', name: 'Food', newName: 'Groceries', direction: 'expense' }) });
  assert.equal(rename.status, 200, await rename.clone().text());
  const renamed = await rename.json();
  assert.equal(renamed.budgets.length, 2);
  assert.ok(renamed.budgets.every((budget) => budget.category === 'Groceries'));
  assert.deepEqual(renamed.preferences.categoryOrder, ['expense|groceries']);
  const retype = await fetch(`${base}/api/budget/structure`, { method: 'POST', headers, body: JSON.stringify({ kind: 'category', action: 'retype', name: 'Groceries', direction: 'income', newDirection: 'income' }) });
  assert.equal(retype.status, 200, await retype.clone().text());
  assert.ok((await retype.json()).budgets.every((budget) => budget.direction === 'income'));
  const retypeBack = await fetch(`${base}/api/budget/structure`, { method: 'POST', headers, body: JSON.stringify({ kind: 'category', action: 'retype', name: 'Groceries', direction: 'expense', newDirection: 'expense' }) });
  assert.equal(retypeBack.status, 200, await retypeBack.clone().text());
  const accountRequest = async (payload) => fetch(`${base}/api/accounts`, { method: 'POST', headers, body: JSON.stringify(payload) });
  const cashResponse = await accountRequest({ name: 'Test checking', trackingType: 'cash', openingBalance: 1000, openingBalanceDate: '2026-01-01' });
  assert.equal(cashResponse.status, 201, await cashResponse.clone().text());
  const cashAccount = (await cashResponse.json()).account;
  const standalone = await fetch(`${base}/api/transactions`, { method: 'POST', headers, body: JSON.stringify({
    date: '2026-01-04', title: 'Standalone purchase', amount: 52.17, status: 'cleared', direction: 'expense', accountId: cashAccount.id, category: 'Groceries',
  }) });
  assert.equal(standalone.status, 201);
  const standaloneEntry = (await standalone.json()).transaction;
  const entryUrl = `${base}/api/transactions/${standaloneEntry.id}`;
  assert.deepEqual(await (await fetch(`${entryUrl}/delete-options`, { headers })).json(), { canUndo: true });
  const removed = await fetch(`${entryUrl}?undo=1`, { method: 'DELETE', headers });
  assert.equal(removed.status, 200);
  const { undo } = await removed.json();
  assert.equal((await fetch(`${entryUrl}/delete-options`, { headers })).status, 404);
  const restoreEntry = () => fetch(`${entryUrl}/undo-delete`, { method: 'POST', headers, body: JSON.stringify({ token: undo.token }) });
  const recovered = await restoreEntry();
  assert.equal(recovered.status, 200);
  assert.deepEqual((await recovered.json()).transaction, standaloneEntry);
  assert.equal((await restoreEntry()).status, 409);
  const cardResponse = await accountRequest({ name: 'Test card', trackingType: 'credit', accountType: 'Credit Card', openingBalance: 0, openingBalanceDate: '2026-01-01', creditDetails: { statementDay: 15, dueDay: 10, paymentAccountId: cashAccount.id, minimumEstimate: 200, weekendAdjustment: 'none', statementWeekendAdjustment: 'previous', statementClosingDates: ['2026-01-14', '2026-02-13'] } });
  assert.equal(cardResponse.status, 201, await cardResponse.clone().text());
  const cardAccount = (await cardResponse.json()).account;
  assert.equal(cardAccount.creditDetails.minimumEstimate, 200);
  assert.equal(cardAccount.creditDetails.statementWeekendAdjustment, 'previous');
  assert.deepEqual(cardAccount.creditDetails.statementClosingDates, ['2026-01-14', '2026-02-13']);
  const cardCharge = await fetch(`${base}/api/transactions`, { method: 'POST', headers, body: JSON.stringify({ date: '2026-01-05', title: 'Card purchase', amount: 75, status: 'cleared', direction: 'expense', accountId: cardAccount.id, category: 'Groceries' }) });
  assert.equal(cardCharge.status, 201, await cardCharge.clone().text());
  const savedCharge = (await cardCharge.json()).transaction;
  const cardEntryUrl = `${base}/api/transactions/${savedCharge.id}`;
  assert.deepEqual(await (await fetch(`${cardEntryUrl}/delete-options`, { headers })).json(), { canUndo: false });
  assert.equal((await fetch(`${cardEntryUrl}?undo=1`, { method: 'DELETE', headers })).status, 409);
  const cardCredit = await fetch(`${base}/api/transactions`, { method:'POST', headers, body:JSON.stringify({ date:'2026-01-06', title:'Statement credit', amount:10, status:'cleared', direction:'income', accountId:cardAccount.id, category:'Groceries', statementCreditAllocation:'current', statementDate:'2026-01-04' }) });
  assert.equal(cardCredit.status, 201, await cardCredit.clone().text());
  const savedCredit = (await cardCredit.json()).transaction;
  assert.equal(savedCredit.statementCreditAllocation, 'current');
  assert.equal(savedCredit.statementDate, '2026-01-04');
  const updateCredit = await fetch(`${base}/api/transactions/${savedCredit.id}`, { method:'PUT', headers, body:JSON.stringify({ ...savedCredit, title:'Updated credit' }) });
  assert.equal(updateCredit.status, 200, await updateCredit.clone().text());
  const updatedCredit = (await updateCredit.json()).transaction;
  assert.equal(updatedCredit.statementCreditAllocation, 'current');
  const resetCredit = await fetch(`${base}/api/transactions/${savedCredit.id}`, { method:'PUT', headers, body:JSON.stringify({ ...savedCredit, statementDate:null }) });
  assert.equal(resetCredit.status, 200, await resetCredit.clone().text());
  assert.equal((await resetCredit.json()).transaction.statementDate, null);
  const actualChargeResponse = await fetch(`${base}/api/transactions`, { method:'POST', headers, body:JSON.stringify({ date:'2026-01-07', title:'Actual charge', amount:5, status:'actual', direction:'expense', accountId:cardAccount.id }) });
  assert.equal(actualChargeResponse.status, 201);
  const actualCharge = (await actualChargeResponse.json()).transaction;
  const statementTieOut = await fetch(`${base}/api/reconciliations`, { method:'POST', headers, body:JSON.stringify({ accountId:cardAccount.id, statementStartingDate:'2026-01-01', statementEndingDate:'2026-01-15', openingBalance:0, closingBalance:-70, clearedDelta:-70, difference:0, transactionIds:[savedCharge.id,savedCredit.id,actualCharge.id] }) });
  assert.equal(statementTieOut.status, 201, await statementTieOut.clone().text());
  const savedTieOut = (await statementTieOut.json()).reconciliation;
  assert.equal(savedTieOut.statementStartingDate, '2026-01-01');
  assert.deepEqual(savedTieOut.transactionIds, [savedCharge.id,savedCredit.id,actualCharge.id]);
  const blockedMove = await fetch(`${base}/api/transactions/${savedCredit.id}`, { method:'PUT', headers, body:JSON.stringify({ ...savedCredit, statementDate:'2026-01-16' }) });
  assert.equal(blockedMove.status, 400);
  const deleteTieOut = await fetch(`${base}/api/reconciliations/${savedTieOut.id}`, { method:'DELETE', headers });
  assert.equal(deleteTieOut.status, 204);
  const afterUndo = await fetch(`${base}/api/transactions`, { headers });
  const restoredTransactions = (await afterUndo.json()).transactions;
  const restoredCredit = restoredTransactions.find((entry) => entry.id === savedCredit.id);
  assert.equal(restoredTransactions.find((entry) => entry.id === actualCharge.id).status, 'actual');
  assert.equal(restoredCredit.status, 'cleared');
  assert.equal(restoredCredit.clearedOn, savedCredit.clearedOn);
  assert.equal(restoredCredit.reconciliationId, null);




  const payment = await fetch(`${base}/api/transactions`, { method: 'POST', headers, body: JSON.stringify({ date: '2026-02-10', title: 'Card payment', amount: 75, status: 'actual', direction: 'transfer', accountId: cashAccount.id, toAccountId: cardAccount.id }) });
  assert.equal(payment.status, 201, await payment.clone().text());
  const invalidConversion = await fetch(`${base}/api/accounts/${cashAccount.id}`, { method: 'PUT', headers, body: JSON.stringify({ trackingType: 'credit' }) });
  assert.equal(invalidConversion.ok, false);
  const earlyCharge = await fetch(`${base}/api/transactions`, { method: 'POST', headers, body: JSON.stringify({ date: '2025-12-31', title: 'Before opening', amount: 1, status: 'actual', direction: 'expense', accountId: cardAccount.id }) });
  assert.equal(earlyCharge.ok, false);
  const referencedCashDelete = await fetch(`${base}/api/accounts/${cashAccount.id}`, { method: 'DELETE', headers });
  assert.equal(referencedCashDelete.status, 409);
  const spareCashResponse = await accountRequest({ name: 'Forecast funding', trackingType: 'cash', openingBalance: 100, openingBalanceDate: '2026-01-01' });
  const spareCash = (await spareCashResponse.json()).account;
  const spareCardResponse = await accountRequest({ name: 'Forecast card', trackingType: 'credit', openingBalance: 0, openingBalanceDate: '2026-01-01', creditDetails: { statementDay: 15, dueDay: 10, paymentAccountId: spareCash.id, minimumEstimate: 10 } });
  assert.equal(spareCardResponse.status, 201);
  const deleteFunding = await fetch(`${base}/api/accounts/${spareCash.id}`, { method: 'DELETE', headers });
  assert.equal(deleteFunding.status, 409);
  console.log('Server smoke checks passed: production startup, frontend, health, rejected login, login and session.');
} finally {
  if (server.exitCode === null) {
    const closed = once(server, 'exit');
    server.kill();
    await closed;
  }
  await rm(directory, { recursive: true, force: true });
}
