import fs from 'fs';
import path from 'path';
import { budgetParent, budgetParents } from '../src/budgetGroups.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function nowIso() {
  return new Date().toISOString();
}

function sortBy(items, ...selectors) {
  return [...items].sort((left, right) => {
    for (const selector of selectors) {
      const leftValue = selector(left);
      const rightValue = selector(right);
      if (leftValue < rightValue) return -1;
      if (leftValue > rightValue) return 1;
    }
    return 0;
  });
}

function createEmptyState() {
  return {
    users: [],
    households: [],
    householdMembers: [],
    householdInvites: [],
    accounts: [],
    transactions: [],
    recurringRules: [],
    recurringOverrides: [],
    budgets: [],
    budgetPreferences: [],
    simplefinConnections: [],
    bankSyncItems: [],
    plaidConnections: [],
    plaidImportItems: [],
    reconciliations: [],
    loanPayments: [],
    loanDraws: [],
    adminSettings: {},
    legacyLoanState: null,
    legacyLoanStates: {},
    counters: {
      users: 1,
      households: 1,
      householdMembers: 1,
      householdInvites: 1,
      accounts: 1,
      transactions: 1,
      recurringRules: 1,
      recurringOverrides: 1,
      budgets: 1,
      budgetPreferences: 1,
      simplefinConnections: 1,
      bankSyncItems: 1,
      plaidConnections: 1,
      plaidImportItems: 1,
      reconciliations: 1,
      loanPayments: 1,
      loanDraws: 1,
    },
  };
}

function loadState(dbPath) {
  if (!fs.existsSync(dbPath)) {
    return createEmptyState();
  }
  try {
    const raw = fs.readFileSync(dbPath, 'utf8');
    if (!raw.trim()) throw new Error('The data store is empty.');
    const parsed = JSON.parse(raw);
    const base = createEmptyState();
    return {
      ...base,
      ...parsed,
      users: Array.isArray(parsed.users) ? parsed.users : [],
      households: Array.isArray(parsed.households) ? parsed.households : [],
      householdMembers: Array.isArray(parsed.householdMembers) ? parsed.householdMembers : [],
      householdInvites: Array.isArray(parsed.householdInvites) ? parsed.householdInvites : [],
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      recurringRules: Array.isArray(parsed.recurringRules) ? parsed.recurringRules : [],
      recurringOverrides: Array.isArray(parsed.recurringOverrides) ? parsed.recurringOverrides : [],
      budgets: Array.isArray(parsed.budgets) ? parsed.budgets : [],
      budgetPreferences: Array.isArray(parsed.budgetPreferences) ? parsed.budgetPreferences : [],
      simplefinConnections: Array.isArray(parsed.simplefinConnections) ? parsed.simplefinConnections : [],
      bankSyncItems: Array.isArray(parsed.bankSyncItems) ? parsed.bankSyncItems : [],
      plaidConnections: Array.isArray(parsed.plaidConnections) ? parsed.plaidConnections : [],
      plaidImportItems: Array.isArray(parsed.plaidImportItems) ? parsed.plaidImportItems : [],
      reconciliations: Array.isArray(parsed.reconciliations) ? parsed.reconciliations : [],
      loanPayments: Array.isArray(parsed.loanPayments) ? parsed.loanPayments : [],
      loanDraws: Array.isArray(parsed.loanDraws) ? parsed.loanDraws : [],
      adminSettings: parsed.adminSettings && typeof parsed.adminSettings === 'object' ? parsed.adminSettings : {},
      legacyLoanState: parsed.legacyLoanState && typeof parsed.legacyLoanState === 'object' ? parsed.legacyLoanState : null,
      legacyLoanStates: parsed.legacyLoanStates && typeof parsed.legacyLoanStates === 'object' ? parsed.legacyLoanStates : {},
      counters: {
        ...base.counters,
        ...(parsed.counters || {}),
      },
    };
  } catch (error) {
    throw new Error(`Unable to read data store at ${dbPath}; it was left unchanged. ${error.message}`);
  }
}

function persist(db) {
  fs.writeFileSync(db.path, JSON.stringify(db.state, null, 2));
}

