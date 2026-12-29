import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import crypto from 'crypto';
import { canUndoTransactionDelete, registerTransactionUndo, undoTransactionDelete } from './transactionUndo.js';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  initDb,
  listAccounts,
  getAccountById,
  createAccount,
  updateAccount,
  getAccountUsage,
  deleteAccount,
  listTransactions,
  getTransactionById,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  listRecurringRules,
  getRecurringRuleById,
  createRecurringRule,
  updateRecurringRule,
  deleteRecurringRule,
  listRecurringOverrides,
  getRecurringOverrideById,
  upsertRecurringOverride,
  deleteRecurringOverride,
  listBudgets,
  getBudgetById,
  createBudget,
  updateBudget,
  deleteBudget,
  getBudgetPreferences,
  saveBudgetPreferences,
  editBudgetStructure,
  listSimplefinConnections,
  saveSimplefinConnection,
  updateSimplefinConnection,
  deleteSimplefinConnection,
  listBankSyncItems,
  upsertBankSyncItem,
  resolveBankSyncItem,
  listReconciliations,
  getReconciliationById,
  createReconciliation,
  updateReconciliation,
  deleteReconciliation,
  listLoanPayments,
  getLoanPaymentById,
  createLoanPayment,
  updateLoanPayment,
  deleteLoanPayment,
  listLoanDraws,
  getLoanDrawById,
  createLoanDraw,
  updateLoanDraw,
  deleteLoanDraw,
  listUsers,
  getUserById,
  getUserByUsernameLower,
  getUserByGoogleSub,
  getUserByEmailLower,
  createUser,
  updateUser,
  setUserActiveHousehold,
  setUserPassword,
  deleteUser,
  countActiveAdmins,
  getAdminSettings,
  updateAdminSettings,
  listHouseholds,
  getHouseholdById,
  createHousehold,
  updateHousehold,
  touchHouseholdActivity,
  archiveHousehold,
  restoreHousehold,
  purgeHousehold,
  listHouseholdMembers,
  listHouseholdMembershipsForUser,
  getHouseholdMemberById,
  getHouseholdMembership,
  createHouseholdMember,
  updateHouseholdMember,
  deleteHouseholdMember,
  countHouseholdOwners,
  listHouseholdInvites,
  getHouseholdInviteByTokenHash,
  createHouseholdInvite,
  updateHouseholdInvite,
  getLegacyLoanState,
  saveLegacyLoanState,
} from './db.js';
import { accountColorPalette, defaultAdminSettings } from './defaultState.js';
import { plaidConfig, ensurePlaidConfigured, plaidRequest, encryptPlaidToken, decryptPlaidToken, readPlaidUpdates } from './plaidClient.js';
import { syncDailyConnections } from './plaidDailySync.js';
import { installPasskeys } from './passkeys.js';
import { listPlaidConnections, getPlaidConnection, listPlaidItems, createPlaidConnection, assertPlaidInstitutionAvailable, updatePlaidConnection, updatePlaidMappings, applyPlaidUpdates, resolvePlaidItem, deletePlaidLinkedTransaction, savePlaidRecurringStreams, setPlaidRecurringWorkflow } from './plaidStore.js';
import {
  defaultAdminSettings as legacyLoanAdminDefaults,
  defaultState as legacyLoanDefaultState,
} from './legacyLoanDefaultState.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'budget-app.json');
const JWT_SECRET = process.env.JWT_SECRET || '';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '';
const FALLBACK_JWT_SECRET = JWT_SECRET || 'dev-insecure-change-me';
const NODE_ENV = process.env.NODE_ENV || 'development';
const PASSWORD_MIN_LENGTH = 8;
const HOUSEHOLD_ROLES = ['Owner', 'Member', 'Viewer'];
const GENDER_OPTIONS = ['Male', 'Female', 'Nonbinary', 'Other', 'Prefer not to say'];
const INCOME_BRACKETS = Array.from({ length: 10 }, (_, index) => {
  const start = index * 20000;
  const end = start + 19999;
  return `$${start.toLocaleString()} - $${end.toLocaleString()}`;
}).concat('$200,000+');
const HOUSEHOLD_INVITE_TTL_DAYS = 7;
const HOUSEHOLD_ARCHIVE_RETENTION_DAYS = 30;
const HOUSEHOLD_ABANDONED_DAYS = 180;
const RESET_ADMIN_ON_START = process.env.RESET_ADMIN_ON_START === 'true';
const COOKIE_SECURE = process.env.COOKIE_SECURE === undefined
  ? NODE_ENV === 'production'
  : process.env.COOKIE_SECURE === 'true';

const app = express();
app.set('trust proxy', process.env.TRUST_PROXY === 'true');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'", 'https://accounts.google.com', 'https://oauth2.googleapis.com', 'https://*.plaid.com'],
      fontSrc: ["'self'", 'data:'],
      formAction: ["'self'", 'https://accounts.google.com'],
      frameAncestors: ["'none'"],
      frameSrc: ["'self'", 'https://accounts.google.com', 'https://*.plaid.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'", 'https://accounts.google.com', 'https://cdn.plaid.com'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      upgradeInsecureRequests: NODE_ENV === 'production' ? [] : null,
      workerSrc: ["'self'", 'blob:'],
    },
  },
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  hsts: NODE_ENV === 'production'
    ? { maxAge: 31536000, includeSubDomains: false, preload: false }
    : false,
}));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

const db = initDb(DB_PATH);
const googleOAuthClient = GOOGLE_CLIENT_ID ? new OAuth2Client(GOOGLE_CLIENT_ID) : null;

function normalizeUsername(name) {
  return (name || '').trim().replace(/\s+/g, ' ');
}

function sanitizeUser(user) {
  return {
    id: user.id,
    username: user.username,
    firstName: user.first_name || '',
    lastName: user.last_name || '',
    phone: user.phone || '',
    gender: user.gender || 'Prefer not to say',
    annualHouseholdIncome: user.annual_household_income || '',
    email: user.email || '',
    googleLinked: !!user.google_sub,
    role: user.role,
    disabled: !!user.disabled,
    createdAt: user.created_at,
    activeHouseholdId: user.active_household_id ?? null,
  };
}

function createInviteToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function hashInviteToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function validationError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function assert(condition, message) {
  if (!condition) {
    throw validationError(message);
  }
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function normalizeText(value, fallback = '') {
  return String(value ?? fallback).trim();
}

function normalizeRequiredText(value, fieldName) {
  const normalized = normalizeText(value);
  assert(normalized.length > 0, `${fieldName} is required.`);
  return normalized;
}

function normalizeOptionalDate(value) {
  if (value === undefined || value === null || value === '') return null;
  return normalizeDate(value, 'Date');
}

function normalizeDate(value, fieldName) {
  const normalized = normalizeText(value);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(normalized), `${fieldName} must use YYYY-MM-DD.`);
  return normalized;
}

function normalizeMoney(value, fieldName) {
  const amount = Number(value);
  assert(Number.isFinite(amount), `${fieldName} must be a valid number.`);
  return roundMoney(amount);
}

function normalizePositiveMoney(value, fieldName) {
  const amount = normalizeMoney(value, fieldName);
  assert(amount >= 0, `${fieldName} must be zero or greater.`);
  return amount;
}

function normalizeInteger(value, fieldName, { min = null, max = null, nullable = false } = {}) {
  if (nullable && (value === undefined || value === null || value === '')) return null;
  const normalized = Number(value);
  assert(Number.isInteger(normalized), `${fieldName} must be a whole number.`);
  if (min !== null) assert(normalized >= min, `${fieldName} must be at least ${min}.`);
  if (max !== null) assert(normalized <= max, `${fieldName} must be at most ${max}.`);
  return normalized;
}

function normalizeBoolean(value, defaultValue = false) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return defaultValue;
}

function normalizeDirection(value) {
  const direction = normalizeRequiredText(value, 'Direction').toLowerCase();
  assert(['income', 'expense', 'transfer'].includes(direction), 'Direction must be income, expense, or transfer.');
  return direction;
}

function normalizeStatus(value) {
  const status = normalizeRequiredText(value, 'Status').toLowerCase();
  assert(['projected', 'actual', 'cleared'].includes(status), 'Status must be projected, actual, or cleared.');
  return status;
}

function normalizeMonthKey(value, fieldName = 'Month') {
  const normalized = normalizeRequiredText(value, fieldName);
  assert(/^\d{4}-\d{2}$/.test(normalized), `${fieldName} must use YYYY-MM.`);
  return normalized;
}

function normalizeFrequencyUnit(value) {
  const unit = normalizeRequiredText(value, 'Frequency unit').toLowerCase();
  assert(['day', 'week', 'month'].includes(unit), 'Frequency unit must be day, week, or month.');
  return unit;
}

function normalizeRuleStatus(value) {
  const status = normalizeRequiredText(value, 'Rule status').toLowerCase();
  assert(['active', 'paused'].includes(status), 'Rule status must be active or paused.');
  return status;
}

function normalizeAccountType(value) {
  const type = normalizeText(value, 'Checking');
  return type || 'Checking';
}

function normalizeTrackingType(value) {
  const type = normalizeText(value, 'cash').toLowerCase();
  assert(['cash', 'credit', 'loan'].includes(type), 'Tracking type must be cash, credit, or loan.');
  return type;
}

function normalizeLoanPaymentFrequency(value) {
  const frequency = normalizeText(value, 'Monthly');
  assert(['Monthly', 'Biweekly', 'Weekly', 'Quarterly', 'Annual'].includes(frequency), 'Loan payment frequency is not supported.');
  return frequency;
}

function normalizeStringList(value, fallback = []) {
  const source = Array.isArray(value)
    ? value
    : String(value || '')
      .split(',')
      .map((item) => item.trim());
  const seen = new Set();
  const list = [];
  for (const item of source) {
    const text = normalizeText(item);
    const key = text.toLowerCase();
    if (text && !seen.has(key)) {
      seen.add(key);
      list.push(text);
    }
  }
  return list.length ? list : fallback;
}

function normalizeAdminSettingsPayload(body, existing = defaultAdminSettings) {
  const cashWarningThreshold = normalizeMoney(
    body?.cashWarningThreshold ?? existing.cashWarningThreshold ?? defaultAdminSettings.cashWarningThreshold,
    'Default cash warning threshold',
  );
  assert(cashWarningThreshold >= 0, 'Default cash warning threshold must be zero or more.');
  const loanPaymentFrequencies = normalizeStringList(
    body?.loanPaymentFrequencies ?? existing.loanPaymentFrequencies,
    defaultAdminSettings.loanPaymentFrequencies,
  ).filter((frequency) => ['Monthly', 'Biweekly', 'Weekly', 'Quarterly', 'Annual'].includes(frequency));
  return {
    ...existing,
    cashWarningThreshold,
    cashAccountTypes: normalizeStringList(body?.cashAccountTypes ?? existing.cashAccountTypes, defaultAdminSettings.cashAccountTypes),
    loanAccountTypes: normalizeStringList(body?.loanAccountTypes ?? existing.loanAccountTypes, defaultAdminSettings.loanAccountTypes),
    loanPaymentFrequencies: loanPaymentFrequencies.length ? loanPaymentFrequencies : defaultAdminSettings.loanPaymentFrequencies,
    categorySuggestions: normalizeStringList(
      body?.categorySuggestions ?? existing.categorySuggestions,
      defaultAdminSettings.categorySuggestions,
    ),
  };
}

function normalizeBudgetDirection(value) {
  const direction = normalizeRequiredText(value, 'Budget direction').toLowerCase();
  assert(['expense', 'income'].includes(direction), 'Budget direction must be expense or income.');
  return direction;
}

function normalizeBudgetMode(value) {
  const mode = normalizeRequiredText(value, 'Budget mode').toLowerCase();
  assert(['limit', 'goal'].includes(mode), 'Budget mode must be limit or goal.');
  return mode;
}

function normalizeBudgetScope(value) {
  const scope = normalizeText(value || 'default').toLowerCase();
  assert(['default', 'month'].includes(scope), 'Budget scope must be default or month.');
  return scope;
}

function normalizeGender(value, fieldName = 'Gender') {
  const gender = normalizeText(value || 'Prefer not to say', 'Prefer not to say');
  assert(GENDER_OPTIONS.includes(gender), `${fieldName} is not supported.`);
  return gender;
}

function normalizeAnnualIncome(value, fieldName = 'Annual household income') {
  const income = normalizeText(value);
  if (!income) return '';
  assert(INCOME_BRACKETS.includes(income), `${fieldName} is not supported.`);
  return income;
}

function normalizePhone(value) {
  return normalizeText(value).replace(/[^\d()+\-\s.]/g, '');
}

function normalizeUserProfilePayload(body, existing = null, { requireNames = true } = {}) {
  const firstNameValue = body?.firstName ?? existing?.first_name ?? existing?.firstName ?? '';
  const lastNameValue = body?.lastName ?? existing?.last_name ?? existing?.lastName ?? '';
  return {
    firstName: requireNames ? normalizeRequiredText(firstNameValue, 'First name') : normalizeText(firstNameValue),
    lastName: requireNames ? normalizeRequiredText(lastNameValue, 'Last name') : normalizeText(lastNameValue),
    phone: normalizePhone(body?.phone ?? existing?.phone ?? ''),
    gender: normalizeGender(body?.gender ?? existing?.gender ?? 'Prefer not to say'),
    annualHouseholdIncome: normalizeAnnualIncome(body?.annualHouseholdIncome ?? existing?.annual_household_income ?? existing?.annualHouseholdIncome ?? ''),
  };
}

function normalizeHouseholdRole(value, fieldName = 'Household role') {
  const role = normalizeRequiredText(value, fieldName);
  assert(HOUSEHOLD_ROLES.includes(role), `${fieldName} must be Owner, Member, or Viewer.`);
  return role;
}

function sendError(res, error) {
  const status = error?.status || 500;
  const message = status === 500 ? 'Unexpected server error.' : error.message;
  if (status === 500) {
    console.error(error);
  }
  return res.status(status).json({ error: message });
}

