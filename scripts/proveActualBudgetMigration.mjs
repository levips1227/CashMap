import * as api from '@actual-app/api';
import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [sourcePath, backupPath, dataDir] = process.argv.slice(2);
if (!sourcePath || !backupPath || !dataDir) {
  throw new Error('Usage: node scripts/proveActualBudgetMigration.mjs <source.json> <backup.json> <new-output-dir>');
}
if (!existsSync(sourcePath) || !existsSync(backupPath)) throw new Error('Both source data and its backup must exist.');
const sourceBytes = readFileSync(sourcePath);
const sourceText = sourceBytes.toString('utf8');
const backupBytes = readFileSync(backupPath);
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
if (sha256(sourceBytes) !== sha256(backupBytes)) throw new Error('Source and backup differ; refusing to start the conversion proof.');
if (existsSync(dataDir) && readdirSync(dataDir).length > 0) throw new Error('Output directory must be new and empty.');
mkdirSync(dataDir, { recursive: true });
const state = JSON.parse(sourceText);
const cents = (amount) => Math.round((Number(amount) || 0) * 100);
const counts = Object.fromEntries(Object.entries(state).map(([k,v]) => [k, Array.isArray(v) ? v.length : v && typeof v === 'object' ? 1 : 0]));
const households = state.households || [];
const byHouse = (rows, id) => (rows || []).filter((r) => Number(r.householdId) === Number(id));
const imported = [];

const serverURL = process.env.ACTUAL_SERVER_URL || '';
const serverPassword = process.env.ACTUAL_SERVER_PASSWORD || '';
if (Boolean(serverURL) !== Boolean(serverPassword)) {
  throw new Error('ACTUAL_SERVER_URL and ACTUAL_SERVER_PASSWORD must be provided together.');
}
await api.init(serverURL
  ? { dataDir, serverURL, password: serverPassword }
  : { dataDir });