function persistSnapshot(db, state) {
  const tempPath = `${db.path}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), { flag: 'wx' });
    fs.renameSync(tempPath, db.path);
  } catch (error) {
    try { fs.unlinkSync(tempPath); } catch { /* No temporary file remains. */ }
    throw error;
  }
  db.state = state;
}

function nextId(db, key) {
  const next = db.state.counters[key] || 1;
  db.state.counters[key] = next + 1;
  return next;
}

function requireCollection(db, name) {
  if (!Array.isArray(db.state[name])) {
    db.state[name] = [];
  }
  return db.state[name];
}

export function initDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = {
    path: dbPath,
    state: loadState(dbPath),
  };
  persist(db);
  return db;
}

export function listUsers(db) {
  return sortBy(requireCollection(db, 'users'), (user) => user.username_lower)
    .map((user) => ({
      id: user.id,
      username: user.username,
      firstName: user.first_name || '',
      lastName: user.last_name || '',
      phone: user.phone || '',
      gender: user.gender || 'Prefer not to say',
      annualHouseholdIncome: user.annual_household_income || '',
      email: user.email || '',
      googleSub: user.google_sub || '',
      role: user.role,
      disabled: !!user.disabled,
      createdAt: user.created_at,
      activeHouseholdId: user.active_household_id ?? null,
    }));
}

export function getUserById(db, id) {
  return requireCollection(db, 'users').find((user) => user.id === Number(id)) || null;
}

export function getUserByUsernameLower(db, usernameLower) {
  return requireCollection(db, 'users').find((user) => user.username_lower === usernameLower) || null;
}

export function getUserByGoogleSub(db, googleSub) {
  if (!googleSub) return null;
  return requireCollection(db, 'users').find((user) => user.google_sub === googleSub) || null;
}

export function getUserByEmailLower(db, emailLower) {
  if (!emailLower) return null;
  return requireCollection(db, 'users').find((user) => String(user.email || '').toLowerCase() === emailLower) || null;
}

export function createUser(db, {
  username,
  usernameLower,
  passwordHash,
  role,
  firstName = '',
  lastName = '',
  phone = '',
  gender = 'Prefer not to say',
  annualHouseholdIncome = '',
  email = '',
  googleSub = '',
  disabled = 0,
  activeHouseholdId = null,
}) {
  const user = {
    id: nextId(db, 'users'),
    username,
    username_lower: usernameLower,
    password_hash: passwordHash || null,
    first_name: firstName,
    last_name: lastName,
    phone,
    gender,
    annual_household_income: annualHouseholdIncome,
    email,
    google_sub: googleSub,
    role,
    disabled: disabled ? 1 : 0,
    created_at: nowIso(),
    active_household_id: activeHouseholdId === null ? null : Number(activeHouseholdId),
  };
  requireCollection(db, 'users').push(user);
  persist(db);
  return clone(user);
}

export function updateUser(db, {
  id,
  username,
  usernameLower,
  firstName,
  lastName,
  phone,
  gender,
  annualHouseholdIncome,
  email,
  googleSub,
  role,
  disabled,
  activeHouseholdId,
}) {
  const user = getUserById(db, id);
  if (!user) return null;
  user.username = username;
  user.username_lower = usernameLower;
  if (firstName !== undefined) user.first_name = firstName;
  if (lastName !== undefined) user.last_name = lastName;
  if (phone !== undefined) user.phone = phone;
  if (gender !== undefined) user.gender = gender;
  if (annualHouseholdIncome !== undefined) user.annual_household_income = annualHouseholdIncome;
  if (email !== undefined) user.email = email;
  if (googleSub !== undefined) user.google_sub = googleSub;
  user.role = role;
  user.disabled = disabled ? 1 : 0;
  if (activeHouseholdId !== undefined) {
    user.active_household_id = activeHouseholdId === null ? null : Number(activeHouseholdId);
  }
  persist(db);
  return clone(user);
}

export function setUserActiveHousehold(db, { id, householdId }) {
  const user = getUserById(db, id);
  if (!user) return null;
  user.active_household_id = householdId === null ? null : Number(householdId);
  persist(db);
  return clone(user);
}

export function saveUserPasskeys(db, id, passkeys) {
  const users = db.state.users.map((user) => user.id === id ? { ...user, passkeys } : user);
  persistSnapshot(db, { ...db.state, users });
}

export function setUserPassword(db, { id, passwordHash }) {
  const user = getUserById(db, id);
  if (!user) return null;
  user.password_hash = passwordHash;
  delete user.passkeys;
  persist(db);
  return clone(user);
}

export function deleteUser(db, id) {
  const numericId = Number(id);
  db.state.users = requireCollection(db, 'users').filter((user) => user.id !== numericId);
  db.state.householdMembers = requireCollection(db, 'householdMembers').filter((member) => member.userId !== numericId);
  persist(db);
}

export function countActiveAdmins(db, excludeId = null) {
  return requireCollection(db, 'users').filter((user) => {
    if (excludeId !== null && user.id === excludeId) return false;
    return user.role === 'Admin' && !user.disabled;
  }).length;
}

export function getAdminSettings(db, defaults = {}) {
  const stored = db.state.adminSettings && typeof db.state.adminSettings === 'object'
    ? db.state.adminSettings
    : {};
  return clone({
    ...defaults,
    ...stored,
  });
}

export function updateAdminSettings(db, settings, defaults = {}) {
  db.state.adminSettings = {
    ...defaults,
    ...settings,
  };
  persist(db);
  return getAdminSettings(db, defaults);
}

export function listHouseholds(db) {
  return sortBy(
    requireCollection(db, 'households'),
    (household) => household.name.toLowerCase(),
    (household) => household.id,
  ).map(clone);
}

export function getHouseholdById(db, id) {
  const household = requireCollection(db, 'households').find((item) => item.id === Number(id));
  return household ? clone(household) : null;
}

export function createHousehold(db, household) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'households'),
    ...clone(household),
    archivedAt: household.archivedAt ?? null,
    archivedByUserId: household.archivedByUserId ?? null,
    purgeAfter: household.purgeAfter ?? null,
    lastActivityAt: household.lastActivityAt ?? now,
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'households').push(record);
  persist(db);
  return clone(record);
}

export function updateHousehold(db, id, household) {
  const existing = requireCollection(db, 'households').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(household), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function touchHouseholdActivity(db, id, activityAt = nowIso()) {
  const existing = requireCollection(db, 'households').find((item) => item.id === Number(id));
  if (!existing || existing.archivedAt) return existing ? clone(existing) : null;
  existing.lastActivityAt = activityAt;
  existing.updatedAt = nowIso();
  persist(db);
  return clone(existing);
}

export function archiveHousehold(db, id, archive) {
  const existing = requireCollection(db, 'households').find((item) => item.id === Number(id));
  if (!existing) return null;
  existing.archivedAt = archive.archivedAt ?? nowIso();
  existing.archivedByUserId = archive.archivedByUserId ?? null;
  existing.purgeAfter = archive.purgeAfter ?? null;
  existing.updatedAt = nowIso();
  persist(db);
  return clone(existing);
}

export function restoreHousehold(db, id) {
  const existing = requireCollection(db, 'households').find((item) => item.id === Number(id));
  if (!existing) return null;
  existing.archivedAt = null;
  existing.archivedByUserId = null;
  existing.purgeAfter = null;
  existing.updatedAt = nowIso();
  persist(db);
  return clone(existing);
}

export function purgeHousehold(db, id) {
  const numericId = Number(id);
  db.state.households = requireCollection(db, 'households').filter((item) => item.id !== numericId);
  db.state.householdMembers = requireCollection(db, 'householdMembers').filter((item) => item.householdId !== numericId);
  db.state.householdInvites = requireCollection(db, 'householdInvites').filter((item) => item.householdId !== numericId);
  db.state.accounts = requireCollection(db, 'accounts').filter((item) => item.householdId !== numericId);
  db.state.transactions = requireCollection(db, 'transactions').filter((item) => item.householdId !== numericId);
  db.state.recurringRules = requireCollection(db, 'recurringRules').filter((item) => item.householdId !== numericId);
  db.state.recurringOverrides = requireCollection(db, 'recurringOverrides').filter((item) => item.householdId !== numericId);
  db.state.budgets = requireCollection(db, 'budgets').filter((item) => item.householdId !== numericId);
  db.state.budgetPreferences = requireCollection(db, 'budgetPreferences').filter((item) => item.householdId !== numericId);
  db.state.simplefinConnections = requireCollection(db, 'simplefinConnections').filter((item) => item.householdId !== numericId);
  db.state.plaidConnections = requireCollection(db, 'plaidConnections').filter((item) => item.householdId !== numericId);
  db.state.plaidImportItems = requireCollection(db, 'plaidImportItems').filter((item) => item.householdId !== numericId);
  db.state.bankSyncItems = requireCollection(db, 'bankSyncItems').filter((item) => item.householdId !== numericId);
  db.state.reconciliations = requireCollection(db, 'reconciliations').filter((item) => item.householdId !== numericId);
  db.state.loanPayments = requireCollection(db, 'loanPayments').filter((item) => item.householdId !== numericId);
  db.state.loanDraws = requireCollection(db, 'loanDraws').filter((item) => item.householdId !== numericId);
  if (db.state.legacyLoanStates && typeof db.state.legacyLoanStates === 'object') {
    delete db.state.legacyLoanStates[String(numericId)];
  }
  requireCollection(db, 'users').forEach((user) => {
    if (user.active_household_id === numericId) {
      user.active_household_id = null;
    }
  });
  persist(db);
}

export function listHouseholdMembers(db, householdId = null) {
  const members = requireCollection(db, 'householdMembers')
    .filter((member) => householdId === null || member.householdId === Number(householdId));
  return sortBy(
    members,
    (member) => member.householdId,
    (member) => member.role,
    (member) => member.userId,
    (member) => member.id,
  ).map(clone);
}

export function listHouseholdMembershipsForUser(db, userId) {
  return listHouseholdMembers(db).filter((member) => member.userId === Number(userId));
}

export function getHouseholdMemberById(db, id) {
  const member = requireCollection(db, 'householdMembers').find((item) => item.id === Number(id));
  return member ? clone(member) : null;
}

export function getHouseholdMembership(db, householdId, userId) {
  const member = requireCollection(db, 'householdMembers').find((item) => (
    item.householdId === Number(householdId) && item.userId === Number(userId)
  ));
  return member ? clone(member) : null;
}

export function createHouseholdMember(db, member) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'householdMembers'),
    ...clone(member),
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'householdMembers').push(record);
  persist(db);
  return clone(record);
}

export function updateHouseholdMember(db, id, member) {
  const existing = requireCollection(db, 'householdMembers').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(member), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function deleteHouseholdMember(db, id) {
  db.state.householdMembers = requireCollection(db, 'householdMembers').filter((item) => item.id !== Number(id));
  persist(db);
}

export function countHouseholdOwners(db, householdId, excludeMemberId = null) {
  return requireCollection(db, 'householdMembers').filter((member) => {
    if (member.householdId !== Number(householdId)) return false;
    if (excludeMemberId !== null && member.id === Number(excludeMemberId)) return false;
    return member.role === 'Owner';
  }).length;
}

export function listHouseholdInvites(db, householdId = null) {
  const invites = requireCollection(db, 'householdInvites')
    .filter((invite) => householdId === null || invite.householdId === Number(householdId));
  return sortBy(
    invites,
    (invite) => invite.usedAt ? 1 : 0,
    (invite) => invite.expiresAt,
    (invite) => invite.id,
  ).map(clone);
}

export function getHouseholdInviteById(db, id) {
  const invite = requireCollection(db, 'householdInvites').find((item) => item.id === Number(id));
  return invite ? clone(invite) : null;
}

export function getHouseholdInviteByTokenHash(db, tokenHash) {
  const invite = requireCollection(db, 'householdInvites').find((item) => item.tokenHash === tokenHash);
  return invite ? clone(invite) : null;
}

export function createHouseholdInvite(db, invite) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'householdInvites'),
    ...clone(invite),
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'householdInvites').push(record);
  persist(db);
  return clone(record);
}

export function updateHouseholdInvite(db, id, invite) {
  const existing = requireCollection(db, 'householdInvites').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(invite), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function deleteHouseholdInvite(db, id) {
  db.state.householdInvites = requireCollection(db, 'householdInvites').filter((item) => item.id !== Number(id));
  persist(db);
}

export function getLegacyLoanState(db, householdId, defaultState) {
  if (!db.state.legacyLoanStates || typeof db.state.legacyLoanStates !== 'object') {
    db.state.legacyLoanStates = {};
  }
  const key = String(householdId);
  if (!db.state.legacyLoanStates[key] || typeof db.state.legacyLoanStates[key] !== 'object') {
    db.state.legacyLoanStates[key] = clone(defaultState);
    persist(db);
  }
  return clone(db.state.legacyLoanStates[key]);
}

export function saveLegacyLoanState(db, householdId, state) {
  if (!db.state.legacyLoanStates || typeof db.state.legacyLoanStates !== 'object') {
    db.state.legacyLoanStates = {};
  }
  db.state.legacyLoanStates[String(householdId)] = clone(state);
  persist(db);
  return clone(db.state.legacyLoanStates[String(householdId)]);
}

function withHouseholdFilter(items, householdId = null) {
  if (householdId === null || householdId === undefined) return items;
  return items.filter((item) => item.householdId === Number(householdId));
}

export function listAccounts(db, householdId = null) {
  return sortBy(
    withHouseholdFilter(requireCollection(db, 'accounts'), householdId),
    (account) => account.sortOrder,
    (account) => account.name.toLowerCase(),
    (account) => account.id,
  ).map(clone);
}

export function getAccountById(db, id, householdId = null) {
  const account = withHouseholdFilter(requireCollection(db, 'accounts'), householdId)
    .find((item) => item.id === Number(id));
  return account ? clone(account) : null;
}

export function createAccount(db, account) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'accounts'),
    ...clone(account),
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'accounts').push(record);
  persist(db);
  return clone(record);
}

export function updateAccount(db, id, account) {
  const existing = requireCollection(db, 'accounts').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(account), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function getAccountUsage(db, id, householdId = null) {
  const numericId = Number(id);
  const byHousehold = (collectionName) => withHouseholdFilter(requireCollection(db, collectionName), householdId);
  return {
    transactions: byHousehold('transactions').filter((item) => item.accountId === numericId || item.toAccountId === numericId).length,
    recurringRules: byHousehold('recurringRules').filter((item) => item.accountId === numericId || item.toAccountId === numericId).length,
    recurringOverrides: byHousehold('recurringOverrides').filter((item) => item.accountId === numericId || item.toAccountId === numericId).length,
    reconciliations: byHousehold('reconciliations').filter((item) => item.accountId === numericId).length,
    loanPayments: byHousehold('loanPayments').filter((item) => item.accountId === numericId).length,
    loanDraws: byHousehold('loanDraws').filter((item) => item.accountId === numericId).length,
    creditPaymentAccounts: byHousehold('accounts').filter((item) => item.trackingType === 'credit' && item.creditDetails?.paymentAccountId === numericId).length,
  };
}

export function deleteAccount(db, id) {
  db.state.accounts = requireCollection(db, 'accounts').filter((item) => item.id !== Number(id));
  persist(db);
}

export function listTransactions(db, householdId = null) {
  return sortBy(
    withHouseholdFilter(requireCollection(db, 'transactions'), householdId),
    (transaction) => transaction.date,
    (transaction) => transaction.createdAt,
    (transaction) => transaction.id,
  ).map(clone);
}

export function getTransactionById(db, id, householdId = null) {
  const transaction = withHouseholdFilter(requireCollection(db, 'transactions'), householdId)
    .find((item) => item.id === Number(id));
  return transaction ? clone(transaction) : null;
}

export function createTransaction(db, transaction) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'transactions'),
    ...clone(transaction),
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'transactions').push(record);
  persist(db);
  return clone(record);
}

export function updateTransaction(db, id, transaction) {
  const existing = requireCollection(db, 'transactions').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(transaction), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function deleteTransaction(db, id) {
  const transactions = requireCollection(db, 'transactions').filter((item) => item.id !== Number(id));
  persistSnapshot(db, { ...db.state, transactions });
}

export function restoreTransaction(db, snapshot) {
  const transactions = requireCollection(db, 'transactions');
  if (transactions.some(({ id }) => id === snapshot.id)) return null;
  const record = clone(snapshot);
  persistSnapshot(db, { ...db.state, transactions: [...transactions, record] });
  return clone(record);
}

export function listRecurringRules(db, householdId = null) {
  return sortBy(
    withHouseholdFilter(requireCollection(db, 'recurringRules'), householdId),
    (rule) => (rule.status === 'active' ? 0 : 1),
    (rule) => rule.startsOn,
    (rule) => rule.title.toLowerCase(),
    (rule) => rule.id,
  ).map(clone);
}

export function getRecurringRuleById(db, id, householdId = null) {
  const rule = withHouseholdFilter(requireCollection(db, 'recurringRules'), householdId)
    .find((item) => item.id === Number(id));
  return rule ? clone(rule) : null;
}

export function createRecurringRule(db, rule) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'recurringRules'),
    ...clone(rule),
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'recurringRules').push(record);
  persist(db);
  return clone(record);
}

export function updateRecurringRule(db, id, rule) {
  const existing = requireCollection(db, 'recurringRules').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(rule), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function deleteRecurringRule(db, id) {
  const numericId = Number(id);
  db.state.recurringRules = requireCollection(db, 'recurringRules').filter((item) => item.id !== numericId);
  db.state.recurringOverrides = requireCollection(db, 'recurringOverrides').filter((item) => item.ruleId !== numericId);
  db.state.transactions = requireCollection(db, 'transactions').map((transaction) => (
    transaction.recurringRuleId === numericId
      ? { ...transaction, recurringRuleId: null }
      : transaction
  ));
  persist(db);
}

export function listRecurringOverrides(db, householdId = null) {
  return sortBy(
    withHouseholdFilter(requireCollection(db, 'recurringOverrides'), householdId),
    (override) => override.occurrenceDate,
    (override) => override.ruleId,
    (override) => override.id,
  ).map(clone);
}

export function getRecurringOverrideById(db, id, householdId = null) {
  const override = withHouseholdFilter(requireCollection(db, 'recurringOverrides'), householdId)
    .find((item) => item.id === Number(id));
  return override ? clone(override) : null;
}

export function upsertRecurringOverride(db, overrideInput) {
  const overrides = requireCollection(db, 'recurringOverrides');
  const existing = overrides.find((item) => (
    item.ruleId === overrideInput.ruleId
    && item.occurrenceDate === overrideInput.occurrenceDate
    && item.householdId === overrideInput.householdId
  ));
  const now = nowIso();
  if (existing) {
    Object.assign(existing, clone(overrideInput), { updatedAt: now });
    persist(db);
    return clone(existing);
  }
  const record = {
    id: nextId(db, 'recurringOverrides'),
    ...clone(overrideInput),
    createdAt: now,
    updatedAt: now,
  };
  overrides.push(record);
  persist(db);
  return clone(record);
}

export function deleteRecurringOverride(db, id) {
  db.state.recurringOverrides = requireCollection(db, 'recurringOverrides').filter((item) => item.id !== Number(id));
  persist(db);
}

export function listBudgets(db, householdId = null) {
  return sortBy(
    withHouseholdFilter(requireCollection(db, 'budgets'), householdId),
    (budget) => (budget.scope === 'month' ? 1 : 0),
    (budget) => budget.month || '',
    (budget) => budget.direction || '',
    (budget) => budget.category.toLowerCase(),
    (budget) => budget.id,
  ).map(clone);
}

export function getBudgetById(db, id, householdId = null) {
  const budget = withHouseholdFilter(requireCollection(db, 'budgets'), householdId)
    .find((item) => item.id === Number(id));
  return budget ? clone(budget) : null;
}

export function createBudget(db, budget) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'budgets'),
    ...clone(budget),
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'budgets').push(record);
  persist(db);
  return clone(record);
}

export function updateBudget(db, id, budget) {
  const existing = requireCollection(db, 'budgets').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(budget), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function deleteBudget(db, id) {
  db.state.budgets = requireCollection(db, 'budgets').filter((item) => item.id !== Number(id));
  persist(db);
}

export function getBudgetPreferences(db, householdId) {
  const record = requireCollection(db, 'budgetPreferences').find((item) => item.householdId === Number(householdId));
  return record ? clone(record) : { householdId: Number(householdId), mode: 'tracking', groups: [] };
}

export function saveBudgetPreferences(db, householdId, preferences) {
  const collection = requireCollection(db, 'budgetPreferences');
  const existing = collection.find((item) => item.householdId === Number(householdId));
  const record = { ...(existing || {}), householdId: Number(householdId), ...clone(preferences), updatedAt: nowIso() };
  if (existing) Object.assign(existing, record);
  else { record.id = nextId(db, 'budgetPreferences'); collection.push(record); }
  persist(db);
  return clone(record);
}

// Budget structure edits are committed as one file replacement. Financial
// records are retained; only category/group labels change on rename.
export function editBudgetStructure(db, householdId, edit) {
  const state = clone(db.state);
  const owner = Number(householdId);
  const key = (value) => String(value || '').trim().toLowerCase();
  const belongs = (record) => record.householdId === owner;
  const prefs = state.budgetPreferences.find((record) => belongs(record));
  const original = key(edit.name);
  const target = key(edit.newName);
  if (edit.kind === 'category') {
    const matches = (record) => belongs(record) && record.direction === edit.direction && key(record.category) === original;
    if (edit.action === 'retype') {
      let records = state.budgets.filter((item) => belongs(item) && key(item.category) === original);
      const slots = new Map();
      for (const item of records) {
        const slot = `${item.scope || 'default'}|${item.month || ''}`;
        const entries = slots.get(slot) || [];
        entries.push(item);
        slots.set(slot, entries);
      }
      const removeIds = new Set();
      for (const [slot, entries] of slots) {
        if (entries.length < 2) continue;
        const amounts = [...new Set(entries.map((item) => Number(item.amount || 0)).filter((amount) => amount !== 0))];
        if (amounts.length > 1) {
          const error = new Error(`This category has different nonzero budgets for ${slot.startsWith('month|') ? slot.slice(6) : 'its default budget'}. Change one amount before selecting a type.`);
          error.status = 409;
          throw error;
        }
        const kept = entries.find((item) => Number(item.amount || 0) !== 0 && item.direction === edit.newDirection)
          || entries.find((item) => Number(item.amount || 0) !== 0)
          || entries.find((item) => item.direction === edit.newDirection) || entries[0];
        const notes = [...new Set(entries.map((item) => String(item.notes || '').trim()).filter(Boolean))];
        kept.notes = notes.join('\n');
        entries.filter((item) => item !== kept).forEach((item) => removeIds.add(item.id));
      }
      if (removeIds.size) {
        state.budgets = state.budgets.filter((item) => !removeIds.has(item.id));
        records = records.filter((item) => !removeIds.has(item.id));
      }
      if (!records.length) {
        const id = state.counters.budgets || 1; state.counters.budgets = id + 1;
        records.push({ id, householdId: owner, scope: 'default', month: null, category: edit.name, amount: 0, notes: '', carryover: false, createdAt: nowIso() });
        state.budgets.push(records[0]);
      }
      for (const item of records) {
        item.direction = edit.newDirection;
        item.mode = edit.newDirection === 'income' ? 'goal' : 'limit';
        item.group = edit.newDirection === 'income' ? 'Income' : (item.group && item.group !== 'Income' ? item.group : 'Usual Expenses');
        item.explicitGroup = true;
        if (edit.newDirection === 'income') item.carryover = false;
        item.updatedAt = nowIso();
      }
      if (prefs) for (const field of ['categoryOrder', 'hiddenCategories']) if (Array.isArray(prefs[field])) {
        prefs[field] = [...new Set(prefs[field].map((item) => ['income', 'expense'].some((direction) => item === `${direction}|${original}`) ? `${edit.newDirection}|${original}` : item))];
      }
    }
    const used = state.transactions.some(matches) || state.recurringRules.some(matches);
    if (edit.action === 'delete' && (used || state.recurringOverrides.some((item) => belongs(item) && key(item.category) === original))) throw new Error('This category has transaction or recurring activity. Hide it instead to preserve that history.');
    if (edit.action === 'rename') {
      if (original !== target && (state.budgets.some((item) => belongs(item) && item.direction === edit.direction && key(item.category) === target) || state.transactions.some((item) => belongs(item) && item.direction === edit.direction && key(item.category) === target) || state.recurringRules.some((item) => belongs(item) && item.direction === edit.direction && key(item.category) === target))) throw new Error('A category with that name already exists.');
      const ruleIds = new Set(state.recurringRules.filter((item) => belongs(item) && item.direction === edit.direction).map((item) => item.id));
      for (const collection of [state.budgets, state.transactions, state.recurringRules]) collection.filter(matches).forEach((item) => { item.category = edit.newName; });
      state.recurringOverrides.filter((item) => belongs(item) && ruleIds.has(item.ruleId) && key(item.category) === original).forEach((item) => { item.category = edit.newName; });
      state.bankSyncItems.filter((item) => belongs(item) && item.direction === edit.direction && key(item.category) === original).forEach((item) => { item.category = edit.newName; });
    } else if (edit.action === 'delete') {
      state.budgets = state.budgets.filter((item) => !matches(item));
    }
    if (prefs && edit.action !== 'retype') {
      const oldKey = `${edit.direction}|${original}`;
      const newKey = `${edit.direction}|${target}`;
      for (const field of ['categoryOrder', 'hiddenCategories']) if (Array.isArray(prefs[field])) prefs[field] = edit.action === 'delete' ? prefs[field].filter((item) => item !== oldKey) : prefs[field].map((item) => item === oldKey ? newKey : item);
    }
  } else {
    const parent = budgetParent(edit.name);
    const incomeGroup = parent === 'Income';
    const reserved = (name) => budgetParents.some((item) => key(item) === key(name));
    if (reserved(edit.name)) throw new Error('Budget sections cannot be renamed or deleted.');
    const destination = edit.action === 'delete' ? parent : edit.newName;
    if (edit.action === 'rename' && (reserved(destination) || budgetParent(destination) !== parent)) {
      throw new Error('Choose a unique group name within this budget section.');
    }
    if (edit.action === 'rename' && original !== target && (state.budgets.some((item) => belongs(item) && key(item.group) === target) || prefs?.groups?.some((item) => key(item) === target))) throw new Error('A group with that name already exists.');
    const names = new Set((edit.categories || []).map(key));
    const matching = state.budgets.filter((item) => belongs(item) && item.direction === (incomeGroup ? 'income' : 'expense') && ((key(item.group) === original && (original !== 'other' || item.explicitGroup)) || names.has(key(item.category))));
    matching.forEach((item) => { item.group = destination; item.explicitGroup = true; });
    for (const name of edit.categories || []) {
      if (!matching.some((item) => key(item.category) === key(name))) {
        const id = state.counters.budgets || 1; state.counters.budgets = id + 1;
        state.budgets.push({ id, householdId: owner, scope: 'default', month: null, category: name, direction: incomeGroup ? 'income' : 'expense', mode: parent === 'Expenses' ? 'limit' : 'goal', amount: 0, notes: '', group: destination, explicitGroup: true, carryover: false, createdAt: nowIso(), updatedAt: nowIso() });
      }
    }
    if (prefs) {
      prefs.groups = edit.action === 'delete' ? (prefs.groups || []).filter((item) => key(item) !== original) : [...new Set((prefs.groups || []).map((item) => key(item) === original ? destination : item))];
      prefs.hiddenGroups = (prefs.hiddenGroups || []).filter((item) => key(item) !== original);
    }
  }
  persistSnapshot(db, state);
}

export function listSimplefinConnections(db, householdId) {
  return requireCollection(db, 'simplefinConnections').filter((item) => item.householdId === Number(householdId)).map(clone);
}

export function saveSimplefinConnection(db, connection) {
  const collection = requireCollection(db, 'simplefinConnections');
  const record = { id: nextId(db, 'simplefinConnections'), ...clone(connection), createdAt: nowIso(), updatedAt: nowIso() };
  collection.push(record); persist(db); return clone(record);
}

export function updateSimplefinConnection(db, id, patch) {
  const record = requireCollection(db, 'simplefinConnections').find((item) => item.id === Number(id));
  if (!record) return null;
  Object.assign(record, clone(patch), { updatedAt: nowIso() }); persist(db); return clone(record);
}

export function deleteSimplefinConnection(db, id) {
  db.state.simplefinConnections = requireCollection(db, 'simplefinConnections').filter((item) => item.id !== Number(id));
  persist(db);
}

export function listBankSyncItems(db, householdId) {
  return requireCollection(db, 'bankSyncItems').filter((item) => item.householdId === Number(householdId)).map(clone);
}

export function upsertBankSyncItem(db, item) {
  const collection = requireCollection(db, 'bankSyncItems');
  const existing = collection.find((record) => record.householdId === Number(item.householdId)
    && record.connectionId === Number(item.connectionId) && record.externalId === String(item.externalId));
  if (existing) { Object.assign(existing, clone(item), { id: existing.id, updatedAt: nowIso() }); persist(db); return clone(existing); }
  const record = { id: nextId(db, 'bankSyncItems'), ...clone(item), createdAt: nowIso(), updatedAt: nowIso() };
  collection.push(record); persist(db); return clone(record);
}

export function resolveBankSyncItem(db, id, householdId) {
  const item = requireCollection(db, 'bankSyncItems').find((record) => record.id === Number(id) && record.householdId === Number(householdId));
  return item ? clone(item) : null;
}

export function deleteBankSyncItem(db, id) {
  db.state.bankSyncItems = requireCollection(db, 'bankSyncItems').filter((item) => item.id !== Number(id)); persist(db);
}

export function listReconciliations(db, householdId = null) {
  return sortBy(
    withHouseholdFilter(requireCollection(db, 'reconciliations'), householdId),
    (reconciliation) => reconciliation.statementEndingDate,
    (reconciliation) => reconciliation.accountId,
    (reconciliation) => reconciliation.id,
  ).map(clone);
}

export function getReconciliationById(db, id, householdId = null) {
  const reconciliation = withHouseholdFilter(requireCollection(db, 'reconciliations'), householdId)
    .find((item) => item.id === Number(id));
  return reconciliation ? clone(reconciliation) : null;
}

export function createReconciliation(db, reconciliation) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'reconciliations'),
    ...clone(reconciliation),
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'reconciliations').push(record);
  persist(db);
  return clone(record);
}

export function updateReconciliation(db, id, reconciliation) {
  const existing = requireCollection(db, 'reconciliations').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(reconciliation), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function deleteReconciliation(db, id) {
  db.state.reconciliations = requireCollection(db, 'reconciliations').filter((item) => item.id !== Number(id));
  persist(db);
}

export function listLoanPayments(db, householdId = null) {
  return sortBy(
    withHouseholdFilter(requireCollection(db, 'loanPayments'), householdId),
    (payment) => payment.paymentDate,
    (payment) => payment.id,
  ).map(clone);
}

export function getLoanPaymentById(db, id, householdId = null) {
  const payment = withHouseholdFilter(requireCollection(db, 'loanPayments'), householdId)
    .find((item) => item.id === Number(id));
  return payment ? clone(payment) : null;
}

export function createLoanPayment(db, payment) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'loanPayments'),
    ...clone(payment),
    postedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'loanPayments').push(record);
  persist(db);
  return clone(record);
}

export function updateLoanPayment(db, id, payment) {
  const existing = requireCollection(db, 'loanPayments').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(payment), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function deleteLoanPayment(db, id) {
  db.state.loanPayments = requireCollection(db, 'loanPayments').filter((item) => item.id !== Number(id));
  persist(db);
}

export function listLoanDraws(db, householdId = null) {
  return sortBy(
    withHouseholdFilter(requireCollection(db, 'loanDraws'), householdId),
    (draw) => draw.drawDate,
    (draw) => draw.id,
  ).map(clone);
}

export function getLoanDrawById(db, id, householdId = null) {
  const draw = withHouseholdFilter(requireCollection(db, 'loanDraws'), householdId)
    .find((item) => item.id === Number(id));
  return draw ? clone(draw) : null;
}

export function createLoanDraw(db, draw) {
  const now = nowIso();
  const record = {
    id: nextId(db, 'loanDraws'),
    ...clone(draw),
    createdAt: now,
    updatedAt: now,
  };
  requireCollection(db, 'loanDraws').push(record);
  persist(db);
  return clone(record);
}

export function updateLoanDraw(db, id, draw) {
  const existing = requireCollection(db, 'loanDraws').find((item) => item.id === Number(id));
  if (!existing) return null;
  Object.assign(existing, clone(draw), { updatedAt: nowIso() });
  persist(db);
  return clone(existing);
}

export function deleteLoanDraw(db, id) {
  db.state.loanDraws = requireCollection(db, 'loanDraws').filter((item) => item.id !== Number(id));
  persist(db);
}