function daysAgoIso(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function daysFromNowIso(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function getHouseholdStatus(household) {
  if (household.archivedAt) return 'archived';
  const lastActivityAt = household.lastActivityAt || household.updatedAt || household.createdAt;
  if (lastActivityAt && lastActivityAt < daysAgoIso(HOUSEHOLD_ABANDONED_DAYS)) {
    return 'abandoned';
  }
  return 'active';
}

function purgeExpiredArchivedHouseholds() {
  listHouseholds(db)
    .filter((household) => household.archivedAt && household.purgeAfter && household.purgeAfter < new Date().toISOString())
    .forEach((household) => purgeHousehold(db, household.id));
}

function sanitizeHousehold(household, access = null) {
  return {
    id: household.id,
    name: household.name,
    createdAt: household.createdAt,
    updatedAt: household.updatedAt,
    lastActivityAt: household.lastActivityAt || household.updatedAt || household.createdAt,
    archivedAt: household.archivedAt || null,
    purgeAfter: household.purgeAfter || null,
    status: getHouseholdStatus(household),
    role: access?.role || null,
    canEdit: !!access?.canEdit,
    canManage: !!access?.canManage,
    isAdminSupport: !!access?.isAdmin,
  };
}

function sanitizeSimplefinConnection(connection) {
  const safeConnection = { ...connection };
  delete safeConnection.accessUrl;
  delete safeConnection.accessUrlEncrypted;
  return safeConnection;
}

function sanitizeHouseholdMember(member) {
  const user = getUserById(db, member.userId);
  if (!user) return null;
  return {
    id: member.id,
    householdId: member.householdId,
    userId: user.id,
    username: user.username,
    firstName: user.first_name || '',
    lastName: user.last_name || '',
    phone: user.phone || '',
    gender: user.gender || 'Prefer not to say',
    annualHouseholdIncome: user.annual_household_income || '',
    appRole: user.role,
    disabled: !!user.disabled,
    role: member.role,
    createdAt: member.createdAt,
    updatedAt: member.updatedAt,
  };
}

function sanitizeHouseholdInvite(invite, req = null) {
  const creator = invite.createdByUserId ? getUserById(db, invite.createdByUserId) : null;
  const expired = invite.expiresAt < new Date().toISOString();
  return {
    id: invite.id,
    householdId: invite.householdId,
    role: invite.role,
    expiresAt: invite.expiresAt,
    createdAt: invite.createdAt,
    createdByUserId: invite.createdByUserId ?? null,
    createdByUsername: creator?.username || '',
    usedAt: invite.usedAt ?? null,
    usedByUserId: invite.usedByUserId ?? null,
    expired,
    status: invite.usedAt ? 'used' : expired ? 'expired' : 'pending',
    inviteUrl: invite.token && req ? buildInviteUrl(req, invite.token) : undefined,
  };
}

function getHouseholdOwnerUsers(householdId) {
  return listHouseholdMembers(db, householdId)
    .filter((member) => member.role === 'Owner')
    .map((member) => getUserById(db, member.userId))
    .filter(Boolean);
}

function buildHouseholdMetrics(householdId) {
  return {
    memberCount: listHouseholdMembers(db, householdId).length,
    accountCount: listAccounts(db, householdId).length,
    transactionCount: listTransactions(db, householdId).length,
    recurringRuleCount: listRecurringRules(db, householdId).length,
    budgetCount: listBudgets(db, householdId).length,
  };
}

function sanitizeAdminHouseholdRow(household, currentUserId) {
  const owners = getHouseholdOwnerUsers(household.id);
  const primaryOwner = owners[0] || null;
  const membership = getHouseholdMembership(db, household.id, currentUserId);
  const metrics = buildHouseholdMetrics(household.id);
  return {
    ...sanitizeHousehold(household),
    ownerUsername: primaryOwner?.username || '',
    ownerFirstName: primaryOwner?.first_name || '',
    ownerLastName: primaryOwner?.last_name || '',
    ownerNames: owners.map((owner) => owner.username),
    isCurrentUserMember: Boolean(membership),
    currentUserMembershipId: membership?.id ?? null,
    currentUserRole: membership?.role || null,
    ...metrics,
  };
}

function buildInviteUrl(req, token) {
  const protocol = req.protocol || 'http';
  const host = req.get('host') || `localhost:${PORT}`;
  return `${protocol}://${host}/?invite=${encodeURIComponent(token)}`;
}

function listAccessibleHouseholdsForUser(user) {
  return listHouseholdMembershipsForUser(db, user.id)
    .map((membership) => {
      const household = getHouseholdById(db, membership.householdId);
      if (!household || household.archivedAt) return null;
      return {
        household,
        membership,
        role: membership.role,
        canEdit: membership.role === 'Owner' || membership.role === 'Member',
        canManage: membership.role === 'Owner',
        isAdmin: false,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.household.name.localeCompare(right.household.name) || left.household.id - right.household.id);
}

function getHouseholdAccess(user, householdId) {
  const household = getHouseholdById(db, householdId);
  if (!household) return null;
  if (user.role === 'Admin') {
    const membership = getHouseholdMembership(db, household.id, user.id);
    return {
      household,
      membership,
      role: 'Admin',
      canEdit: true,
      canManage: true,
      isAdmin: true,
    };
  }
  if (household.archivedAt) return null;
  const membership = getHouseholdMembership(db, household.id, user.id);
  if (!membership) return null;
  return {
    household,
    membership,
    role: membership.role,
    canEdit: membership.role === 'Owner' || membership.role === 'Member',
    canManage: membership.role === 'Owner',
    isAdmin: false,
  };
}

function ensureUserActiveHousehold(user) {
  const stored = getUserById(db, user.id);
  if (!stored || stored.disabled) {
    return { user: null, access: null, households: [] };
  }
  const accessible = listAccessibleHouseholdsForUser(stored);
  const preferredId = stored.active_household_id ?? null;
  const preferredHousehold = preferredId
    ? accessible.find((item) => item.household.id === preferredId)?.household || null
    : null;
  let access = preferredHousehold ? getHouseholdAccess(stored, preferredHousehold.id) : null;
  if (!access && accessible.length > 0) {
    const nextHouseholdId = accessible[0].household.id;
    const updated = setUserActiveHousehold(db, { id: stored.id, householdId: nextHouseholdId });
    return {
      user: updated,
      access: getHouseholdAccess(updated, nextHouseholdId),
      households: accessible,
    };
  }
  if (!access && preferredId !== null) {
    const updated = setUserActiveHousehold(db, { id: stored.id, householdId: null });
    return {
      user: updated,
      access: null,
      households: accessible,
    };
  }
  return { user: stored, access, households: accessible };
}

function requireActiveHousehold(req, res, next) {
  if (!req.activeHouseholdAccess?.household) {
    return res.status(400).json({ error: 'Create or join a household before using this part of CashMap.' });
  }
  return next();
}

function requireHouseholdWriteAccess(req, res, next) {
  if (!req.activeHouseholdAccess?.household) {
    return res.status(400).json({ error: 'Create or join a household before using this part of CashMap.' });
  }
  if (!req.activeHouseholdAccess.canEdit) {
    return res.status(403).json({ error: 'This household is view-only for your account.' });
  }
  return next();
}

function assertHouseholdManageAccess(user, householdId) {
  const access = getHouseholdAccess(user, householdId);
  assert(access, 'Household not found or not accessible.');
  assert(access.canManage, 'Only the household owner or an admin can manage members and invites.');
  return access;
}

function assertHouseholdReadAccess(user, householdId) {
  const access = getHouseholdAccess(user, householdId);
  assert(access, 'Household not found or not accessible.');
  return access;
}

function getJwtSecret() {
  return FALLBACK_JWT_SECRET;
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    getJwtSecret(),
    { expiresIn: '7d' },
  );
}

function setSessionCookie(res, user) {
  const token = signToken(user);
  res.cookie('session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: COOKIE_SECURE,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(res) {
  res.clearCookie('session', {
    httpOnly: true,
    sameSite: 'lax',
    secure: COOKIE_SECURE,
  });
}

function getUserFromRequest(req) {
  const token = req.cookies?.session;
  if (!token) return null;
  try {
    const payload = jwt.verify(token, getJwtSecret());
    const user = getUserById(db, payload.id);
    if (!user || user.disabled) return null;
    return user;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const user = getUserFromRequest(req);
  if (!user) {
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const resolved = ensureUserActiveHousehold(user);
  if (!resolved.user) {
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Unauthorized' });
  }
  req.user = resolved.user;
  req.activeHouseholdAccess = resolved.access;
  req.accessibleHouseholds = resolved.households;
  return next();
}

function requireAdmin(req, res, next) {
  const user = getUserFromRequest(req);
  if (!user) {
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'Admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  req.user = user;
  return next();
}

function ensureDefaultAdmin() {
  const admins = countActiveAdmins(db);
  if (admins > 0 && !RESET_ADMIN_ON_START) return;
  const username = normalizeUsername(process.env.ADMIN_USERNAME || 'Admin');
  const usingDefaultPassword = !process.env.ADMIN_PASSWORD;
  const password = process.env.ADMIN_PASSWORD || 'change-me-please';
  if (!username || !password || password.length < PASSWORD_MIN_LENGTH) {
    console.warn('Default admin not created: set ADMIN_USERNAME and ADMIN_PASSWORD (min 8 chars).');
    return;
  }
  const passwordHash = bcrypt.hashSync(password, 10);
  const existing = getUserByUsernameLower(db, username.toLowerCase());
  if (existing) {
    setUserPassword(db, { id: existing.id, passwordHash });
    updateUser(db, {
      id: existing.id,
      username,
      usernameLower: username.toLowerCase(),
      role: 'Admin',
      disabled: 0,
    });
  } else {
    createUser(db, {
      username,
      usernameLower: username.toLowerCase(),
      passwordHash,
      role: 'Admin',
      disabled: 0,
    });
  }
  if (usingDefaultPassword) {
    console.warn('Using default admin password. Set ADMIN_PASSWORD before production.');
  }
}

function createOwnedHouseholdForUser(user, name = 'My Household') {
  const household = createHousehold(db, {
    name: normalizeText(name, 'My Household') || 'My Household',
    createdByUserId: user.id,
  });
  createHouseholdMember(db, {
    householdId: household.id,
    userId: user.id,
    role: 'Owner',
  });
  setUserActiveHousehold(db, { id: user.id, householdId: household.id });
  return household;
}

function buildUniqueUsername(seed) {
  const normalizedSeed = normalizeUsername(seed || 'Google User')
    .replace(/[^\w.@+-]+/g, '')
    .slice(0, 40) || 'GoogleUser';
  let candidate = normalizedSeed;
  let suffix = 1;
  while (getUserByUsernameLower(db, candidate.toLowerCase())) {
    suffix += 1;
    candidate = `${normalizedSeed}${suffix}`;
  }
  return candidate;
}

function applyInviteToUser(user, inviteToken) {
  const token = normalizeText(inviteToken);
  if (!token) return user;
  const invite = getHouseholdInviteByTokenHash(db, hashInviteToken(token));
  assert(invite, 'Invite link was not found.');
  assert(!invite.usedAt, 'Invite link has already been used.');
  assert(invite.expiresAt >= new Date().toISOString(), 'Invite link has expired.');
  const existingMembership = getHouseholdMembership(db, invite.householdId, user.id);
  if (existingMembership) {
    updateHouseholdMember(db, existingMembership.id, {
      ...existingMembership,
      role: invite.role,
    });
  } else {
    createHouseholdMember(db, {
      householdId: invite.householdId,
      userId: user.id,
      role: invite.role,
    });
  }
  updateHouseholdInvite(db, invite.id, {
    ...invite,
    usedAt: new Date().toISOString(),
    usedByUserId: user.id,
  });
  return setUserActiveHousehold(db, { id: user.id, householdId: invite.householdId });
}

function ensureUserHasHousehold(user) {
  const memberships = listHouseholdMembershipsForUser(db, user.id);
  if (!memberships.length) {
    createOwnedHouseholdForUser(user, 'My Household');
    return getUserById(db, user.id);
  }
  return user;
}

async function verifyGoogleCredential(credential) {
  assert(googleOAuthClient, 'Google sign-in is not configured.');
  const ticket = await googleOAuthClient.verifyIdToken({
    idToken: normalizeRequiredText(credential, 'Google credential'),
    audience: GOOGLE_CLIENT_ID,
  });
  const payload = ticket.getPayload();
  assert(payload?.sub, 'Google credential could not be verified.');
  assert(payload.email_verified, 'Google email must be verified.');
  return {
    googleSub: payload.sub,
    email: String(payload.email || '').trim(),
    firstName: String(payload.given_name || '').trim(),
    lastName: String(payload.family_name || '').trim(),
    name: String(payload.name || '').trim(),
  };
}

function migrateLegacyDataIntoHouseholds() {
  const existingHouseholds = listHouseholds(db);
  const recordsNeedMigration = [
    ...listAccounts(db),
    ...listTransactions(db),
    ...listRecurringRules(db),
    ...listRecurringOverrides(db),
    ...listBudgets(db),
    ...listReconciliations(db),
    ...listLoanPayments(db),
    ...listLoanDraws(db),
  ].some((record) => !record.householdId);

  const needsLegacyLoanMigration = !!db.state.legacyLoanState && Object.keys(db.state.legacyLoanStates || {}).length === 0;
  if (existingHouseholds.length > 0 && !recordsNeedMigration && !needsLegacyLoanMigration) {
    return;
  }

  let owner = getUserByUsernameLower(db, 'levips1227');
  if (!owner) {
    owner = getUserByUsernameLower(db, 'levips1227'.toLowerCase())
      || getUserByUsernameLower(db, 'admin')
      || getUserById(db, 1)
      || null;
  }
  if (!owner) return;

  let household = existingHouseholds[0] || null;
  if (!household) {
    household = createOwnedHouseholdForUser(owner, 'My Household');
  } else if (!getHouseholdMembership(db, household.id, owner.id)) {
    createHouseholdMember(db, {
      householdId: household.id,
      userId: owner.id,
      role: 'Owner',
    });
    setUserActiveHousehold(db, { id: owner.id, householdId: household.id });
  }

  const householdId = household.id;
  listAccounts(db).forEach((account) => {
    if (!account.householdId) updateAccount(db, account.id, { ...account, householdId });
  });
  listTransactions(db).forEach((transaction) => {
    if (!transaction.householdId) updateTransaction(db, transaction.id, { ...transaction, householdId });
  });
  listRecurringRules(db).forEach((rule) => {
    if (!rule.householdId) updateRecurringRule(db, rule.id, { ...rule, householdId });
  });
  listRecurringOverrides(db).forEach((override) => {
    if (!override.householdId) upsertRecurringOverride(db, { ...override, householdId });
  });
  listBudgets(db).forEach((budget) => {
    if (!budget.householdId) updateBudget(db, budget.id, { ...budget, householdId });
  });
  listReconciliations(db).forEach((reconciliation) => {
    if (!reconciliation.householdId) updateReconciliation(db, reconciliation.id, { ...reconciliation, householdId });
  });
  listLoanPayments(db).forEach((payment) => {
    if (!payment.householdId) updateLoanPayment(db, payment.id, { ...payment, householdId });
  });
  listLoanDraws(db).forEach((draw) => {
    if (!draw.householdId) {
      updateLoanDraw(db, draw.id, { ...draw, householdId });
    }
  });
  if (needsLegacyLoanMigration) {
    saveLegacyLoanState(db, householdId, normalizeLegacyLoanState(db.state.legacyLoanState || {}));
    db.state.legacyLoanState = null;
    fs.writeFileSync(DB_PATH, JSON.stringify(db.state, null, 2));
  }
}

function ensureAccountExists(id, label, householdId) {
  const account = getAccountById(db, id, householdId);
  assert(account, `${label} was not found.`);
  return account;
}

function ensureCashAccountExists(id, label, householdId) {
  const account = ensureAccountExists(id, label, householdId);
  assert((account.trackingType || 'cash') === 'cash', `${label} must be a cash account.`);
  return account;
}

function ensureLedgerAccountExists(id, label, householdId) {
  const account = ensureAccountExists(id, label, householdId);
  assert(account.trackingType !== 'loan', `${label} must be a cash or credit-card account.`);
  return account;
}

function normalizeLoanDetailsPayload(body, existing = null) {
  const currentBalance = normalizePositiveMoney(body?.currentBalance ?? existing?.currentBalance ?? 0, 'Current balance');
  const originalPrincipal = normalizePositiveMoney(
    body?.originalPrincipal ?? existing?.originalPrincipal ?? currentBalance,
    'Original principal',
  );
  assert(originalPrincipal >= currentBalance, 'Original principal must be at least the current balance.');
  const termMonths = normalizeInteger(body?.termMonths ?? existing?.termMonths ?? 360, 'Loan term', { min: 1, max: 1200 });
  const aprPercent = normalizeMoney(body?.aprPercent ?? existing?.aprPercent ?? 0, 'APR');
  assert(aprPercent >= 0 && aprPercent <= 100, 'APR must be between 0 and 100.');
  const minimumPayment = normalizePositiveMoney(body?.minimumPayment ?? existing?.minimumPayment ?? 0, 'Minimum payment');
  return {
    loanType: normalizeAccountType(body?.loanType ?? existing?.loanType ?? 'Mortgage'),
    originalPrincipal,
    currentBalance,
    balanceAsOfDate: normalizeDate(body?.balanceAsOfDate ?? existing?.balanceAsOfDate ?? getTodayDateKey(), 'Balance as-of date'),
    aprPercent,
    termMonths,
    paymentFrequency: normalizeLoanPaymentFrequency(body?.paymentFrequency ?? existing?.paymentFrequency ?? 'Monthly'),
    originationDate: normalizeDate(body?.originationDate ?? existing?.originationDate ?? getTodayDateKey(), 'Origination date'),
    nextPaymentDate: normalizeDate(body?.nextPaymentDate ?? existing?.nextPaymentDate ?? getTodayDateKey(), 'Next payment date'),
    escrowMonthly: normalizePositiveMoney(body?.escrowMonthly ?? existing?.escrowMonthly ?? 0, 'Escrow'),
    graceDays: normalizeInteger(body?.graceDays ?? existing?.graceDays ?? 0, 'Grace days', { min: 0, max: 60 }),
    lateFeeFlat: normalizePositiveMoney(body?.lateFeeFlat ?? existing?.lateFeeFlat ?? 0, 'Late fee flat amount'),
    lateFeePct: normalizeMoney(body?.lateFeePct ?? existing?.lateFeePct ?? 4, 'Late fee percentage'),
    minimumPayment,
    fixedPayment: normalizeBoolean(body?.fixedPayment ?? existing?.fixedPayment, true),
    accountNumber: normalizeText(body?.accountNumber ?? existing?.accountNumber),
    borrowerName: normalizeText(body?.borrowerName ?? existing?.borrowerName),
    borrowerAddress: normalizeText(body?.borrowerAddress ?? existing?.borrowerAddress),
    propertyAddress: normalizeText(body?.propertyAddress ?? existing?.propertyAddress),
    servicerName: normalizeText(body?.servicerName ?? existing?.servicerName),
    servicerAddress: normalizeText(body?.servicerAddress ?? existing?.servicerAddress),
    servicerPhone: normalizeText(body?.servicerPhone ?? existing?.servicerPhone),
    servicerWebsite: normalizeText(body?.servicerWebsite ?? existing?.servicerWebsite),
    statementMessage: normalizeText(body?.statementMessage ?? existing?.statementMessage),
  };
}

function getTodayDateKey() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeAccountPayload(body, existing = null) {
  const trackingType = normalizeTrackingType(body?.trackingType ?? existing?.trackingType ?? 'cash');
  if (existing) assert(trackingType === (existing.trackingType || 'cash'), 'An existing account cannot be converted to a different account type.');
  const accountType = normalizeAccountType(
    body?.accountType
    ?? existing?.accountType
    ?? (trackingType === 'loan' ? 'Mortgage' : 'Checking'),
  );
  const color = normalizeText(body?.color ?? existing?.color ?? accountColorPalette[0], accountColorPalette[0]);
  const openingBalanceDate = normalizeDate(body?.openingBalanceDate ?? existing?.openingBalanceDate ?? getTodayDateKey(), 'Opening balance date');
  const openingBalance = normalizeMoney(body?.openingBalance ?? existing?.openingBalance ?? 0, 'Opening balance');
  const warningBalance = normalizeMoney(
    body?.warningBalance ?? existing?.warningBalance ?? defaultAdminSettings.cashWarningThreshold,
    'Warning balance',
  );
  const minimumBalance = normalizeMoney(body?.minimumBalance ?? existing?.minimumBalance ?? 0, 'Minimum balance');
  assert(warningBalance >= minimumBalance, 'Warning balance must be at or above the minimum balance floor.');
  const loanDetails = trackingType === 'loan'
    ? normalizeLoanDetailsPayload(body?.loanDetails, existing?.loanDetails)
    : null;
  const creditInput = body?.creditDetails ?? existing?.creditDetails ?? {};
  const statementClosingDates = trackingType === 'credit' ? (creditInput.statementClosingDates ?? existing?.creditDetails?.statementClosingDates ?? []) : [];
  if (trackingType === 'credit') {
    assert(Array.isArray(statementClosingDates) && statementClosingDates.length <= 120, 'Statement closing dates must be a list of at most 120 dates.');
    const months = new Set();
    for (const value of statementClosingDates) {
      const closingDate = normalizeDate(value, 'Statement closing date');
      const parsedClosingDate = new Date(`${closingDate}T00:00:00Z`);
      assert(Number.isFinite(parsedClosingDate.getTime()) && parsedClosingDate.toISOString().slice(0, 10) === closingDate, 'Statement closing date must be a real calendar date.');
      assert(!months.has(closingDate.slice(0, 7)), 'Enter at most one statement closing date per month.');
      months.add(closingDate.slice(0, 7));
    }
  }
  const creditDetails = trackingType === 'credit' ? {
    statementDay: normalizeInteger(creditInput.statementDay, 'Statement closing day', { min: 1, max: 31 }),
    statementWeekendAdjustment: ['none', 'previous', 'next'].includes(creditInput.statementWeekendAdjustment) ? creditInput.statementWeekendAdjustment : 'none',
    statementClosingDates: [...statementClosingDates].sort(),
    dueDay: normalizeInteger(creditInput.dueDay, 'Payment due day', { min: 1, max: 31 }),
    paymentAccountId: normalizeInteger(creditInput.paymentAccountId, 'Payment account', { min: 1, nullable: true }),
    minimumEstimate: normalizePositiveMoney(creditInput.minimumEstimate ?? 0, 'Payment estimate'),
    weekendAdjustment: ['none', 'previous', 'next'].includes(creditInput.weekendAdjustment) ? creditInput.weekendAdjustment : 'none',
  } : null;
  if (trackingType === 'credit') assert(openingBalance <= 0, 'Credit-card opening balance must be zero or negative.');
  return {
    name: normalizeRequiredText(body?.name ?? existing?.name, 'Account name'),
    institution: normalizeText(body?.institution ?? existing?.institution),
    trackingType,
    accountType,
    color: color || accountColorPalette[0],
    openingBalance,
    openingBalanceDate,
    notes: normalizeText(body?.notes ?? existing?.notes),
    sortOrder: normalizeInteger(body?.sortOrder ?? existing?.sortOrder ?? 0, 'Sort order', { min: 0 }),
    isActive: normalizeBoolean(body?.isActive ?? existing?.isActive, true),
    warningBalance,
    minimumBalance,
    loanDetails,
    creditDetails,
  };
}

function normalizeTransactionPayload(body, householdId, existing = null) {
  const direction = normalizeDirection(body?.direction ?? existing?.direction);
  const accountId = normalizeInteger(body?.accountId ?? existing?.accountId, 'Account', { min: 1 });
  const account = ensureLedgerAccountExists(accountId, 'Account', householdId);
  const transactionDate = normalizeDate(body?.date ?? existing?.date, 'Transaction date');
  if (account.trackingType === 'credit') assert(transactionDate >= account.openingBalanceDate, 'Credit-card transactions must be on or after the card opening balance date.');
  const status = normalizeStatus(body?.status ?? existing?.status ?? 'actual');
  let toAccountId = normalizeInteger(body?.toAccountId ?? existing?.toAccountId, 'Destination account', { min: 1, nullable: true });
  if (direction === 'transfer') {
    assert(toAccountId, 'Destination account is required for a transfer.');
    const destination = ensureLedgerAccountExists(toAccountId, 'Destination account', householdId);
    if (destination.trackingType === 'credit') assert(transactionDate >= destination.openingBalanceDate, 'Credit-card payments must be on or after the card opening balance date.');
    assert(toAccountId !== accountId, 'Transfer destination must be different from the source account.');
  } else {
    toAccountId = null;
  }
  const statementDate = normalizeOptionalDate(body && Object.hasOwn(body, 'statementDate') ? body.statementDate : existing?.statementDate);
  if (statementDate) { const parsed = new Date(`${statementDate}T00:00:00Z`); assert(Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === statementDate, 'Statement activity date must be a real calendar date.'); }
  if (existing?.reconciliationId && statementDate !== (existing.statementDate || null)) assert(false, 'Remove the saved reconciliation before moving this transaction to another statement.');
  const statementCreditAllocation = body?.statementCreditAllocation ?? existing?.statementCreditAllocation ?? 'previous';
  assert(['previous', 'current'].includes(statementCreditAllocation), 'Choose a valid credit statement allocation.');
  const recurringRuleId = normalizeInteger(body?.recurringRuleId ?? existing?.recurringRuleId, 'Recurring rule', { min: 1, nullable: true });
  if (recurringRuleId) {
    assert(getRecurringRuleById(db, recurringRuleId, householdId), 'Recurring rule was not found.');
  }
  return {
    date: transactionDate,
    title: normalizeRequiredText(body?.title ?? existing?.title, 'Transaction title'),
    amount: normalizePositiveMoney(body?.amount ?? existing?.amount, 'Amount'),
    direction,
    status,
    accountId,
    toAccountId,
    category: normalizeText(body?.category ?? existing?.category),
    statementCreditAllocation,
    statementDate,
    notes: normalizeText(body?.notes ?? existing?.notes),
    recurringRuleId,
    occurrenceKey: normalizeText(body?.occurrenceKey ?? existing?.occurrenceKey),
    clearedOn: status === 'cleared' ? normalizeOptionalDate(body?.clearedOn ?? existing?.clearedOn) : null,
    reconciliationId: status === 'cleared'
      ? normalizeInteger(body?.reconciliationId ?? existing?.reconciliationId, 'Reconciliation', { min: 1, nullable: true })
      : null,
    bankExternalId: normalizeText(body?.bankExternalId ?? existing?.bankExternalId),
    bankConnectionId: normalizeInteger(body?.bankConnectionId ?? existing?.bankConnectionId, 'Bank connection', { min: 1, nullable: true }),
  };
}

function normalizeRecurringRulePayload(body, householdId, existing = null) {
  const direction = normalizeDirection(body?.direction ?? existing?.direction);
  const accountId = normalizeInteger(body?.accountId ?? existing?.accountId, 'Source account', { min: 1 });
  ensureLedgerAccountExists(accountId, 'Source account', householdId);
  let toAccountId = normalizeInteger(body?.toAccountId ?? existing?.toAccountId, 'Destination account', { min: 1, nullable: true });
  if (direction === 'transfer') {
    assert(toAccountId, 'Destination account is required for a transfer rule.');
    ensureLedgerAccountExists(toAccountId, 'Destination account', householdId);
    assert(toAccountId !== accountId, 'Transfer destination must be different from the source account.');
  } else {
    toAccountId = null;
  }
  const frequencyUnit = normalizeFrequencyUnit(body?.frequencyUnit ?? existing?.frequencyUnit);
  const startsOn = normalizeDate(body?.startsOn ?? existing?.startsOn, 'Rule start date');
  for (const id of [accountId, toAccountId].filter(Boolean)) {
    const account = getAccountById(db, id, householdId);
    if (account?.trackingType === 'credit') assert(startsOn >= account.openingBalanceDate, 'Recurring card activity must start on or after the card opening balance date.');
  }
  const endsOn = normalizeOptionalDate(body?.endsOn ?? existing?.endsOn);
  if (endsOn) {
    assert(endsOn >= startsOn, 'Rule end date must be on or after the start date.');
  }
  let weekday = normalizeInteger(body?.weekday ?? existing?.weekday, 'Weekday', { min: 0, max: 6, nullable: true });
  let monthDay = normalizeInteger(body?.monthDay ?? existing?.monthDay, 'Month day', { min: 1, max: 31, nullable: true });
  if (frequencyUnit === 'week' && weekday === null) {
    weekday = new Date(`${startsOn}T00:00:00Z`).getUTCDay();
  }
  if (frequencyUnit === 'month' && monthDay === null) {
    monthDay = new Date(`${startsOn}T00:00:00Z`).getUTCDate();
  }
  if (frequencyUnit !== 'week') weekday = null;
  if (frequencyUnit !== 'month') monthDay = null;
  return {
    title: normalizeRequiredText(body?.title ?? existing?.title, 'Rule title'),
    amount: normalizePositiveMoney(body?.amount ?? existing?.amount, 'Amount'),
    direction,
    accountId,
    toAccountId,
    category: normalizeText(body?.category ?? existing?.category),
    frequencyUnit,
    frequencyInterval: normalizeInteger(body?.frequencyInterval ?? existing?.frequencyInterval ?? 1, 'Frequency interval', { min: 1, max: 366 }),
    startsOn,
    endsOn,
    maxOccurrences: normalizeInteger(body?.maxOccurrences ?? existing?.maxOccurrences, 'Number of payments', { min: 1, nullable: true }),
    weekday,
    monthDay,
    status: normalizeRuleStatus(body?.status ?? existing?.status ?? 'active'),
    notes: normalizeText(body?.notes ?? existing?.notes),
  };
}

function normalizeRecurringOverridePayload(body, householdId, existing = null) {
  const ruleId = normalizeInteger(body?.ruleId ?? existing?.ruleId, 'Recurring rule', { min: 1 });
  const rule = getRecurringRuleById(db, ruleId, householdId);
  assert(rule, 'Recurring rule was not found.');
  const action = normalizeRequiredText(body?.action ?? existing?.action, 'Override action').toLowerCase();
  assert(['skip', 'modify'].includes(action), 'Override action must be skip or modify.');
  const occurrenceDate = normalizeDate(body?.occurrenceDate ?? existing?.occurrenceDate, 'Occurrence date');
  let amount = null;
  let title = null;
  let accountId = null;
  let toAccountId = null;
  let category = null;
  let notes = null;
  let status = null;
  if (action === 'modify') {
    amount = normalizePositiveMoney(body?.amount ?? existing?.amount ?? rule.amount, 'Override amount');
    title = normalizeRequiredText(body?.title ?? existing?.title ?? rule.title, 'Override title');
    accountId = normalizeInteger(body?.accountId ?? existing?.accountId ?? rule.accountId, 'Override account', { min: 1 });
    ensureLedgerAccountExists(accountId, 'Override account', householdId);
    if (rule.direction === 'transfer') {
      toAccountId = normalizeInteger(body?.toAccountId ?? existing?.toAccountId ?? rule.toAccountId, 'Override destination account', { min: 1 });
      ensureLedgerAccountExists(toAccountId, 'Override destination account', householdId);
      assert(toAccountId !== accountId, 'Override transfer destination must be different from the source account.');
    }
    category = normalizeText(body?.category ?? existing?.category ?? rule.category);
    notes = normalizeText(body?.notes ?? existing?.notes ?? rule.notes);
    status = normalizeStatus(body?.status ?? existing?.status ?? 'projected');
    for (const id of [accountId, toAccountId].filter(Boolean)) {
      const account = getAccountById(db, id, householdId);
      if (account?.trackingType === 'credit') assert(occurrenceDate >= account.openingBalanceDate, 'Card occurrences must be on or after the card opening balance date.');
    }
  }
  return {
    ruleId,
    occurrenceDate,
    action,
    amount,
    title,
    accountId,
    toAccountId,
    category,
    notes,
    status,
  };
}

function normalizeBudgetPayload(body, existing = null) {
  const scope = normalizeBudgetScope(body?.scope ?? existing?.scope ?? 'default');
  return {
    scope,
    month: scope === 'month'
      ? normalizeMonthKey(body?.month ?? existing?.month, 'Budget month')
      : null,
    category: normalizeRequiredText(body?.category ?? existing?.category, 'Budget category'),
    direction: normalizeBudgetDirection(body?.direction ?? existing?.direction ?? 'expense'),
    mode: normalizeBudgetMode(body?.mode ?? existing?.mode ?? 'limit'),
    amount: normalizePositiveMoney(body?.amount ?? existing?.amount, 'Budget amount'),
    notes: normalizeText(body?.notes ?? existing?.notes),
    group: normalizeText(body?.group ?? existing?.group ?? 'Other', 'Other'),
    explicitGroup: normalizeBoolean(body?.explicitGroup ?? existing?.explicitGroup, false),
    carryover: normalizeBoolean(body?.carryover ?? existing?.carryover, false),
  };
}

function normalizeReconciliationPayload(body, householdId, existing = null) {
  const accountId = normalizeInteger(body?.accountId ?? existing?.accountId, 'Reconciliation account', { min: 1 });
  ensureLedgerAccountExists(accountId, 'Reconciliation account', householdId);
  const transactionSource = body?.transactionIds ?? existing?.transactionIds;
  const transactionIds = Array.isArray(transactionSource)
    ? [...new Set(transactionSource.map((value) => normalizeInteger(value, 'Transaction id', { min: 1 })))]
    : [];
  return {
    accountId,
    statementStartingDate: normalizeOptionalDate(body?.statementStartingDate ?? existing?.statementStartingDate),
    statementEndingDate: normalizeDate(body?.statementEndingDate ?? existing?.statementEndingDate, 'Statement ending date'),
    openingBalance: normalizeMoney(body?.openingBalance ?? existing?.openingBalance ?? 0, 'Opening balance'),
    closingBalance: normalizeMoney(body?.closingBalance ?? existing?.closingBalance ?? 0, 'Closing balance'),
    clearedDelta: normalizeMoney(body?.clearedDelta ?? existing?.clearedDelta ?? 0, 'Cleared delta'),
    difference: normalizeMoney(body?.difference ?? existing?.difference ?? 0, 'Difference'),
    transactionIds,
    notes: normalizeText(body?.notes ?? existing?.notes),
  };
}

function ensureLoanAccountExists(id, label, householdId) {
  const account = ensureAccountExists(id, label, householdId);
  assert(account.trackingType === 'loan', `${label} must be a loan account.`);
  return account;
}

function normalizeLoanPaymentPayload(body, householdId, existing = null) {
  const accountId = normalizeInteger(body?.accountId ?? existing?.accountId, 'Loan account', { min: 1 });
  ensureLoanAccountExists(accountId, 'Loan account', householdId);
  return {
    accountId,
    paymentDate: normalizeDate(body?.paymentDate ?? existing?.paymentDate, 'Payment date'),
    amount: normalizePositiveMoney(body?.amount ?? existing?.amount, 'Payment amount'),
    isScheduledInstallment: normalizeBoolean(body?.isScheduledInstallment ?? existing?.isScheduledInstallment, true),
    method: normalizeText(body?.method ?? existing?.method ?? 'ACH', 'ACH'),
    reference: normalizeText(body?.reference ?? existing?.reference),
    postedBy: normalizeText(body?.postedBy ?? existing?.postedBy ?? 'You', 'You'),
  };
}

function normalizeLoanDrawPayload(body, householdId, existing = null) {
  const accountId = normalizeInteger(body?.accountId ?? existing?.accountId, 'Loan account', { min: 1 });
  ensureLoanAccountExists(accountId, 'Loan account', householdId);
  return {
    accountId,
    drawDate: normalizeDate(body?.drawDate ?? existing?.drawDate, 'Draw date'),
    amount: normalizePositiveMoney(body?.amount ?? existing?.amount, 'Draw amount'),
    notes: normalizeText(body?.notes ?? existing?.notes),
  };
}

function normalizeLegacyLoanState(input) {
  const state = input?.state && typeof input.state === 'object' ? input.state : input;
  const safe = {
    loans: Array.isArray(state?.loans) ? state.loans : legacyLoanDefaultState.loans,
    payments: Array.isArray(state?.payments) ? state.payments : legacyLoanDefaultState.payments,
    draws: Array.isArray(state?.draws) ? state.draws : [],
    selectedId: state?.selectedId ?? legacyLoanDefaultState.selectedId,
    admin: {
      ...legacyLoanAdminDefaults,
      ...(state?.admin && typeof state.admin === 'object' ? state.admin : {}),
    },
  };
  if (!Array.isArray(safe.admin.frequencies)) {
    safe.admin.frequencies = legacyLoanAdminDefaults.frequencies;
  }
  if (safe.loans.length === 0) {
    safe.selectedId = null;
  } else if (!safe.loans.some((loan) => loan.id === safe.selectedId)) {
    safe.selectedId = safe.loans[0].id;
  }
  return safe;
}

function buildBootstrapPayload(user) {
  purgeExpiredArchivedHouseholds();
  const adminSettings = getAdminSettings(db, defaultAdminSettings);
  const resolved = ensureUserActiveHousehold(user);
  const activeHouseholdId = resolved.access?.household?.id ?? null;
  if (activeHouseholdId) {
    touchHouseholdActivity(db, activeHouseholdId);
  }
  const householdCards = resolved.households.map((access) => sanitizeHousehold(access.household, access));
  return {
    user: sanitizeUser(resolved.user || user),
    lookups: {
      ...adminSettings,
      accountColorPalette,
    },
    households: householdCards,
    activeHousehold: resolved.access ? sanitizeHousehold(resolved.access.household, resolved.access) : null,
    accounts: listAccounts(db, activeHouseholdId),
    transactions: listTransactions(db, activeHouseholdId),
    recurringRules: listRecurringRules(db, activeHouseholdId),
    recurringOverrides: listRecurringOverrides(db, activeHouseholdId),
    budgets: listBudgets(db, activeHouseholdId),
    budgetPreferences: activeHouseholdId ? getBudgetPreferences(db, activeHouseholdId) : { mode: 'tracking', groups: [] },
    bankConnections: activeHouseholdId ? listSimplefinConnections(db, activeHouseholdId).map(sanitizeSimplefinConnection) : [],
    bankSyncItems: activeHouseholdId ? listBankSyncItems(db, activeHouseholdId) : [],
    reconciliations: listReconciliations(db, activeHouseholdId),
    loanPayments: listLoanPayments(db, activeHouseholdId),
    loanDraws: listLoanDraws(db, activeHouseholdId),
  };
}

function getTransactionSignedAmountForAccount(transaction, accountId) {
  if (transaction.direction === 'income') {
    return transaction.accountId === accountId ? transaction.amount : 0;
  }
  if (transaction.direction === 'expense') {
    return transaction.accountId === accountId ? -transaction.amount : 0;
  }
  if (transaction.direction === 'transfer') {
    if (transaction.accountId === accountId) return -transaction.amount;
    if (transaction.toAccountId === accountId) return transaction.amount;
  }
  return 0;
}

if (!JWT_SECRET) {
  if (NODE_ENV === 'production') {
    console.error('JWT_SECRET not set. Refusing to start in production.');
    process.exit(1);
  }
  console.warn('JWT_SECRET not set. Using insecure default secret.');
}

ensureDefaultAdmin();
migrateLegacyDataIntoHouseholds();
purgeExpiredArchivedHouseholds();

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

installPasskeys(app, { db, requireAuth, setSessionCookie, secure: COOKIE_SECURE });

app.get('/api/auth/me', (req, res) => {
  const user = getUserFromRequest(req);
  if (!user) {
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const resolved = ensureUserActiveHousehold(user);
  return res.json({ user: sanitizeUser(resolved.user || user) });
});

app.post('/api/auth/login', async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const password = req.body?.password || '';
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }
  const user = getUserByUsernameLower(db, username.toLowerCase());
  if (!user || user.disabled) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  if (!user.password_hash) {
    return res.status(401).json({ error: 'This account uses Google sign-in.' });
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  setSessionCookie(res, user);
  const resolved = ensureUserActiveHousehold(user);
  return res.json({ user: sanitizeUser(resolved.user || user) });
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const username = normalizeUsername(req.body?.username);
    const password = req.body?.password || '';
    const inviteToken = normalizeText(req.body?.inviteToken);
    const profile = normalizeUserProfilePayload(req.body);
    if (!username) {
      return res.status(400).json({ error: 'Username is required.' });
    }
    if (password.length < PASSWORD_MIN_LENGTH) {
      return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.` });
    }
    const exists = getUserByUsernameLower(db, username.toLowerCase());
    if (exists) {
      return res.status(409).json({ error: 'Username already exists.' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    let user = createUser(db, {
      username,
      usernameLower: username.toLowerCase(),
      passwordHash,
      firstName: profile.firstName,
      lastName: profile.lastName,
      phone: profile.phone,
      gender: profile.gender,
      annualHouseholdIncome: profile.annualHouseholdIncome,
      role: 'Standard User',
      disabled: 0,
      activeHouseholdId: null,
    });

    if (inviteToken) {
      user = applyInviteToUser(user, inviteToken);
    } else {
      createOwnedHouseholdForUser(user, 'My Household');
      user = getUserById(db, user.id);
    }

    setSessionCookie(res, user);
    const resolved = ensureUserActiveHousehold(user);
    return res.status(201).json({ user: sanitizeUser(resolved.user || user) });
  } catch (error) {
    return sendError(res, error);
  }
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const profile = await verifyGoogleCredential(req.body?.credential);
    const inviteToken = normalizeText(req.body?.inviteToken);
    const emailLower = profile.email.toLowerCase();
    let user = getUserByGoogleSub(db, profile.googleSub)
      || getUserByEmailLower(db, emailLower)
      || getUserByUsernameLower(db, emailLower);

    if (user?.disabled) {
      return res.status(401).json({ error: 'This user is disabled.' });
    }

    if (user) {
      user = updateUser(db, {
        id: user.id,
        username: user.username,
        usernameLower: user.username_lower,
        firstName: user.first_name || profile.firstName,
        lastName: user.last_name || profile.lastName,
        phone: user.phone || '',
        gender: user.gender || 'Prefer not to say',
        annualHouseholdIncome: user.annual_household_income || '',
        email: user.email || profile.email,
        googleSub: user.google_sub || profile.googleSub,
        role: user.role,
        disabled: user.disabled,
        activeHouseholdId: user.active_household_id ?? null,
      });
    } else {
      const username = buildUniqueUsername(profile.email || profile.name || 'GoogleUser');
      user = createUser(db, {
        username,
        usernameLower: username.toLowerCase(),
        passwordHash: null,
        firstName: profile.firstName,
        lastName: profile.lastName,
        phone: '',
        gender: 'Prefer not to say',
        annualHouseholdIncome: '',
        email: profile.email,
        googleSub: profile.googleSub,
        role: 'Standard User',
        disabled: 0,
        activeHouseholdId: null,
      });
    }

    if (inviteToken) {
      user = applyInviteToUser(user, inviteToken);
    } else {
      user = ensureUserHasHousehold(user);
    }

    setSessionCookie(res, user);
    const resolved = ensureUserActiveHousehold(user);
    return res.json({ user: sanitizeUser(resolved.user || user) });
  } catch (error) {
    return sendError(res, error);
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.status(204).end();
});

app.get('/api/invites/:token', (req, res) => {
  try {
    const token = normalizeRequiredText(req.params.token, 'Invite token');
    const invite = getHouseholdInviteByTokenHash(db, hashInviteToken(token));
    if (!invite) {
      return res.status(404).json({ error: 'Invite link was not found.' });
    }
    if (invite.usedAt) {
      return res.status(410).json({ error: 'Invite link has already been used.' });
    }
    if (invite.expiresAt < new Date().toISOString()) {
      return res.status(410).json({ error: 'Invite link has expired.' });
    }
    const household = getHouseholdById(db, invite.householdId);
    assert(household, 'Household was not found.');
    return res.json({
      invite: {
        householdId: household.id,
        householdName: household.name,
        role: invite.role,
        expiresAt: invite.expiresAt,
      },
    });
  } catch (error) {
    return sendError(res, error);
  }
});

app.post('/api/invites/:token/accept', requireAuth, (req, res) => {
  try {
    const token = normalizeRequiredText(req.params.token, 'Invite token');
    const invite = getHouseholdInviteByTokenHash(db, hashInviteToken(token));
    assert(invite, 'Invite link was not found.');
    assert(!invite.usedAt, 'Invite link has already been used.');
    assert(invite.expiresAt >= new Date().toISOString(), 'Invite link has expired.');
    const existingMembership = getHouseholdMembership(db, invite.householdId, req.user.id);
    if (existingMembership) {
      updateHouseholdMember(db, existingMembership.id, {
        ...existingMembership,
        role: invite.role,
      });
    } else {
      createHouseholdMember(db, {
        householdId: invite.householdId,
        userId: req.user.id,
        role: invite.role,
      });
    }
    updateHouseholdInvite(db, invite.id, {
      ...invite,
      usedAt: new Date().toISOString(),
      usedByUserId: req.user.id,
    });
    const user = setUserActiveHousehold(db, { id: req.user.id, householdId: invite.householdId });
    return res.json(buildBootstrapPayload(user));
  } catch (error) {
    return sendError(res, error);
  }
});

app.get('/api/bootstrap', requireAuth, (req, res) => {
  res.json(buildBootstrapPayload(req.user));
});

app.post('/api/households', requireAuth, (req, res) => {
  try {
    const name = normalizeRequiredText(req.body?.name ?? 'My Household', 'Household name');
    const household = createHousehold(db, {
      name,
      createdByUserId: req.user.id,
    });
    createHouseholdMember(db, {
      householdId: household.id,
      userId: req.user.id,
      role: 'Owner',
    });
    const user = setUserActiveHousehold(db, { id: req.user.id, householdId: household.id });
    res.status(201).json({
      household: sanitizeHousehold(household, getHouseholdAccess(user, household.id)),
      user: sanitizeUser(user),
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/households/active', requireAuth, (req, res) => {
  try {
    const householdId = normalizeInteger(req.body?.householdId, 'Household', { min: 1 });
    const membership = getHouseholdMembership(db, householdId, req.user.id);
    if (!membership) {
      return res.status(403).json({ error: 'That household is not available to this user.' });
    }
    const user = setUserActiveHousehold(db, { id: req.user.id, householdId });
    res.json(buildBootstrapPayload(user));
  } catch (error) {
    sendError(res, error);
  }
});

app.put('/api/households/:id', requireAuth, (req, res) => {
  try {
    const householdId = normalizeInteger(req.params.id, 'Household id', { min: 1 });
    assertHouseholdManageAccess(req.user, householdId);
    const existing = getHouseholdById(db, householdId);
    assert(existing, 'Household not found.');
    const household = updateHousehold(db, householdId, {
      ...existing,
      name: normalizeRequiredText(req.body?.name ?? existing.name, 'Household name'),
    });
    res.json({ household: sanitizeHousehold(household, getHouseholdAccess(req.user, householdId)) });
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/households/:id/members', requireAuth, (req, res) => {
  try {
    const householdId = normalizeInteger(req.params.id, 'Household id', { min: 1 });
    const access = assertHouseholdReadAccess(req.user, householdId);
    const members = listHouseholdMembers(db, householdId)
      .map(sanitizeHouseholdMember)
      .filter(Boolean);
    const invites = listHouseholdInvites(db, householdId)
      .filter((invite) => !invite.usedAt && invite.expiresAt >= new Date().toISOString())
      .map((invite) => sanitizeHouseholdInvite(invite));
    res.json({
      household: sanitizeHousehold(access.household, access),
      members,
      invites,
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/households/:id/invites', requireAuth, (req, res) => {
  try {
    const householdId = normalizeInteger(req.params.id, 'Household id', { min: 1 });
    assertHouseholdManageAccess(req.user, householdId);
    const role = normalizeHouseholdRole(req.body?.role ?? 'Member');
    const token = createInviteToken();
    const expiresAt = new Date(Date.now() + HOUSEHOLD_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const invite = createHouseholdInvite(db, {
      householdId,
      tokenHash: hashInviteToken(token),
      role,
      expiresAt,
      createdByUserId: req.user.id,
      usedAt: null,
      usedByUserId: null,
    });
    res.status(201).json({
      invite: sanitizeHouseholdInvite({ ...invite, token }, req),
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/households/:id/members', requireAuth, (req, res) => {
  try {
    const householdId = normalizeInteger(req.params.id, 'Household id', { min: 1 });
    assert(req.user.role === 'Admin', 'Only an admin can assign existing users to a household directly.');
    assert(getHouseholdById(db, householdId), 'Household not found.');
    const userId = normalizeInteger(req.body?.userId, 'User', { min: 1 });
    const role = normalizeHouseholdRole(req.body?.role ?? 'Member');
    const user = getUserById(db, userId);
    assert(user, 'User not found.');
    const existing = getHouseholdMembership(db, householdId, userId);
    if (existing) {
      const updated = updateHouseholdMember(db, existing.id, {
        ...existing,
        role,
      });
      return res.json({ member: sanitizeHouseholdMember(updated) });
    }
    const member = createHouseholdMember(db, {
      householdId,
      userId,
      role,
    });
    return res.status(201).json({ member: sanitizeHouseholdMember(member) });
  } catch (error) {
    return sendError(res, error);
  }
});

app.post('/api/households/:id/leave', requireAuth, (req, res) => {
  try {
    const householdId = normalizeInteger(req.params.id, 'Household id', { min: 1 });
    const household = getHouseholdById(db, householdId);
    assert(household, 'Household not found.');
    assert(!household.archivedAt, 'Archived households cannot be changed.');
    const membership = getHouseholdMembership(db, householdId, req.user.id);
    assert(membership, 'You are not a member of that household.');
    if (membership.role === 'Owner') {
      assert(countHouseholdOwners(db, householdId, membership.id) > 0, 'Assign another owner or archive the household instead.');
    }
    deleteHouseholdMember(db, membership.id);
    if (req.user.active_household_id === householdId) {
      setUserActiveHousehold(db, { id: req.user.id, householdId: null });
    }
    return res.status(204).end();
  } catch (error) {
    return sendError(res, error);
  }
});

app.post('/api/households/:id/archive', requireAuth, (req, res) => {
  try {
    const householdId = normalizeInteger(req.params.id, 'Household id', { min: 1 });
    const household = getHouseholdById(db, householdId);
    assert(household, 'Household not found.');
    assert(!household.archivedAt, 'Household is already archived.');
    assert(normalizeBoolean(req.body?.confirmArchive, false), 'Archive confirmation is required.');
    assert(normalizeBoolean(req.body?.acknowledgePermanentDelete, false), 'You must acknowledge permanent deletion.');
    if (req.user.role === 'Admin') {
      archiveHousehold(db, householdId, {
        archivedAt: new Date().toISOString(),
        archivedByUserId: req.user.id,
        purgeAfter: daysFromNowIso(HOUSEHOLD_ARCHIVE_RETENTION_DAYS),
      });
    } else {
      const access = assertHouseholdManageAccess(req.user, householdId);
      assert(access.membership?.role === 'Owner', 'Only the household owner can archive this household.');
      assert(countHouseholdOwners(db, householdId) <= 1, 'Archive the household only after ownership is reduced to a single owner.');
      archiveHousehold(db, householdId, {
        archivedAt: new Date().toISOString(),
        archivedByUserId: req.user.id,
        purgeAfter: daysFromNowIso(HOUSEHOLD_ARCHIVE_RETENTION_DAYS),
      });
    }
    listHouseholdMembers(db, householdId).forEach((member) => {
      const user = getUserById(db, member.userId);
      if (user?.active_household_id === householdId) {
        setUserActiveHousehold(db, { id: user.id, householdId: null });
      }
    });
    return res.status(204).end();
  } catch (error) {
    return sendError(res, error);
  }
});

app.put('/api/household-members/:id', requireAuth, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Member id', { min: 1 });
    const existing = getHouseholdMemberById(db, id);
    assert(existing, 'Household member not found.');
    assertHouseholdManageAccess(req.user, existing.householdId);
    const role = normalizeHouseholdRole(req.body?.role ?? existing.role);
    if (existing.role === 'Owner' && role !== 'Owner') {
      assert(countHouseholdOwners(db, existing.householdId, existing.id) > 0, 'Keep at least one household owner assigned.');
    }
    const updated = updateHouseholdMember(db, id, {
      ...existing,
      role,
    });
    res.json({ member: sanitizeHouseholdMember(updated) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete('/api/household-members/:id', requireAuth, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Member id', { min: 1 });
    const existing = getHouseholdMemberById(db, id);
    assert(existing, 'Household member not found.');
    assertHouseholdManageAccess(req.user, existing.householdId);
    if (existing.role === 'Owner') {
      assert(countHouseholdOwners(db, existing.householdId, existing.id) > 0, 'Keep at least one household owner assigned.');
    }
    deleteHouseholdMember(db, id);
    if (req.user.id === existing.userId) {
      setUserActiveHousehold(db, { id: existing.userId, householdId: null });
    }
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/admin/households', requireAdmin, (req, res) => {
  try {
    purgeExpiredArchivedHouseholds();
    const households = listHouseholds(db).map((household) => sanitizeAdminHouseholdRow(household, req.user.id));
    return res.json({
      households,
      lookups: {
        genderOptions: GENDER_OPTIONS,
        incomeBrackets: INCOME_BRACKETS,
      },
    });
  } catch (error) {
    return sendError(res, error);
  }
});

app.post('/api/admin/households/:id/restore', requireAdmin, (req, res) => {
  try {
    const householdId = normalizeInteger(req.params.id, 'Household id', { min: 1 });
    const household = getHouseholdById(db, householdId);
    assert(household, 'Household not found.');
    assert(household.archivedAt, 'Household is not archived.');
    const restored = restoreHousehold(db, householdId);
    return res.json({ household: sanitizeAdminHouseholdRow(restored, req.user.id) });
  } catch (error) {
    return sendError(res, error);
  }
});

app.get('/api/legacy-loans/state', requireAuth, requireActiveHousehold, (req, res) => {
  res.json({ state: getLegacyLoanState(db, req.activeHouseholdAccess.household.id, legacyLoanDefaultState) });
});

app.put('/api/legacy-loans/state', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const current = getLegacyLoanState(db, householdId, legacyLoanDefaultState);
    const input = req.body?.state || req.body;
    if (input.householdId !== householdId || (input.archiveVersion ?? 0) !== (current.archiveVersion ?? 0)) {
      return res.status(409).json({ error: 'The household or deleted loans changed. Reload Loans before saving.' });
    }
    const state = normalizeLegacyLoanState(input);
    const archived = current.deletedLoans || [];
    const ids = new Set(state.loans.map((loan) => loan.id));
    if (ids.size !== state.loans.length || current.loans.some((loan) => !ids.has(loan.id))
      || archived.some(({ loan }) => ids.has(loan.id) || state.payments.some((p) => p.LoanRef === loan.id) || state.draws.some((d) => d.LoanRef === loan.id))) {
      return res.status(409).json({ error: 'The loan list changed. Reload Loans before saving.' });
    }
    state.deletedLoans = archived;
    state.archiveVersion = current.archiveVersion || 0;
    res.json({ state: saveLegacyLoanState(db, householdId, state) });
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/legacy-loans/archive', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const { action, id, deletionId, loanId } = req.body || {};
    assert(req.body?.householdId === householdId, 'The active household changed.');
    assert(['delete', 'restore', 'undo'].includes(action), 'Invalid loan action.');
    const state = getLegacyLoanState(db, householdId, legacyLoanDefaultState);
    state.deletedLoans ??= [];
    state.draws ??= [];
    let undo;
    if (action === 'delete') {
      const loan = state.loans.find((item) => item.id === id && item.LoanID === loanId);
      if (!loan || (state.archiveVersion || 0) !== req.body.archiveVersion) {
        return res.status(409).json({ error: 'This loan changed. Reload Loans before deleting.' });
      }
      const deletedAt = Date.now();
      const token = crypto.randomUUID();
      state.deletedLoans.push({
        loan, deletedAt, deletionId: token, deletedBy: req.user.id,
        payments: state.payments.filter((p) => p.LoanRef === id),
        draws: state.draws.filter((d) => d.LoanRef === id),
      });
      state.loans = state.loans.filter((item) => item.id !== id);
      state.payments = state.payments.filter((p) => p.LoanRef !== id);
      state.draws = state.draws.filter((d) => d.LoanRef !== id);
      if (state.selectedId === id) state.selectedId = state.loans[0]?.id ?? null;
      undo = { token, expiresAt: deletedAt + 30000 };
    } else {
      const item = state.deletedLoans.find((entry) => entry.loan.id === id && entry.deletionId === deletionId);
      if (!item || (action === 'undo' && (item.deletedBy !== req.user.id || Date.now() >= item.deletedAt + 30000))) {
        return res.status(409).json({ error: 'This action is no longer available. Check Deleted loans.' });
      }
      if (state.loans.some((loan) => loan.id === id || loan.LoanID === item.loan.LoanID)
        || item.payments.some((p) => state.payments.some((other) => other.id === p.id))
        || item.draws.some((d) => state.draws.some((other) => other.id === d.id))) {
        return res.status(409).json({ error: 'A loan or payment ID is already in use.' });
      }
      state.loans.push(item.loan);
      state.payments.push(...item.payments);
      state.draws.push(...item.draws);
      state.selectedId = id;
      state.deletedLoans = state.deletedLoans.filter((entry) => entry !== item);
    }
    state.archiveVersion = (state.archiveVersion || 0) + 1;
    res.json({ state: saveLegacyLoanState(db, householdId, state), undo });
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/accounts', requireAuth, requireActiveHousehold, (req, res) => {
  res.json({ accounts: listAccounts(db, req.activeHouseholdAccess.household.id) });
});

app.post('/api/accounts', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const account = normalizeAccountPayload(req.body);
    if (account.creditDetails?.paymentAccountId) ensureCashAccountExists(account.creditDetails.paymentAccountId, 'Payment account', req.activeHouseholdAccess.household.id);
    res.status(201).json({
      account: createAccount(db, {
        ...account,
        householdId: req.activeHouseholdAccess.household.id,
      }),
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.put('/api/accounts/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Account id', { min: 1 });
    const householdId = req.activeHouseholdAccess.household.id;
    const existing = getAccountById(db, id, householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    const account = normalizeAccountPayload(req.body, existing);
    if (account.creditDetails?.paymentAccountId) ensureCashAccountExists(account.creditDetails.paymentAccountId, 'Payment account', householdId);
    if (account.trackingType === 'credit') assert(!listTransactions(db, householdId).some((item) => (item.accountId === id || item.toAccountId === id) && item.date < account.openingBalanceDate), 'Opening date cannot be after an existing card transaction.');
    if (account.trackingType === 'credit') assert(!listRecurringRules(db, householdId).some((item) => (item.accountId === id || item.toAccountId === id) && item.startsOn < account.openingBalanceDate), 'Opening date cannot be after an existing card recurring rule.');
    if (account.trackingType === 'credit') assert(!listRecurringOverrides(db, householdId).some((item) => (item.accountId === id || item.toAccountId === id) && item.occurrenceDate < account.openingBalanceDate), 'Opening date cannot be after an existing card occurrence.');
    res.json({ account: updateAccount(db, id, account) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete('/api/accounts/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Account id', { min: 1 });
    const householdId = req.activeHouseholdAccess.household.id;
    const existing = getAccountById(db, id, householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    const usage = getAccountUsage(db, id, householdId);
    if (usage.transactions || usage.recurringRules || usage.recurringOverrides || usage.reconciliations || usage.loanPayments || usage.loanDraws || usage.creditPaymentAccounts) {
      return res.status(409).json({
        error: 'This account is already referenced. Archive it instead of deleting it.',
      });
    }
    deleteAccount(db, id);
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/transactions', requireAuth, requireActiveHousehold, (req, res) => {
  res.json({ transactions: listTransactions(db, req.activeHouseholdAccess.household.id) });
});

app.post('/api/transactions', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const transaction = normalizeTransactionPayload(req.body, householdId);
    res.status(201).json({ transaction: createTransaction(db, { ...transaction, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/transactions/bulk', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    assert(Array.isArray(req.body?.transactions) && req.body.transactions.length > 0, 'At least one transaction is required.');
    const householdId = req.activeHouseholdAccess.household.id;
    const transactions = req.body.transactions.map((item) => normalizeTransactionPayload(item, householdId));
    const created = transactions.map((transaction) => createTransaction(db, { ...transaction, householdId }));
    res.status(201).json({ transactions: created });
  } catch (error) {
    sendError(res, error);
  }
});

app.put('/api/transactions/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Transaction id', { min: 1 });
    const householdId = req.activeHouseholdAccess.household.id;
    const existing = getTransactionById(db, id, householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Transaction not found.' });
    }
    const transaction = normalizeTransactionPayload(req.body, householdId, existing);
    res.json({ transaction: updateTransaction(db, id, { ...transaction, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/transactions/:id/delete-options', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  const householdId = req.activeHouseholdAccess.household.id;
  const transaction = getTransactionById(db, req.params.id, householdId);
  if (!transaction) return res.status(404).json({ error: 'Transaction not found.' });
  return res.json({ canUndo: canUndoTransactionDelete(db, transaction) });
});

app.delete('/api/transactions/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Transaction id', { min: 1 });
    const existing = getTransactionById(db, id, req.activeHouseholdAccess.household.id);
    if (!existing) {
      return res.status(404).json({ error: 'Transaction not found.' });
    }
    const householdId = req.activeHouseholdAccess.household.id;
    if (req.query.undo === '1') {
      if (!canUndoTransactionDelete(db, existing)) {
        return res.status(409).json({ error: 'This transaction now has dependencies. Review the deletion again before continuing.' });
      }
      deleteTransaction(db, id);
      return res.json({ undo: registerTransactionUndo(existing, req.user.id) });
    }
    if (db.state.plaidImportItems.some((item) => item.householdId === householdId && item.matchedTransactionId === id)) deletePlaidLinkedTransaction(db, householdId, id);
    else deleteTransaction(db, id);
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/transactions/:id/undo-delete', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const transactionId = normalizeInteger(req.params.id, 'Transaction id', { min: 1 });
    const transaction = undoTransactionDelete(db, {
      token: req.body?.token, transactionId,
      householdId: req.activeHouseholdAccess.household.id, userId: req.user.id,
    });
    if (!transaction) return res.status(409).json({ error: 'Undo is no longer available for this transaction.' });
    return res.json({ transaction });
  } catch (error) {
    return sendError(res, error);
  }
});

function parseSimplefinAccessUrl(raw) {
  const accessUrl = new URL(String(raw || ''));
  assert(accessUrl.protocol === 'https:' && /(^|\.)simplefin\.org$/i.test(accessUrl.hostname), 'SimpleFIN returned an unsupported access URL.');
  assert(accessUrl.username && accessUrl.password, 'SimpleFIN access URL is missing credentials.');
  return accessUrl;
}

function encryptBankSecret(value) {
  const key = crypto.createHash('sha256').update(JWT_SECRET || FALLBACK_JWT_SECRET).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${encrypted.toString('base64')}`;
}

function decryptBankSecret(value) {
  const [ivText, tagText, encryptedText] = String(value || '').split('.');
  assert(ivText && tagText && encryptedText, 'Bank connection credentials are unavailable. Reconnect SimpleFIN.');
  const key = crypto.createHash('sha256').update(JWT_SECRET || FALLBACK_JWT_SECRET).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64')), decipher.final()]).toString('utf8');
}

async function simplefinAccounts(accessUrl) {
  const parsed = parseSimplefinAccessUrl(accessUrl);
  const username = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  parsed.username = '';
  parsed.password = '';
  parsed.pathname = `${parsed.pathname.replace(/\/$/, '')}/accounts`;
  const response = await fetch(parsed, {
    headers: { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` },
    redirect: 'error',
  });
  if (!response.ok) throw new Error(response.status === 403
    ? 'SimpleFIN could not authenticate this connection. Reconnect it with a fresh setup token.'
    : `SimpleFIN request failed (${response.status}).`);
  const payload = await response.json();
  if (!Array.isArray(payload.accounts)) throw new Error('SimpleFIN returned an invalid accounts response.');
  if (payload.accounts.length === 0 && payload.errlist?.length) {
    throw new Error('SimpleFIN could not retrieve accounts. Check the institution connection in SimpleFIN Bridge.');
  }
  return payload;
}

function businessDayDistance(left, right) {
  const start = new Date(`${left}T00:00:00Z`);
  const end = new Date(`${right}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return Infinity;
  const direction = start <= end ? 1 : -1;
  let distance = 0;
  for (let day = new Date(start); day.getTime() !== end.getTime(); day.setUTCDate(day.getUTCDate() + direction)) {
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) distance += 1;
    if (distance > 3) return distance;
  }
  return distance;
}

app.get('/api/budget/preferences', requireAuth, requireActiveHousehold, (req, res) => {
  res.json({ preferences: getBudgetPreferences(db, req.activeHouseholdAccess.household.id) });
});

app.put('/api/budget/preferences', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const mode = req.body?.mode === 'envelope' ? 'envelope' : 'tracking';
    const groups = Array.isArray(req.body?.groups)
      ? [...new Set(req.body.groups.map((group) => String(group || '').trim()).filter(Boolean))].slice(0, 100)
      : [];
    const current = getBudgetPreferences(db, req.activeHouseholdAccess.household.id);
    const list = (key) => Array.isArray(req.body?.[key])
      ? [...new Set(req.body[key].map((value) => String(value || '').trim()).filter(Boolean))].slice(0, 1000)
      : (current[key] || []);
    const preferences = saveBudgetPreferences(db, req.activeHouseholdAccess.household.id, { mode, groups, hiddenGroups: list('hiddenGroups'), hiddenCategories: list('hiddenCategories'), categoryOrder: list('categoryOrder') });
    res.json({ preferences });
  } catch (error) { sendError(res, error); }
});

app.post('/api/budget/structure', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const kind = req.body?.kind;
    const action = req.body?.action;
    assert(['group', 'category'].includes(kind) && ['rename', 'delete', 'retype'].includes(action) && !(kind === 'group' && action === 'retype'), 'Invalid budget operation.');
    const name = normalizeRequiredText(req.body?.name, 'Name');
    const newName = action === 'rename' ? normalizeRequiredText(req.body?.newName, 'New name') : '';
    assert(name.length <= 120 && newName.length <= 120, 'Name is too long.');
    const direction = kind === 'category' ? normalizeBudgetDirection(req.body?.direction) : 'expense';
    const categories = kind === 'group' && Array.isArray(req.body?.categories) ? req.body.categories.map((item) => normalizeRequiredText(item, 'Category')).slice(0, 1000) : [];
    const householdId = req.activeHouseholdAccess.household.id;
    const newDirection = action === 'retype' ? normalizeBudgetDirection(req.body?.newDirection) : undefined;
    editBudgetStructure(db, householdId, { kind, action, name, newName, direction, newDirection, categories });
    res.json({ budgets: listBudgets(db, householdId), preferences: getBudgetPreferences(db, householdId) });
  } catch (error) { sendError(res, error); }
});

const plaidSyncsInProgress = new Set();
const plaidExchangesInProgress = new Set();
function plaidSafety(config) {
  const livePath = path.resolve(__dirname, '..', 'data', 'budget-app.json').toLowerCase();
  const configuredPath = path.resolve(DB_PATH).toLowerCase();
  const sandboxIsolated = process.env.PLAID_SANDBOX_ISOLATED === 'true' && configuredPath !== livePath;
  return { configured: Boolean(config.clientId && config.secret && config.key.length >= 32), environment: config.environment, sandboxIsolated, enabled: config.environment === 'sandbox' ? sandboxIsolated : process.env.PLAID_PRODUCTION_ENABLED === 'true' };
}
function plaidForRequest() {
  const config = plaidConfig();
  ensurePlaidConfigured(config);
  assert(plaidSafety(config).enabled, config.environment === 'sandbox' ? 'Sandbox imports require an isolated database and PLAID_SANDBOX_ISOLATED=true.' : 'Plaid Production is disabled on this server.');
  return config;
}
function plaidAccounts(accounts) {
  return (accounts || []).filter((account) => account.type === 'depository' || account.type === 'credit').map((account) => ({ id: account.account_id, name: account.name || 'Account', mask: account.mask || '', type: account.type, subtype: account.subtype || '' }));
}
app.get('/api/bank/plaid', requireAuth, requireActiveHousehold, (req, res) => {
  try {
    const config = plaidConfig();
    const householdId = req.activeHouseholdAccess.household.id;
    res.json({ ...plaidSafety(config), connections: listPlaidConnections(db, householdId, config.environment), items: listPlaidItems(db, householdId, config.environment) });
  } catch (error) { sendError(res, error); }
});
app.post('/api/bank/plaid/:id/recurring', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  try {
    const config = plaidForRequest(); const householdId = req.activeHouseholdAccess.household.id;
    const connection = getPlaidConnection(db, householdId, req.params.id);
    assert(connection.environment === config.environment && !connection.disconnected, 'This connection is disconnected or belongs to another environment.');
    let result;
    try { result = await plaidRequest(config, '/transactions/recurring/get', { access_token: decryptPlaidToken(connection.accessTokenEncrypted, config) }); }
    catch (error) {
      const failure = new Error(error.code === 'PRODUCT_NOT_READY' ? 'Plaid is still preparing transaction history. Try again later.' : `Could not get recurring suggestions${error.code ? ` (${error.code})` : ''}. Check that the Plaid Recurring Transactions add-on is enabled for your account.`);
      failure.status = 502;
      throw failure;
    }
    const streams = [...(result.inflow_streams || []).map((item) => ({ item, direction: 'income' })), ...(result.outflow_streams || []).map((item) => ({ item, direction: 'expense' }))].filter(({ item }) => item.stream_id && Number(connection.mappings?.[item.account_id])).map(({ item, direction }) => ({ streamId: item.stream_id, externalAccountId: item.account_id, direction, description: String(item.description || item.merchant_name || 'Recurring transaction').slice(0, 250), firstDate: item.first_date || '', lastDate: item.last_date || '', nextDate: item.predicted_next_date || '', frequency: item.frequency || 'UNKNOWN', amount: Math.abs(Number(item.last_amount?.amount ?? item.average_amount?.amount) || 0), category: item.personal_finance_category?.primary || '', transactionIds: Array.isArray(item.transaction_ids) ? item.transaction_ids : [], isActive: item.is_active !== false }));
    res.json(savePlaidRecurringStreams(db, householdId, connection.id, streams));
  } catch (error) { sendError(res, error); }
});
app.post('/api/bank/plaid/:id/recurring/workflow', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const config = plaidForRequest(); const householdId = req.activeHouseholdAccess.household.id;
    const connection = getPlaidConnection(db, householdId, req.params.id);
    assert(connection.environment === config.environment && !connection.disconnected, 'This connection is disconnected or belongs to another environment.');
    res.json(setPlaidRecurringWorkflow(db, householdId, connection.id, String(req.body?.streamId || ''), req.body?.workflow));
  } catch (error) { sendError(res, error); }
});
app.post('/api/bank/plaid/link-token', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  try {
    const config = plaidForRequest();
    const payload = { user: { client_user_id: `cashmap-${req.activeHouseholdAccess.household.id}-${req.user.id}` }, client_name: 'CashMap', products: ['transactions'], country_codes: ['US'], language: 'en' };
    if (config.redirectUri) payload.redirect_uri = config.redirectUri;
    const result = await plaidRequest(config, '/link/token/create', payload);
    res.json({ linkToken: result.link_token, expiration: result.expiration, environment: config.environment });
  } catch (error) { sendError(res, error); }
});
app.post('/api/bank/plaid/exchange', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  let lockKey; let acquired = false;
  try {
    const config = plaidForRequest();
    const token = String(req.body?.publicToken || '');
    assert(token.startsWith(`public-${config.environment}-`) && token.length < 512, 'The Link token does not match this Plaid environment.');
    const householdId = req.activeHouseholdAccess.household.id;
    const institutionId = String(req.body?.institutionId || '');
    lockKey = `${householdId}:${config.environment}`;
    assert(!plaidExchangesInProgress.has(lockKey), 'Another bank connection is being added. Try again shortly.');
    plaidExchangesInProgress.add(lockKey); acquired = true;
    assertPlaidInstitutionAvailable(db, householdId, config.environment, institutionId);
    const result = await plaidRequest(config, '/item/public_token/exchange', { public_token: token });
    const connection = createPlaidConnection(db, { householdId, institutionId, environment: config.environment, itemId: result.item_id, accessTokenEncrypted: encryptPlaidToken(result.access_token, config), name: normalizeText(req.body?.name, 'Plaid connection').slice(0, 120), accounts: [] });
    try {
      const response = await plaidRequest(config, '/accounts/get', { access_token: result.access_token });
      updatePlaidConnection(db, householdId, connection.id, { accounts: plaidAccounts(response.accounts) });
    } catch { /* The encrypted Item remains saved and can be refreshed later. */ }
    res.status(201).json({ connectionId: connection.id });
  } catch (error) { sendError(res, error); }
  finally { if (acquired) plaidExchangesInProgress.delete(lockKey); }
});
app.post('/api/bank/plaid/:id/accounts', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  try {
    const config = plaidForRequest(); const householdId = req.activeHouseholdAccess.household.id;
    const connection = getPlaidConnection(db, householdId, req.params.id);
    assert(connection.environment === config.environment && !connection.disconnected, 'This connection belongs to another environment or is disconnected.');
    const result = await plaidRequest(config, '/accounts/get', { access_token: decryptPlaidToken(connection.accessTokenEncrypted, config) });
    updatePlaidConnection(db, householdId, connection.id, { accounts: plaidAccounts(result.accounts) });
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});
app.put('/api/bank/plaid/:id/mappings', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const config = plaidForRequest(); const householdId = req.activeHouseholdAccess.household.id;
    const connection = getPlaidConnection(db, householdId, req.params.id);
    assert(connection.environment === config.environment && !connection.disconnected, 'This connection belongs to another environment or is disconnected.');
    const mappings = {};
    for (const [key, value] of Object.entries(req.body?.mappings || {})) if (value) mappings[key] = normalizeInteger(value, 'Account', { min: 1 });
    res.json(updatePlaidMappings(db, householdId, connection.id, mappings));
  } catch (error) { sendError(res, error); }
});
async function syncPlaidConnection(config, householdId, connectionId) {
  const connection = getPlaidConnection(db, householdId, connectionId);
  assert(connection.environment === config.environment && !connection.disconnected, 'This connection belongs to another environment or is disconnected.');
  const lockKey = `${householdId}:${connection.id}`;
  assert(!plaidSyncsInProgress.has(lockKey), 'A sync is already running.');
  plaidSyncsInProgress.add(lockKey);
  try {
    const mapped = Object.entries(connection.mappings || {}).filter(([, localId]) => Number(localId));
    assert(mapped.length > 0, 'Map at least one account before syncing.');
    const accessToken = decryptPlaidToken(connection.accessTokenEncrypted, config);
    const totals = { count:0, removed:0, accounts:0 };
    for (const [externalId, localId] of mapped) {
      const cursor = connection.accountCursors?.[externalId] || '';
      try {
        const updates = await readPlaidUpdates(config, accessToken, cursor, plaidRequest, externalId);
        const result = applyPlaidUpdates(db, householdId, connection.id, cursor, updates, { externalId, localId });
        totals.count += result.count; totals.removed += result.removed; totals.accounts += 1;
      } catch (error) {
        console.error('Plaid account sync failed:', error.code || error.message);
        const failure = new Error(`Sync stopped after ${totals.accounts} account(s). Completed accounts were saved; retry is safe. Check the bank connection or server logs if the problem persists.`);
        failure.status = 502;
        throw failure;
      }
    }
    updatePlaidConnection(db, householdId, connection.id, { lastAutoSyncError: null });
    return totals;
  } finally { plaidSyncsInProgress.delete(lockKey); }
}