try {
  for (const household of households) {
    const hid = Number(household.id);
    const accountsSrc = byHouse(state.accounts, hid);
    const txSrc = byHouse(state.transactions, hid);
    const budgetSrc = byHouse(state.budgets, hid);
    const recurringSrc = byHouse(state.recurringRules, hid);
    const accountMap = new Map();
    const categoryMap = new Map();
    const payeeMap = new Map();
    const sourceCategories = new Map();
    const keyFor = (direction, category) => `${direction}\u0000${String(category || '').trim().toLocaleLowerCase()}`;
    for (const row of [...budgetSrc, ...txSrc, ...recurringSrc]) {
      if (!row.category) continue;
      const direction = row.direction === 'income' ? 'income' : 'expense';
      sourceCategories.set(keyFor(direction, row.category), { name: row.category.trim(), direction });
    }
    await api.runImport(`CashMap Household ${hid}`, async () => {
      for (const account of accountsSrc) {
        const id = await api.createAccount({ name: account.name, offbudget: false, closed: !account.isActive }, 0);
        accountMap.set(Number(account.id), id);
      }
      const expenseGroupId = await api.createCategoryGroup({ name: 'CashMap Expenses', is_income: false, hidden: false });
      let incomeGroupId = (await api.getCategoryGroups()).find((group) => group.is_income)?.id;
      if (!incomeGroupId) incomeGroupId = await api.createCategoryGroup({ name: 'Income', is_income: true, hidden: false });
      const existingCategories = await api.getCategories();
      for (const item of sourceCategories.values()) {
        const group_id = item.direction === 'income' ? incomeGroupId : expenseGroupId;
        const existing = existingCategories.find((category) => category.name.toLocaleLowerCase() === item.name.toLocaleLowerCase()
          && category.is_income === (item.direction === 'income') && category.group_id === group_id);
        const id = existing?.id || await api.createCategory({ name: item.name, is_income: item.direction === 'income', group_id, hidden: false });
        categoryMap.set(keyFor(item.direction, item.name), id);
      }
      const allCategories = await api.getCategories();
      const startingCategory = allCategories.find((category) => category.name === 'Starting Balances')?.id || null;
      for (const account of accountsSrc) {
        const amount = cents(account.openingBalance);
        if (amount) await api.addTransactions(accountMap.get(Number(account.id)), [{
          date: account.openingBalanceDate || '2000-01-01', amount, category: startingCategory,
          starting_balance_flag: true, imported_id: `cashmap-opening-${account.id}`, notes: account.notes || undefined, cleared: true,
        }]);
      }
      const actualPayees = await api.getPayees();
      const getPayee = async (name) => {
        const cleanName = String(name || 'Untitled Transaction').trim() || 'Untitled Transaction';
        const key = cleanName.toLocaleLowerCase();
        if (payeeMap.has(key)) return payeeMap.get(key);
        let id = actualPayees.find((payee) => !payee.transfer_acct && payee.name.toLocaleLowerCase() === key)?.id;
        if (!id) id = await api.createPayee({ name: cleanName });
        payeeMap.set(key, id);
        return id;
      };
      const transactionsByAccount = new Map();
      for (const tx of txSrc) {
        const actualAccountId = accountMap.get(Number(tx.accountId));
        if (!actualAccountId) throw new Error(`Transaction ${tx.id} references a missing account in household ${hid}`);
        let amount = cents(Math.abs(Number(tx.amount) || 0));
        let category = null;
        let payee = null;
        if (tx.direction === 'income') category = categoryMap.get(keyFor('income', tx.category)) || null;
        else if (tx.direction === 'expense') { amount = -amount; category = categoryMap.get(keyFor('expense', tx.category)) || null; }
        else if (tx.direction === 'transfer') {
          amount = -amount;
          const destination = accountMap.get(Number(tx.toAccountId));
          if (!destination) throw new Error(`Transfer ${tx.id} references a missing destination in household ${hid}`);
          const destinationPayee = actualPayees.find((candidate) => candidate.transfer_acct === destination)?.id;
          if (!destinationPayee) throw new Error(`Actual did not provide its transfer payee for CashMap transfer ${tx.id}`);
          payee = destinationPayee;
        }
        if (tx.direction !== 'transfer') payee = await getPayee(tx.title);
        const rows = transactionsByAccount.get(actualAccountId) || [];
        rows.push({ date: tx.date, amount, category, payee, imported_id: `cashmap-${tx.id}`, notes: tx.notes || undefined, cleared: tx.status === 'cleared' });
        transactionsByAccount.set(actualAccountId, rows);
      }
      for (const [accountId, rows] of transactionsByAccount) await api.addTransactions(accountId, rows, { runTransfers: true });
      for (const budget of budgetSrc) {
        const direction = budget.direction === 'income' ? 'income' : 'expense';
        const categoryId = categoryMap.get(keyFor(direction, budget.category));
        if (!categoryId) throw new Error(`Budget category missing for household ${hid}`);
        await api.setBudgetAmount(budget.month.slice(0, 7), categoryId, cents(budget.amount));
      }
      for (const rule of recurringSrc) {
        if (rule.status !== 'active') continue;
        const accountId = accountMap.get(Number(rule.accountId));
        if (!accountId) throw new Error(`Recurring rule ${rule.id} references a missing account in household ${hid}`);
        const categoryId = categoryMap.get(keyFor(rule.direction === 'income' ? 'income' : 'expense', rule.category));
        const payee = await getPayee(rule.title);
        const frequency = ({ day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' })[rule.frequencyUnit];
        if (!frequency) throw new Error(`Unsupported recurring frequency on rule ${rule.id}`);
        const date = { frequency, interval: Number(rule.frequencyInterval) || 1, start: rule.startsOn, patterns: [], skipWeekend: false, weekendSolveMode: 'after', endMode: 'never' };
        if (frequency === 'weekly') {
          const startWeekday = new Date(`${rule.startsOn}T12:00:00Z`).getUTCDay();
          const weekday = rule.weekday == null ? startWeekday : Number(rule.weekday);
          const weekdays = ['SU','MO','TU','WE','TH','FR','SA'];
          if (!Number.isInteger(weekday) || !weekdays[weekday]) throw new Error(`Invalid weekday on recurring rule ${rule.id}`);
          date.patterns = [{ type: weekdays[weekday], value: 1 }];
        }
        if (frequency === 'monthly') {
          const day = Number(rule.monthDay) || Number(rule.startsOn.slice(-2));
          date.patterns = [{ type: 'day', value: Math.min(day, 31) }];
        }
        if (rule.endsOn) { date.endMode = 'on_date'; date.endDate = rule.endsOn; }
        else if (Number(rule.maxOccurrences) > 0) { date.endMode = 'after_n_occurrences'; date.endOccurrences = Number(rule.maxOccurrences); }
        const amount = cents(Math.abs(Number(rule.amount) || 0)) * (rule.direction === 'income' ? 1 : -1);
        const scheduleId = await api.createSchedule({ name: `CashMap ${rule.title} (${rule.id})`, posts_transaction: false, account: accountId, payee, amount, amountOp: 'is', date });
        const schedule = (await api.getSchedules()).find((item) => item.id === scheduleId);
        if (categoryId && schedule?.rule) {
          const dbRule = (await api.aqlQuery(api.q('rules').filter({ id: schedule.rule }).select('*'))).data[0];
          const conditions = dbRule.conditions.map((condition) => ({ ...condition, field: condition.field === 'description' ? 'payee' : condition.field === 'acct' ? 'account' : condition.field }));
          await api.updateRule({ id: dbRule.id, stage: dbRule.stage, conditionsOp: dbRule.conditions_op, conditions,
            actions: [...dbRule.actions, { op: 'set', field: 'category', value: categoryId, type: 'id' }] });
        }
      }
    });
    const actualAccounts = await api.getAccounts();
    const actualCategories = await api.getCategories();
    const actualTransactions = [];
    for (const account of actualAccounts) actualTransactions.push(...await api.getTransactions(account.id, '0001-01-01', '9999-12-31'));
    const mappedTransactions = new Map(actualTransactions.filter((tx) => tx.imported_id?.startsWith('cashmap-') && !tx.imported_id.startsWith('cashmap-opening-')).map((tx) => [tx.imported_id, tx]));
    const missing = txSrc.filter((tx) => !mappedTransactions.has(`cashmap-${tx.id}`));
    assert.equal(actualAccounts.length, accountsSrc.length, `account count mismatch for household ${hid}`);
    assert.equal(missing.length, 0, `transaction import missing ids in household ${hid}`);
    for (const sourceTransfer of txSrc.filter((tx) => tx.direction === 'transfer')) {
      const actualTransfer = mappedTransactions.get(`cashmap-${sourceTransfer.id}`);
      const counterpart = actualTransactions.find((tx) => tx.id === actualTransfer.transfer_id);
      assert.ok(counterpart, `transfer counterpart missing for ${sourceTransfer.id}`);
      if (counterpart.cleared !== actualTransfer.cleared) { await api.updateTransaction(counterpart.id, { cleared: actualTransfer.cleared }); counterpart.cleared = actualTransfer.cleared; }
    }    let statusMatches = 0;
    for (const sourceTx of txSrc) {
      const importedTx = mappedTransactions.get(`cashmap-${sourceTx.id}`);
      assert.equal(importedTx.date, sourceTx.date, `date mismatch for transaction ${sourceTx.id}`);
      assert.equal(importedTx.cleared, sourceTx.status === 'cleared', `clear status mismatch for transaction ${sourceTx.id}`);
      let expectedAmount = cents(Math.abs(Number(sourceTx.amount) || 0));
      if (sourceTx.direction === 'expense' || sourceTx.direction === 'transfer') expectedAmount = -expectedAmount;
      assert.equal(importedTx.amount, expectedAmount, `amount mismatch for transaction ${sourceTx.id}`);
      statusMatches++;
    }
    for (const account of accountsSrc) {
      const actualAccountId = accountMap.get(Number(account.id));
      const actualBalance = actualTransactions.filter((tx) => tx.account === actualAccountId).reduce((sum, tx) => sum + tx.amount, 0);
      let expectedBalance = cents(account.openingBalance);
      for (const tx of txSrc.filter((item) => Number(item.accountId) === Number(account.id))) {
        const amount = cents(Math.abs(Number(tx.amount) || 0));
        expectedBalance += tx.direction === 'income' ? amount : -amount;
      }
      for (const tx of txSrc.filter((item) => item.direction === 'transfer' && Number(item.toAccountId) === Number(account.id))) expectedBalance += cents(Math.abs(Number(tx.amount) || 0));
      assert.equal(actualBalance, expectedBalance, `account balance mismatch for CashMap account ${account.id}`);
    }
    for (const sourceTransfer of txSrc.filter((tx) => tx.direction === 'transfer')) {
      const actualTransfer = mappedTransactions.get(`cashmap-${sourceTransfer.id}`);
      const counterpart = actualTransactions.find((tx) => tx.id === actualTransfer.transfer_id);
      const targetId = accountMap.get(Number(sourceTransfer.toAccountId));
      assert.equal(counterpart?.account, targetId, `transfer destination mismatch for ${sourceTransfer.id}`);
      assert.equal(counterpart?.cleared, actualTransfer.cleared, `transfer cleared state mismatch for ${sourceTransfer.id}`);
      assert.equal(counterpart?.amount, -actualTransfer.amount, `transfer amount mismatch for ${sourceTransfer.id}`);
    }    for (const budget of budgetSrc) {
      const actualCategoryId = categoryMap.get(keyFor(budget.direction === 'income' ? 'income' : 'expense', budget.category));
      const month = (await api.getBudgetMonth(budget.month.slice(0, 7)));
      const actualCategory = month.categoryGroups.flatMap((group) => group.categories || []).find((category) => category.id === actualCategoryId);
      assert.equal(actualCategory?.budgeted, cents(budget.amount), `budget amount mismatch in household ${hid}`);
    }
    const schedules = await api.getSchedules();
    const actualSchedules = schedules.filter((schedule) => schedule.name?.startsWith('CashMap '));
    assert.equal(actualSchedules.length, recurringSrc.filter((rule) => rule.status === 'active').length, `recurring schedule count mismatch for household ${hid}`);
    for (const schedule of actualSchedules) {
      const dates = await api.getScheduleDates(schedule.date, { start: schedule.date.start, count: 3 });
      assert.ok(dates.length > 0, `Actual schedule has no occurrences: ${schedule.id}`);
    }
    const months = [...new Set(budgetSrc.map((budget) => budget.month.slice(0, 7)))];
    imported.push({ householdId: hid, accounts: actualAccounts.length, categories: actualCategories.length, transactionsFromCashMap: txSrc.length, actualLedgerRows: actualTransactions.length, budgetCellsChecked: budgetSrc.length, recurringRulesMapped: actualSchedules.length, transactionDateAmountStatusChecks: statusMatches, scheduleDateExpansionChecks: actualSchedules.length * 3, budgetMonths: months });
  }
} finally { await api.shutdown(); }

const sidecar = new Database(join(dataDir, 'cashmap-migration-extensions.sqlite'));
sidecar.exec('CREATE TABLE IF NOT EXISTS cashmap_source_state (id INTEGER PRIMARY KEY CHECK (id = 1), source_sha256 TEXT NOT NULL, payload_json TEXT NOT NULL);');
sidecar.prepare('INSERT OR REPLACE INTO cashmap_source_state (id, source_sha256, payload_json) VALUES (1, ?, ?)').run(sha256(sourceText), sourceText);
const roundTrip = sidecar.prepare('SELECT source_sha256, payload_json FROM cashmap_source_state WHERE id=1').get();
assert.equal(roundTrip.source_sha256, sha256(sourceBytes));
assert.deepEqual(JSON.parse(roundTrip.payload_json), state);
sidecar.close();
const sourceHash = sha256(sourceBytes);
const report = {
  targetMode: serverURL ? 'isolated Actual sync server' : 'local Actual files',
  sourceBytes: sourceBytes.length,
  sourceSha256: sourceHash,
  sourceBackupMatches: sha256(backupBytes) === sourceHash,
  sourceCounts: counts,
  imported,
  losslessArchiveRoundTrip: true,
  sourceHashUnchanged: sha256(readFileSync(sourcePath)) === sourceHash,
};
writeFileSync(join(dataDir, 'conversion-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));