app.post('/api/bank/plaid/sync-daily', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    assert(Number(req.body?.householdId) === householdId, 'The active household changed. Reload before syncing.');
    const config = plaidConfig();
    if (!plaidSafety(config).configured || !plaidSafety(config).enabled) return res.json({ attempted:0, succeeded:0, failed:0, skipped:0 });
    const connections = listPlaidConnections(db, householdId, config.environment);
    const result = await syncDailyConnections({
      connections,
      getCurrent: (connection) => getPlaidConnection(db, householdId, connection.id),
      isRunning: (connection) => plaidSyncsInProgress.has(`${householdId}:${connection.id}`),
      markAttempt: (connection, day) => updatePlaidConnection(db, householdId, connection.id, { lastAutoSyncDay:day, lastAutoSyncError:null }),
      sync: (connection) => syncPlaidConnection(config, householdId, connection.id),
      markSuccess: (connection) => updatePlaidConnection(db, householdId, connection.id, { lastAutoSyncError:null }),
      markFailure: (connection) => updatePlaidConnection(db, householdId, connection.id, { lastAutoSyncError:'Automatic transaction sync failed. Use Get transactions to retry.' }),
    });
    res.json(result);
  } catch (error) { sendError(res, error); }
});

app.post('/api/bank/plaid/sync-all', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    assert(Number(req.body?.householdId) === householdId, 'The active household changed. Reload before syncing.');
    const config = plaidForRequest();
    const connections = listPlaidConnections(db, householdId, config.environment)
      .filter((connection) => !connection.disconnected && Object.values(connection.mappings || {}).some(Boolean));
    const result = { succeeded: 0, accounts: 0, failed: [] };
    for (const connection of connections) {
      try {
        const synced = await syncPlaidConnection(config, householdId, connection.id);
        result.succeeded += 1;
        result.accounts += synced.accounts;
      } catch (error) {
        result.failed.push({ name: connection.name, message: error.message });
      }
    }
    res.json(result);
  } catch (error) { sendError(res, error); }
});

app.post('/api/bank/plaid/:id/sync', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  try {
    const config = plaidForRequest();
    res.json(await syncPlaidConnection(config, req.activeHouseholdAccess.household.id, req.params.id));
  } catch (error) { sendError(res, error); }
});
app.post('/api/bank/plaid/:id/review/:itemId', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const config = plaidForRequest(); const householdId = req.activeHouseholdAccess.household.id;
    const connection = getPlaidConnection(db, householdId, req.params.id);
    assert(connection.environment === config.environment && !connection.disconnected, 'This connection belongs to another environment or is disconnected.');
    res.json(resolvePlaidItem(db, householdId, connection.id, req.params.itemId, req.body?.action, req.body));
  } catch (error) { sendError(res, error); }
});
app.post('/api/bank/plaid/:id/disconnect', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  try {
    const config = plaidForRequest(); const householdId = req.activeHouseholdAccess.household.id;
    const connection = getPlaidConnection(db, householdId, req.params.id);
    assert(connection.environment === config.environment && !connection.disconnected, 'This connection belongs to another environment or is disconnected.');
    await plaidRequest(config, '/item/remove', { access_token: decryptPlaidToken(connection.accessTokenEncrypted, config) });
    updatePlaidConnection(db, householdId, connection.id, { disconnected: true, accessTokenEncrypted: '' });
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});

app.get('/api/bank/simplefin', requireAuth, requireActiveHousehold, (req, res) => {
  const householdId = req.activeHouseholdAccess.household.id;
  res.json({
    connections: listSimplefinConnections(db, householdId).map(sanitizeSimplefinConnection),
    reviewItems: listBankSyncItems(db, householdId),
  });
});

app.post('/api/bank/simplefin/connect', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  try {
    const token = String(req.body?.setupToken || '').trim();
    assert(token.length > 0 && token.length < 2048, 'Paste a valid SimpleFIN setup token.');
    let claimUrl;
    try { claimUrl = new URL(Buffer.from(token, 'base64').toString('utf8')); }
    catch { throw new Error('The SimpleFIN setup token is not valid base64 URL data.'); }
    assert(claimUrl.protocol === 'https:' && /(^|\.)simplefin\.org$/i.test(claimUrl.hostname), 'SimpleFIN setup token must point to an HTTPS SimpleFIN server.');
    const response = await fetch(claimUrl, { method: 'POST', redirect: 'error' });
    if (!response.ok) throw new Error(response.status === 403
      ? 'SimpleFIN rejected this setup token. It may have expired or already been claimed; create a new token in SimpleFIN Bridge.'
      : `SimpleFIN setup claim failed (${response.status}).`);
    const accessUrl = (await response.text()).trim();
    const { accounts, connections = [] } = await simplefinAccounts(accessUrl);
    const connection = saveSimplefinConnection(db, {
      householdId: req.activeHouseholdAccess.household.id,
      accessUrlEncrypted: encryptBankSecret(accessUrl),
      name: normalizeText(req.body?.name, 'SimpleFIN connection'),
      mappings: {},
      accounts: accounts.map((account) => ({
        id: `${account.conn_id}:${account.id}`,
        name: normalizeText(account.name, 'Bank account'),
        institution: normalizeText(connections.find((connectionItem) => connectionItem.conn_id === account.conn_id)?.name || account.conn_name || ''),
        currency: account.currency || 'USD',
      })),
      lastSyncedAt: null,
      lastSyncError: null,
    });
    res.status(201).json({ connection: sanitizeSimplefinConnection(connection) });
  } catch (error) { sendError(res, error); }
});

app.put('/api/bank/simplefin/:id/mappings', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Connection id', { min: 1 });
    const connection = listSimplefinConnections(db, req.activeHouseholdAccess.household.id).find((item) => item.id === id);
    assert(connection, 'Bank connection was not found.');
    const mappings = {};
    Object.entries(req.body?.mappings || {}).forEach(([externalAccountId, accountId]) => {
      if (!accountId) return;
      const numericId = normalizeInteger(accountId, 'Cash account', { min: 1 });
      ensureCashAccountExists(numericId, 'Cash account', req.activeHouseholdAccess.household.id);
      if (connection.accounts.some((account) => account.id === externalAccountId)) mappings[externalAccountId] = numericId;
    });
    const updated = updateSimplefinConnection(db, id, { mappings });
    res.json({ connection: sanitizeSimplefinConnection(updated) });
  } catch (error) { sendError(res, error); }
});

app.post('/api/bank/simplefin/:id/sync', requireAuth, requireHouseholdWriteAccess, async (req, res) => {
  const householdId = req.activeHouseholdAccess.household.id;
  try {
    const id = normalizeInteger(req.params.id, 'Connection id', { min: 1 });
    const connection = listSimplefinConnections(db, householdId).find((item) => item.id === id);
    assert(connection, 'Bank connection was not found.');
    const { accounts } = await simplefinAccounts(decryptBankSecret(connection.accessUrlEncrypted));
    let cleared = 0;
    let queued = 0;
    let ignored = 0;
    for (const bankAccount of accounts) {
      const externalAccountId = `${bankAccount.conn_id}:${bankAccount.id}`;
      const accountId = connection.mappings?.[externalAccountId];
      if (!accountId) { ignored += (bankAccount.transactions || []).length; continue; }
      const postedDate = (entry) => {
        const timestamp = Number(entry.posted);
        if (entry.posted != null && Number.isFinite(timestamp)) {
          const date = new Date(timestamp * 1000);
          return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
        }
        return String(entry.transacted_at || '').slice(0, 10);
      };
      for (const imported of bankAccount.transactions || []) {
        const importedId = String(imported.id || '').trim();
        const externalId = `${externalAccountId}/${importedId}`;
        const externalDate = postedDate(imported);
        const signedAmount = Number(imported.amount);
        if (!importedId || !/^\d{4}-\d{2}-\d{2}$/.test(externalDate) || !Number.isFinite(Date.parse(`${externalDate}T00:00:00Z`)) || !Number.isFinite(signedAmount) || signedAmount === 0) { ignored += 1; continue; }
        const transactions = listTransactions(db, householdId);
        const duplicate = transactions.find((entry) => entry.bankExternalId === externalId)
          || listBankSyncItems(db, householdId).find((entry) => entry.externalId === externalId);
        if (duplicate) { ignored += 1; continue; }
        const direction = signedAmount < 0 ? 'expense' : 'income';
        const amount = Math.abs(signedAmount);
        const candidates = transactions.filter((entry) => entry.accountId === Number(accountId)
          && entry.direction === direction && Math.abs(entry.amount - amount) < 0.005
          && entry.status !== 'cleared' && businessDayDistance(entry.date, externalDate) <= 2);
        const ambiguousImport = candidates.length === 1 && (bankAccount.transactions || []).filter((other) => {
          const date = postedDate(other);
          return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(`${date}T00:00:00Z`))
            && Math.abs(Number(other.amount) - signedAmount) < 0.005 && businessDayDistance(candidates[0].date, date) <= 2;
        }).length > 1;
        const payload = {
          householdId, connectionId: id, externalId, accountId: Number(accountId), date: externalDate,
          title: normalizeText(imported.description || imported.payee || 'Bank transaction', 'Bank transaction'),
          amount, direction, category: normalizeText(imported.category || ''),
          memo: normalizeText(imported.memo || ''), candidates: candidates.map(({ id: transactionId }) => transactionId),
          status: candidates.length === 1 && !ambiguousImport ? 'matched' : 'review',
        };
        if (payload.status === 'matched') {
          const match = candidates[0];
          updateTransaction(db, match.id, { ...match, status: 'cleared', clearedOn: externalDate, bankExternalId: externalId, bankConnectionId: id });
          upsertBankSyncItem(db, { ...payload, matchedTransactionId: match.id });
          cleared += 1;
        } else {
          upsertBankSyncItem(db, payload); queued += 1;
        }
      }
    }
    const updated = updateSimplefinConnection(db, id, { lastSyncedAt: new Date().toISOString(), lastSyncError: null });
    res.json({ cleared, queued, ignored, reviewItems: listBankSyncItems(db, householdId), connection: { id: updated.id, lastSyncedAt: updated.lastSyncedAt } });
  } catch (error) {
    const id = Number(req.params.id);
    const connection = listSimplefinConnections(db, householdId).find((item) => item.id === id);
    if (connection) updateSimplefinConnection(db, id, { lastSyncError: error.message || 'Sync failed.' });
    sendError(res, error);
  }
});

app.post('/api/bank/simplefin/review/:id/resolve', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const id = normalizeInteger(req.params.id, 'Review item id', { min: 1 });
    const item = resolveBankSyncItem(db, id, householdId);
    assert(item, 'Bank transaction review item was not found.');
    assert(item.status === 'review', 'This bank transaction has already been resolved.');
    const action = req.body?.action;
    if (action === 'match') {
      const transaction = getTransactionById(db, req.body?.transactionId, householdId);
      assert(item.status === 'review' && transaction && transaction.accountId === item.accountId && transaction.status !== 'cleared' && !transaction.bankExternalId, 'Select an uncleared, unlinked transaction from the linked account.');
      updateTransaction(db, transaction.id, { ...transaction, status: 'cleared', clearedOn: item.date, bankExternalId: item.externalId, bankConnectionId: item.connectionId });
    } else if (action === 'create') {
      createTransaction(db, {
        householdId, date: item.date, title: item.title, amount: item.amount, direction: item.direction,
        status: 'cleared', accountId: item.accountId, toAccountId: null, category: item.category || '',
        notes: item.memo || 'Imported from SimpleFIN', recurringRuleId: null, occurrenceKey: '',
        clearedOn: item.date, reconciliationId: null, bankExternalId: item.externalId, bankConnectionId: item.connectionId,
      });
    } else if (action === 'ignore') {
      upsertBankSyncItem(db, { ...item, status: 'ignored' });
    } else throw new Error('Choose match, create, or ignore.');
    if (action !== 'ignore') upsertBankSyncItem(db, { ...item, status: 'matched' });
    res.json({ reviewItems: listBankSyncItems(db, householdId) });
  } catch (error) { sendError(res, error); }
});

app.delete('/api/bank/simplefin/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Connection id', { min: 1 });
    assert(listSimplefinConnections(db, req.activeHouseholdAccess.household.id).some((item) => item.id === id), 'Bank connection was not found.');
    deleteSimplefinConnection(db, id);
    res.status(204).end();
  } catch (error) { sendError(res, error); }
});

app.get('/api/recurring-rules', requireAuth, requireActiveHousehold, (req, res) => {
  const householdId = req.activeHouseholdAccess.household.id;
  res.json({
    recurringRules: listRecurringRules(db, householdId),
    recurringOverrides: listRecurringOverrides(db, householdId),
  });
});

app.post('/api/recurring-rules', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const rule = normalizeRecurringRulePayload(req.body, householdId);
    res.status(201).json({ recurringRule: createRecurringRule(db, { ...rule, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.put('/api/recurring-rules/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Recurring rule id', { min: 1 });
    const householdId = req.activeHouseholdAccess.household.id;
    const existing = getRecurringRuleById(db, id, householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Recurring rule not found.' });
    }
    const rule = normalizeRecurringRulePayload(req.body, householdId, existing);
    res.json({ recurringRule: updateRecurringRule(db, id, { ...rule, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete('/api/recurring-rules/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Recurring rule id', { min: 1 });
    const existing = getRecurringRuleById(db, id, req.activeHouseholdAccess.household.id);
    if (!existing) {
      return res.status(404).json({ error: 'Recurring rule not found.' });
    }
    deleteRecurringRule(db, id);
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/recurring-overrides', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const override = normalizeRecurringOverridePayload(req.body, householdId);
    res.status(201).json({ recurringOverride: upsertRecurringOverride(db, { ...override, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete('/api/recurring-overrides/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Recurring override id', { min: 1 });
    const existing = getRecurringOverrideById(db, id, req.activeHouseholdAccess.household.id);
    if (!existing) {
      return res.status(404).json({ error: 'Recurring override not found.' });
    }
    deleteRecurringOverride(db, id);
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/budgets', requireAuth, requireActiveHousehold, (req, res) => {
  res.json({ budgets: listBudgets(db, req.activeHouseholdAccess.household.id) });
});

app.post('/api/budgets', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const budget = normalizeBudgetPayload(req.body);
    res.status(201).json({
      budget: createBudget(db, {
        ...budget,
        householdId: req.activeHouseholdAccess.household.id,
      }),
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/budgets/bulk', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    assert(Array.isArray(req.body?.budgets), 'Budget planner payload is required.');
    const summary = { created: 0, updated: 0, deleted: 0 };
    const budgetScope = (budget) => budget.scope || 'default';
    const householdId = req.activeHouseholdAccess.household.id;

    // Validate the entire batch before writing any record, so a bad later row
    // cannot leave a partially applied month operation.
    req.body.budgets.forEach((item) => {
      const existing = item?.id ? getBudgetById(db, item.id, householdId) : null;
      normalizeBudgetPayload({ scope: item?.scope ?? 'default', month: item?.month, category: item?.category,
        direction: item?.direction ?? 'expense', mode: item?.mode ?? 'limit', amount: item?.amount,
        notes: item?.notes ?? '', group: item?.group, explicitGroup: item?.explicitGroup, carryover: item?.carryover }, existing);
    });

    req.body.budgets.forEach((item) => {
      const existing = item?.id ? getBudgetById(db, item.id, householdId) : null;
      const amount = Number(item?.amount || 0);
      const payload = normalizeBudgetPayload({
        scope: item?.scope ?? 'default',
        month: item?.month,
        category: item?.category,
        direction: item?.direction ?? 'expense',
        mode: item?.mode ?? 'limit',
        amount,
        notes: item?.notes ?? '',
        group: item?.group,
        explicitGroup: item?.explicitGroup,
        carryover: item?.carryover,
      }, existing);

      if (existing) {
        updateBudget(db, existing.id, { ...payload, householdId });
        summary.updated += 1;
      } else {
        const duplicate = listBudgets(db, householdId).find((budget) => (
          budgetScope(budget) === payload.scope
          && (payload.scope !== 'month' || budget.month === payload.month)
          && budget.direction === payload.direction
          && budget.category.trim().toLowerCase() === payload.category.trim().toLowerCase()
        ));
        if (duplicate) {
          updateBudget(db, duplicate.id, { ...payload, householdId });
          summary.updated += 1;
        } else {
          createBudget(db, { ...payload, householdId });
          summary.created += 1;
        }
      }
    });

    res.json({ summary, budgets: listBudgets(db, householdId) });
  } catch (error) {
    sendError(res, error);
  }
});

app.put('/api/budgets/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Budget id', { min: 1 });
    const householdId = req.activeHouseholdAccess.household.id;
    const existing = getBudgetById(db, id, householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Budget not found.' });
    }
    const budget = normalizeBudgetPayload(req.body, existing);
    res.json({ budget: updateBudget(db, id, { ...budget, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete('/api/budgets/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Budget id', { min: 1 });
    const existing = getBudgetById(db, id, req.activeHouseholdAccess.household.id);
    if (!existing) {
      return res.status(404).json({ error: 'Budget not found.' });
    }
    deleteBudget(db, id);
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/reconciliations', requireAuth, requireActiveHousehold, (req, res) => {
  res.json({ reconciliations: listReconciliations(db, req.activeHouseholdAccess.household.id) });
});

app.post('/api/reconciliations', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const reconciliation = normalizeReconciliationPayload(req.body, householdId);
    assert(!reconciliation.statementStartingDate || reconciliation.statementStartingDate <= reconciliation.statementEndingDate, 'Statement start must be on or before its end date.');
    assert(Math.abs(reconciliation.difference) <= 0.01, 'Reconciliation difference must be zero before saving.');
    const transactions = reconciliation.transactionIds.map((id) => {
      const transaction = getTransactionById(db, id, householdId);
      assert(transaction, `Transaction ${id} was not found.`);
      const touchesAccount = transaction.accountId === reconciliation.accountId || transaction.toAccountId === reconciliation.accountId;
      assert(touchesAccount, `Transaction ${id} does not belong to the selected account.`);
      assert(transaction.status !== 'projected', 'Projected transactions cannot be reconciled.');
      assert(!transaction.reconciliationId, `Transaction ${id} is already tied to a saved reconciliation.`);
      return transaction;
    });

    const signedDelta = roundMoney(transactions.reduce(
      (sum, transaction) => sum + getTransactionSignedAmountForAccount(transaction, reconciliation.accountId),
      0,
    ));
    assert(Math.abs(signedDelta - reconciliation.clearedDelta) <= 0.01, 'Cleared transaction total does not match the requested reconciliation.');

    const previousTransactionStates = transactions.map((transaction) => ({ id:transaction.id, status:transaction.status, clearedOn:transaction.clearedOn ?? null }));
    const saved = createReconciliation(db, { ...reconciliation, householdId, previousTransactionStates });
    transactions.forEach((transaction) => {
      updateTransaction(db, transaction.id, {
        ...transaction,
        status: 'cleared',
        clearedOn: transaction.status === 'cleared' ? (transaction.clearedOn ?? null) : (transaction.date > reconciliation.statementEndingDate ? transaction.date : reconciliation.statementEndingDate),
        reconciliationId: saved.id,
      });
    });
    res.status(201).json({ reconciliation: getReconciliationById(db, saved.id, householdId) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete('/api/reconciliations/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Reconciliation id', { min: 1 });
    const householdId = req.activeHouseholdAccess.household.id;
    const existing = getReconciliationById(db, id, householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Reconciliation not found.' });
    }
    existing.transactionIds.forEach((transactionId) => {
      const transaction = getTransactionById(db, transactionId, householdId);
      if (!transaction || transaction.reconciliationId !== id) return;
      const previous = existing.previousTransactionStates?.find((item) => item.id === transaction.id);
      updateTransaction(db, transaction.id, {
        ...transaction,
        status: previous?.status || transaction.status,
        clearedOn: previous ? previous.clearedOn : transaction.clearedOn,
        reconciliationId: null,
      });
    });
    deleteReconciliation(db, id);
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/loan-payments', requireAuth, requireActiveHousehold, (req, res) => {
  res.json({ loanPayments: listLoanPayments(db, req.activeHouseholdAccess.household.id) });
});

app.post('/api/loan-payments', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const payment = normalizeLoanPaymentPayload(req.body, householdId);
    res.status(201).json({ loanPayment: createLoanPayment(db, { ...payment, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.put('/api/loan-payments/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Loan payment id', { min: 1 });
    const householdId = req.activeHouseholdAccess.household.id;
    const existing = getLoanPaymentById(db, id, householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Loan payment not found.' });
    }
    const payment = normalizeLoanPaymentPayload(req.body, householdId, existing);
    res.json({ loanPayment: updateLoanPayment(db, id, { ...payment, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete('/api/loan-payments/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Loan payment id', { min: 1 });
    const existing = getLoanPaymentById(db, id, req.activeHouseholdAccess.household.id);
    if (!existing) {
      return res.status(404).json({ error: 'Loan payment not found.' });
    }
    deleteLoanPayment(db, id);
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/loan-draws', requireAuth, requireActiveHousehold, (req, res) => {
  res.json({ loanDraws: listLoanDraws(db, req.activeHouseholdAccess.household.id) });
});

app.post('/api/loan-draws', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const householdId = req.activeHouseholdAccess.household.id;
    const draw = normalizeLoanDrawPayload(req.body, householdId);
    res.status(201).json({ loanDraw: createLoanDraw(db, { ...draw, householdId }) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete('/api/loan-draws/:id', requireAuth, requireHouseholdWriteAccess, (req, res) => {
  try {
    const id = normalizeInteger(req.params.id, 'Loan draw id', { min: 1 });
    const existing = getLoanDrawById(db, id, req.activeHouseholdAccess.household.id);
    if (!existing) {
      return res.status(404).json({ error: 'Loan draw not found.' });
    }
    deleteLoanDraw(db, id);
    res.status(204).end();
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/api/users', requireAdmin, (req, res) => {
  res.json({ users: listUsers(db) });
});

app.get('/api/settings', requireAdmin, (req, res) => {
  res.json({ settings: getAdminSettings(db, defaultAdminSettings) });
});

app.put('/api/settings', requireAdmin, (req, res) => {
  try {
    const existing = getAdminSettings(db, defaultAdminSettings);
    const settings = normalizeAdminSettingsPayload(req.body, existing);
    res.json({ settings: updateAdminSettings(db, settings, defaultAdminSettings) });
  } catch (error) {
    sendError(res, error);
  }
});

app.post('/api/users', requireAdmin, async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const password = req.body?.password || '';
  const role = req.body?.role === 'Admin' ? 'Admin' : 'Standard User';
  const profile = normalizeUserProfilePayload(req.body, {
    firstName: '',
    lastName: '',
    phone: '',
    gender: 'Prefer not to say',
    annualHouseholdIncome: '',
  }, { requireNames: false });
  if (!username) {
    return res.status(400).json({ error: 'Username is required.' });
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.` });
  }
  const exists = getUserByUsernameLower(db, username.toLowerCase());
  if (exists) {
    return res.status(409).json({ error: 'Username already exists.' });
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const user = createUser(db, {
    username,
    usernameLower: username.toLowerCase(),
    passwordHash,
    firstName: profile.firstName,
    lastName: profile.lastName,
    phone: profile.phone,
    gender: profile.gender,
    annualHouseholdIncome: profile.annualHouseholdIncome,
    role,
    disabled: 0,
  });
  res.status(201).json({ user: sanitizeUser(user) });
});

app.put('/api/users/me/profile', requireAuth, (req, res) => {
  try {
    const existing = getUserById(db, req.user.id);
    assert(existing, 'User not found.');
    const profile = normalizeUserProfilePayload(req.body, existing);
    const updated = updateUser(db, {
      id: existing.id,
      username: existing.username,
      usernameLower: existing.username_lower,
      firstName: profile.firstName,
      lastName: profile.lastName,
      phone: profile.phone,
      gender: profile.gender,
      annualHouseholdIncome: profile.annualHouseholdIncome,
      role: existing.role,
      disabled: !!existing.disabled,
      activeHouseholdId: existing.active_household_id ?? null,
    });
    return res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    return sendError(res, error);
  }
});

app.put('/api/users/me/password', requireAuth, async (req, res) => {
  const currentPassword = req.body?.currentPassword || '';
  const newPassword = req.body?.newPassword || '';
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'All password fields are required.' });
  }
  if (newPassword.length < PASSWORD_MIN_LENGTH) {
    return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.` });
  }
  const user = getUserById(db, req.user.id);
  const ok = await bcrypt.compare(currentPassword, user.password_hash);
  if (!ok) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  if (currentPassword === newPassword) {
    return res.status(400).json({ error: 'Choose a password different from the current one.' });
  }
  const passwordHash = await bcrypt.hash(newPassword, 10);
  setUserPassword(db, { id: req.user.id, passwordHash });
  return res.json({ ok: true });
});

app.put('/api/users/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Invalid user id.' });
  }
  const existing = getUserById(db, id);
  if (!existing) {
    return res.status(404).json({ error: 'User not found.' });
  }
  const username = normalizeUsername(req.body?.username ?? existing.username);
  const profile = normalizeUserProfilePayload(req.body, existing, { requireNames: false });
  const role = req.body?.role === 'Admin'
    ? 'Admin'
    : req.body?.role === 'Standard User'
      ? 'Standard User'
      : existing.role;
  const disabled = typeof req.body?.disabled === 'boolean' ? req.body.disabled : !!existing.disabled;
  if (!username) {
    return res.status(400).json({ error: 'Username is required.' });
  }
  const lower = username.toLowerCase();
  const collision = getUserByUsernameLower(db, lower);
  if (collision && collision.id !== id) {
    return res.status(409).json({ error: 'Username already exists.' });
  }
  if (existing.role === 'Admin' && role !== 'Admin' && countActiveAdmins(db, id) === 0) {
    return res.status(400).json({ error: 'At least one admin must remain.' });
  }
  if (existing.role === 'Admin' && disabled && countActiveAdmins(db, id) === 0) {
    return res.status(400).json({ error: 'Keep at least one admin active.' });
  }
  const updated = updateUser(db, {
    id,
    username,
    usernameLower: lower,
    firstName: profile.firstName,
    lastName: profile.lastName,
    phone: profile.phone,
    gender: profile.gender,
    annualHouseholdIncome: profile.annualHouseholdIncome,
    role,
    disabled,
  });
  if (req.user.id === id) {
    if (updated.disabled) {
      clearSessionCookie(res);
    } else {
      setSessionCookie(res, updated);
    }
  }
  return res.json({ user: sanitizeUser(updated) });
});

app.put('/api/users/:id/password', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const password = req.body?.password || '';
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Invalid user id.' });
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.` });
  }
  const user = getUserById(db, id);
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }
  const passwordHash = await bcrypt.hash(password, 10);
  setUserPassword(db, { id, passwordHash });
  return res.json({ ok: true });
});

app.delete('/api/users/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Invalid user id.' });
  }
  const existing = getUserById(db, id);
  if (!existing) {
    return res.status(404).json({ error: 'User not found.' });
  }
  if (existing.role === 'Admin' && countActiveAdmins(db, id) === 0) {
    return res.status(400).json({ error: 'Cannot delete the last admin.' });
  }
  const ownershipBlocker = listHouseholdMembershipsForUser(db, id).find((member) => (
    member.role === 'Owner' && countHouseholdOwners(db, member.householdId, member.id) === 0
  ));
  if (ownershipBlocker) {
    return res.status(400).json({ error: 'Assign another household owner before deleting this user.' });
  }
  deleteUser(db, id);
  if (req.user.id === id) {
    clearSessionCookie(res);
  }
  return res.status(204).end();
});

const distPath = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath, {
    setHeaders(res, filePath) {
      const fileName = path.basename(filePath);
      if (fileName === 'index.html' || fileName === 'sw.js' || fileName === 'manifest.webmanifest') {
        res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
      }
    },
  }));
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
