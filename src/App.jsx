import { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { budgetApi } from './api';
import { matchesLedgerScope, matchesLedgerSearch } from './ledgerScope';
import {
  addDays,
  buildBudgetInsights,
  buildProjection,
  describeRecurringRule,
  formatCurrency,
  formatCurrencyCompact,
  formatDateLabel,
  formatMonthLabel,
  getBudgetCarryover,
  getDefaultDateRange,
  getMonthBounds,
  getMonthKey,
  getRulePreview,
  getTodayKey,
} from './budgetEngine';
import DebtPayoffCalculator from './DebtPayoffCalculator';
import InstallAppButton from './components/InstallAppButton';
import {
  buildLoanDebtRows,
  createBlankDebtRow,
  mergeLoanDebtRows,
} from './debtPayoffUtils';
import LegacyLoanManager from './LegacyLoanManager';
import MobileTransactionLedger, { MobileLedgerSort } from './components/MobileTransactionLedger';
import PlaidBankPanel from './components/PlaidBankPanel';
import PlaidReview from './components/PlaidReview';
import CategorySearch from './components/CategorySearch';
import PlaidRecurringReview from './components/PlaidRecurringReview';
import { suggestCreditAllocation } from './components/plaidSuggestions';
import CreditStatementReview from './components/CreditStatementReview';
import SafeDateInput from './components/SafeDateInput';
import ActualBudgetTable from './components/budget/ActualBudgetTable';
import { ROUTINE_WARNINGS, useActionFeedback } from './components/useActionFeedback';
import SettingsWorkspace, { SettingsCard } from './components/SettingsWorkspace';
import { settingsGroupsFor } from './components/settingsSections';
import { toActualCategoryGroups } from './components/budget/cashMapBudgetAdapter';
import { deriveCategoryOptions } from './components/budget/categoryOptions';
import { reorderGroups } from './components/budget/groupOrder';
import { createMonthBudgetPayload } from './components/budget/monthActions';
import packageInfo from '../package.json';
import './workspace.css';
import './settings.css';

const VIEW_OPTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'loans', label: 'Loans' },
  { id: 'budgets', label: 'Budgets' },
];

const WORKSPACE_ICON_PATHS = {
  overview: 'M3 13h8V3H3z M15 3h6v6h-6z M3 17h8v4H3z M15 13h6v8h-6z',
  transactions: 'M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4',
  accounts: 'M3 8h18v12H3z M3 8l3-4h13v4 M16 14h2',
  loans: 'M3 19h18M5 15l5-5 4 3 6-8m-5 0h5v5',
  budgets: 'M6 3h12v18H6z M9 8h6m-6 4h6m-6 4h4',
  search: 'M15.5 15.5 21 21 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  filter: 'M4 6h16M7 12h10m-7 6h4 M8 4v4m8 2v4m-4 2v4',
  chevron: 'm9 6 6 6-6 6',
  alert: 'M12 3 2.5 20h19z M12 9v4m0 3v.5',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
};

function WorkspaceIcon({ name }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={WORKSPACE_ICON_PATHS[name]} /></svg>;
}

function WorkspaceHeader({ user, households, household, theme, onThemeChange, onSwitch, onSettings, onLogout }) {
  const profile = useRef(null);
  const profileButton = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) return undefined;
    function dismiss(event) {
      if (!profile.current?.contains(event.target)) setMenuOpen(false);
    }
    function closeOnEscape(event) {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      profileButton.current.focus();
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [menuOpen]);

  return (
    <header className="workspace-header">
      <div className="workspace-brand">
        <img src="/faviconNB.png" alt="" />
        <div><span>CashMap</span><small>Map your money. Build your future.</small></div>
      </div>
      <div className="workspace-identity">
        {households.length > 0 && (
          <select aria-label="Active household" title={household?.name} value={household?.id || ''} onChange={(event) => onSwitch(Number(event.target.value))}>
            {households.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        <div className="workspace-profile" ref={profile}>
          <button type="button" className="workspace-profile-toggle" ref={profileButton} aria-label="Profile menu" aria-expanded={menuOpen} aria-controls="workspace-profile-menu" onClick={() => setMenuOpen((open) => !open)}>
            <WorkspaceIcon name="user" /><span>{user.username}</span>
          </button>
          <div id="workspace-profile-menu" className="workspace-profile-menu" hidden={!menuOpen}>
            <div><strong>{user.username}</strong><small>{[user.role, household?.role].filter(Boolean).join(' · ')}</small></div>
            <label className="quick-appearance">Appearance
              <select value={theme} onChange={(event) => onThemeChange(event.target.value)}>
                <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
              </select>
            </label>
            <button type="button" onClick={() => { setMenuOpen(false); onSettings(); }}>Settings</button>
            <button type="button" onClick={() => { setMenuOpen(false); onLogout(); }}>Log out</button>
          </div>
        </div>
      </div>
    </header>
  );
}

const PASSWORD_MIN_LENGTH = 8;
const BUDGET_MONTH_COUNTS = [1, 2, 3];
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const APP_VERSION = packageInfo.version;
const REMEMBERED_USERNAME_KEY = 'cashmap.rememberedUsername';
const DEBT_PAYOFF_STORAGE_VERSION = 1;
const USER_ROLES = ['Admin', 'Standard User'];
const HOUSEHOLD_ROLES = ['Owner', 'Member', 'Viewer'];
const GENDER_OPTIONS = ['Male', 'Female', 'Nonbinary', 'Other', 'Prefer not to say'];
const INCOME_BRACKETS = Array.from({ length: 10 }, (_, index) => {
  const start = index * 20000;
  const end = start + 19999;
  return `$${start.toLocaleString()} - $${end.toLocaleString()}`;
}).concat('$200,000+');

const DEFAULT_LOOKUPS = {
  cashWarningThreshold: 150,
  statuses: ['Projected', 'Actual', 'Cleared'],
  statusFilters: ['All', 'Projected', 'Actual', 'Cleared', 'Actual + Cleared'],
  ruleDirections: ['Income', 'Expense', 'Transfer'],
  frequencyUnits: ['Day', 'Week', 'Month'],
  cashAccountTypes: ['Checking', 'Savings', 'Cash', 'Wallet', 'Brokerage', 'Other'],
  budgetDirections: ['Expense', 'Income'],
  budgetModes: ['Limit', 'Goal'],
  categorySuggestions: [
    'Payroll',
    'Rent / Mortgage',
    'Utilities',
    'Insurance',
    'Groceries',
    'Dining',
    'Fuel',
    'Transfer',
    'Debt Payment',
    'Credit Card',
    'Savings',
    'Subscription',
    'Medical',
    'Travel',
    'Shopping',
    'Other',
  ],
  accountColorPalette: ['#155eef', '#0891b2', '#0f766e', '#7c3aed', '#b45309', '#dc2626'],
};

function getInviteTokenFromUrl() {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('invite') || '';
}

function getDefaultProfileDraft(user = null) {
  return {
    firstName: user?.firstName || '',
    lastName: user?.lastName || '',
    phone: user?.phone || '',
    gender: user?.gender || 'Prefer not to say',
    annualHouseholdIncome: user?.annualHouseholdIncome || '',
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  };
}

function getDefaultDebtPayoffExtras() {
  return {
    monthly: '0',
    yearly: '0',
    oneTimeAmount: '0',
    oneTimeMonth: '1',
  };
}

function getDebtPayoffStorageKey(userId, householdId) {
  if (!userId || !householdId) return '';
  return `cashmap.debtPayoff.${userId}.${householdId}`;
}

function loadRememberedUsername() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(REMEMBERED_USERNAME_KEY) || '';
}

function clearInviteTokenFromUrl() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('invite');
  window.history.replaceState({}, '', url.toString());
}

function loadGoogleIdentityScript() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-google-identity="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(true), { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.googleIdentity = 'true';
    script.onload = () => resolve(true);
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

function getDefaultAccountDraft(lookups = DEFAULT_LOOKUPS) {
  return {
    name: '',
    institution: '',
    trackingType: 'cash',
    accountType: lookups.cashAccountTypes[0],
    color: lookups.accountColorPalette[0],
    openingBalance: '0.00',
    openingBalanceDate: getTodayKey(),
    notes: '',
    sortOrder: '0',
    isActive: true,
    warningBalance: String(lookups.cashWarningThreshold ?? 150),
    minimumBalance: '0.00',
    statementDay: '15',
    statementWeekendAdjustment: 'none',
    statementClosingDates: '',
    dueDay: '10',
    paymentAccountId: '',
    minimumEstimate: '0.00',
    weekendAdjustment: 'none',
  };
}

function getDefaultTransactionDraft(accounts = []) {
  const primary = accounts[0]?.id ?? '';
  const secondary = accounts[1]?.id ?? '';
  return {
    date: getTodayKey(),
    title: '',
    amount: '',
    direction: 'expense',
    status: 'actual',
    accountId: primary,
    toAccountId: secondary,
    category: '',
    statementCreditAllocation: 'previous',
    creditAllocationEdited: false,
    statementDate: '',
    notes: '',
    recurringRuleId: null,
    occurrenceKey: '',
  };
}

let batchTransactionRowSequence = 1;

function createBatchTransactionRow(accounts = []) {
  return {
    rowId: `batch-row-${batchTransactionRowSequence++}`,
    ...getDefaultTransactionDraft(accounts),
  };
}

function getDefaultBatchTransactionRows(accounts = [], count = 4) {
  return Array.from({ length: count }, () => createBatchTransactionRow(accounts));
}

function isBatchTransactionRowMeaningful(row) {
  return Boolean(
    String(row.title || '').trim()
    || String(row.amount || '').trim()
    || String(row.category || '').trim()
    || String(row.notes || '').trim(),
  );
}

function getMeaningfulBatchTransactionRows(rows) {
  return rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => isBatchTransactionRowMeaningful(row));
}

function normalizeImportHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeImportDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  const text = String(value || '').trim();
  if (!text) {
    throw new Error('Date is required.');
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }

  const slashMatch = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slashMatch) {
    const [, monthText, dayText, yearText] = slashMatch;
    const year = yearText.length === 2 ? `20${yearText}` : yearText;
    const month = monthText.padStart(2, '0');
    const day = dayText.padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  throw new Error(`Could not read date "${text}". Use YYYY-MM-DD.`);
}

function normalizeImportDirection(value) {
  const direction = String(value || '').trim().toLowerCase();
  if (['income', 'expense', 'transfer'].includes(direction)) {
    return direction;
  }
  throw new Error(`Direction must be income, expense, or transfer. Received "${value}".`);
}

function normalizeImportStatus(value) {
  const status = String(value || '').trim().toLowerCase();
  if (!status) return 'actual';
  if (['projected', 'actual', 'cleared'].includes(status)) {
    return status;
  }
  throw new Error(`Status must be projected, actual, or cleared. Received "${value}".`);
}

function normalizeImportAmount(value) {
  if (value === '' || value === null || value === undefined) {
    throw new Error('Amount is required.');
  }
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`Amount must be a positive number. Received "${value}".`);
  }
  return amount;
}

async function buildImportedTransactionsFromWorkbook(file, accounts) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheetName = workbook.SheetNames.find((name) => normalizeImportHeader(name) === 'transactions') || workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('No worksheet found in the uploaded workbook.');
  }

  const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '', raw: false });
  if (!rawRows.length) {
    throw new Error('The workbook does not contain any transaction rows to import.');
  }

  const accountLookup = new Map(accounts.map((account) => [account.name.trim().toLowerCase(), account]));
  const importedTransactions = [];

  rawRows.forEach((rawRow, index) => {
    const rowNumber = index + 2;
    const row = Object.fromEntries(
      Object.entries(rawRow).map(([key, value]) => [normalizeImportHeader(key), value]),
    );

    const title = String(row.title || '').trim();
    const category = String(row.category || '').trim();
    const notes = String(row.notes || '').trim();

    if (!title && !row.amount && !category && !notes) {
      return;
    }

    if (!title) {
      throw new Error(`Import row ${rowNumber}: title is required.`);
    }

    const direction = normalizeImportDirection(row.direction);
    const status = normalizeImportStatus(row.status);
    const sourceAccountName = String(row.account || row.source_account || '').trim().toLowerCase();
    if (!sourceAccountName) {
      throw new Error(`Import row ${rowNumber}: account is required.`);
    }

    const sourceAccount = accountLookup.get(sourceAccountName);
    if (!sourceAccount) {
      throw new Error(`Import row ${rowNumber}: account "${row.account}" does not match an existing account name in the app.`);
    }

    let destinationAccount = null;
    const destinationName = String(row.to_account || row.destination_account || '').trim().toLowerCase();
    if (direction === 'transfer') {
      if (!destinationName) {
        throw new Error(`Import row ${rowNumber}: to_account is required for transfer rows.`);
      }
      destinationAccount = accountLookup.get(destinationName);
      if (!destinationAccount) {
        throw new Error(`Import row ${rowNumber}: to_account "${row.to_account}" does not match an existing account name in the app.`);
      }
      if (destinationAccount.id === sourceAccount.id) {
        throw new Error(`Import row ${rowNumber}: transfer source and destination must be different.`);
      }
    }

    importedTransactions.push({
      date: normalizeImportDate(row.date),
      title,
      direction,
      status,
      amount: normalizeImportAmount(row.amount),
      accountId: sourceAccount.id,
      toAccountId: destinationAccount?.id ?? null,
      category,
      notes,
    });
  });

  if (!importedTransactions.length) {
    throw new Error('The workbook only contained blank rows. Add transactions below the header row and try again.');
  }

  return importedTransactions;
}

async function isAppleCardExportFile(file) {
  if (!file || !/\.csv$/i.test(file.name)) return false;
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return false;
  const [headerRow] = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: false });
  const headers = new Set((headerRow || []).map(normalizeImportHeader));
  return ['transaction_date', 'description', 'merchant', 'category', 'type', 'amount_usd'].every((header) => headers.has(header));
}

async function buildAppleCardTransactions(file, accounts, cardAccountId) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const rawRows = sheetName ? XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '', raw: false }) : [];
  const cardAccount = accounts.find((account) => account.id === Number(cardAccountId));
  if (!cardAccount || cardAccount.trackingType !== 'credit') {
    throw new Error('Choose the Apple Card credit account to import these transactions into.');
  }
  if (!rawRows.length) throw new Error('The Apple Card export does not contain any transaction rows.');

  const paymentAccount = accounts.find((account) => account.id === Number(cardAccount.creditDetails?.paymentAccountId));
  return rawRows.map((rawRow, index) => {
    const row = Object.fromEntries(Object.entries(rawRow).map(([key, value]) => [normalizeImportHeader(key), value]));
    const type = String(row.type || '').trim().toLowerCase();
    const title = String(row.merchant || row.description || '').trim();
    if (!title) throw new Error(`Apple Card row ${index + 2}: merchant or description is required.`);
    const signedAmount = Number(String(row.amount_usd ?? '').replace(/[$,]/g, '').trim());
    if (!Number.isFinite(signedAmount)) throw new Error(`Apple Card row ${index + 2}: amount is missing or invalid.`);
    const amount = Math.abs(signedAmount);
    const date = normalizeImportDate(row.transaction_date);
    const category = String(row.category || '').trim();
    const clearingDate = String(row.clearing_date || '').trim();
    const isPayment = type === 'payment';
    if (isPayment && !paymentAccount) {
      throw new Error(`Apple Card row ${index + 2} is a payment, but the Apple Card account has no valid payment account configured.`);
    }
    const isCredit = /^(credit|refund|cashback|cash back|daily cash)$/.test(type);
    return {
      date,
      title,
      direction: isPayment ? 'transfer' : isCredit ? 'income' : 'expense',
      status: clearingDate ? 'cleared' : 'actual',
      amount,
      accountId: isPayment ? paymentAccount.id : cardAccount.id,
      toAccountId: isPayment ? cardAccount.id : null,
      category: category || (isPayment ? 'Transfer' : 'Uncategorized'),
      notes: [row.purchased_by ? `Purchased by: ${String(row.purchased_by).trim()}` : '', clearingDate ? `Clearing date: ${normalizeImportDate(clearingDate)}` : ''].filter(Boolean).join(' · '),
    };
  });
}

function buildTransactionPayload(draft) {
  const { creditAllocationEdited, ...transaction } = draft;
  void creditAllocationEdited;
  return {
    ...transaction,
    amount: Number(draft.amount || 0),
    accountId: Number(draft.accountId),
    toAccountId: draft.direction === 'transfer' && draft.toAccountId
      ? Number(draft.toAccountId)
      : null,
    recurringRuleId: draft.recurringRuleId ? Number(draft.recurringRuleId) : null,
    occurrenceKey: draft.occurrenceKey || '',
  };
}

function buildTransactionDraftFromEntry(entry, statusOverride = entry.status) {
  return {
    date: entry.date,
    title: entry.title,
    amount: String(entry.amount),
    direction: entry.direction,
    status: statusOverride,
    accountId: entry.accountId,
    toAccountId: entry.toAccountId || '',
    category: entry.category || '',
    statementCreditAllocation: entry.statementCreditAllocation || 'previous',
    creditAllocationEdited: false,
    statementDate: entry.statementDate || '',
    notes: entry.notes || '',
    recurringRuleId: entry.recurringRuleId || null,
    occurrenceKey: entry.occurrenceKey || '',
  };
}

function buildTransactionPayloadFromEntry(entry, statusOverride = entry.status) {
  return buildTransactionPayload({
    ...buildTransactionDraftFromEntry(entry, statusOverride),
    amount: entry.amount,
  });
}

function validateBatchTransactionRows(rows) {
  const meaningfulRows = getMeaningfulBatchTransactionRows(rows);
  if (!meaningfulRows.length) {
    throw new Error('Enter at least one transaction row before saving.');
  }

  for (const { row, index } of meaningfulRows) {
    const rowLabel = `Row ${index + 1}`;
    if (!String(row.title || '').trim()) {
      throw new Error(`${rowLabel}: enter a title.`);
    }
    if (row.amount === '' || row.amount === null || row.amount === undefined) {
      throw new Error(`${rowLabel}: enter an amount.`);
    }
    if (!row.accountId) {
      throw new Error(`${rowLabel}: choose an account.`);
    }
    if (row.direction === 'transfer' && !row.toAccountId) {
      throw new Error(`${rowLabel}: choose a destination account.`);
    }
    if (row.direction === 'transfer' && Number(row.accountId) === Number(row.toAccountId)) {
      throw new Error(`${rowLabel}: transfer source and destination must be different.`);
    }
  }

  return meaningfulRows.map(({ row }) => buildTransactionPayload(row));
}

function getDefaultRuleDraft(accounts = []) {
  const primary = accounts[0]?.id ?? '';
  const secondary = accounts[1]?.id ?? '';
  const today = getTodayKey();
  return {
    title: '',
    amount: '',
    direction: 'expense',
    accountId: primary,
    toAccountId: secondary,
    category: '',
    frequencyUnit: 'month',
    frequencyInterval: '1',
    startsOn: today,
    endsOn: '',
    maxOccurrences: '',
    weekday: String(new Date(`${today}T00:00:00Z`).getUTCDay()),
    monthDay: String(new Date(`${today}T00:00:00Z`).getUTCDate()),
    status: 'active',
    notes: '',
  };
}

function getDefaultReconciliationDraft(accounts = [], reconciliations = []) {
  const primary = accounts[0]?.id ?? '';
  const latestForAccount = reconciliations
    .filter((item) => item.accountId === primary)
    .sort((left, right) => right.statementEndingDate.localeCompare(left.statementEndingDate))[0];
  return {
    accountId: primary,
    statementEndingDate: getTodayKey(),
    openingBalance: latestForAccount ? String(latestForAccount.closingBalance) : '0.00',
    closingBalance: '',
    notes: '',
    transactionIds: [],
  };
}

function buildBudgetPlannerRows({ summaries }) {
  return summaries.map((summary) => ({
    rowId: `budget-${summary.direction}-${summary.category.trim().toLowerCase()}`,
    defaultBudgetId: summary.defaultBudgetId,
    monthBudgetId: summary.monthBudgetId,
    category: summary.category,
    direction: summary.direction,
    amount: summary.hasBudget ? formatCurrency(summary.amount) : '',
    mode: summary.mode,
    notes: summary.notes || '',
    explicitGroup: Boolean(summary.explicitGroup),
    group: summary.group && (summary.group !== 'Other' || summary.explicitGroup)
      ? summary.group
      : summary.direction === 'income'
        ? 'Income'
        : /\b(saving|emergency fund|reserve)\b/i.test(summary.category)
          ? 'Savings'
          : /\b(rent|mortgage|utility|water|power|electric|gas|internet|cell|phone|insurance|tax|loan|bill)\b/i.test(summary.category)
            ? 'Bills'
            : 'Usual Expenses',
    carryover: Boolean(summary.carryover),
  }));
}

function shiftMonthKey(monthKey, delta) {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getInitialFilters() {
  return {
    ...getDefaultDateRange(),
    statusFilter: 'all',
    accountFilter: 'all',
  };
}

function normalizeStatusFilterValue(label) {
  if (label === 'Projected') return 'projected';
  if (label === 'Actual') return 'actual';
  if (label === 'Cleared') return 'cleared';
  if (label === 'Actual + Cleared') return 'actual-cleared';
  return 'all';
}

function normalizeUsername(value) {
  return String(value || '').trim();
}

function parseCurrencyInput(value) {
  const normalized = String(value ?? '').replace(/[$,\s]/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatCurrencyInput(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return formatCurrency(parseCurrencyInput(text));
}

function hasAnotherActiveAdmin(users, excludeId = null) {
  return users.some((user) => user.role === 'Admin' && !user.disabled && user.id !== excludeId);
}

function settingsDraftFromLookups(lookups) {
  return {
    cashWarningThreshold: String(lookups.cashWarningThreshold ?? 150),
    cashAccountTypes: (lookups.cashAccountTypes || []).join(', '),
    categorySuggestions: (lookups.categorySuggestions || []).join(', '),
  };
}

function splitSettingsList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function statusClassName(status) {
  if (status === 'cleared') return 'pill success';
  if (status === 'actual') return 'pill primary';
  if (status === 'projected') return 'pill muted';
  return 'pill';
}

function directionClassName(direction) {
  if (direction === 'opening') return 'pill primary';
  if (direction === 'income' || direction === 'opening') return 'pill income';
  if (direction === 'transfer') return 'pill warning';
  return 'pill danger';
}

function getLedgerSelectionId(entry) {
  if (entry.sourceType === 'manual') return `manual:${entry.id}`;
  if (entry.sourceType === 'generated') return `generated:${entry.recurringRuleId}:${entry.occurrenceKey}`;
  return `locked:${entry.id}`;
}

function isSelectableLedgerEntry(entry) {
  return entry.sourceType === 'manual' || entry.sourceType === 'generated';
}

function getLedgerSortValue(entry, sortKey) {
  if (sortKey === 'date') return entry.date;
  if (sortKey === 'title') return entry.title || '';
  if (sortKey === 'direction') return `${entry.direction || ''}|${entry.amount || 0}`;
  if (sortKey === 'account') return `${entry.account?.name || ''}|${entry.toAccount?.name || ''}`;
  if (sortKey === 'status') return entry.status || '';
  if (sortKey === 'amount') return Number(entry.amount || 0);
  if (sortKey === 'after') return Number(entry.accountBalanceAfter ?? Number.NEGATIVE_INFINITY);
  if (sortKey === 'total') return Number(entry.totalBalanceAfter ?? Number.NEGATIVE_INFINITY);
  return entry.date;
}

function compareLedgerSortValues(leftValue, rightValue) {
  if (typeof leftValue === 'number' && typeof rightValue === 'number') {
    return leftValue - rightValue;
  }
  return String(leftValue ?? '').localeCompare(String(rightValue ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function getLedgerSequenceRank(entry) {
  if (entry.direction === 'opening' || entry.sourceType === 'opening') return 0;
  if (entry.sourceType === 'manual') return 1;
  if (entry.sourceType === 'generated') return 2;
  return 3;
}

function compareLedgerSequence(left, right) {
  const rankCompare = getLedgerSequenceRank(left) - getLedgerSequenceRank(right);
  if (rankCompare !== 0) return rankCompare;
  return String(left.id).localeCompare(String(right.id), undefined, { numeric: true });
}

function sortLedgerEntries(entries, sort) {
  const directionMultiplier = sort.direction === 'desc' ? -1 : 1;
  return [...entries].sort((left, right) => {
    const primary = compareLedgerSortValues(
      getLedgerSortValue(left, sort.key),
      getLedgerSortValue(right, sort.key),
    );
    if (primary !== 0) return primary * directionMultiplier;

    const dateCompare = left.date.localeCompare(right.date);
    if (dateCompare !== 0) return dateCompare;
    return compareLedgerSequence(left, right);
  });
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

function FilterButton({ active, onClick, children }) {
  return (
    <button
      type="button"
      className={`soft-button${active ? ' active' : ''}`}
      onClick={onClick}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}

function SortHeaderButton({
  label,
  sortKey,
  activeSort,
  onSort,
}) {
  const isActive = activeSort.key === sortKey;
  return (
    <button
      type="button"
      className={`column-sort-button${isActive ? ' active' : ''}`}
      onClick={() => onSort(sortKey)}
    >
      <span>{label}</span>
      {isActive ? <span className="sort-marker">{activeSort.direction === 'asc' ? '^' : 'v'}</span> : null}
    </button>
  );
}

function readThemePreference() {
  try {
    const value = localStorage.getItem('cashmap.theme');
    return ['light', 'dark'].includes(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

function SectionNavigation({ label, value, onChange, options, className = '' }) {
  return <nav className={`section-navigation ${className}`} aria-label={label}>
    {options.map(([key, title]) => <button key={key} type="button" className={`soft-button${value === key ? ' active' : ''}`} aria-current={value === key ? 'page' : undefined} onClick={() => onChange(key)}>{title}</button>)}
  </nav>;
}

function accountDescription(account) {
  const type = account.accountType || (account.trackingType === 'credit' ? 'Credit card' : 'Cash account');
  return [type, account.institution, account.isActive ? null : 'Archived'].filter(Boolean).join(' · ');
}

function fieldValue(element) {
  return element.type === 'checkbox' || element.type === 'radio' ? element.checked : element.value;
}
function rememberInitialField(map, element) {
  if (element instanceof HTMLElement && element.matches('input, select, textarea') && !map.has(element)) map.set(element, fieldValue(element));
}
function hasUnsavedFields(map) {
  return [...map].some(([element, initial]) => element.isConnected && fieldValue(element) !== initial);
}

function TransactionDialog({ children, busy, onClose, label = 'Transaction entry', guardEdits = true }) {
  const { confirm } = useActionFeedback();
  const ref = useRef(null);
  const initialFields = useRef(new Map());
  async function dismiss() {
    if (busy) return;
    if (guardEdits && hasUnsavedFields(initialFields.current) && !await confirm({ title: 'Discard unsaved changes?', message: 'Your edits will be lost.', confirmLabel: 'Discard' })) return;
    onClose();
  }
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="transaction-dialog" aria-label={label} onFocusCapture={(event) => rememberInitialField(initialFields.current, event.target)} onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
    {children}
  </dialog>;
}

function CreditForecastDetails({ entry, onClose, onEditAccount, onEditEntry }) {
  const detail = entry.forecastBreakdown;
  if (!detail) return null;
  const lines = [
    ['Opening card debt', detail.openingDebt],
    ['Card expenses less credits through closing', detail.charges],
    ['Payments through closing', -detail.paidBeforeClose],
    ['Earlier forecast payments', -detail.priorForecasts],
    ['Payments after closing', -detail.paymentsAfterClose],
    ['Credits after closing', -detail.creditsAfterClose],
  ];
  return <TransactionDialog label="Credit card payment calculation" onClose={onClose}><section className="panel credit-forecast-details"><div className="panel-head"><div><div className="kicker">Projected payment</div><h2>{entry.toAccount?.name || 'Credit card'} calculation</h2></div><button type="button" className="soft-button" onClick={onClose}>Close</button></div>
    <p className="budget-help">Statement {entry.statementStart} to {entry.statementEnd}; payment {entry.date}. The forecast starts with the card balance on {detail.openingDate} and uses ledger entries, including projected transactions. Ignored bank items are not included, but a linked ledger entry that you kept still counts.</p>
    {detail.openingDate > entry.statementEnd && <p className="inline-note">The opening balance is after this statement closed, so CashMap cannot determine how much belonged to that statement from the opening balance alone.</p>}
    <div className="table-wrap"><table className="data-table"><tbody>{lines.map(([label, amount]) => <tr key={label}><th scope="row">{label}</th><td>{formatCurrency(amount)}</td></tr>)}<tr><th scope="row">Calculated remaining statement</th><td>{formatCurrency(entry.creditPaymentApplied)}</td></tr>{detail.placeholder > entry.creditPaymentApplied && <tr><th scope="row">Open-statement placeholder</th><td>{formatCurrency(detail.placeholder)}</td></tr>}<tr><th scope="row">Projected payment</th><td><strong>{formatCurrency(entry.amount)}</strong></td></tr></tbody></table></div>
    <details><summary>Show included transactions ({detail.entries.length})</summary><p className="budget-help">Transactions after the statement closing date are listed only when they are payments or credits applied to this forecast.</p><div className="table-wrap"><table className="data-table"><thead><tr><th>Ledger date</th><th>Statement date</th><th>Transaction</th><th>Used as</th><th>Direction</th><th>Status</th><th>Amount</th><th></th></tr></thead><tbody>{detail.entries.map((item, index) => <tr key={`${item.sourceType}-${item.id}-${index}`}><td>{item.date}</td><td>{item.statementDate || item.date}</td><td>{item.title}</td><td>{item.forecastRole}</td><td>{item.direction}</td><td>{item.status}</td><td>{formatCurrency(item.amount)}</td><td>{item.sourceType === 'manual' && <button type="button" className="link-button" onClick={() => onEditEntry(item)}>Edit</button>}</td></tr>)}</tbody></table></div></details>
    <div className="form-actions"><button type="button" className="soft-button" onClick={() => onEditAccount(entry.toAccount)}>Edit card settings</button></div></section></TransactionDialog>;
}

function SectionCard({ title, kicker, actions, children, className = '' }) {
  return (
    <section className={`panel ${className}`.trim()}>
      {(title || kicker || actions) && <div className="panel-head">
        {(title || kicker) && <div>
          {kicker ? <div className="kicker">{kicker}</div> : null}
          {title && <h2>{title}</h2>}
        </div>}
        {actions ? <div className="panel-actions">{actions}</div> : null}
      </div>}
      {children}
    </section>
  );
}

function MetricCard({ label, value, meta, tone = 'cool', onClick }) {
  const Tag = onClick ? 'button' : 'article';
  return (
    <Tag type={onClick ? 'button' : undefined} className={`metric-card ${tone}${onClick ? ' clickable' : ''}`} onClick={onClick}>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {meta ? <div className="metric-meta">{meta}</div> : null}
    </Tag>
  );
}

function SplitMetricCard({ label, leftLabel, leftValue, rightLabel, rightValue, meta, tone = 'cool', onClick }) {
  const Tag = onClick ? 'button' : 'article';
  return (
    <Tag type={onClick ? 'button' : undefined} className={`metric-card split-metric-card ${tone}${onClick ? ' clickable' : ''}`} onClick={onClick}>
      <div className="metric-label">{label}</div>
      <div className="split-metric-values">
        <div>
          <span>{leftLabel}</span>
          <strong>{leftValue}</strong>
        </div>
        <div>
          <span>{rightLabel}</span>
          <strong>{rightValue}</strong>
        </div>
      </div>
      {meta ? <div className="metric-meta">{meta}</div> : null}
    </Tag>
  );
}

function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`field${className ? ` ${className}` : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

function CategoryPicker({ value, onChange, options, placeholder = 'Select category' }) {
  const [customActive, setCustomActive] = useState(false);
  const matchedOption = options.find((option) => option.toLowerCase() === String(value || '').toLowerCase());

  useEffect(() => {
    if (value && !matchedOption) {
      setCustomActive(true);
    }
  }, [value, matchedOption]);

  return (
    <div className="category-picker">
      <select
        value={customActive ? '__custom' : matchedOption || ''}
        onChange={(event) => {
          if (event.target.value === '__custom') {
            setCustomActive(true);
            return;
          }
          setCustomActive(false);
          onChange(event.target.value);
        }}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
        <option value="__custom">Custom category...</option>
      </select>
      {customActive ? (
        <input
          value={value === '__custom' ? '' : value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Type category"
        />
      ) : null}
    </div>
  );
}

function LoginView({ busy, error, onSubmit }) {
  const [username, setUsername] = useState(loadRememberedUsername);
  const [password, setPassword] = useState('');

  return (
    <main className="auth-shell">
      <section className="auth-panel">
         <img src="/faviconNB.png" alt="CashMap Logo" className="w-128 h-128 mx-auto" />
        {/* <div className="kicker">CashMap</div> */}
        {/* <h1>Forecast cash across accounts before the month happens.</h1> */}
        <p className="auth-copy">
          {/* Track each account balance, generate recurring expenses forward, and plan transfers before anything overdrafts. */}
        </p>
        <form
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit({ username, password });
          }}
        >
          <Field label="Username">
            <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" />
          </Field>
          <Field label="Password">
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
            />
          </Field>
          {error ? <div className="inline-error">{error}</div> : null}
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Signing in…' : 'Open budget workspace'}
          </button>
        </form>
        {/* <div className="dev-note">
          Local default: <code>Admin</code> / <code>change-me-please</code>
        </div> */}
      </section>
    </main>
  );
}

void LoginView;

function AuthView({ busy, error, inviteInfo, onLogin, onSignup, onGoogleAuth }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState(loadRememberedUsername);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => Boolean(loadRememberedUsername()));
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState('Prefer not to say');
  const [annualHouseholdIncome, setAnnualHouseholdIncome] = useState('');
  const googleButtonRef = useRef(null);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !googleButtonRef.current) return undefined;
    let cancelled = false;
    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled || !window.google?.accounts?.id || !googleButtonRef.current) return;
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            if (response?.credential) {
              onGoogleAuth({ credential: response.credential });
            }
          },
        });
        googleButtonRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(googleButtonRef.current, {
          theme: 'outline',
          size: 'large',
          text: mode === 'signup' ? 'signup_with' : 'signin_with',
          shape: 'pill',
          width: Math.min(420, googleButtonRef.current.clientWidth || 320),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode, onGoogleAuth]);

  return (
    <main className="auth-shell">
      <section className="auth-panel">
        <img src="/faviconNB.png" alt="CashMap Logo" className="w-128 h-128 mx-auto" />
        <div className="entry-mode-toggle auth-toggle">
          <button
            type="button"
            className={`soft-button${mode === 'login' ? ' active' : ''}`}
            onClick={() => setMode('login')}
          >
            Log in
          </button>
          <button
            type="button"
            className={`soft-button${mode === 'signup' ? ' active' : ''}`}
            onClick={() => setMode('signup')}
          >
            Sign up
          </button>
        </div>
        <h1>{inviteInfo ? `Join ${inviteInfo.householdName}` : mode === 'signup' ? 'Create your CashMap account' : 'Open your CashMap workspace'}</h1>
        <p className="auth-copy">
          {inviteInfo
            ? `This invite grants ${inviteInfo.role.toLowerCase()} access and expires ${formatDateLabel(inviteInfo.expiresAt.slice(0, 10))}.`
            : 'Track each account balance, generate recurring expenses forward, and plan transfers before anything overdrafts.'}
        </p>
        <form
          className="auth-form"
          autoComplete="on"
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === 'signup') {
              onSignup({
                username,
                password,
                confirmPassword,
                firstName,
                lastName,
                phone,
                gender,
                annualHouseholdIncome,
              });
              return;
            }
            if (rememberMe) {
              window.localStorage.setItem(REMEMBERED_USERNAME_KEY, username);
            } else {
              window.localStorage.removeItem(REMEMBERED_USERNAME_KEY);
            }
            onLogin({ username, password });
          }}
        >
          <Field label="Username">
            <input
              name="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              required
            />
          </Field>
          <Field label="Password">
            <input
              name="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
            />
          </Field>
          {mode === 'login' ? (
            <label className="inline-checkbox remember-login">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(event) => setRememberMe(event.target.checked)}
              />
              <span>Remember me on this device</span>
            </label>
          ) : null}
          {mode === 'signup' ? (
            <>
              <Field label="First name">
                <input
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  autoComplete="given-name"
                  required
                />
              </Field>
              <Field label="Last name">
                <input
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  autoComplete="family-name"
                  required
                />
              </Field>
              <Field label="Phone number">
                <input value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" />
              </Field>
              <Field label="Gender">
                <select value={gender} onChange={(event) => setGender(event.target.value)} required>
                  {GENDER_OPTIONS.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </Field>
              <Field label="Annual household income">
                <select
                  value={annualHouseholdIncome}
                  onChange={(event) => setAnnualHouseholdIncome(event.target.value)}
                  required
                >
                  <option value="">Select income range</option>
                  {INCOME_BRACKETS.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </Field>
              <Field label="Confirm password" hint={`Minimum ${PASSWORD_MIN_LENGTH} characters.`}>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </Field>
            </>
          ) : null}
          {error ? <div className="inline-error">{error}</div> : null}
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Working…' : mode === 'signup' ? 'Create account' : 'Open budget workspace'}
          </button>
        </form>
        {GOOGLE_CLIENT_ID ? (
          <div className="google-auth-area">
            <div className="auth-divider"><span>or</span></div>
            <div ref={googleButtonRef} className="google-auth-button" />
          </div>
        ) : null}
      </section>
      <AppFooter />
    </main>
  );
}

function AppFooter() {
  return (
    <footer className="site-footer">
      <span>&copy; {new Date().getFullYear()} CashMap. All rights reserved.</span>
      <span className="site-footer-links">
        <InstallAppButton />
        <span>Version {APP_VERSION}</span>
      </span>
    </footer>
  );
}

const WORKSPACE_POSITION_KEY = 'cashmap.workspacePosition';
function readWorkspacePosition() {
  try { return JSON.parse(sessionStorage.getItem(WORKSPACE_POSITION_KEY) || '{}'); } catch { return {}; }
}

export default function App() {
  const { confirm, notifyUndo, warnings, setWarningEnabled, clearNotices } = useActionFeedback();
  const [session, setSession] = useState({ status: 'loading', user: null });
  const initialPosition = useRef(readWorkspacePosition());
  const restoredScroll = useRef(false);
  const budgetMonthStrip = useRef(null);
  const [data, setData] = useState({
    lookups: DEFAULT_LOOKUPS,
    households: [],
    activeHousehold: null,
    accounts: [],
    transactions: [],
    recurringRules: [],
    recurringOverrides: [],
    budgets: [],
    budgetPreferences: { mode: 'tracking', groups: [] },
    bankConnections: [],
    bankSyncItems: [],
    reconciliations: [],
    loanPayments: [],
    loanDraws: [],
  });
  const [inviteToken, setInviteToken] = useState(getInviteTokenFromUrl);
  const [inviteInfo, setInviteInfo] = useState(null);
  const [filters, setFilters] = useState(() => ({ ...getInitialFilters(), ...(initialPosition.current.filters || {}) }));
  const [showProjectionFilters, setShowProjectionFilters] = useState(false);
  const [activeView, setActiveView] = useState(() => VIEW_OPTIONS.some((view) => view.id === initialPosition.current.activeView) ? initialPosition.current.activeView : 'overview');
  const [transactionsSection, setTransactionsSection] = useState(() => ['ledger', 'review', 'recurring'].includes(initialPosition.current.transactionsSection) ? initialPosition.current.transactionsSection : 'ledger');
  const [reviewAccountFilter, setReviewAccountFilter] = useState('all');
  const [plaidState, setPlaidState] = useState(null);
  const [recurringSuggestion, setRecurringSuggestion] = useState(null);
  const [ledgerScope, setLedgerScope] = useState(() => initialPosition.current.ledgerScope || 'all');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [accountsSection, setAccountsSection] = useState(() => ['accounts', 'connections', 'reconcile'].includes(initialPosition.current.accountsSection) ? initialPosition.current.accountsSection : 'accounts');
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [creditForecastDetail, setCreditForecastDetail] = useState(null);
  const [plaidAccountDraft, setPlaidAccountDraft] = useState(null);
  const [accountEditorError, setAccountEditorError] = useState('');
  const [plaidConnectRequest, setPlaidConnectRequest] = useState(0);
  const [theme, setTheme] = useState(readThemePreference);
  const [accountDraft, setAccountDraft] = useState(getDefaultAccountDraft(DEFAULT_LOOKUPS));
  const [editingAccountId, setEditingAccountId] = useState(null);
  const [selectedAccountId, setSelectedAccountId] = useState(() => initialPosition.current.selectedAccountId || null);
  const [transactionEntryMode, setTransactionEntryMode] = useState('single');
  const [transactionDialogOpen, setTransactionDialogOpen] = useState(false);
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [ruleDialogTab, setRuleDialogTab] = useState('details');
  const [ruleDetailsDirty, setRuleDetailsDirty] = useState(false);
  const recurringRowsInitial = useRef('[]');
  const [ruleDialogError, setRuleDialogError] = useState('');
  const [reconciliationDialogOpen, setReconciliationDialogOpen] = useState(false);
  const [statementReviewSelection, setStatementReviewSelection] = useState(null);
  const [statementReviewVersion, setStatementReviewVersion] = useState(0);
  const [reconciliationDialogError, setReconciliationDialogError] = useState('');
  const [inlineTransactionKey, setInlineTransactionKey] = useState(null);
  const [transactionError, setTransactionError] = useState('');
  useEffect(() => {
    if (inlineTransactionKey === null) return;
    const forms = document.querySelectorAll('.ledger-edit-title');
    const visibleForm = Array.from(forms).find((form) => form.getClientRects().length > 0);
    const mobileEditor = visibleForm?.closest('.mobile-transaction-editing');
    if (mobileEditor) {
      mobileEditor.focus({ preventScroll: true });
      if (window.matchMedia('(max-width: 820px)').matches) mobileEditor.scrollIntoView({ block: 'start' });
    } else visibleForm?.focus();
  }, [inlineTransactionKey]);
  const [transactionDraft, setTransactionDraft] = useState(getDefaultTransactionDraft());
  const [batchTransactionRows, setBatchTransactionRows] = useState(() => getDefaultBatchTransactionRows());
  const [transactionImportFile, setTransactionImportFile] = useState(null);
  const [transactionImportInputKey, setTransactionImportInputKey] = useState(0);
  const [transactionImportIsAppleCard, setTransactionImportIsAppleCard] = useState(false);
  const [transactionImportAccountId, setTransactionImportAccountId] = useState('');
  const [transactionImportDetecting, setTransactionImportDetecting] = useState(false);
  const [editingTransactionId, setEditingTransactionId] = useState(null);
  const [ledgerSort, setLedgerSort] = useState(() => initialPosition.current.ledgerSort || { key: 'date', direction: 'asc' });
  const [selectedLedgerEntryIds, setSelectedLedgerEntryIds] = useState([]);
  const [bulkLedgerStatus, setBulkLedgerStatus] = useState('cleared');
  const [ruleDraft, setRuleDraft] = useState(getDefaultRuleDraft());
  const [editingRuleId, setEditingRuleId] = useState(null);
  const [overrideDraft, setOverrideDraft] = useState(null);
  const [recurringModalRuleId, setRecurringModalRuleId] = useState(null);
  const [recurringOverrideRows, setRecurringOverrideRows] = useState([]);
  const [loanTab, setLoanTab] = useState(() => initialPosition.current.loanTab || 'manager');
  const [debtPayoffRows, setDebtPayoffRows] = useState([]);
  const [debtPayoffLoading, setDebtPayoffLoading] = useState(false);
  const [debtPayoffExtras, setDebtPayoffExtras] = useState(getDefaultDebtPayoffExtras);
  const [debtPayoffFixedTotal, setDebtPayoffFixedTotal] = useState(true);
  const [debtPayoffMethod, setDebtPayoffMethod] = useState('avalanche');
  const [debtPayoffStorageReady, setDebtPayoffStorageReady] = useState(false);
  const debtPayoffStorageKeyRef = useRef('');
  const [budgetMonth, setBudgetMonth] = useState(() => {
    try { if (/^\d{4}-\d{2}$/.test(initialPosition.current.budgetMonth || '')) return initialPosition.current.budgetMonth; const remembered = localStorage.getItem('cashmap.budgetLastMonth'); return localStorage.getItem('cashmap.budgetStartMode') !== 'current' && /^\d{4}-\d{2}$/.test(remembered || '') ? remembered : getMonthKey(getTodayKey()); } catch { return getMonthKey(getTodayKey()); }
  });
  const [budgetStartMode, setBudgetStartMode] = useState(() => { try { return localStorage.getItem('cashmap.budgetStartMode') === 'current' ? 'current' : 'remember'; } catch { return 'remember'; } });
  const [budgetVisibleMonths, setBudgetVisibleMonths] = useState(() => {
    try {
      const value = Number(localStorage.getItem('cashmap.budgetVisibleMonths'));
      return Number.isInteger(value) && value >= 1 ? Math.min(value, BUDGET_MONTH_COUNTS.at(-1)) : 2;
    } catch { return 2; }
  });
  const [budgetSummariesCollapsed, setBudgetSummariesCollapsed] = useState(() => { try { return localStorage.getItem('cashmap.budgetSummariesCollapsed') === 'true'; } catch { return false; } });
  const [budgetPlannerRows, setBudgetPlannerRows] = useState([]);
  const budgetSaveQueue = useRef(Promise.resolve());
  const [budgetCollapsedGroups, setBudgetCollapsedGroups] = useState(() => Array.isArray(initialPosition.current.budgetCollapsedGroups) ? initialPosition.current.budgetCollapsedGroups : []);
  const [showHiddenBudgetItems, setShowHiddenBudgetItems] = useState(false);
  const [simplefinToken, setSimplefinToken] = useState('');
  const [simplefinName, setSimplefinName] = useState('');
  const [budgetBankBusy, setBudgetBankBusy] = useState(false);
  const [showOverviewWarnings, setShowOverviewWarnings] = useState(false);
  const [reconciliationDraft, setReconciliationDraft] = useState(getDefaultReconciliationDraft());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsInitialFields = useRef(new Map());
  const settingsReturnScroll = useRef(0);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('cashmap.theme', theme); } catch { /* preference storage is optional */ }
  }, [theme]);
  useEffect(() => { try { localStorage.setItem('cashmap.budgetVisibleMonths', String(budgetVisibleMonths)); } catch { /* Device preferences are optional. */ } }, [budgetVisibleMonths]);
  useEffect(() => { try { localStorage.setItem('cashmap.budgetLastMonth', budgetMonth); localStorage.setItem('cashmap.budgetStartMode', budgetStartMode); } catch { /* Device preferences are optional. */ } }, [budgetMonth, budgetStartMode]);
  useEffect(() => { try { localStorage.setItem('cashmap.budgetSummariesCollapsed', String(budgetSummariesCollapsed)); } catch { /* Device preferences are optional. */ } }, [budgetSummariesCollapsed]);
  useEffect(() => {
    const popupSelector = '.budget-month-menu, .budget-category-menu, .budget-group-menu, .budget-cell-actions, .budget-activity';
    const closePopups = (event) => {
      const clickedPopup = event.target.closest(popupSelector);
      document.querySelectorAll(`.budget-workspace-months :is(${popupSelector})[open]`).forEach((popup) => {
        if (popup !== clickedPopup || (event.target.closest('button') && popup.matches('.budget-month-menu, .budget-cell-actions, .budget-group-menu, .budget-category-menu'))) popup.open = false;
      });
    };
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      document.querySelectorAll(`.budget-workspace-months :is(${popupSelector})[open]`).forEach((popup) => { popup.open = false; });
    };
    document.addEventListener('click', closePopups);
    document.addEventListener('keydown', closeOnEscape);
    return () => { document.removeEventListener('click', closePopups); document.removeEventListener('keydown', closeOnEscape); };
  }, []);
  const [settingsTab, setSettingsTab] = useState('profile');
  const [settingsCategoryName, setSettingsCategoryName] = useState('');
  const [settingsCategoryType, setSettingsCategoryType] = useState('expense');
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState({ type: '', message: '' });
  const [profileDraft, setProfileDraft] = useState(getDefaultProfileDraft());
  const [adminSettingsDraft, setAdminSettingsDraft] = useState(settingsDraftFromLookups(DEFAULT_LOOKUPS));
  const [settingsUsers, setSettingsUsers] = useState([]);
  const [householdDraft, setHouseholdDraft] = useState({ name: 'My Household' });
  const [householdRenameDraft, setHouseholdRenameDraft] = useState('');
  const [householdMembers, setHouseholdMembers] = useState([]);
  const [householdInvites, setHouseholdInvites] = useState([]);
  const [householdInviteRole, setHouseholdInviteRole] = useState('Member');
  const [latestInviteLink, setLatestInviteLink] = useState('');
  const [householdAssignmentDraft, setHouseholdAssignmentDraft] = useState({ userId: '', role: 'Member' });
  const [adminHouseholds, setAdminHouseholds] = useState([]);
  const [adminHouseholdSearch, setAdminHouseholdSearch] = useState('');
  const [adminHouseholdSort, setAdminHouseholdSort] = useState({ key: 'lastActivityAt', direction: 'desc' });
  const [adminSelectedHouseholdId, setAdminSelectedHouseholdId] = useState(null);
  const [archiveConfirm, setArchiveConfirm] = useState({ open: false, checked: false, householdId: null, householdName: '' });
  const [userDraft, setUserDraft] = useState({ username: '', role: 'Standard User', password: '', confirmPassword: '' });
  const [editingUserId, setEditingUserId] = useState(null);
  const [resetPasswordDraft, setResetPasswordDraft] = useState({ userId: null, password: '', confirmPassword: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState({ type: '', message: '' });

  useEffect(() => {
    loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (session.status !== 'authenticated') return undefined;
    const savePosition = () => {
      try { sessionStorage.setItem(WORKSPACE_POSITION_KEY, JSON.stringify({ activeView, transactionsSection, accountsSection, loanTab, budgetMonth, filters, ledgerScope, selectedAccountId, ledgerSort, budgetCollapsedGroups, scrollX: window.scrollX, scrollY: window.scrollY, budgetScroll: document.querySelector('.budget-sheet-scroll')?.scrollLeft || 0 })); } catch { /* Position storage is optional. */ }
    };
    window.addEventListener('pagehide', savePosition);
    return () => window.removeEventListener('pagehide', savePosition);
  }, [session.status, activeView, transactionsSection, accountsSection, loanTab, budgetMonth, filters, ledgerScope, selectedAccountId, ledgerSort, budgetCollapsedGroups]);
  useEffect(() => {
    if (session.status !== 'authenticated' || restoredScroll.current) return undefined;
    restoredScroll.current = true;
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      window.scrollTo(initialPosition.current.scrollX || 0, initialPosition.current.scrollY || 0);
      const sheet = document.querySelector('.budget-sheet-scroll');
      if (sheet) sheet.scrollLeft = initialPosition.current.budgetScroll || 0;
    }));
    return () => cancelAnimationFrame(frame);
  }, [session.status]);
  useEffect(() => { if (new URLSearchParams(window.location.search).has('oauth_state_id')) { setActiveView('accounts'); setAccountsSection('connections'); } }, []);
  useEffect(() => {
    const strip = budgetMonthStrip.current;
    const selected = strip?.querySelector('[aria-current="date"]');
    if (selected) strip.scrollLeft += selected.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - selected.offsetWidth) / 2;
  }, [activeView, budgetMonth, data.activeHousehold?.id, settingsOpen]);

  const lookups = data.lookups || DEFAULT_LOOKUPS;
  const isAdmin = session.user?.role === 'Admin';
  const settingsGroups = settingsGroupsFor(session.user?.role);
  const activeHousehold = data.activeHousehold || null;
  const currentHouseholdId = useRef(null);
  useEffect(() => { currentHouseholdId.current = activeHousehold?.id; }, [activeHousehold?.id]);
  const settingsHouseholdId = settingsTab === 'admin-households' ? adminSelectedHouseholdId : activeHousehold?.id;
  const canManageActiveHousehold = Boolean(activeHousehold?.canManage);
  const hasActiveHousehold = Boolean(activeHousehold?.id);
  useEffect(() => {
    let cancelled = false;
    setLedgerSearch('');
    setReviewAccountFilter('all');
    setPlaidState(null);
    if (activeHousehold?.id) {
      const householdId = activeHousehold.id;
      budgetApi.getPlaid().then(async (result) => {
        if (cancelled) return;
        setPlaidState(result);
        if (!activeHousehold.canEdit || !result.configured || !result.enabled || !result.connections.some((connection) => !connection.disconnected && Object.values(connection.mappings || {}).some(Boolean))) return;
        try {
          const sync = await budgetApi.syncPlaidDaily(householdId);
          if (cancelled || !sync.attempted) return;
          const [latest, workspace] = await Promise.all([budgetApi.getPlaid(), budgetApi.bootstrap()]);
          if (cancelled) return;
          setPlaidState(latest);
          setData((current) => current.activeHousehold?.id === householdId && workspace.activeHousehold?.id === householdId ? { ...current, transactions: workspace.transactions, recurringRules: workspace.recurringRules, recurringOverrides: workspace.recurringOverrides } : current);
          if (sync.failed) setBanner({ type:'error', message:'Automatic bank sync failed for one or more connections. Open Accounts ? Bank connections to retry.' });
        } catch {
          if (!cancelled) setBanner({ type:'error', message:'Could not complete automatic bank sync. Open Accounts ? Bank connections to retry.' });
        }
      }).catch(() => { if (!cancelled) setPlaidState(null); });
    }
    return () => { cancelled = true; };
  }, [activeHousehold?.id, activeHousehold?.canEdit]);
  const plaidReviewCount = (plaidState?.items || []).filter((item) => ['review', 'changed', 'removed-linked'].includes(item.workflow)).length;
  const simplefinReviewCount = (data.bankSyncItems || []).filter((item) => item.status === 'review').length;
  const canRefreshPlaid = activeHousehold?.canEdit && plaidState?.configured && plaidState.enabled
    && plaidState.connections.some((connection) => !connection.disconnected && Object.values(connection.mappings || {}).some(Boolean));

  async function refreshReviewTransactions() {
    const householdId = activeHousehold.id;
    const result = await budgetApi.syncAllPlaid(householdId);
    if (currentHouseholdId.current !== householdId) return result;
    const [latest, workspace] = await Promise.all([budgetApi.getPlaid(), budgetApi.bootstrap()]);
    if (currentHouseholdId.current !== householdId || workspace.activeHousehold?.id !== householdId) return result;
    setPlaidState(latest);
    setData((current) => current.activeHousehold?.id === householdId
      ? { ...current, transactions: workspace.transactions, recurringRules: workspace.recurringRules, recurringOverrides: workspace.recurringOverrides }
      : current);
    return result;
  }

  useEffect(() => {
    const storageKey = getDebtPayoffStorageKey(session.user?.id, activeHousehold?.id);
    debtPayoffStorageKeyRef.current = storageKey;
    setDebtPayoffStorageReady(false);

    if (!storageKey || typeof window === 'undefined') {
      setDebtPayoffRows([]);
      setDebtPayoffExtras(getDefaultDebtPayoffExtras());
      setDebtPayoffFixedTotal(true);
      setDebtPayoffMethod('avalanche');
      return;
    }

    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || 'null');
      setDebtPayoffRows(Array.isArray(saved?.rows) ? saved.rows : []);
      setDebtPayoffExtras({
        ...getDefaultDebtPayoffExtras(),
        ...(saved?.extras && typeof saved.extras === 'object' ? saved.extras : {}),
      });
      setDebtPayoffFixedTotal(typeof saved?.fixedTotalPayment === 'boolean' ? saved.fixedTotalPayment : true);
      setDebtPayoffMethod(saved?.method || 'avalanche');
    } catch {
      setDebtPayoffRows([]);
      setDebtPayoffExtras(getDefaultDebtPayoffExtras());
      setDebtPayoffFixedTotal(true);
      setDebtPayoffMethod('avalanche');
    } finally {
      setDebtPayoffStorageReady(true);
    }
  }, [session.user?.id, activeHousehold?.id]);

  useEffect(() => {
    const storageKey = debtPayoffStorageKeyRef.current;
    if (!debtPayoffStorageReady || !storageKey || typeof window === 'undefined') return;
    window.localStorage.setItem(storageKey, JSON.stringify({
      version: DEBT_PAYOFF_STORAGE_VERSION,
      rows: debtPayoffRows,
      extras: debtPayoffExtras,
      fixedTotalPayment: debtPayoffFixedTotal,
      method: debtPayoffMethod,
    }));
  }, [debtPayoffRows, debtPayoffExtras, debtPayoffFixedTotal, debtPayoffMethod, debtPayoffStorageReady]);

  const filteredAdminHouseholds = useMemo(() => {
    const query = adminHouseholdSearch.trim().toLowerCase();
    const filtered = query
      ? adminHouseholds.filter((household) => (
        [
          household.name,
          household.ownerUsername,
          household.ownerFirstName,
          household.ownerLastName,
          household.status,
        ].some((value) => String(value || '').toLowerCase().includes(query))
      ))
      : adminHouseholds;
    return [...filtered].sort((left, right) => {
      const leftValue = left[adminHouseholdSort.key] ?? '';
      const rightValue = right[adminHouseholdSort.key] ?? '';
      if (leftValue < rightValue) return adminHouseholdSort.direction === 'asc' ? -1 : 1;
      if (leftValue > rightValue) return adminHouseholdSort.direction === 'asc' ? 1 : -1;
      return left.id - right.id;
    });
  }, [adminHouseholds, adminHouseholdSearch, adminHouseholdSort]);
  const adminSelectedHousehold = useMemo(
    () => adminHouseholds.find((household) => household.id === adminSelectedHouseholdId) || null,
    [adminHouseholds, adminSelectedHouseholdId],
  );
  const activeAdminCount = settingsUsers.filter((user) => user.role === 'Admin' && !user.disabled).length;
  const ledgerAccounts = useMemo(
    () => data.accounts.filter((account) => (account.trackingType || 'cash') !== 'loan'),
    [data.accounts],
  );
  const cashAccounts = useMemo(() => ledgerAccounts.filter((account) => (account.trackingType || 'cash') === 'cash'), [ledgerAccounts]);
  const activeLedgerAccounts = useMemo(() => ledgerAccounts.filter((account) => account.isActive), [ledgerAccounts]);
  const activeCashAccounts = useMemo(
    () => cashAccounts.filter((account) => account.isActive),
    [cashAccounts],
  );
  const cashAccountIdsKey = ledgerAccounts.map((account) => account.id).join(',');
  const activeAccountIdsKey = activeCashAccounts.map((account) => account.id).join(',');
  const defaultActiveAccountId = activeCashAccounts[0]?.id ?? '';
  const defaultSecondaryAccountId = activeCashAccounts[1]?.id ?? '';
  const accountMap = Object.fromEntries(data.accounts.map((account) => [account.id, account]));
  const categoryOptions = useMemo(() => deriveCategoryOptions({
    lookups,
    transactions: data.transactions,
    recurringRules: data.recurringRules,
    budgets: data.budgets,
  }), [lookups, data.transactions, data.recurringRules, data.budgets]);
  const selectedAccount = ledgerAccounts.find((account) => account.id === selectedAccountId) || ledgerAccounts[0] || null;
  const recurringModalRule = data.recurringRules.find((rule) => rule.id === recurringModalRuleId) || null;
  const filledBatchRowCount = getMeaningfulBatchTransactionRows(batchTransactionRows).length;
  const selectedAccountFilter = filters.accountFilter === 'all' ? 'all' : Number(filters.accountFilter);
  const projection = buildProjection({
    accounts: data.accounts,
    transactions: data.transactions,
    recurringRules: data.recurringRules,
    recurringOverrides: data.recurringOverrides,
    startDate: filters.startDate,
    endDate: filters.endDate,
    statusFilter: filters.statusFilter,
    accountFilter: selectedAccountFilter,
    warningThreshold: lookups.cashWarningThreshold,
  });
  const currentAccountBalances = useMemo(() => {
    if (activeView !== 'accounts' || accountsSection !== 'accounts') return {};
    const today = getTodayKey();
    return buildProjection({
      accounts: data.accounts,
      transactions: data.transactions,
      recurringRules: data.recurringRules,
      recurringOverrides: data.recurringOverrides,
      startDate: today,
      endDate: today,
      todayKey: today,
      statusFilter: 'actual-cleared',
    }).rangeEndSnapshot.balances;
  }, [activeView, accountsSection, data.accounts, data.transactions, data.recurringRules, data.recurringOverrides]);
  const sortedVisibleEntries = useMemo(() => {
    const terms = ledgerSearch.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const formatters = { date: formatDateLabel, currency: formatCurrency };
    const entries = projection.visibleEntries.filter((entry) => matchesLedgerScope(entry, ledgerScope) && matchesLedgerSearch(entry, terms, formatters));
    return sortLedgerEntries(entries.map((entry) => {
      const showDestination = entry.toAccount && (selectedAccountFilter === entry.toAccountId || (selectedAccountFilter === 'all' && ledgerScope === 'credit' && entry.toAccount.trackingType === 'credit'));
      return showDestination ? { ...entry, accountBalanceAfter: entry.toAccountBalanceAfter } : entry;
    }), ledgerSort);
  }, [projection.visibleEntries, ledgerSort, ledgerScope, ledgerSearch, selectedAccountFilter]);
  const selectableLedgerEntries = sortedVisibleEntries.filter(isSelectableLedgerEntry);
  const selectedLedgerEntries = sortedVisibleEntries.filter((entry) => (
    selectedLedgerEntryIds.includes(getLedgerSelectionId(entry))
  ));
  const allVisibleLedgerSelected = selectableLedgerEntries.length > 0
    && selectableLedgerEntries.every((entry) => selectedLedgerEntryIds.includes(getLedgerSelectionId(entry)));
  const visibleLedgerSelectionKey = selectableLedgerEntries.map(getLedgerSelectionId).join('|');
  const isEditingGeneratedOccurrence = Boolean(
    !editingTransactionId && transactionDraft.recurringRuleId && transactionDraft.occurrenceKey,
  );
  const budgetRange = useMemo(() => getMonthBounds(budgetMonth), [budgetMonth]);
  const budgetMonths = useMemo(() => Array.from({ length: budgetVisibleMonths }, (_, index) => shiftMonthKey(budgetMonth, index)), [budgetMonth, budgetVisibleMonths]);
  const budgetLastDate = getMonthBounds(budgetMonths[budgetMonths.length - 1]).endDate;
  const budgetHistoryStart = [budgetRange.startDate, ...data.transactions.map((item) => item.date), ...data.recurringRules.map((item) => item.startsOn), ...data.budgets.map((item) => item.month ? `${item.month}-01` : String(item.createdAt || '').slice(0, 10))].filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort()[0];
  const budgetProjection = useMemo(() => buildProjection({
    accounts: data.accounts,
    transactions: data.transactions,
    recurringRules: data.recurringRules,
    recurringOverrides: data.recurringOverrides,
    startDate: budgetHistoryStart,
    endDate: budgetLastDate,
    statusFilter: 'all',
    accountFilter: 'all',
    warningThreshold: lookups.cashWarningThreshold,
  }), [
    data.accounts,
    data.transactions,
    data.recurringRules,
    data.recurringOverrides,
    budgetHistoryStart,
    budgetLastDate,
    lookups.cashWarningThreshold,
  ]);
  const budgetInsights = useMemo(() => buildBudgetInsights({
    budgets: data.budgets,
    entries: budgetProjection.allEntries,
    monthKey: budgetMonth,
  }), [data.budgets, budgetProjection.allEntries, budgetMonth]);
  const budgetMonthSpecs = useMemo(() => budgetMonths.map((month) => ({
    month,
    insights: buildBudgetInsights({ budgets: data.budgets, entries: budgetProjection.allEntries, monthKey: month }),
  })), [budgetMonths, data.budgets, budgetProjection.allEntries]);
  const budgetDisplayRows = budgetPlannerRows.map((row) => row.direction === 'income' && row.group !== 'Income' && !String(row.group || '').startsWith('Income: ') ? { ...row, group: 'Income' } : row);
  budgetMonthSpecs.flatMap((spec) => spec.insights.summaries).forEach((summary) => {
    if (!budgetDisplayRows.some((row) => row.direction === summary.direction && row.category.toLowerCase() === summary.category.toLowerCase())) {
      budgetDisplayRows.push({ rowId: `future-${summary.direction}-${summary.category.toLowerCase()}`, ...summary, amount: summary.hasBudget ? formatCurrency(summary.amount) : '', notes: summary.notes || '', group: summary.group && (summary.group !== 'Other' || summary.explicitGroup) ? summary.group : summary.direction === 'income' ? 'Income' : /\b(saving|emergency fund|reserve)\b/i.test(summary.category) ? 'Savings' : /\b(rent|mortgage|utility|water|power|electric|gas|internet|cell|phone|insurance|tax|loan|bill)\b/i.test(summary.category) ? 'Bills' : 'Usual Expenses' });
    }
  });
  budgetDisplayRows.forEach((row) => { if (row.direction === 'income' && row.group !== 'Income' && !String(row.group || '').startsWith('Income: ')) row.group = 'Income'; });
  const savedBudgetGroups = data.budgetPreferences?.groups || [];
  const budgetGroupOrder = [...new Set([...savedBudgetGroups, ...budgetDisplayRows.map((row) => row.group || (row.direction === 'income' ? 'Income' : 'Expenses'))])];
  for (const parent of ['Income', 'Expenses']) { const index = budgetGroupOrder.indexOf(parent); if (index >= 0) budgetGroupOrder.splice(index, 1); }
  budgetGroupOrder.unshift('Income');
  const incomeGroups = budgetGroupOrder.filter((name) => name.startsWith('Income: '));
  for (const name of incomeGroups) budgetGroupOrder.splice(budgetGroupOrder.indexOf(name), 1);
  budgetGroupOrder.splice(1, 0, ...incomeGroups, 'Expenses');
  const budgetCategoryKey = (row) => `${row.direction}|${row.category.trim().toLowerCase()}`;
  const budgetCategoryOrder = data.budgetPreferences?.categoryOrder || [];
  const hiddenBudgetGroups = data.budgetPreferences?.hiddenGroups || [];
  const hiddenBudgetCategories = data.budgetPreferences?.hiddenCategories || [];
  const allBudgetGroups = toActualCategoryGroups(budgetDisplayRows, budgetGroupOrder).map((group) => ({ ...group, categories: [...group.categories].sort((left, right) => {
    const index = (item) => { const found = budgetCategoryOrder.indexOf(budgetCategoryKey(item.cashMapRow)); return found < 0 ? Number.MAX_SAFE_INTEGER : found; };
    return index(left) - index(right) || left.name.localeCompare(right.name);
  }) }));
  const categoryHasValues = (row) => budgetMonthSpecs.some((spec) => {
    const summary = spec.insights.summaries.find((item) => item.direction === row.direction && item.category.trim().toLowerCase() === row.category.trim().toLowerCase());
    const carryover = getBudgetCarryover({ budgets: data.budgets, transactions: budgetProjection.allEntries, category: row.category, direction: row.direction, monthKey: spec.month, mode: data.budgetPreferences?.mode || 'tracking' });
    return Boolean(summary?.amount || summary?.actual || summary?.projectedOnly || carryover);
  });
  const actualBudgetCategoryGroups = allBudgetGroups.filter((group) => showHiddenBudgetItems || !hiddenBudgetGroups.includes(group.name) || group.categories.some((category) => categoryHasValues(category.cashMapRow))).map((group) => ({ ...group, allCategories: group.categories, categories: group.categories.filter((category) => showHiddenBudgetItems || !hiddenBudgetCategories.includes(budgetCategoryKey(category.cashMapRow)) || categoryHasValues(category.cashMapRow)) }));
  const reconciliationCandidates = data.transactions
    .filter((transaction) => {
      const accountId = Number(reconciliationDraft.accountId);
      if (!accountId) return false;
      const touchesAccount = transaction.accountId === accountId || transaction.toAccountId === accountId;
      if (!touchesAccount) return false;
      if (transaction.status === 'projected') return false;
      if (transaction.reconciliationId && !reconciliationDraft.transactionIds.includes(transaction.id)) return false;
      return !reconciliationDraft.statementEndingDate || transaction.date <= reconciliationDraft.statementEndingDate;
    })
    .sort((left, right) => left.date.localeCompare(right.date) || left.id - right.id);
  const selectedReconciliationTransactions = reconciliationCandidates.filter((transaction) => (
    reconciliationDraft.transactionIds.includes(transaction.id)
  ));
  const reconciliationClearedDelta = selectedReconciliationTransactions.reduce((sum, transaction) => (
    sum + getTransactionSignedAmountForAccount(transaction, Number(reconciliationDraft.accountId))
  ), 0);
  const reconciliationDifference = Number(reconciliationDraft.openingBalance || 0)
    + reconciliationClearedDelta
    - Number(reconciliationDraft.closingBalance || 0);

  useEffect(() => {
    if (!activeCashAccounts.length) return;
    setTransactionDraft((current) => (
      current.accountId ? current : { ...current, accountId: defaultActiveAccountId, toAccountId: defaultSecondaryAccountId }
    ));
    setBatchTransactionRows((current) => {
      let changed = false;
      const nextRows = current.map((row) => {
        if (row.accountId) return row;
        changed = true;
        return { ...row, accountId: defaultActiveAccountId, toAccountId: defaultSecondaryAccountId };
      });
      return changed ? nextRows : current;
    });
    setRuleDraft((current) => (
      current.accountId ? current : { ...current, accountId: defaultActiveAccountId, toAccountId: defaultSecondaryAccountId }
    ));
    setReconciliationDraft((current) => {
      if (current.accountId) return current;
      return { ...current, accountId: defaultActiveAccountId };
    });
  }, [activeAccountIdsKey, activeCashAccounts.length, defaultActiveAccountId, defaultSecondaryAccountId]);

  useEffect(() => {
    if (!ledgerAccounts.length) {
      setSelectedAccountId(null);
      return;
    }
    if (!selectedAccountId || !ledgerAccounts.some((account) => account.id === selectedAccountId)) {
      setSelectedAccountId(ledgerAccounts[0].id);
    }
  }, [ledgerAccounts, cashAccountIdsKey, selectedAccountId]);

  useEffect(() => {
    setBudgetPlannerRows(buildBudgetPlannerRows({
      summaries: budgetInsights.summaries,
    }));
  }, [budgetMonth, budgetInsights.summaries]);

  useEffect(() => {
    const visibleIds = new Set(visibleLedgerSelectionKey ? visibleLedgerSelectionKey.split('|') : []);
    setSelectedLedgerEntryIds((current) => {
      const next = current.filter((id) => visibleIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [visibleLedgerSelectionKey]);

  useEffect(() => {
    if (!inviteToken) {
      setInviteInfo(null);
      return;
    }
    let cancelled = false;
    budgetApi.getInvite(inviteToken)
      .then((response) => {
        if (cancelled) return;
        setInviteInfo(response.invite || null);
      })
      .catch((error) => {
        if (cancelled) return;
        setInviteInfo(null);
        setBanner({ type: 'error', message: error.message || 'Invite link could not be loaded.' });
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  function applyBootstrapPayload(payload) {
    startTransition(() => {
      setSession({ status: 'authenticated', user: payload.user });
      setData({
        lookups: payload.lookups,
        households: payload.households || [],
        activeHousehold: payload.activeHousehold || null,
        accounts: payload.accounts,
        transactions: payload.transactions,
        recurringRules: payload.recurringRules,
        recurringOverrides: payload.recurringOverrides,
        budgets: payload.budgets,
        budgetPreferences: payload.budgetPreferences || { mode: 'tracking', groups: [] },
        bankConnections: payload.bankConnections || [],
        bankSyncItems: payload.bankSyncItems || [],
        reconciliations: payload.reconciliations,
        loanPayments: payload.loanPayments || [],
        loanDraws: payload.loanDraws || [],
      });
      setProfileDraft((current) => ({
        ...getDefaultProfileDraft(payload.user),
        currentPassword: current.currentPassword || '',
        newPassword: current.newPassword || '',
        confirmPassword: current.confirmPassword || '',
      }));
      setHouseholdRenameDraft(payload.activeHousehold?.name || '');
      setAccountDraft(getDefaultAccountDraft(payload.lookups));
      const payloadCashAccounts = payload.accounts.filter((account) => (account.trackingType || 'cash') !== 'loan' && account.isActive);
      setTransactionDraft(getDefaultTransactionDraft(payloadCashAccounts));
      setEditingTransactionId(null);
      setInlineTransactionKey(null);
      setTransactionDialogOpen(false);
      setRuleDialogOpen(false);
      setReconciliationDialogOpen(false);
      setTransactionError('');
      setBatchTransactionRows(getDefaultBatchTransactionRows(payloadCashAccounts));
      setRuleDraft(getDefaultRuleDraft(payloadCashAccounts));
      setReconciliationDraft(getDefaultReconciliationDraft(payloadCashAccounts, payload.reconciliations));
      setSelectedAccountId((current) => current ?? payloadCashAccounts[0]?.id ?? null);
      setBanner({ type: '', message: '' });
    });
  }

  async function refreshActiveHouseholdMembers(householdId = data.activeHousehold?.id) {
    if (!householdId) {
      setHouseholdMembers([]);
      setHouseholdInvites([]);
      setLatestInviteLink('');
      return;
    }
    const response = await budgetApi.listHouseholdMembers(householdId);
    setHouseholdMembers(response.members || []);
    setHouseholdInvites(response.invites || []);
    setHouseholdRenameDraft(response.household?.name || data.activeHousehold?.name || '');
  }

  function getTargetHouseholdId() {
    return settingsHouseholdId || null;
  }

  async function loadWorkspace() {
    setBusy(true);
    try {
      const payload = await budgetApi.bootstrap();
      applyBootstrapPayload(payload);
    } catch (error) {
      if (error.status === 401) {
        clearNotices();
        setSettingsOpen(false);
        setSession({ status: 'anonymous', user: null });
        setData({
          lookups: DEFAULT_LOOKUPS,
          households: [],
          activeHousehold: null,
          accounts: [],
          transactions: [],
          recurringRules: [],
          recurringOverrides: [],
          budgets: [],
          budgetPreferences: { mode: 'tracking', groups: [] },
          bankConnections: [],
          bankSyncItems: [],
          reconciliations: [],
          loanPayments: [],
          loanDraws: [],
        });
        setBanner({ type: '', message: '' });
      } else {
        setBanner({ type: 'error', message: error.message });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleLogin(credentials) {
    setBusy(true);
    try {
      await budgetApi.login(credentials);
      await loadWorkspace();
      if (inviteToken && inviteInfo) {
        setBanner({ type: 'success', message: `Invite ready for ${inviteInfo.householdName}. Use Join Household to connect this account.` });
      }
    } catch (error) {
      setBanner({ type: 'error', message: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleSignup(credentials) {
    if (
      !credentials.username
      || !credentials.password
      || !credentials.confirmPassword
      || !credentials.firstName
      || !credentials.lastName
      || !credentials.gender
      || !credentials.annualHouseholdIncome
    ) {
      setBanner({ type: 'error', message: 'Username, name, income range, and password fields are required.' });
      return;
    }
    if (credentials.password !== credentials.confirmPassword) {
      setBanner({ type: 'error', message: 'Passwords do not match.' });
      return;
    }
    if (credentials.password.length < PASSWORD_MIN_LENGTH) {
      setBanner({ type: 'error', message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.` });
      return;
    }
    setBusy(true);
    try {
      await budgetApi.signup({
        username: credentials.username,
        password: credentials.password,
        firstName: credentials.firstName,
        lastName: credentials.lastName,
        phone: credentials.phone,
        gender: credentials.gender,
        annualHouseholdIncome: credentials.annualHouseholdIncome,
        inviteToken: inviteToken || undefined,
      });
      if (inviteToken) {
        clearInviteTokenFromUrl();
        setInviteToken('');
        setInviteInfo(null);
      }
      await loadWorkspace();
    } catch (error) {
      setBanner({ type: 'error', message: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleAuth({ credential }) {
    setBusy(true);
    try {
      await budgetApi.googleAuth({
        credential,
        inviteToken: inviteToken || undefined,
      });
      if (inviteToken) {
        clearInviteTokenFromUrl();
        setInviteToken('');
        setInviteInfo(null);
      }
      await loadWorkspace();
    } catch (error) {
      setBanner({ type: 'error', message: error.message || 'Google sign-in failed.' });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!settingsOpen || settingsTab !== 'households') return;
    refreshActiveHouseholdMembers().catch((error) => {
      setSettingsNotice('error', error.message || 'Could not load household details.');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsOpen, settingsTab, data.activeHousehold?.id]);

  useEffect(() => {
    if (!settingsOpen || settingsTab !== 'admin-households' || !isAdmin) return;
    refreshAdminHouseholds().catch((error) => {
      setSettingsNotice('error', error.message || 'Could not load admin household data.');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsOpen, settingsTab, isAdmin]);

  useEffect(() => {
    if (session.status === 'authenticated' && !hasActiveHousehold && activeView !== 'overview') {
      setActiveView('overview');
    }
  }, [activeView, hasActiveHousehold, session.status]);

  useEffect(() => {
    if (!hasActiveHousehold || activeView !== 'loans' || loanTab !== 'payoff' || !debtPayoffStorageReady) return;
    refreshDebtPayoffLoanRows().catch((error) => {
      setBanner({ type: 'error', message: error.message || 'Could not refresh loan payoff rows.' });
    });
  }, [activeView, loanTab, hasActiveHousehold, debtPayoffStorageReady]);

  async function handleLogout() {
    setBusy(true);
    try {
      await budgetApi.logout();
      clearNotices();
      setSession({ status: 'anonymous', user: null });
      setData({
        lookups: DEFAULT_LOOKUPS,
        households: [],
        activeHousehold: null,
        accounts: [],
        transactions: [],
        recurringRules: [],
        recurringOverrides: [],
        budgets: [],
        budgetPreferences: { mode: 'tracking', groups: [] },
        bankConnections: [],
        bankSyncItems: [],
        reconciliations: [],
        loanPayments: [],
        loanDraws: [],
      });
      setSettingsOpen(false);
      setSettingsUsers([]);
      setHouseholdMembers([]);
      setHouseholdInvites([]);
    } catch (error) {
      setBanner({ type: 'error', message: error.message });
    } finally {
      setBusy(false);
    }
  }

  function setSuccess(message) {
    setBanner({ type: 'success', message });
  }

  function setFailure(error) {
    setBanner({ type: 'error', message: error.message || String(error) });
  }

  async function canLeaveSettings() {
    if (settingsBusy) return false;
    if (hasUnsavedFields(settingsInitialFields.current)) {
      if (!await confirm({ title: 'Discard settings changes?', message: 'Your unsaved settings changes will be lost.', confirmLabel: 'Discard' })) return false;
      if (['profile', 'security'].includes(settingsTab)) resetProfileDraft();
      if (settingsTab === 'defaults') setAdminSettingsDraft(settingsDraftFromLookups(lookups));
      if (settingsTab === 'users') { resetUserDraft(); setResetPasswordDraft({ userId: null, password: '', confirmPassword: '' }); }
      if (['households', 'admin-households'].includes(settingsTab)) {
        setHouseholdDraft({ name: 'My Household' });
        setHouseholdRenameDraft((settingsTab === 'admin-households' ? adminSelectedHousehold?.name : data.activeHousehold?.name) || '');
        setHouseholdInviteRole('Member');
        setHouseholdAssignmentDraft({ userId: '', role: 'Member' });
      }
      if (settingsTab === 'categories') { setSettingsCategoryName(''); setSettingsCategoryType('expense'); }
    }
    settingsInitialFields.current.clear();
    return true;
  }

  async function closeSettings() {
    if (!await canLeaveSettings()) return;
    setSettingsOpen(false);
    requestAnimationFrame(() => window.scrollTo(0, settingsReturnScroll.current));
  }

  async function selectSettingsSection(id) {
    if (id === settingsTab || !settingsGroups.some(({ sections }) => sections.some((section) => section.id === id))) return;
    if (!await canLeaveSettings()) return;
    setSettingsMessage({ type: '', message: '' });
    setSettingsTab(id);
    window.scrollTo(0, 0);
  }

  async function navigateWorkspace(id) {
    if (settingsOpen && !await canLeaveSettings()) return;
    if (activeView === id && !settingsOpen) return;
    setSettingsOpen(false);
    setActiveView(id);
    window.scrollTo(0, 0);
  }

  function setSettingsNotice(type, message) {
    if (type === 'success') settingsInitialFields.current.clear();
    setSettingsMessage({ type, message });
  }

  function resetProfileDraft() {
    setProfileDraft(getDefaultProfileDraft(session.user));
  }

  function resetUserDraft() {
    setEditingUserId(null);
    setUserDraft({ username: '', role: 'Standard User', password: '', confirmPassword: '' });
    setResetPasswordDraft({ userId: null, password: '', confirmPassword: '' });
  }

  async function refreshSettingsUsers() {
    if (!isAdmin) return;
    const response = await budgetApi.listUsers();
    setSettingsUsers(response.users || []);
  }

  async function refreshAdminHouseholds(selectedId = adminSelectedHouseholdId) {
    if (!isAdmin) return;
    const response = await budgetApi.listAdminHouseholds();
    const households = response.households || [];
    setAdminHouseholds(households);
    const nextId = selectedId && households.some((item) => item.id === selectedId)
      ? selectedId
      : households[0]?.id || null;
    setAdminSelectedHouseholdId(nextId);
    if (nextId) {
      await refreshActiveHouseholdMembers(nextId);
    } else {
      setHouseholdMembers([]);
      setHouseholdInvites([]);
    }
  }

  async function openSettings(tab = 'profile') {
    const activeTab = settingsGroups.some(({ sections }) => sections.some(({ id }) => id === tab)) ? tab : 'profile';
    if (settingsOpen) return selectSettingsSection(activeTab);
    settingsReturnScroll.current = window.scrollY;
    setSettingsOpen(true);
    window.scrollTo(0, 0);
    setSettingsTab(activeTab);
    setSettingsMessage({ type: '', message: '' });
    setAdminSettingsDraft(settingsDraftFromLookups(lookups));
    setHouseholdDraft({ name: 'My Household' });
    setHouseholdAssignmentDraft({ userId: '', role: 'Member' });
    setHouseholdInviteRole('Member');
    setLatestInviteLink('');
    resetProfileDraft();
    resetUserDraft();

    setSettingsBusy(true);
    try {
      if (isAdmin) {
        const [settingsResponse, usersResponse] = await Promise.all([
          budgetApi.getSettings(),
          budgetApi.listUsers(),
        ]);
        setAdminSettingsDraft(settingsDraftFromLookups({
          ...lookups,
          ...(settingsResponse.settings || {}),
        }));
        setSettingsUsers(usersResponse.users || []);
      }
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not load settings.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function switchActiveHousehold(householdId) {
    if (settingsOpen && !await canLeaveSettings()) return;
    setBusy(true);
    try {
      const payload = await budgetApi.switchHousehold(householdId);
      clearNotices();
      applyBootstrapPayload(payload);
      setSuccess('Household switched.');
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function acceptPendingInvite() {
    if (!inviteToken || !inviteInfo) return;
    setBusy(true);
    try {
      const payload = await budgetApi.acceptInvite(inviteToken);
      applyBootstrapPayload(payload);
      clearInviteTokenFromUrl();
      setInviteToken('');
      setInviteInfo(null);
      setBanner({ type: 'success', message: `Joined ${inviteInfo.householdName}.` });
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function createHouseholdFromSettings(event) {
    event.preventDefault();
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.createHousehold({ name: householdDraft.name || 'My Household' });
      setHouseholdDraft({ name: 'My Household' });
      await loadWorkspace();
      if (settingsOpen) {
        setSettingsTab('households');
      }
      setSettingsNotice('success', 'Household created.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not create household.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function renameActiveHousehold(event) {
    event.preventDefault();
    const householdId = getTargetHouseholdId();
    if (!householdId) return;
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.renameHousehold(householdId, { name: householdRenameDraft });
      await loadWorkspace();
      await refreshActiveHouseholdMembers(householdId);
      if (settingsTab === 'admin-households' && isAdmin) {
        await refreshAdminHouseholds(householdId);
      }
      setSettingsNotice('success', 'Household updated.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not update household.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function createInviteLink(event) {
    event.preventDefault();
    const householdId = getTargetHouseholdId();
    if (!householdId) return;
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      const response = await budgetApi.createHouseholdInvite(householdId, { role: householdInviteRole });
      setLatestInviteLink(response.invite?.inviteUrl || '');
      await refreshActiveHouseholdMembers(householdId);
      setSettingsNotice('success', 'Invite link created.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not create invite.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function saveProfileDetails(event) {
    event.preventDefault();
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      const response = await budgetApi.updateOwnProfile({
        firstName: profileDraft.firstName,
        lastName: profileDraft.lastName,
        phone: profileDraft.phone,
        gender: profileDraft.gender,
        annualHouseholdIncome: profileDraft.annualHouseholdIncome,
      });
      setSession((current) => ({ ...current, user: response.user }));
      setProfileDraft((current) => ({
        ...getDefaultProfileDraft(response.user),
        currentPassword: current.currentPassword,
        newPassword: current.newPassword,
        confirmPassword: current.confirmPassword,
      }));
      setSettingsNotice('success', 'Profile updated.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not update profile.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function updateMemberRole(memberId, role) {
    const householdId = getTargetHouseholdId();
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.updateHouseholdMember(memberId, { role });
      await refreshActiveHouseholdMembers(householdId);
      await loadWorkspace();
      if (settingsTab === 'admin-households' && isAdmin) {
        await refreshAdminHouseholds(householdId);
      }
      setSettingsNotice('success', 'Member role updated.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not update member role.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function leaveHousehold(household) {
    if (!household?.id) return;
    if (!await confirm({ title: `Leave ${household.name}?`, message: 'You will lose access to this household.', confirmLabel: 'Leave household' })) return;
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.leaveHousehold(household.id);
      await loadWorkspace();
      if (settingsTab === 'admin-households' && isAdmin) {
        await refreshAdminHouseholds(household.id);
      } else {
        await refreshActiveHouseholdMembers();
      }
      setSettingsNotice('success', `You left ${household.name}.`);
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not leave household.');
    } finally {
      setSettingsBusy(false);
    }
  }

  function openArchiveHouseholdConfirm(household) {
    setArchiveConfirm({
      open: true,
      checked: false,
      householdId: household.id,
      householdName: household.name,
    });
  }

  async function confirmArchiveHousehold() {
    if (!archiveConfirm.householdId) return;
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.archiveHousehold(archiveConfirm.householdId, {
        confirmArchive: true,
        acknowledgePermanentDelete: archiveConfirm.checked,
      });
      setArchiveConfirm({ open: false, checked: false, householdId: null, householdName: '' });
      await loadWorkspace();
      if (settingsTab === 'admin-households' && isAdmin) {
        await refreshAdminHouseholds();
      } else {
        await refreshActiveHouseholdMembers();
      }
      setSettingsNotice('success', 'Household archived. It can be restored by an admin for 30 days.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not archive household.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function restoreArchivedHousehold(householdId) {
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.restoreAdminHousehold(householdId);
      await refreshAdminHouseholds(householdId);
      setSettingsNotice('success', 'Household restored.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not restore household.');
    } finally {
      setSettingsBusy(false);
    }
  }

  function setAdminHouseholdSortKey(sortKey) {
    setAdminHouseholdSort((current) => (
      current.key === sortKey
        ? { key: sortKey, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key: sortKey, direction: sortKey === 'name' ? 'asc' : 'desc' }
    ));
  }

  async function addCurrentAdminToHousehold(householdId) {
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.addHouseholdMember(householdId, { userId: session.user.id, role: 'Member' });
      await refreshAdminHouseholds(householdId);
      await loadWorkspace();
      setSettingsNotice('success', 'You were added to the household.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not add you to the household.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function removeCurrentAdminFromHousehold(household) {
    if (!household?.currentUserMembershipId) return;
    if (!await confirm({ title: `Remove yourself from ${household.name}?`, message: 'This will remove your membership from the household.', confirmLabel: 'Remove' })) return;
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.removeHouseholdMember(household.currentUserMembershipId);
      await refreshAdminHouseholds(household.id);
      await loadWorkspace();
      setSettingsNotice('success', 'You were removed from the household.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not remove you from the household.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function removeMember(member) {
    const householdId = getTargetHouseholdId();
    if (!await confirm({ title: `Remove ${member.username}?`, message: 'This member will lose access to the household.', confirmLabel: 'Remove' })) return;
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.removeHouseholdMember(member.id);
      await refreshActiveHouseholdMembers(householdId);
      await loadWorkspace();
      if (settingsTab === 'admin-households' && isAdmin) {
        await refreshAdminHouseholds(householdId);
      }
      setSettingsNotice('success', 'Member removed.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not remove member.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function addExistingUserToHousehold(event) {
    event.preventDefault();
    const householdId = getTargetHouseholdId();
    if (!householdId) return;
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      await budgetApi.addHouseholdMember(householdId, {
        userId: Number(householdAssignmentDraft.userId),
        role: householdAssignmentDraft.role,
      });
      setHouseholdAssignmentDraft({ userId: '', role: 'Member' });
      await refreshActiveHouseholdMembers(householdId);
      if (settingsTab === 'admin-households' && isAdmin) {
        await refreshAdminHouseholds(householdId);
      }
      setSettingsNotice('success', 'User assigned to household.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not assign user.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function changeOwnPassword(event) {
    event.preventDefault();
    setSettingsMessage({ type: '', message: '' });
    const { currentPassword, newPassword, confirmPassword } = profileDraft;
    if (!currentPassword || !newPassword || !confirmPassword) {
      setSettingsNotice('error', 'All password fields are required.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setSettingsNotice('error', 'New passwords do not match.');
      return;
    }
    if (newPassword.length < PASSWORD_MIN_LENGTH) {
      setSettingsNotice('error', `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
      return;
    }

    setSettingsBusy(true);
    try {
      await budgetApi.updateOwnPassword({ currentPassword, newPassword });
      resetProfileDraft();
      setSettingsNotice('success', 'Password updated.');
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not update password.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function saveAdminSettings(event) {
    event.preventDefault();
    if (!isAdmin) return;
    setSettingsBusy(true);
    try {
      const payload = {
        cashWarningThreshold: Number(adminSettingsDraft.cashWarningThreshold || 0),
        cashAccountTypes: splitSettingsList(adminSettingsDraft.cashAccountTypes),
        categorySuggestions: splitSettingsList(adminSettingsDraft.categorySuggestions),
      };
      const response = await budgetApi.updateSettings(payload);
      setAdminSettingsDraft(settingsDraftFromLookups({
        ...lookups,
        ...(response.settings || {}),
      }));
      setSettingsNotice('success', 'Default settings saved.');
      await loadWorkspace();
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not save settings.');
    } finally {
      setSettingsBusy(false);
    }
  }

  function editSettingsUser(user) {
    setEditingUserId(user.id);
    setUserDraft({
      username: user.username,
      role: user.role,
      password: '',
      confirmPassword: '',
    });
    setResetPasswordDraft({ userId: null, password: '', confirmPassword: '' });
    setSettingsMessage({ type: '', message: '' });
  }

  async function saveSettingsUser(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const username = normalizeUsername(userDraft.username);
    const role = USER_ROLES.includes(userDraft.role) ? userDraft.role : 'Standard User';
    setSettingsMessage({ type: '', message: '' });

    if (!username) {
      setSettingsNotice('error', 'Username is required.');
      return;
    }

    setSettingsBusy(true);
    try {
      if (editingUserId) {
        const existing = settingsUsers.find((user) => user.id === editingUserId);
        if (existing?.role === 'Admin' && role !== 'Admin' && !hasAnotherActiveAdmin(settingsUsers, existing.id)) {
          throw new Error('At least one admin must remain.');
        }
        const response = await budgetApi.updateUser(editingUserId, { username, role });
        if (response.user?.id === session.user?.id) {
          setSession({ status: 'authenticated', user: response.user });
        }
        setSettingsNotice('success', 'User updated.');
      } else {
        if (!userDraft.password || !userDraft.confirmPassword) {
          throw new Error('Password and confirmation are required.');
        }
        if (userDraft.password !== userDraft.confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        if (userDraft.password.length < PASSWORD_MIN_LENGTH) {
          throw new Error(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
        }
        await budgetApi.createUser({ username, role, password: userDraft.password });
        setSettingsNotice('success', 'User created.');
      }
      resetUserDraft();
      await refreshSettingsUsers();
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not save user.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function toggleSettingsUserDisabled(user) {
    if (!isAdmin) return;
    const disabled = !user.disabled;
    if (disabled && user.role === 'Admin' && !hasAnotherActiveAdmin(settingsUsers, user.id)) {
      setSettingsNotice('error', 'Keep at least one admin active.');
      return;
    }
    setSettingsBusy(true);
    try {
      await budgetApi.updateUser(user.id, { disabled });
      await refreshSettingsUsers();
      setSettingsNotice('success', disabled ? 'User disabled.' : 'User enabled.');
      if (disabled && user.id === session.user?.id) {
        await handleLogout();
      }
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not update user.');
    } finally {
      setSettingsBusy(false);
    }
  }

  function startUserPasswordReset(user) {
    setResetPasswordDraft({ userId: user.id, password: '', confirmPassword: '' });
    setSettingsMessage({ type: '', message: '' });
  }

  async function resetSettingsUserPassword(user) {
    if (!isAdmin) return;
    if (!resetPasswordDraft.password || !resetPasswordDraft.confirmPassword) {
      setSettingsNotice('error', 'Enter password and confirmation.');
      return;
    }
    if (resetPasswordDraft.password !== resetPasswordDraft.confirmPassword) {
      setSettingsNotice('error', 'Passwords do not match.');
      return;
    }
    if (resetPasswordDraft.password.length < PASSWORD_MIN_LENGTH) {
      setSettingsNotice('error', `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
      return;
    }
    setSettingsBusy(true);
    try {
      await budgetApi.resetUserPassword(user.id, resetPasswordDraft.password);
      setResetPasswordDraft({ userId: null, password: '', confirmPassword: '' });
      setSettingsNotice('success', `Password reset for ${user.username}.`);
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not reset password.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function deleteSettingsUser(user) {
    if (!isAdmin) return;
    if (user.role === 'Admin' && !hasAnotherActiveAdmin(settingsUsers, user.id)) {
      setSettingsNotice('error', 'Cannot delete the last admin.');
      return;
    }
    if (!await confirm({ title: `Delete user "${user.username}"?`, message: 'This permanently deletes the user account.', confirmLabel: 'Delete user', danger: true })) return;
    setSettingsBusy(true);
    try {
      await budgetApi.deleteUser(user.id);
      await refreshSettingsUsers();
      setSettingsNotice('success', 'User deleted.');
      if (user.id === session.user?.id) {
        await handleLogout();
      }
    } catch (error) {
      setSettingsNotice('error', error.message || 'Could not delete user.');
    } finally {
      setSettingsBusy(false);
    }
  }

  function resetAccountEditor() {
    setEditingAccountId(null);
    setAccountDraft(getDefaultAccountDraft(lookups));
    setPlaidAccountDraft(null);
    setAccountEditorError('');
    setAccountDialogOpen(false);
  }

  function resetTransactionEditor() {
    setTransactionError('');
    setEditingTransactionId(null);
    setTransactionDraft(getDefaultTransactionDraft(activeLedgerAccounts));
  }

  function resetBatchTransactionEditor() {
    setBatchTransactionRows(getDefaultBatchTransactionRows(activeLedgerAccounts));
  }

  function resetTransactionImport() {
    setTransactionImportFile(null);
    setTransactionImportIsAppleCard(false);
    setTransactionImportAccountId('');
    setTransactionImportDetecting(false);
    setTransactionImportInputKey((current) => current + 1);
  }

  async function selectTransactionImportFile(file) {
    setTransactionImportFile(file);
    setTransactionImportIsAppleCard(false);
    setTransactionImportAccountId('');
    setTransactionImportDetecting(Boolean(file));
    if (!file) return;
    try {
      const isAppleCard = await isAppleCardExportFile(file);
      setTransactionImportIsAppleCard(isAppleCard);
      if (isAppleCard) {
        const likelyCard = ledgerAccounts.find((account) => account.trackingType === 'credit' && /apple\s*card/i.test(account.name))
          || (ledgerAccounts.filter((account) => account.trackingType === 'credit').length === 1 ? ledgerAccounts.find((account) => account.trackingType === 'credit') : null);
        if (likelyCard) setTransactionImportAccountId(String(likelyCard.id));
      }
    } catch (error) {
      setFailure(error);
    } finally {
      setTransactionImportDetecting(false);
    }
  }

  function resetRuleEditor() {
    setEditingRuleId(null);
    setRecurringSuggestion(null);
    setRuleDraft(getDefaultRuleDraft(activeLedgerAccounts));
  }

  function createRuleFromSuggestion(stream, accountId, category) {
    resetRuleEditor();
    const frequency = { WEEKLY: ['week', 1], BIWEEKLY: ['week', 2], MONTHLY: ['month', 1], ANNUALLY: ['month', 12] }[stream.frequency];
    const today = getTodayKey();
    const startsOn = stream.nextDate && stream.nextDate >= today ? stream.nextDate : today;
    const date = new Date(`${startsOn}T00:00:00Z`);
    setRuleDraft({ ...getDefaultRuleDraft(activeLedgerAccounts), title: stream.description, amount: String(stream.amount), direction: stream.direction, accountId, category, startsOn, weekday: String(date.getUTCDay()), monthDay: String(date.getUTCDate()), frequencyUnit: frequency?.[0] || 'month', frequencyInterval: String(frequency?.[1] || 1) });
    setRecurringSuggestion({ connectionId: stream.connection.id, streamId: stream.streamId });
    setRuleDialogTab('details');
    setRuleDialogError(frequency ? '' : 'Plaid could not provide a supported schedule. Please choose the frequency and start date.');
    setRuleDetailsDirty(false);
    setRuleDialogOpen(true);
  }

  function closeRuleEditor() {
    setRuleDialogOpen(false);
    setRuleDialogError('');
    setRuleDetailsDirty(false);
    closeRecurringOverrideModal();
    resetRuleEditor();
  }

  function resetOverrideEditor() {
    setOverrideDraft(null);
  }

  async function addBudgetPlannerCategory(name, group) {
    const category = name.trim();
    if (!category) return false;
    const direction = group === 'Income' || group.startsWith('Income: ') ? 'income' : 'expense';
    if (data.budgets.some((row) => row.direction === direction && row.category.trim().toLowerCase() === category.toLowerCase())) { setBanner({ type: 'error', message: `That ${direction} category already exists.` }); return false; }
    try {
      const payload = { scope: 'default', category, direction, mode: direction === 'income' ? 'goal' : 'limit', amount: 0, notes: '', group, explicitGroup: true, carryover: false };
      const save = () => budgetApi.saveBudgetPlanner([payload]);
      const pending = budgetSaveQueue.current.then(save, save);
      budgetSaveQueue.current = pending;
      const response = await pending;
      setData((current) => ({ ...current, budgets: response.budgets }));
      return true;
    } catch (error) { setFailure(error); return false; }
  }

  async function setCategoryType(name, newDirection) {
    setSettingsBusy(true);
    setSettingsMessage({ type: '', message: '' });
    try {
      const save = () => budgetApi.editBudgetStructure({ kind: 'category', action: 'retype', name, direction: newDirection, newDirection });
      const pending = budgetSaveQueue.current.then(save, save);
      budgetSaveQueue.current = pending;
      await pending;
      await loadWorkspace();
      setSettingsNotice('success', `Category type updated for ${name}.`);
    } catch (error) { setSettingsNotice('error', error.message || 'Could not update category type.'); }
    finally { setSettingsBusy(false); }
  }

  async function updateBudgetPreferences(change) {
    try {
      const save = async () => {
        const { preferences } = await budgetApi.getBudgetPreferences();
        return budgetApi.saveBudgetPreferences({ ...preferences, ...change(preferences) });
      };
      const pending = budgetSaveQueue.current.then(save, save);
      budgetSaveQueue.current = pending;
      const response = await pending;
      setData((current) => ({ ...current, budgetPreferences: response.preferences }));
      return true;
    } catch (error) { setFailure(error); return false; }
  }

  async function addBudgetGroup(name, parent = 'Expenses') {
    const rawGroup = name.trim();
    const group = parent === 'Income' ? `Income: ${rawGroup}` : rawGroup;
    if (!rawGroup || ['income', 'expenses'].includes(rawGroup.toLowerCase())) { setBanner({ type: 'error', message: 'Choose a group name other than Income or Expenses.' }); return false; }
    try {
      if (budgetGroupOrder.some((existing) => existing.toLowerCase() === group.toLowerCase())) {
        setBanner({ type: 'error', message: 'A group with that name already exists.' });
        return false;
      }
      return await updateBudgetPreferences((preferences) => ({ groups: [...new Set([group, ...(preferences.groups || []), ...budgetGroupOrder])] }));
    } catch (error) { setFailure(error); return false; }
  }

  function resetReconciliationEditor() {
    setReconciliationDraft(getDefaultReconciliationDraft(activeCashAccounts, data.reconciliations));
  }

  function closeReconciliationEditor() {
    setReconciliationDialogOpen(false);
    setReconciliationDialogError('');
    resetReconciliationEditor();
  }

  async function saveAccount(event) {
    event.preventDefault();
    setBusy(true);
    setAccountEditorError('');
    let mappingFailure = '';
    let savedMessage = '';
    try {
      const payload = {
        ...accountDraft,
        trackingType: accountDraft.trackingType,
        accountType: accountDraft.trackingType === 'credit' ? 'Credit Card' : accountDraft.accountType,
        openingBalance: accountDraft.trackingType === 'credit' ? -Math.abs(Number(accountDraft.openingBalance || 0)) : Number(accountDraft.openingBalance || 0),
        openingBalanceDate: accountDraft.openingBalanceDate,
        sortOrder: Number(accountDraft.sortOrder || 0),
        warningBalance: Number(accountDraft.warningBalance || 0),
        minimumBalance: Number(accountDraft.minimumBalance || 0),
        loanDetails: null,
        creditDetails: accountDraft.trackingType === 'credit' ? { statementDay: Number(accountDraft.statementDay), statementWeekendAdjustment: accountDraft.statementWeekendAdjustment, statementClosingDates: accountDraft.statementClosingDates.split(/[,\s]+/).map((value) => value.trim()).filter(Boolean), dueDay: Number(accountDraft.dueDay), paymentAccountId: accountDraft.paymentAccountId ? Number(accountDraft.paymentAccountId) : null, minimumEstimate: Number(accountDraft.minimumEstimate || 0), weekendAdjustment: accountDraft.weekendAdjustment } : null,
      };
      if (editingAccountId) {
        await budgetApi.updateAccount(editingAccountId, payload);
        savedMessage = 'Account updated.';
      } else {
        const created = await budgetApi.createAccount(payload);
        setSelectedAccountId(created.account.id);
        if (plaidAccountDraft) {
          try {
            const latest = await budgetApi.getPlaid();
            const connection = latest.connections.find((item) => item.id === plaidAccountDraft.connectionId);
            if (!connection || connection.mappings?.[plaidAccountDraft.remoteId]) throw new Error('The bank account is no longer available for mapping.');
            await budgetApi.savePlaidMappings(connection.id, { ...connection.mappings, [plaidAccountDraft.remoteId]:created.account.id });
            setPlaidState(await budgetApi.getPlaid());
            savedMessage = 'Account created and mapped to Plaid.';
          } catch (mappingError) {
            mappingFailure = `Account created, but not mapped: ${mappingError.message}. Map it in Bank connections.`;
          }
        } else savedMessage = 'Account created.';
      }
      resetAccountEditor();
      await loadWorkspace();
      if (mappingFailure) setBanner({ type:'error', message:mappingFailure });
      else setSuccess(savedMessage);
    } catch (error) {
      setAccountEditorError(error.message || 'Could not save account.');
    } finally {
      setBusy(false);
    }
  }

  function closeTransactionEditor() {
    setTransactionDialogOpen(false);
    setInlineTransactionKey(null);
    resetTransactionEditor();
  }

  function suggestedManualCredit(draft) {
    const isCredit = ledgerAccounts.some((account) => account.id === Number(draft.accountId) && account.trackingType === 'credit');
    if (editingTransactionId || draft.recurringRuleId || draft.statementDate || draft.creditAllocationEdited || !isCredit || draft.direction !== 'income') return { allocation:'', source:'' };
    return suggestCreditAllocation({ title:draft.title, direction:'income', accountId:Number(draft.accountId) }, data.transactions, plaidState?.items || []);
  }

  async function saveTransaction(event) {
    event.preventDefault();
    if (busy) return;
    setTransactionError('');
    setBusy(true);
    try {
      const savingGeneratedOccurrence = isEditingGeneratedOccurrence;
      const payload = buildTransactionPayload(transactionDraft);
      const creditSuggestion = suggestedManualCredit(transactionDraft);
      if (creditSuggestion.source === 'Conflicting history') throw new Error('Previous credit choices differ. Choose which statement receives this credit.');
      if (creditSuggestion.source === 'History') { payload.statementCreditAllocation = creditSuggestion.allocation; }
      if (editingTransactionId) {
        await budgetApi.updateTransaction(editingTransactionId, payload);
        setSuccess('Transaction updated.');
      } else {
        await budgetApi.createTransaction(payload);
        setSuccess(savingGeneratedOccurrence ? 'Recurring occurrence saved as a one-off transaction.' : 'Transaction saved.');
      }
      closeTransactionEditor();
      await loadWorkspace();
    } catch (error) {
      setTransactionError(error.message || 'Unable to save the transaction.');
    } finally {
      setBusy(false);
    }
  }

  async function saveTransactionBatch(event) {
    event.preventDefault();
    if (busy) return;
    setTransactionError('');
    setBusy(true);
    try {
      const payload = validateBatchTransactionRows(batchTransactionRows);
      const response = await budgetApi.createTransactionsBatch(payload);
      setSuccess(`${response.transactions.length} transactions saved.`);
      resetBatchTransactionEditor();
      closeTransactionEditor();
      await loadWorkspace();
    } catch (error) {
      setTransactionError(error.message || 'Unable to save the transaction.');
    } finally {
      setBusy(false);
    }
  }

  async function applyBulkLedgerStatus() {
    if (!selectedLedgerEntries.length) {
      setFailure(new Error('Select at least one ledger row first.'));
      return;
    }

    setBusy(true);
    try {
      const manualEntries = selectedLedgerEntries.filter((entry) => entry.sourceType === 'manual');
      const generatedEntries = selectedLedgerEntries.filter((entry) => entry.sourceType === 'generated');

      await Promise.all(manualEntries.map((entry) => (
        budgetApi.updateTransaction(entry.id, buildTransactionPayloadFromEntry(entry, bulkLedgerStatus))
      )));

      if (generatedEntries.length) {
        await budgetApi.createTransactionsBatch(generatedEntries.map((entry) => (
          buildTransactionPayloadFromEntry(entry, bulkLedgerStatus)
        )));
      }

      setSuccess(`${selectedLedgerEntries.length} ledger row${selectedLedgerEntries.length === 1 ? '' : 's'} marked ${bulkLedgerStatus}.`);
      setSelectedLedgerEntryIds([]);
      await loadWorkspace();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function importTransactionsFromWorkbook() {
    if (!transactionImportFile) {
      setFailure(new Error('Choose an Excel or CSV file before importing.'));
      return;
    }

    setBusy(true);
    try {
      const importedTransactions = transactionImportIsAppleCard
        ? await buildAppleCardTransactions(transactionImportFile, ledgerAccounts, transactionImportAccountId)
        : await buildImportedTransactionsFromWorkbook(transactionImportFile, ledgerAccounts);
      const response = await budgetApi.createTransactionsBatch(importedTransactions);
      setSuccess(`${response.transactions.length} transactions imported from ${transactionImportFile.name}.`);
      resetTransactionImport();
      await loadWorkspace();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function saveRule(event) {
    event.preventDefault();
    const initialRows = JSON.parse(recurringRowsInitial.current);
    const scheduledDirty = recurringOverrideRows.some((row) => {
      const initial = initialRows.find((entry) => entry.rowId === row.rowId);
      return initial && Math.abs(parseCurrencyInput(row.amount) - parseCurrencyInput(initial.amount)) >= 0.005;
    });
    if (editingRuleId && scheduledDirty && !await confirm({ title: 'Save the rule and discard scheduled edits?', message: 'The current edits to scheduled transactions will be lost.', confirmLabel: 'Save rule' })) return;
    setBusy(true);
    setRuleDialogError('');
    try {
      const payload = {
        ...ruleDraft,
        amount: Number(ruleDraft.amount || 0),
        accountId: Number(ruleDraft.accountId),
        toAccountId: ruleDraft.direction === 'transfer' && ruleDraft.toAccountId
          ? Number(ruleDraft.toAccountId)
          : null,
        frequencyInterval: Number(ruleDraft.frequencyInterval || 1),
        maxOccurrences: ruleDraft.maxOccurrences ? Number(ruleDraft.maxOccurrences) : null,
        weekday: ruleDraft.frequencyUnit === 'week' ? Number(ruleDraft.weekday) : null,
        monthDay: ruleDraft.frequencyUnit === 'month' ? Number(ruleDraft.monthDay) : null,
      };
      if (editingRuleId) {
        await budgetApi.updateRecurringRule(editingRuleId, payload);
        setSuccess('Recurring rule updated.');
      } else {
        await budgetApi.createRecurringRule(payload);
        setSuccess('Recurring rule created.');
        if (recurringSuggestion) {
          try {
            await budgetApi.setPlaidRecurringWorkflow(recurringSuggestion.connectionId, recurringSuggestion.streamId, 'created');
            setPlaidState(await budgetApi.getPlaid());
          } catch { setSuccess('Recurring rule created, but the suggestion could not be removed. You can ignore it manually.'); }
        }
      }
      closeRuleEditor();
      await loadWorkspace();
    } catch (error) {
      setRuleDialogError(error.message || 'Could not save recurring rule.');
    } finally {
      setBusy(false);
    }
  }

  async function saveOverride(event) {
    event.preventDefault();
    if (!overrideDraft) return;
    setBusy(true);
    try {
      const payload = {
        ruleId: overrideDraft.ruleId,
        occurrenceDate: overrideDraft.occurrenceDate,
        action: overrideDraft.action,
        amount: overrideDraft.action === 'modify' ? Number(overrideDraft.amount || 0) : null,
        title: overrideDraft.action === 'modify' ? overrideDraft.title : null,
        accountId: overrideDraft.action === 'modify' ? Number(overrideDraft.accountId) : null,
        toAccountId: overrideDraft.action === 'modify' && overrideDraft.direction === 'transfer' && overrideDraft.toAccountId
          ? Number(overrideDraft.toAccountId)
          : null,
        category: overrideDraft.action === 'modify' ? overrideDraft.category : null,
        notes: overrideDraft.action === 'modify' ? overrideDraft.notes : null,
        status: overrideDraft.action === 'modify' ? overrideDraft.status : null,
      };
      await budgetApi.upsertRecurringOverride(payload);
      setSuccess('Occurrence override saved.');
      resetOverrideEditor();
      await loadWorkspace();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function saveBudgetCategory(rowId, patch) {
    const row = budgetDisplayRows.find((item) => item.rowId === rowId);
    if (!row) return;
    try {
      const save = async () => {
        const current = await budgetApi.listBudgets();
        const records = current.budgets.filter((item) => item.direction === row.direction && item.category.trim().toLowerCase() === row.category.trim().toLowerCase());
        const grouping = Object.hasOwn(patch, 'group') ? { explicitGroup: true } : {};
        const payload = records.length ? records.map((item) => ({ ...item, ...patch, ...grouping })) : [{ scope: 'default', category: row.category, direction: row.direction, mode: row.mode, amount: 0, notes: row.notes, group: row.group, carryover: row.carryover, ...patch, ...grouping }];
        return budgetApi.saveBudgetPlanner(payload);
      };
      const pending = budgetSaveQueue.current.then(save, save);
      budgetSaveQueue.current = pending;
      const response = await pending;
      setData((current) => ({ ...current, budgets: response.budgets }));
      return true;
    } catch (error) { setFailure(error); return false; }
  }

  async function editBudgetItem(kind, action, item) {
    const name = kind === 'group' ? item.name : item.category;
    const incomeGroup = kind === 'group' && name.startsWith('Income: ');
    const displayName = incomeGroup ? name.slice(8) : name;
    const enteredName = action === 'rename' ? window.prompt(`Rename ${kind}`, displayName)?.trim() : '';
    const newName = enteredName && incomeGroup ? `Income: ${enteredName.replace(/^Income: /, '')}` : enteredName;
    if (action === 'rename' && (!newName || newName === name)) return;
    if (action === 'delete' && !await confirm({
      title: `Delete "${name}"?`,
      message: kind === 'group' ? 'Its categories will move to the parent group with their activity and budgets.' : 'This removes the category and its budget amounts. Use Hide for categories with transaction or recurring history.',
      confirmLabel: 'Delete', danger: true,
    })) return;
    try {
      const categories = kind === 'group' ? item.categories.map((category) => category.cashMapRow.category) : undefined;
      const save = () => budgetApi.editBudgetStructure({ kind, action, name, newName, direction: item.direction, categories });
      const pending = budgetSaveQueue.current.then(save, save);
      budgetSaveQueue.current = pending;
      await pending;
      await loadWorkspace();
    } catch (error) { setFailure(error); }
  }

  function setBudgetItemHidden(kind, item) {
    if (kind === 'category' && !hiddenBudgetCategories.includes(budgetCategoryKey(item)) && categoryHasValues(item)) { setBanner({ type: 'error', message: 'Only categories with no budget, activity, or balance in the displayed months can be hidden.' }); return Promise.resolve(false); }
    const field = kind === 'group' ? 'hiddenGroups' : 'hiddenCategories';
    const key = kind === 'group' ? item.name : budgetCategoryKey(item);
    return updateBudgetPreferences((preferences) => {
      const list = preferences[field] || [];
      return { [field]: list.includes(key) ? list.filter((entry) => entry !== key) : [...list, key] };
    });
  }

  async function restoreBudgetCategory(row, group) {
    if (row.group !== group && !await saveBudgetCategory(row.rowId, { group })) return false;
    const key = budgetCategoryKey(row);
    return updateBudgetPreferences((preferences) => ({ hiddenCategories: (preferences.hiddenCategories || []).filter((item) => item !== key) }));
  }

  function reorderBudgetGroup(source, target, direction) {
    const income = source.startsWith('Income: ');
    const siblings = budgetGroupOrder.filter((name) => name !== 'Income' && name !== 'Expenses' && name.startsWith('Income: ') === income);
    return updateBudgetPreferences(() => ({ groups: [...budgetGroupOrder.filter((name) => !siblings.includes(name)), ...reorderGroups(siblings, source, target, direction)] }));
  }

  async function reorderBudgetCategory(row, targetRow, destinationGroup, after = false) {
    if (row.direction === 'income' ? !(destinationGroup === 'Income' || destinationGroup.startsWith('Income: ')) : (destinationGroup === 'Income' || destinationGroup.startsWith('Income: '))) { setBanner({ type: 'error', message: 'Income and expense categories cannot be moved between each other.' }); return; }
    if (row.group !== destinationGroup && !await saveBudgetCategory(row.rowId, { group: destinationGroup })) return;
    const keys = allBudgetGroups.flatMap((group) => group.categories.map((category) => budgetCategoryKey(category.cashMapRow)));
    const source = budgetCategoryKey(row);
    const remaining = keys.filter((key) => key !== source);
    const targetIndex = targetRow ? remaining.indexOf(budgetCategoryKey(targetRow)) : -1;
    remaining.splice(targetIndex < 0 ? remaining.length : targetIndex + (after ? 1 : 0), 0, source);
    return updateBudgetPreferences(() => ({ categoryOrder: remaining }));
  }

  function moveBudgetCategory(row, direction) {
    const group = allBudgetGroups.find((item) => item.name === (row.group || (row.direction === 'income' ? 'Income' : 'Expenses')));
    if (!group) return;
    const rows = group.categories.map((item) => item.cashMapRow);
    const index = rows.findIndex((item) => budgetCategoryKey(item) === budgetCategoryKey(row));
    if (index < 0 || (direction === 'up' && index === 0) || (direction === 'down' && index === rows.length - 1)) return;
    return reorderBudgetCategory(row, rows[direction === 'up' ? index - 1 : index + 2] || null, group.name);
  }

  function sortBudgetGroup(group, reverse) {
    const sorted = [...group.categories].sort((a, b) => (reverse ? -1 : 1) * a.name.localeCompare(b.name));
    const keys = allBudgetGroups.flatMap((item) => (item.name === group.name ? sorted : item.categories).map((category) => budgetCategoryKey(category.cashMapRow)));
    return updateBudgetPreferences(() => ({ categoryOrder: keys }));
  }

  async function saveBudgetCell(row, month, value, previousAmount) {
    const cleaned = String(value).trim().replace(/[$,\s]/g, '');
    if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(cleaned)) {
      setBanner({ type: 'error', message: 'Enter a nonnegative budget amount with at most two decimal places.' });
      await loadWorkspace();
      return;
    }
    const amount = Number(cleaned);
    if (amount === previousAmount) return;
    try {
      const save = async () => {
        const { budgets } = await budgetApi.listBudgets();
        const sameCategory = (item) => item.direction === row.direction && item.category.trim().toLowerCase() === row.category.trim().toLowerCase();
        const existing = budgets.find((item) => sameCategory(item) && item.scope === 'month' && item.month === month);
        const metadata = existing || budgets.find((item) => sameCategory(item) && (item.scope || 'default') === 'default');
        return budgetApi.saveBudgetPlanner([{ id: existing?.id, scope: 'month', month, category: row.category, direction: row.direction, mode: metadata?.mode ?? row.mode, amount, notes: metadata?.notes ?? row.notes, group: metadata?.group ?? row.group, explicitGroup: metadata?.explicitGroup ?? row.explicitGroup, carryover: metadata?.carryover ?? row.carryover }]);
      };
      const pending = budgetSaveQueue.current.then(save, save);
      budgetSaveQueue.current = pending;
      const response = await pending;
      setData((current) => ({ ...current, budgets: response.budgets }));
    } catch (error) { setFailure(error); await loadWorkspace(); }
  }

  async function applyBudgetMonthAction(month, action, selectedRow = null) {
    const labels = { copy: "copy the previous month's budgets", actual: "copy the previous month's actual activity", zero: 'set all category budgets to zero', 3: 'use the previous 3 months of cleared activity', 6: 'use the previous 6 months of cleared activity', 9: 'use the previous 9 months of cleared activity', 12: 'use the previous 12 months of cleared activity' };
    if (!await confirm({
      title: 'Replace budget amounts?',
      message: `For ${formatMonthLabel(`${month}-01`)}${selectedRow ? `, ${selectedRow.category}` : ''}, ${labels[action]}. This replaces ${selectedRow ? 'the category amount' : "that month's category amounts"}.`,
      confirmLabel: 'Replace amounts',
    })) return;
    try {
      const save = async () => {
        const { budgets } = await budgetApi.listBudgets();
        const payload = createMonthBudgetPayload({ rows: selectedRow ? [selectedRow] : budgetDisplayRows, budgets, entries: budgetProjection.allEntries, month, action });
        return budgetApi.saveBudgetPlanner(payload);
      };
      const pending = budgetSaveQueue.current.then(save, save);
      budgetSaveQueue.current = pending;
      const response = await pending;
      setData((current) => ({ ...current, budgets: response.budgets }));
      setSuccess(`${formatMonthLabel(`${month}-01`)} budgets updated.`);
    } catch (error) { setFailure(error); }
  }

  async function saveBudgetMode(mode) {
    setBudgetBankBusy(true);
    try {
      await budgetApi.saveBudgetPreferences({ ...(data.budgetPreferences || {}), mode });
      await loadWorkspace();
      setSuccess(`Budget mode set to ${mode === 'envelope' ? 'Envelope' : 'Tracking'}.`);
    } catch (error) { setFailure(error); }
    finally { setBudgetBankBusy(false); }
  }

  async function connectSimplefin(event) {
    event.preventDefault();
    setBudgetBankBusy(true);
    try {
      await budgetApi.connectSimplefin({ setupToken: simplefinToken, name: simplefinName });
      setSimplefinToken(''); setSimplefinName('');
      await loadWorkspace();
      setSuccess('SimpleFIN connection added. Map its accounts and sync to begin importing.');
    } catch (error) { setFailure(error); }
    finally { setBudgetBankBusy(false); }
  }

  async function updateSimplefinMapping(connectionId, mappings) {
    setBudgetBankBusy(true);
    try { await budgetApi.updateSimplefinMappings(connectionId, mappings); await loadWorkspace(); }
    catch (error) { setFailure(error); }
    finally { setBudgetBankBusy(false); }
  }

  async function syncSimplefin(connectionId) {
    setBudgetBankBusy(true);
    try {
      const result = await budgetApi.syncSimplefin(connectionId);
      await loadWorkspace();
      setSuccess(`Bank sync complete: ${result.cleared} matched and cleared, ${result.queued} need review, ${result.ignored} already imported or unmapped.`);
    } catch (error) { setFailure(error); await loadWorkspace(); }
    finally { setBudgetBankBusy(false); }
  }

  async function disconnectSimplefin(connectionId) {
    setBudgetBankBusy(true);
    try {
      await budgetApi.deleteSimplefin(connectionId);
      await loadWorkspace();
      setSuccess('SimpleFIN connection removed. Existing ledger transactions remain.');
    } catch (error) { setFailure(error); }
    finally { setBudgetBankBusy(false); }
  }

  async function resolveBankReviewItem(item, action, transactionId = null) {
    setBudgetBankBusy(true);
    try { await budgetApi.resolveBankSyncItem(item.id, { action, transactionId }); await loadWorkspace(); }
    catch (error) { setFailure(error); }
    finally { setBudgetBankBusy(false); }
  }

  async function saveReconciliation(event) {
    event.preventDefault();
    setBusy(true);
    setReconciliationDialogError('');
    try {
      const payload = {
        accountId: Number(reconciliationDraft.accountId),
        statementEndingDate: reconciliationDraft.statementEndingDate,
        openingBalance: Number(reconciliationDraft.openingBalance || 0),
        closingBalance: Number(reconciliationDraft.closingBalance || 0),
        clearedDelta: Number(reconciliationClearedDelta.toFixed(2)),
        difference: Number(reconciliationDifference.toFixed(2)),
        transactionIds: reconciliationDraft.transactionIds,
        notes: reconciliationDraft.notes,
      };
      await budgetApi.createReconciliation(payload);
      setSuccess('Reconciliation saved and selected transactions marked cleared.');
      resetReconciliationEditor();
      setReconciliationDialogOpen(false);
      await loadWorkspace();
    } catch (error) {
      setReconciliationDialogError(error.message || 'Could not save reconciliation.');
    } finally {
      setBusy(false);
    }
  }

  function toggleReconciliationTransaction(transactionId) {
    setReconciliationDraft((current) => {
      const exists = current.transactionIds.includes(transactionId);
      return {
        ...current,
        transactionIds: exists
          ? current.transactionIds.filter((id) => id !== transactionId)
          : [...current.transactionIds, transactionId],
      };
    });
  }

  function editAccount(account) {
    setActiveView('accounts');
    setAccountsSection('accounts');
    setSelectedAccountId(account.id);
    setPlaidAccountDraft(null);
    setAccountEditorError('');
    setAccountDialogOpen(true);
    setEditingAccountId(account.id);
    setAccountDraft({
      name: account.name,
      institution: account.institution,
      trackingType: account.trackingType || 'cash',
      accountType: account.accountType || lookups.cashAccountTypes[0],
      color: account.color,
      openingBalance: String(account.trackingType === 'credit' ? Math.abs(account.openingBalance) : account.openingBalance),
      openingBalanceDate: account.openingBalanceDate,
      notes: account.notes,
      sortOrder: String(account.sortOrder),
      isActive: account.isActive,
      warningBalance: String(account.warningBalance ?? lookups.cashWarningThreshold),
      minimumBalance: String(account.minimumBalance ?? 0),
      statementDay: String(account.creditDetails?.statementDay ?? 15),
      statementWeekendAdjustment: account.creditDetails?.statementWeekendAdjustment || 'none',
      statementClosingDates: (account.creditDetails?.statementClosingDates || []).join(', '),
      dueDay: String(account.creditDetails?.dueDay ?? 10),
      paymentAccountId: account.creditDetails?.paymentAccountId || '',
      minimumEstimate: String(account.creditDetails?.minimumEstimate ?? 0),
      weekendAdjustment: account.creditDetails?.weekendAdjustment || 'none',
    });
  }

  function createAccountFromPlaid(connection, remote) {
    setEditingAccountId(null);
    setAccountEditorError('');
    setPlaidAccountDraft({ connectionId:connection.id, remoteId:remote.id });
    setAccountDraft({ ...getDefaultAccountDraft(lookups), name:remote.name, institution:connection.name, trackingType:remote.type === 'credit' ? 'credit' : 'cash', accountType:remote.subtype === 'savings' && lookups.cashAccountTypes.includes('Savings') ? 'Savings' : lookups.cashAccountTypes[0] });
    setAccountDialogOpen(true);
  }

  async function saveBudgetActivityTransaction(entry, draft) {
    const payload = buildTransactionPayload(draft);
    if (entry.sourceType === 'manual') await budgetApi.updateTransaction(entry.id, payload);
    else if (entry.isGenerated) await budgetApi.createTransaction(payload);
    else throw new Error('This transaction cannot be edited here.');
    await loadWorkspace();
  }

  function editTransaction(transaction) {
    if (transaction.sourceType === 'credit-payment') { setCreditForecastDetail(transaction); return; }
    setActiveView('transactions');
    setTransactionEntryMode('single');
    setEditingTransactionId(transaction.sourceType === 'manual' ? transaction.id : null);
    setTransactionDraft(buildTransactionDraftFromEntry(transaction));
    setTransactionsSection('ledger');
    setTransactionDialogOpen(false);
    setInlineTransactionKey(transaction.id);
    setTransactionError('');
  }

  function editRule(rule) {
    setActiveView('transactions');
    setTransactionsSection('recurring');
    setRuleDialogError('');
    setRuleDetailsDirty(false);
    setRuleDialogTab('details');
    openRecurringOverrideModal(rule);
    setRuleDialogOpen(true);
    setEditingRuleId(rule.id);
    setRuleDraft({
      title: rule.title,
      amount: String(rule.amount),
      direction: rule.direction,
      accountId: rule.accountId,
      toAccountId: rule.toAccountId || '',
      category: rule.category || '',
      frequencyUnit: rule.frequencyUnit,
      frequencyInterval: String(rule.frequencyInterval),
      startsOn: rule.startsOn,
      endsOn: rule.endsOn || '',
      maxOccurrences: rule.maxOccurrences ? String(rule.maxOccurrences) : '',
      weekday: Number.isInteger(rule.weekday) ? String(rule.weekday) : '0',
      monthDay: Number.isInteger(rule.monthDay) ? String(rule.monthDay) : '1',
      status: rule.status,
      notes: rule.notes || '',
    });
  }

  function switchTransactionEntryMode(mode) {
    if (mode === 'single') {
      setTransactionEntryMode('single');
      return;
    }
    resetTransactionEditor();
    setTransactionEntryMode('batch');
  }

  function setLedgerSortKey(sortKey) {
    setLedgerSort((current) => {
      if (current.key === sortKey) {
        return {
          key: sortKey,
          direction: current.direction === 'asc' ? 'desc' : 'asc',
        };
      }
      return {
        key: sortKey,
        direction: sortKey === 'date' ? 'desc' : 'asc',
      };
    });
  }

  function toggleLedgerEntrySelection(entry) {
    if (!isSelectableLedgerEntry(entry)) return;
    const selectionId = getLedgerSelectionId(entry);
    setSelectedLedgerEntryIds((current) => (
      current.includes(selectionId)
        ? current.filter((id) => id !== selectionId)
        : [...current, selectionId]
    ));
  }

  function toggleAllVisibleLedgerEntries() {
    const visibleIds = selectableLedgerEntries.map(getLedgerSelectionId);
    setSelectedLedgerEntryIds((current) => {
      if (allVisibleLedgerSelected) {
        return current.filter((id) => !visibleIds.includes(id));
      }
      return [...new Set([...current, ...visibleIds])];
    });
  }

  function updateBatchTransactionRow(rowId, patch) {
    setBatchTransactionRows((current) => current.map((row) => {
      if (row.rowId !== rowId) return row;
      const nextRow = { ...row, ...patch };
      if (Object.prototype.hasOwnProperty.call(patch, 'direction') && patch.direction !== 'transfer') {
        nextRow.toAccountId = '';
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'accountId') && Number(nextRow.toAccountId) === Number(nextRow.accountId)) {
        nextRow.toAccountId = '';
      }
      return nextRow;
    }));
  }

  function addBatchTransactionRow() {
    setBatchTransactionRows((current) => [...current, createBatchTransactionRow(activeLedgerAccounts)]);
  }

  function removeBatchTransactionRow(rowId) {
    setBatchTransactionRows((current) => {
      if (current.length === 1) {
        return [createBatchTransactionRow(activeLedgerAccounts)];
      }
      return current.filter((row) => row.rowId !== rowId);
    });
  }

  function openOverride(entryOrOverride, rule, existingOverride = null) {
    const entry = existingOverride ? {
      ...rule,
      date: existingOverride.occurrenceDate,
      title: existingOverride.title || rule.title,
      amount: existingOverride.amount ?? rule.amount,
      accountId: existingOverride.accountId ?? rule.accountId,
      toAccountId: existingOverride.toAccountId ?? rule.toAccountId,
      category: existingOverride.category ?? rule.category,
      notes: existingOverride.notes ?? rule.notes,
      status: existingOverride.status || 'projected',
      recurringRuleId: rule.id,
    } : entryOrOverride;

    const matchedOverride = existingOverride || data.recurringOverrides.find(
      (item) => item.ruleId === entry.recurringRuleId && item.occurrenceDate === entry.date,
    );

    setActiveView('transactions');
    setTransactionsSection('recurring');
    setOverrideDraft({
      id: matchedOverride?.id ?? null,
      ruleId: entry.recurringRuleId,
      occurrenceDate: entry.date,
      action: matchedOverride?.action ?? 'modify',
      title: matchedOverride?.title ?? entry.title,
      amount: String(matchedOverride?.amount ?? entry.amount),
      accountId: matchedOverride?.accountId ?? entry.accountId,
      toAccountId: matchedOverride?.toAccountId ?? entry.toAccountId ?? '',
      category: matchedOverride?.category ?? entry.category ?? '',
      notes: matchedOverride?.notes ?? entry.notes ?? '',
      status: matchedOverride?.status ?? entry.status ?? 'projected',
      direction: rule.direction,
      ruleTitle: rule.title,
    });
  }

  function buildRecurringOverrideRows(rule) {
    return getRulePreview(rule, data.recurringOverrides, data.transactions, 3650, 12).map((occurrence) => {
      const existingOverride = data.recurringOverrides.find(
        (item) => item.ruleId === rule.id && item.occurrenceDate === occurrence.date,
      );
      return {
        rowId: `${rule.id}-${occurrence.date}`,
        overrideId: existingOverride?.id ?? null,
        ruleId: rule.id,
        occurrenceDate: occurrence.date,
        title: existingOverride?.title ?? occurrence.title,
        amount: String(existingOverride?.amount ?? occurrence.amount),
        originalAmount: String(rule.amount),
        accountId: existingOverride?.accountId ?? occurrence.accountId,
        toAccountId: existingOverride?.toAccountId ?? occurrence.toAccountId ?? '',
        category: existingOverride?.category ?? occurrence.category ?? '',
        notes: existingOverride?.notes ?? occurrence.notes ?? '',
        status: existingOverride?.status ?? occurrence.status ?? 'projected',
        direction: rule.direction,
      };
    });
  }

  function openRecurringOverrideModal(rule) {
    setRecurringModalRuleId(rule.id);
    const rows = buildRecurringOverrideRows(rule);
    recurringRowsInitial.current = JSON.stringify(rows);
    setRecurringOverrideRows(rows);
  }

  function closeRecurringOverrideModal() {
    setRecurringModalRuleId(null);
    setRecurringOverrideRows([]);
  }

  function updateRecurringOverrideRow(rowId, patch) {
    setRecurringOverrideRows((current) => current.map((row) => (
      row.rowId === rowId ? { ...row, ...patch } : row
    )));
  }

  async function saveRecurringOverrideRows() {
    if (!recurringModalRule) return;
    if (ruleDetailsDirty && !await confirm({ title: 'Save the schedule and discard rule edits?', message: 'The current edits to the recurring rule will be lost.', confirmLabel: 'Save schedule' })) return;
    setBusy(true);
    setRuleDialogError('');
    try {
      let saved = 0;
      let deleted = 0;
      const initialRows = JSON.parse(recurringRowsInitial.current);
      for (const row of recurringOverrideRows) {
        const amount = parseCurrencyInput(row.amount);
        const originalAmount = parseCurrencyInput(row.originalAmount);
        const initial = initialRows.find((entry) => entry.rowId === row.rowId);
        if (initial && Math.abs(amount - parseCurrencyInput(initial.amount)) < 0.005) continue;
        if (Math.abs(amount - originalAmount) < 0.005) {
          if (row.overrideId) {
            await budgetApi.deleteRecurringOverride(row.overrideId);
            deleted += 1;
          }
          continue;
        }
        await budgetApi.upsertRecurringOverride({
          ruleId: row.ruleId,
          occurrenceDate: row.occurrenceDate,
          action: 'modify',
          amount,
          title: row.title || recurringModalRule.title,
          accountId: Number(row.accountId || recurringModalRule.accountId),
          toAccountId: row.direction === 'transfer' && row.toAccountId ? Number(row.toAccountId) : null,
          category: row.category || recurringModalRule.category,
          notes: row.notes || recurringModalRule.notes,
          status: row.status || 'projected',
        });
        saved += 1;
      }
      closeRecurringOverrideModal();
      setRuleDialogOpen(false);
      setSuccess(`${saved} recurring override${saved === 1 ? '' : 's'} saved${deleted ? ` and ${deleted} reset` : ''}.`);
      await loadWorkspace();
    } catch (error) {
      setRuleDialogError(`${error.message || 'Could not save scheduled transactions.'} Some changes may already have been saved; review before retrying.`);
    } finally {
      setBusy(false);
    }
  }

  async function refreshDebtPayoffLoanRows(options = {}) {
    setDebtPayoffLoading(true);
    try {
      const loanRows = await buildLoanDebtRows();
      setDebtPayoffRows((current) => {
        if (!current.length) {
          return loanRows.length ? loanRows : [createBlankDebtRow()];
        }
        return mergeLoanDebtRows(current, loanRows, options);
      });
    } finally {
      setDebtPayoffLoading(false);
    }
  }

  async function removeAccount(id) {
    if (!await confirm({ title: 'Delete this account?', message: 'You can delete an account only if it has no linked records.', confirmLabel: 'Delete account', danger: true })) return;
    setBusy(true);
    try {
      await budgetApi.deleteAccount(id);
      setSuccess('Account deleted.');
      await loadWorkspace();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function removeTransaction(id) {
    if (busy) return;
    const entry = data.transactions.find((item) => item.id === id);
    if (!entry) return;
    setBusy(true);
    try {
      const { canUndo } = await budgetApi.getTransactionDeleteOptions(id);
      const linked = (plaidState?.items || []).some((item) => item.matchedTransactionId === id && item.workflow !== 'superseded');
      if (!await confirm({
        title: 'Delete this transaction?',
        message: canUndo ? 'The entry will leave the ledger. A temporary Undo banner will appear.' : linked
          ? 'The ledger entry will be deleted and its linked bank items will move to Ignored.'
          : 'This permanently removes the ledger entry. Check any related account or statement before deleting.',
        confirmLabel: 'Delete transaction', danger: true, skipKey: canUndo ? 'transaction-delete' : undefined,
      })) return;
      const result = await budgetApi.deleteTransaction(id, { undo: canUndo });
      if (result?.undo) {
        const householdId = data.activeHousehold?.id;
        setData((current) => current.activeHousehold?.id === householdId ? { ...current, transactions: current.transactions.filter((item) => item.id !== id) } : current);
        notifyUndo(`Deleted ${entry.title}.`, async () => {
          const { transaction } = await budgetApi.undoDeleteTransaction(id, result.undo.token);
          setData((current) => current.activeHousehold?.id === householdId
            ? { ...current, transactions: [...current.transactions.filter((item) => item.id !== id), transaction] } : current);
        }, result.undo.expiresAt);
        return;
      }
      await loadWorkspace();
      try { setPlaidState(await budgetApi.getPlaid()); } catch { /* Ledger deletion succeeded; bank review will refresh when reloaded. */ }
      setSuccess(linked ? 'Transaction deleted; linked bank items moved to Ignored.' : 'Transaction deleted.');
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function undoPlaidLink(item) {
    const action = ['create', 'transfer'].includes(item.resolution) ? 'unpost' : 'unmatch';
    const unpost = action === 'unpost';
    if (!await confirm({
      title: unpost ? 'Unpost this bank transaction?' : 'Unmatch this bank item?',
      message: unpost ? 'Its ledger entry will be removed and linked bank items will return to review.' : 'The bank item will return to review and the ledger entry will be kept.',
      confirmLabel: unpost ? 'Unpost' : 'Unmatch', danger: unpost,
    })) return;
    setBusy(true);
    setTransactionError('');
    try {
      await budgetApi.resolvePlaidItem(item.connectionId, item.id, { action });
      setPlaidState(await budgetApi.getPlaid());
      await loadWorkspace();
      setSuccess(action === 'unmatch' ? 'Bank item unmatched and returned to review.' : 'Bank transaction unposted and returned to review.');
    } catch (error) { setTransactionError(error.message || 'Could not update bank link.'); }
    finally { setBusy(false); }
  }

  async function removeRule(id) {
    if (!await confirm({ title: 'Delete this recurring rule?', message: 'This removes the rule and its scheduled overrides.', confirmLabel: 'Delete rule', danger: true })) return;
    setBusy(true);
    try {
      await budgetApi.deleteRecurringRule(id);
      setSuccess('Recurring rule deleted.');
      await loadWorkspace();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function removeOverride(id) {
    if (!await confirm({ title: 'Remove this occurrence override?', message: 'The transaction will use its recurring rule again.', confirmLabel: 'Remove override' })) return;
    setBusy(true);
    try {
      await budgetApi.deleteRecurringOverride(id);
      setSuccess('Occurrence override removed.');
      resetOverrideEditor();
      await loadWorkspace();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  async function removeReconciliation(id) {
    if (!await confirm({ title: 'Delete this reconciliation?', message: 'Transactions will return to their prior statuses when those statuses are known.', confirmLabel: 'Delete reconciliation', danger: true })) return;
    setBusy(true);
    try {
      await budgetApi.deleteReconciliation(id);
      setStatementReviewSelection((current) => current?.id === id ? null : current);
      setSuccess('Reconciliation removed.');
      resetReconciliationEditor();
      await loadWorkspace();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }

  if (session.status === 'loading') return <div role="status" className="empty-state">{banner.type === 'error' ? <><p>{banner.message}</p><button type="button" className="soft-button" onClick={loadWorkspace}>Try again</button></> : 'Loading your workspace...'}</div>;
  if (session.status !== 'authenticated') {
    return (
      <AuthView
        busy={busy}
        error={banner.type === 'error' ? banner.message : ''}
        inviteInfo={inviteInfo}
        onLogin={handleLogin}
        onSignup={handleSignup}
        onGoogleAuth={handleGoogleAuth}
      />
    );
  }

  const chartAccounts = selectedAccountFilter === 'all'
    ? activeCashAccounts.slice(0, 4)
    : activeCashAccounts.filter((account) => account.id === selectedAccountFilter);
  const manualCreditSuggestion = suggestedManualCredit(transactionDraft);
  const manualCreditAllocation = manualCreditSuggestion.source === 'Conflicting history' ? '' : (manualCreditSuggestion.allocation || transactionDraft.statementCreditAllocation || 'previous');
  const transactionFields = (
    <form className="form-grid transaction-fields" onSubmit={saveTransaction} tabIndex={-1} aria-label="Add transaction">
      <Field label="Date">
        <input
          type="date"
          value={transactionDraft.date}
          onChange={(event) => setTransactionDraft((current) => ({ ...current, date: event.target.value }))}
        />
      </Field>
      <Field label="Title">
        <input
          value={transactionDraft.title}
          onChange={(event) => setTransactionDraft((current) => ({ ...current, title: event.target.value }))}
          placeholder="Rent, payroll, Costco, transfer..."
        />
      </Field>
      <Field label="Direction">
        <select
          value={transactionDraft.direction}
          onChange={(event) => setTransactionDraft((current) => ({ ...current, direction: event.target.value }))}
        >
          {lookups.ruleDirections.map((direction) => (
            <option key={direction} value={direction.toLowerCase()}>{direction}</option>
          ))}
        </select>
      </Field>
      <Field label="Status">
        <select
          value={transactionDraft.status}
          onChange={(event) => setTransactionDraft((current) => ({ ...current, status: event.target.value }))}
        >
          {lookups.statuses.map((status) => (
            <option key={status} value={status.toLowerCase()}>{status}</option>
          ))}
        </select>
      </Field>
      <Field label="Amount">
        <input
          type="number"
          step="0.01"
          min="0"
          value={transactionDraft.amount}
          onChange={(event) => setTransactionDraft((current) => ({ ...current, amount: event.target.value }))}
        />
      </Field>
      <Field label={transactionDraft.direction === 'transfer' ? 'From account' : 'Account'}>
        <select
          value={transactionDraft.accountId}
          onChange={(event) => setTransactionDraft((current) => ({ ...current, accountId: Number(event.target.value) }))}
        >
          <option value="">Select account</option>
          {activeLedgerAccounts.map((account) => (
            <option key={account.id} value={account.id}>{account.name}</option>
          ))}
        </select>
      </Field>
      {transactionDraft.direction === 'transfer' ? (
        <Field label="To account">
          <select
            value={transactionDraft.toAccountId}
            onChange={(event) => setTransactionDraft((current) => ({ ...current, toAccountId: Number(event.target.value) }))}
          >
            <option value="">Select destination</option>
            {activeLedgerAccounts.filter((account) => account.id !== transactionDraft.accountId).map((account) => (
              <option key={account.id} value={account.id}>{account.name}</option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field label="Category">
        <CategoryPicker
          value={transactionDraft.category}
          onChange={(category) => setTransactionDraft((current) => ({ ...current, category }))}
          options={categoryOptions}
        />
      </Field>
      {transactionDraft.direction !== 'transfer' && ledgerAccounts.find((account) => account.id === Number(transactionDraft.accountId))?.trackingType === 'credit' && <Field label="Statement activity date" hint="Optional. Places this transaction in that statement cycle without changing the ledger date or account balance. For credits, it overrides the allocation choice."><input type="date" value={transactionDraft.statementDate || ''} onChange={(event) => setTransactionDraft((current) => ({ ...current, statementDate: event.target.value }))} /></Field>}
      {transactionDraft.direction === 'income' && ledgerAccounts.find((account) => account.id === Number(transactionDraft.accountId))?.trackingType === 'credit' && <Field label="Apply card credit to" hint="Check the card issuer: some credits after a closing date apply to the new statement instead of reducing the prior payment."><select required disabled={Boolean(transactionDraft.statementDate)} value={transactionDraft.statementDate ? 'date' : manualCreditAllocation} onChange={(event) => setTransactionDraft((current) => ({ ...current, statementCreditAllocation: event.target.value, creditAllocationEdited: true }))}><option value="" disabled>Choose statement</option><option value="date" disabled>Use statement activity date</option><option value="previous">Previous statement payment</option><option value="current">Current statement</option></select>{manualCreditSuggestion.source && <small className="field-hint">{manualCreditSuggestion.source === 'History' ? 'Suggested from credit history.' : 'Previous choices differ; choose a statement.'}</small>}</Field>}
      <Field label="Notes" className="transaction-field-wide" hint="Optional context like statement memo or why it differs from budget.">
        <textarea
          rows="3"
          value={transactionDraft.notes}
          onChange={(event) => setTransactionDraft((current) => ({ ...current, notes: event.target.value }))}
        />
      </Field>
      {transactionError && <p className="banner error" role="alert">{transactionError}</p>}
      <div className="form-actions">
        <button type="submit" className="primary-button" disabled={busy}>
          {editingTransactionId ? 'Update transaction' : isEditingGeneratedOccurrence ? 'Save occurrence' : 'Save transaction'}
        </button>
        <button type="button" className="soft-button" disabled={busy} onClick={closeTransactionEditor}>
          Cancel
        </button>
      </div>
    </form>
  );

  const editField = (field, value) => setTransactionDraft((draft) => ({ ...draft, [field]: value }));
  function saveLedgerRow(event) {
    const row = event.currentTarget.closest('.ledger-editing-row, .mobile-transaction-editing');
    const controls = Array.from(row.querySelectorAll('input, select'));
    if (controls.every((control) => control.reportValidity())) saveTransaction(event);
  }

  const linkedPlaidItems = editingTransactionId ? (plaidState?.items || []).filter((item) => item.matchedTransactionId === editingTransactionId && ['matched', 'changed', 'removed-linked'].includes(item.workflow)) : [];
  const linkedPlaidDetails = linkedPlaidItems.length > 0 && <div className="ledger-plaid-links"><strong>Linked bank transactions</strong>{linkedPlaidItems.map((item) => <div key={item.id}><span>{item.date} · {item.title} · {formatCurrency(item.amount)} ({['create', 'transfer'].includes(item.resolution) ? 'posted' : 'matched'})</span><button type="button" className="link-button" disabled={busy} onClick={() => undoPlaidLink(item)}>{['create', 'transfer'].includes(item.resolution) ? 'Unpost' : 'Unmatch'}</button></div>)}</div>;
  const ledgerEditor = inlineTransactionKey === null ? null : {
    date: <input aria-label="Date" type="date" required value={transactionDraft.date} onChange={(event) => editField('date', event.target.value)} />,
    title: <input className="ledger-edit-title" aria-label="Title" required value={transactionDraft.title} onChange={(event) => editField('title', event.target.value)} />,
    category: <CategorySearch label="Category" value={transactionDraft.category} onChange={(category) => editField('category', category)} options={categoryOptions} allowCustom />,
    notes: <input aria-label="Notes" placeholder="Notes" value={transactionDraft.notes} onChange={(event) => editField('notes', event.target.value)} />,
    statementFields: <>{transactionDraft.direction !== 'transfer' && ledgerAccounts.find((account) => account.id === Number(transactionDraft.accountId))?.trackingType === 'credit' && <label className="field"><span className="field-label">Statement activity date</span><input type="date" aria-label="Statement activity date" title="Optional: changes the statement cycle only, not the ledger date or account balance. For credits, it overrides the allocation choice." value={transactionDraft.statementDate || ''} onChange={(event) => editField('statementDate', event.target.value)} /></label>}{transactionDraft.direction === 'income' && ledgerAccounts.find((account) => account.id === Number(transactionDraft.accountId))?.trackingType === 'credit' && <label className="field"><span className="field-label">Credit applies to</span><select aria-label="Credit applies to" disabled={Boolean(transactionDraft.statementDate)} value={transactionDraft.statementDate ? 'date' : (transactionDraft.statementCreditAllocation || 'previous')} onChange={(event) => setTransactionDraft((draft) => ({ ...draft, statementCreditAllocation:event.target.value, creditAllocationEdited:true }))}><option value="date" disabled>Use statement activity date</option><option value="previous">Previous statement payment</option><option value="current">Current statement</option></select></label>}</>,
    amount: <input aria-label="Amount" type="number" required inputMode="decimal" min="0" step="0.01" value={transactionDraft.amount} onChange={(event) => editField('amount', event.target.value)} />,
    direction: <select aria-label="Direction" value={transactionDraft.direction} onChange={(event) => editField('direction', event.target.value)}>{lookups.ruleDirections.map((direction) => <option key={direction} value={direction.toLowerCase()}>{direction}</option>)}</select>,
    status: <select aria-label="Status" value={transactionDraft.status} onChange={(event) => editField('status', event.target.value)}>{lookups.statuses.map((status) => <option key={status} value={status.toLowerCase()}>{status}</option>)}</select>,
    account: <select aria-label="Account" required value={transactionDraft.accountId} onChange={(event) => {
      const accountId = Number(event.target.value);
      setTransactionDraft((draft) => ({ ...draft, accountId, toAccountId: draft.toAccountId === accountId ? '' : draft.toAccountId }));
    }}><option value="">Select account</option>{ledgerAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>,
    destination: transactionDraft.direction === 'transfer' && <select aria-label="Destination account" required value={transactionDraft.toAccountId} onChange={(event) => editField('toAccountId', event.target.value ? Number(event.target.value) : '')}><option value="">Select destination</option>{ledgerAccounts.filter((account) => account.id !== transactionDraft.accountId).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>,
    bankLinks: linkedPlaidDetails,
    actions: <><button type="button" className="primary-button" disabled={busy} onClick={saveLedgerRow}>Save</button><button type="button" className="link-button" disabled={busy} onClick={closeTransactionEditor}>Cancel</button></>,
    error: transactionError && <p className="ledger-edit-error" role="alert">{transactionError}</p>,
  };

  const today = getTodayKey();
  const projectionPresets = [
    { label: 'This Month', ...getDefaultDateRange() },
    { label: 'Next 30 Days', startDate: today, endDate: addDays(today, 30) },
    { label: 'Next 90 Days', startDate: today, endDate: addDays(today, 90) },
  ];
  const currentView = VIEW_OPTIONS.find(({ id }) => id === activeView);
  const cashAccountCount = activeCashAccounts.length || cashAccounts.length;
  const netCashFlow = projection.totals.income - projection.totals.expenses;
  const projectionControls = (
    <section className="projection-controls" aria-label="Projection window">
        <div className="range-pills projection-presets" role="group" aria-label="Projection window presets">
          {projectionPresets.map(({ label, startDate, endDate }) => (
            <FilterButton key={label} active={filters.startDate === startDate && filters.endDate === endDate} onClick={() => setFilters((current) => ({ ...current, startDate, endDate }))}>{label}</FilterButton>
          ))}
        </div>
        <button className="projection-filter-button" type="button" aria-expanded={showProjectionFilters} aria-controls="projection-fields" onClick={() => setShowProjectionFilters((show) => !show)}>
          <WorkspaceIcon name="filter" /><span>Filters</span>{(filters.statusFilter !== 'all' || filters.accountFilter !== 'all') && <span className="projection-filter-active">On</span>}
        </button>
        <div id="projection-fields" className="filters-grid projection-fields" data-expanded={showProjectionFilters}>
          <Field label="Start date">
            <SafeDateInput value={filters.startDate} onChange={(startDate) => setFilters((current) => ({ ...current, startDate }))} />
          </Field>
          <Field label="End date">
            <SafeDateInput value={filters.endDate} onChange={(endDate) => setFilters((current) => ({ ...current, endDate }))} />
          </Field>
          <Field label="Status filter">
            <select
              value={filters.statusFilter}
              onChange={(event) => setFilters((current) => ({ ...current, statusFilter: event.target.value }))}
            >
              {lookups.statusFilters.map((label) => {
                const value = normalizeStatusFilterValue(label);
                return (
                  <option key={label} value={value}>
                    {label}
                  </option>
                );
              })}
            </select>
          </Field>
          <Field label="Account">
            <select
              value={filters.accountFilter}
              onChange={(event) => setFilters((current) => ({ ...current, accountFilter: event.target.value === 'all' ? 'all' : Number(event.target.value) }))}
            >
              <option value="all">All accounts</option>
              {ledgerAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
    </section>
  );

  return (
    <div className="app-shell">
      <WorkspaceHeader user={session.user} households={data.households} household={activeHousehold} theme={theme} onThemeChange={setTheme} onSwitch={switchActiveHousehold} onSettings={() => openSettings('profile')} onLogout={handleLogout} />
      <nav className="workspace-nav" aria-label="Workspace navigation">
        {VIEW_OPTIONS.map((view) => (
          <button
            key={view.id}
            type="button"
            aria-current={!settingsOpen && activeView === view.id ? 'page' : undefined}
            disabled={!hasActiveHousehold && view.id !== 'overview'}
            onClick={() => navigateWorkspace(view.id)}
          >
            <WorkspaceIcon name={view.id} /><span>{view.label}</span>
          </button>
        ))}
      </nav>

      <main className="workspace-main">
      {!settingsOpen && <>
      <h1 className="workspace-title">{currentView?.label || 'Overview'}</h1>
      {banner.message ? (
        <div className={`banner ${banner.type === 'error' ? 'error' : 'success'}`}>
          {banner.message}
        </div>
      ) : null}

      {inviteInfo ? (
        <section className="panel household-empty-state">
          <div className="panel-head compact">
            <div>
              <div className="kicker">Invite Link</div>
              <h2>Join {inviteInfo.householdName}</h2>
            </div>
          </div>
          <p className="auth-copy">
            This invite grants {inviteInfo.role.toLowerCase()} access. It stays valid until an account accepts it or the 7 day window expires.
          </p>
          <div className="form-actions">
            <button type="button" className="primary-button" onClick={acceptPendingInvite} disabled={busy || session.status !== 'authenticated'}>
              Join household
            </button>
            <button
              type="button"
              className="soft-button"
              onClick={() => {
                clearInviteTokenFromUrl();
                setInviteToken('');
                setInviteInfo(null);
              }}
            >
              Dismiss link
            </button>
          </div>
        </section>
      ) : null}

      {!hasActiveHousehold ? (
        <section className="panel household-empty-state">
          <div className="panel-head">
            <div>
              <div className="kicker">Households</div>
              <h2>Create or join your first household</h2>
            </div>
          </div>
          <p className="auth-copy">
            Households keep financial data separated by person, family, or shared budget. Create one now or use a household invite link.
          </p>
          <div className="form-actions">
            <button type="button" className="primary-button" onClick={() => openSettings('households')}>
              Open household settings
            </button>
          </div>
        </section>
      ) : null}

      {hasActiveHousehold && activeView === 'transactions' && <SectionNavigation label="Transactions sections" className="transaction-navigation" value={transactionsSection} onChange={setTransactionsSection} options={[["ledger", "Ledger"], ["review", `Review (${plaidReviewCount + simplefinReviewCount})`], ["recurring", "Recurring"]]} />}
      {hasActiveHousehold && activeView === 'overview' && projectionControls}

      {hasActiveHousehold && activeView === 'overview' ? (
        <div className="overview-grid">
          <section className="panel forecast-panel" aria-labelledby="forecast-title">
            <div className="forecast-head">
              <div>
                <span className="forecast-label">Ending cash</span>
                <strong className="forecast-value">{formatCurrency(projection.rangeEndSnapshot.total)}</strong>
                <p>{cashAccountCount} active cash {cashAccountCount === 1 ? 'account' : 'accounts'}</p>
              </div>
              <h2 id="forecast-title">Cash trajectory</h2>
            </div>
            {projection.chartSeries.length ? (
              <>
              <div className="chart-shell forecast-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={projection.chartSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--line)" />
                    <XAxis dataKey="label" minTickGap={18} tick={{ fontSize: 11, fill: 'var(--ink-3)' }} tickLine={false} axisLine={false} tickMargin={9} />
                    <YAxis tickFormatter={formatCurrencyCompact} tick={{ fontSize: 11, fill: 'var(--ink-3)' }} tickLine={false} axisLine={false} width={46} />
                    <Tooltip
                      formatter={(value, key) => {
                        if (key === 'total') return [formatCurrency(value), 'Total cash'];
                        const accountId = Number(String(key).replace('account-', ''));
                        return [formatCurrency(value), accountMap[accountId]?.name || key];
                      }}
                      labelFormatter={(value, payload) => payload?.[0]?.payload?.date ? formatDateLabel(payload[0].payload.date) : value}
                    />
                    <ReferenceLine y={0} stroke="var(--line)" strokeDasharray="4 4" />
                    {chartAccounts.map((account) => (
                      <Line
                        key={account.id}
                        type="monotone"
                        dataKey={`account-${account.id}`}
                        stroke={`light-dark(${account.color || '#155eef'}, color-mix(in srgb, ${account.color || '#155eef'} 45%, white))`}
                        strokeWidth={2}
                        dot={false}
                        name={account.name}
                        isAnimationActive={false}
                      />
                    ))}
                    <Line type="monotone" dataKey="total" stroke="var(--chart-total)" strokeWidth={3} dot={false} name="Total cash" isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <ul className="forecast-legend" aria-label="Chart series">
                <li><span style={{ background: 'var(--chart-total)' }} />Total cash</li>
                {chartAccounts.map((account) => <li key={account.id}><span style={{ background: `light-dark(${account.color || '#155eef'}, color-mix(in srgb, ${account.color || '#155eef'} 45%, white))` }} />{account.name}</li>)}
              </ul>
              </>
            ) : (
              <div className="empty-state">No balances exist in this range yet. Add an account or transaction to start forecasting.</div>
            )}
          </section>

          <aside className="overview-summary" aria-label="Cash flow summary">
            <div className="overview-metrics">
              <MetricCard label="Net cash flow" value={formatCurrency(netCashFlow)} meta={`${formatCurrency(projection.totals.income)} in · ${formatCurrency(projection.totals.expenses)} out`} tone={netCashFlow < 0 ? 'rose' : netCashFlow > 0 ? 'teal' : 'cool'} />
              <MetricCard label="Projected outflow" value={formatCurrency(projection.totals.projectedExpenses)} meta={`${formatCurrency(projection.totals.projectedIncome)} projected in`} />
            </div>
            <div className="panel overview-alerts">
              <button type="button" className="overview-alert" onClick={() => setShowOverviewWarnings((current) => !current)} aria-expanded={showOverviewWarnings} aria-controls="overview-balance-alerts">
                <WorkspaceIcon name="alert" /><span>Low balance alerts</span><strong>{projection.warnings.length}</strong><WorkspaceIcon name="chevron" />
              </button>
              <div id="overview-balance-alerts" className="overview-alert-detail" hidden={!showOverviewWarnings}>
                {projection.warnings.length ? projection.warnings.map((warning) => (
                  <div key={`${warning.accountId}-${warning.minBalanceDate}`} className="overview-warning">
                    <strong>{warning.accountName}</strong>
                    <span>{warning.severity === 'below-floor' ? 'Below account floor' : 'Low balance'} · {formatCurrency(warning.minBalance)}</span>
                    <span>{formatDateLabel(warning.minBalanceDate)}</span>
                  </div>
                )) : <p>No current or future low-balance alerts in this window.</p>}
              </div>
              <button type="button" className="overview-alert" title={formatMonthLabel(`${budgetMonth}-01`)} onClick={() => { setActiveView('budgets'); window.scrollTo(0, 0); }}>
                <WorkspaceIcon name="budgets" /><span>Budget warnings <small>{formatMonthLabel(`${budgetMonth}-01`)}</small></span><strong>{budgetInsights.warnings.length}</strong><WorkspaceIcon name="chevron" />
              </button>
            </div>
          </aside>

          <SectionCard title="Accounts under watch" className="overview-accounts">
            <div className="account-card-grid overview-account-card-grid">
              {projection.accountSummaries.map((account) => (
                <article key={account.id} className={`account-card${account.needsAttention ? ' danger' : account.lowCash ? ' warning' : ''}`}>
                  <div className="account-card-head">
                    <span className="account-dot" style={{ backgroundColor: account.color }} />
                    <div>
                      <h3>{account.name}</h3>
                      <p>{account.institution || account.accountType}</p>
                    </div>
                    <div className="account-balance">{formatCurrency(account.endBalance)}</div>
                  </div>
                  <dl className="overview-account-meta">
                    <div><dt>Start</dt><dd>{formatCurrency(account.startBalance)}</dd></div>
                    <div><dt>Change</dt><dd>{formatCurrency(account.delta)}</dd></div>
                    <div><dt>Lowest</dt><dd>{formatCurrency(account.minBalance)} <small>{formatDateLabel(account.minBalanceDate)}</small></dd></div>
                  </dl>
                  <div className="card-row-actions">
                    <button type="button" className="soft-button" onClick={() => editAccount(account)}>
                      Edit account
                    </button>
                  </div>
                </article>
              ))}
              {!projection.accountSummaries.length ? (
                <div className="empty-state">No accounts yet. Start in the Accounts tab by entering your first cash account and opening balance.</div>
              ) : null}
            </div>
          </SectionCard>

        </div>
      ) : null}

      {hasActiveHousehold && activeView === 'transactions' && transactionsSection === 'review' && <PlaidReview key={activeHousehold.id} items={plaidState?.items || []} accounts={ledgerAccounts} transactions={data.transactions} recurringRules={data.recurringRules} recurringOverrides={data.recurringOverrides} categories={categoryOptions} accountFilter={reviewAccountFilter} onAccountFilterChange={setReviewAccountFilter} onPlaidChange={setPlaidState} onLedgerChange={loadWorkspace} onEditAccount={editAccount} onEditTransaction={editTransaction} onAddCategory={addBudgetPlannerCategory} groups={budgetGroupOrder} canRefresh={canRefreshPlaid} onRefresh={refreshReviewTransactions} />}
      {hasActiveHousehold && activeView === 'transactions' && transactionsSection === 'review' && simplefinReviewCount > 0 && <section className="panel">{(data.bankSyncItems || []).some((item) => item.status === 'review') ? <div className="bank-review-list"><h3>Transactions to review</h3>{data.bankSyncItems.filter((item) => item.status === 'review' && (reviewAccountFilter === 'all' || Number(item.accountId) === Number(reviewAccountFilter))).map((item) => <div className="bank-review-item" key={item.id}><div><strong>{item.title}</strong><span>{formatDateLabel(item.date)} · {formatCurrency(item.amount)} · {item.direction}</span></div><div className="bank-review-actions"><select aria-label={`Match ${item.title}`} defaultValue=""><option value="">Select ledger match</option>{data.transactions.filter((transaction) => transaction.accountId === item.accountId && transaction.direction === item.direction && transaction.status !== 'cleared').map((transaction) => <option key={transaction.id} value={transaction.id}>{formatDateLabel(transaction.date)} · {transaction.title} · {formatCurrency(transaction.amount)}</option>)}</select><button type="button" className="soft-button" onClick={(event) => { const selected = event.currentTarget.parentElement.querySelector('select').value; if (selected) resolveBankReviewItem(item, 'match', Number(selected)); }}>Match</button><button type="button" className="soft-button" onClick={() => resolveBankReviewItem(item, 'create')}>Add transaction</button><button type="button" className="soft-button" onClick={() => resolveBankReviewItem(item, 'ignore')}>Ignore</button></div></div>)}</div> : null}</section>}
      {hasActiveHousehold && activeView === 'accounts' && <SectionNavigation label="Accounts sections" className="accounts-page-nav" value={accountsSection} onChange={setAccountsSection} options={[["accounts", "Details"], ["connections", "Bank connections"], ["reconcile", "Reconciliation"]]} />}

      {hasActiveHousehold && activeView === 'transactions' && transactionsSection === 'ledger' ? (
        <div className="content-grid transactions-page">
          {transactionDialogOpen && <TransactionDialog busy={busy} onClose={closeTransactionEditor}>
          <SectionCard
            title={editingTransactionId ? 'Edit Transaction' : transactionEntryMode === 'batch' ? 'Batch Transaction Entry' : 'Add Transaction'}
            kicker={transactionEntryMode === 'batch' ? 'Save several rows together' : 'Manual Entry'}
            actions={(
              <div className="entry-mode-toggle">
                <button
                  type="button"
                  className={`soft-button${transactionEntryMode === 'single' ? ' active' : ''}`}
                  onClick={() => switchTransactionEntryMode('single')}
                >
                  Single entry
                </button>
                <button
                  type="button"
                  className={`soft-button${transactionEntryMode === 'batch' ? ' active' : ''}`}
                  onClick={() => switchTransactionEntryMode('batch')}
                >
                  Batch entry
                </button>
                <button type="button" className="soft-button" disabled={busy} onClick={closeTransactionEditor}>Close</button>
              </div>
            )}
          >
            {transactionEntryMode === 'single' ? (
              transactionFields
            ) : (
              <form className="form-grid" onSubmit={saveTransactionBatch}>
                <div className="inline-note">
                  Fill as many rows as you want, then save them together. Blank rows are ignored.
                </div>
                <div className="import-panel">
                  <div className="import-copy">
                    <strong>Import from Excel or CSV</strong>
                    <span>
                      Standard files use account names from the app. Apple Card exports are detected and mapped automatically.
                    </span>
                    <a className="link-button" href="/budget-transaction-import-template.xlsx" download>
                      Download import template
                    </a>
                  </div>
                  <div className="import-actions">
                    <input
                      key={transactionImportInputKey}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={(event) => selectTransactionImportFile(event.target.files?.[0] || null)}
                    />
                    {transactionImportIsAppleCard ? (
                      <label className="field">
                        <span className="field-label">Apple Card account</span>
                        <select value={transactionImportAccountId} onChange={(event) => setTransactionImportAccountId(event.target.value)}>
                          <option value="">Select Apple Card account</option>
                          {ledgerAccounts.filter((account) => account.trackingType === 'credit').map((account) => (
                            <option key={account.id} value={account.id}>{account.name}</option>
                          ))}
                        </select>
                        <small className="field-hint">Purchases and credits use this card. Payments use its configured payment account.</small>
                      </label>
                    ) : null}
                    <div className="form-actions">
                      <button type="button" className="primary-button" disabled={busy || transactionImportDetecting || !transactionImportFile || (transactionImportIsAppleCard && !transactionImportAccountId)} onClick={importTransactionsFromWorkbook}>
                        {transactionImportFile ? `Import ${transactionImportFile.name}` : 'Import file'}
                      </button>
                      {transactionImportFile ? (
                        <button type="button" className="soft-button" onClick={resetTransactionImport}>
                          Clear file
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="data-table batch-entry-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Date</th>
                        <th>Title</th>
                        <th>Direction</th>
                        <th>Status</th>
                        <th>Amount</th>
                        <th>Account</th>
                        <th>To</th>
                        <th>Category</th>
                        <th>Notes</th>
                        <th>Row</th>
                      </tr>
                    </thead>
                    <tbody>
                      {batchTransactionRows.map((row, index) => (
                        <tr key={row.rowId}>
                          <td data-label="Row number">{index + 1}</td>
                          <td data-label="Date">
                            <input
                              type="date"
                              value={row.date}
                              onChange={(event) => updateBatchTransactionRow(row.rowId, { date: event.target.value })}
                            />
                          </td>
                          <td data-label="Title">
                            <input
                              value={row.title}
                              onChange={(event) => updateBatchTransactionRow(row.rowId, { title: event.target.value })}
                              placeholder="Title"
                            />
                          </td>
                          <td data-label="Direction">
                            <select
                              value={row.direction}
                              onChange={(event) => updateBatchTransactionRow(row.rowId, { direction: event.target.value })}
                            >
                              {lookups.ruleDirections.map((direction) => (
                                <option key={direction} value={direction.toLowerCase()}>{direction}</option>
                              ))}
                            </select>
                          </td>
                          <td data-label="Status">
                            <select
                              value={row.status}
                              onChange={(event) => updateBatchTransactionRow(row.rowId, { status: event.target.value })}
                            >
                              {lookups.statuses.map((status) => (
                                <option key={status} value={status.toLowerCase()}>{status}</option>
                              ))}
                            </select>
                          </td>
                          <td data-label="Amount">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={row.amount}
                              onChange={(event) => updateBatchTransactionRow(row.rowId, { amount: event.target.value })}
                              placeholder="0.00"
                            />
                          </td>
                          <td data-label="Account">
                            <select
                              value={row.accountId}
                              onChange={(event) => updateBatchTransactionRow(row.rowId, { accountId: Number(event.target.value) })}
                            >
                              <option value="">Select account</option>
                              {activeLedgerAccounts.map((account) => (
                                <option key={account.id} value={account.id}>{account.name}</option>
                              ))}
                            </select>
                          </td>
                          <td data-label="To account">
                            {row.direction === 'transfer' ? (
                              <select
                                value={row.toAccountId}
                                onChange={(event) => updateBatchTransactionRow(row.rowId, { toAccountId: Number(event.target.value) })}
                              >
                                <option value="">Select destination</option>
                                {activeLedgerAccounts.filter((account) => account.id !== row.accountId).map((account) => (
                                  <option key={account.id} value={account.id}>{account.name}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="table-secondary">—</span>
                            )}
                          </td>
                          <td data-label="Category">
                            <CategoryPicker
                              value={row.category}
                              onChange={(category) => updateBatchTransactionRow(row.rowId, { category })}
                              options={categoryOptions}
                              placeholder="Category"
                            />
                          </td>
                          <td data-label="Notes">
                            <input
                              value={row.notes}
                              onChange={(event) => updateBatchTransactionRow(row.rowId, { notes: event.target.value })}
                              placeholder="Optional"
                            />
                          </td>
                          <td data-label="Actions">
                            <button
                              type="button"
                              className="link-button danger"
                              onClick={() => removeBatchTransactionRow(row.rowId)}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="form-actions">
                  {transactionError && <p className="banner error" role="alert">{transactionError}</p>}
                  <button type="button" className="soft-button" onClick={addBatchTransactionRow}>
                    Add row
                  </button>
                  <button type="button" className="soft-button" onClick={resetBatchTransactionEditor}>
                    Clear rows
                  </button>
                  <button type="submit" className="primary-button" disabled={busy}>
                    {filledBatchRowCount > 0 ? `Save ${filledBatchRowCount} entered row${filledBatchRowCount === 1 ? '' : 's'}` : 'Save entered rows'}
                  </button>
                </div>
              </form>
            )}
          </SectionCard>
          </TransactionDialog>}
          <SectionCard title="Transaction ledger" className="ledger-view" actions={<button type="button" className="primary-button" disabled={busy} onClick={() => { closeTransactionEditor(); setTransactionEntryMode('single'); setTransactionDialogOpen(true); }}>Add transaction</button>}>
            {projectionControls}
            <div className="ledger-scope-bar">
              <div className="entry-mode-toggle" role="group" aria-label="Transaction view">{[['all', 'All activity'], ['cash', 'Cash flow'], ['credit', 'Credit cards']].map(([value, label]) => (
                <button type="button" key={value} className={`soft-button${ledgerScope === value ? ' active' : ''}`} aria-pressed={ledgerScope === value} onClick={() => { setLedgerScope(value); setSelectedLedgerEntryIds([]); }}>{label}</button>
              ))}</div>
              <div className="ledger-search">
                <WorkspaceIcon name="search" />
                <input type="search" aria-label="Search transactions" placeholder="Search transactions" value={ledgerSearch}
                  onChange={(event) => { setLedgerSearch(event.target.value); setSelectedLedgerEntryIds([]); }} />
              </div>
            </div>
            <div className="ledger-toolbar">
              <label className="check-cell ledger-select-all">
                <input
                  type="checkbox"
                  aria-label="Select all visible ledger transactions"
                  checked={allVisibleLedgerSelected}
                  disabled={!selectableLedgerEntries.length}
                  onChange={toggleAllVisibleLedgerEntries}
                />
                <span>{selectedLedgerEntries.length ? `${selectedLedgerEntries.length} selected` : 'Select all'}</span>
              </label>
              <MobileLedgerSort sort={ledgerSort} onSortChange={setLedgerSort} />
              <div className="ledger-bulk-actions" hidden={!selectedLedgerEntries.length}>
                <select
                  aria-label="Status for selected ledger transactions"
                  value={bulkLedgerStatus}
                  onChange={(event) => setBulkLedgerStatus(event.target.value)}
                  disabled={!selectedLedgerEntries.length || busy}
                >
                  <option value="actual">Actual</option>
                  <option value="cleared">Cleared</option>
                </select>
                <button
                  type="button"
                  className="soft-button"
                  onClick={applyBulkLedgerStatus}
                  disabled={!selectedLedgerEntries.length || busy}
                >
                  Apply status
                </button>
                {selectedLedgerEntries.length ? (
                  <button type="button" className="link-button" onClick={() => setSelectedLedgerEntryIds([])}>
                    Clear selection
                  </button>
                ) : null}
              </div>
            </div>
            <MobileTransactionLedger editingKey={inlineTransactionKey} editor={ledgerEditor} entries={sortedVisibleEntries} emptyMessage={ledgerSearch.trim() ? 'No transactions match your search.' : undefined} isSelectable={isSelectableLedgerEntry} isSelected={(entry) => selectedLedgerEntryIds.includes(getLedgerSelectionId(entry))} onToggle={toggleLedgerEntrySelection} onEdit={editTransaction} onDelete={removeTransaction} statusClassName={statusClassName} directionClassName={directionClassName} />
            <div className="table-wrap ledger-table-wrap">
              <table className="data-table ledger-table">
                <thead>
                  <tr>
                    <th aria-label="Select transaction">
                      <input
                        type="checkbox"
                        checked={allVisibleLedgerSelected}
                        disabled={!selectableLedgerEntries.length}
                        onChange={toggleAllVisibleLedgerEntries}
                      />
                    </th>
                    <th><SortHeaderButton label="Date" sortKey="date" activeSort={ledgerSort} onSort={setLedgerSortKey} /></th>
                    <th><SortHeaderButton label="Item" sortKey="title" activeSort={ledgerSort} onSort={setLedgerSortKey} /></th>
                    <th><SortHeaderButton label="Amount" sortKey="amount" activeSort={ledgerSort} onSort={setLedgerSortKey} /></th>
                    <th><SortHeaderButton label="Account" sortKey="account" activeSort={ledgerSort} onSort={setLedgerSortKey} /></th>
                    <th><SortHeaderButton label="Status" sortKey="status" activeSort={ledgerSort} onSort={setLedgerSortKey} /></th>
                    <th><SortHeaderButton label="After" sortKey="after" activeSort={ledgerSort} onSort={setLedgerSortKey} /></th>
                    <th><SortHeaderButton label="Total cash" sortKey="total" activeSort={ledgerSort} onSort={setLedgerSortKey} /></th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedVisibleEntries.map((entry) => {
                    const edit = inlineTransactionKey === entry.id ? ledgerEditor : null;
                    const isSelectable = isSelectableLedgerEntry(entry);
                    const selectionId = getLedgerSelectionId(entry);
                    return (
                    <tr key={entry.id} className={edit ? 'ledger-editing-row' : undefined}>
                      <td>
                        {isSelectable ? (
                          <input
                            type="checkbox"
                            checked={selectedLedgerEntryIds.includes(selectionId)}
                            onChange={() => toggleLedgerEntrySelection(entry)}
                          />
                        ) : null}
                      </td>
                      <td>{edit ? edit.date : formatDateLabel(entry.date)}</td>
                      <td>
                        {edit ? <div className="ledger-edit-stack">{edit.title}{edit.category}{edit.notes}{edit.statementFields}</div> : <>
                          <div className="table-primary">{entry.title}</div>
                          <div className="table-secondary">{entry.category || (entry.sourceType === 'credit-payment' ? 'Estimated card payment' : entry.sourceType)}</div>
                        </>}
                      </td>
                      <td>
                        {edit ? <div className="ledger-edit-stack">{edit.amount}{edit.direction}</div> : <div className="flow-cell">
                          <span className={directionClassName(entry.direction)}>
                            {entry.direction === 'opening' ? 'Start' : entry.direction}
                          </span>
                          <strong>{formatCurrency(entry.amount)}</strong>
                        </div>}
                      </td>
                      <td>
                        {edit ? <div className="ledger-edit-stack">{edit.account}{edit.destination}</div> : <>
                          <div className="table-primary">{entry.account?.name || 'Unassigned'}</div>
                          {entry.toAccount ? <div className="table-secondary">to {entry.toAccount.name}</div> : null}
                        </>}
                      </td>
                      <td>{edit ? edit.status : <span className={statusClassName(entry.status)}>{entry.status}</span>}</td>
                      <td>{entry.accountBalanceAfter !== null ? formatCurrency(entry.accountBalanceAfter) : '—'}</td>
                      <td>{formatCurrency(entry.totalBalanceAfter)}</td>
                      <td>
                        <div className="card-row-actions">
                          {edit ? <>{edit.bankLinks}{edit.actions}</> : entry.sourceType === 'manual' ? (
                            <>
                              <button type="button" className="link-button" onClick={() => editTransaction(entry)}>Edit</button>
                              <button type="button" className="link-button danger" onClick={() => removeTransaction(entry.id)}>Delete</button>
                            </>
                          ) : entry.sourceType === 'opening' ? (
                            <span className="table-secondary">Starting balance</span>
                          ) : entry.sourceType === 'credit-payment' ? (
                            <button type="button" className="link-button" onClick={() => editTransaction(entry)}>View payment calculation</button>
                          ) : (
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => editTransaction(entry)}
                            >
                              Edit
                            </button>
                          )}
                        </div>
                        {edit?.error}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
              {!sortedVisibleEntries.length ? (
                <div className="empty-state">
                  {ledgerSearch.trim() ? 'No transactions match your search.' : 'No transactions match this date range and filter yet.'}
                </div>
              ) : null}
            </div>
          </SectionCard>
        </div>
      ) : null}

      {hasActiveHousehold && activeView === 'transactions' && transactionsSection === 'recurring' ? (
        <div className="content-grid">
          {ruleDialogOpen && <TransactionDialog busy={busy} onClose={closeRuleEditor} label="Recurring rule entry">
          <SectionCard
            title={editingRuleId ? 'Edit recurring rule' : 'Add recurring rule'}
            kicker="Auto-generated future cash flow"
            actions={<button type="button" className="soft-button" disabled={busy} onClick={closeRuleEditor}>Close</button>}
          >
            {editingRuleId && <div className="entry-mode-toggle recurring-dialog-tabs" role="tablist" aria-label="Recurring rule editor"><button type="button" role="tab" aria-selected={ruleDialogTab === 'details'} className={`soft-button${ruleDialogTab === 'details' ? ' active' : ''}`} onClick={() => setRuleDialogTab('details')}>Rule details</button><button type="button" role="tab" aria-selected={ruleDialogTab === 'scheduled'} className={`soft-button${ruleDialogTab === 'scheduled' ? ' active' : ''}`} onClick={() => setRuleDialogTab('scheduled')}>Scheduled transactions</button></div>}
            {editingRuleId && <p className="budget-help">Save each tab separately; saving closes this window.</p>}
            <form className="form-grid" onSubmit={saveRule} onChange={() => setRuleDetailsDirty(true)} style={{ display: ruleDialogTab === 'details' ? undefined : 'none' }}>
              <Field label="Title">
                <input
                  value={ruleDraft.title}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, title: event.target.value }))}
                  placeholder="Payroll, rent, loan payment..."
                />
              </Field>
              <Field label="Direction">
                <select
                  value={ruleDraft.direction}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, direction: event.target.value }))}
                >
                  {lookups.ruleDirections.map((direction) => (
                    <option key={direction} value={direction.toLowerCase()}>{direction}</option>
                  ))}
                </select>
              </Field>
              <Field label="Amount">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={ruleDraft.amount}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, amount: event.target.value }))}
                />
              </Field>
              <Field label={ruleDraft.direction === 'transfer' ? 'From account' : 'Account'}>
                <select
                  value={ruleDraft.accountId}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, accountId: Number(event.target.value) }))}
                >
                  <option value="">Select account</option>
                  {activeLedgerAccounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </select>
              </Field>
              {ruleDraft.direction === 'transfer' ? (
                <Field label="To account">
                  <select
                    value={ruleDraft.toAccountId}
                    onChange={(event) => setRuleDraft((current) => ({ ...current, toAccountId: Number(event.target.value) }))}
                  >
                    <option value="">Select destination</option>
                    {activeLedgerAccounts.filter((account) => account.id !== ruleDraft.accountId).map((account) => (
                      <option key={account.id} value={account.id}>{account.name}</option>
                    ))}
                  </select>
                </Field>
              ) : null}
              <Field label="Category">
                <CategoryPicker
                  value={ruleDraft.category}
                  onChange={(category) => setRuleDraft((current) => ({ ...current, category }))}
                  options={categoryOptions}
                />
              </Field>
              <Field label="Every">
                <div className="inline-group">
                  <input
                    type="number"
                    min="1"
                    value={ruleDraft.frequencyInterval}
                    onChange={(event) => setRuleDraft((current) => ({ ...current, frequencyInterval: event.target.value }))}
                  />
                  <select
                    value={ruleDraft.frequencyUnit}
                    onChange={(event) => setRuleDraft((current) => ({ ...current, frequencyUnit: event.target.value }))}
                  >
                    {lookups.frequencyUnits.map((unit) => (
                      <option key={unit} value={unit.toLowerCase()}>{unit.toLowerCase()}</option>
                    ))}
                  </select>
                </div>
              </Field>
              {ruleDraft.frequencyUnit === 'week' ? (
                <Field label="Weekday">
                  <select
                    value={ruleDraft.weekday}
                    onChange={(event) => setRuleDraft((current) => ({ ...current, weekday: event.target.value }))}
                  >
                    {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day, index) => (
                      <option key={day} value={index}>{day}</option>
                    ))}
                  </select>
                </Field>
              ) : null}
              {ruleDraft.frequencyUnit === 'month' ? (
                <Field label="Day of month">
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={ruleDraft.monthDay}
                    onChange={(event) => setRuleDraft((current) => ({ ...current, monthDay: event.target.value }))}
                  />
                </Field>
              ) : null}
              <Field label="Start date">
                <input
                  type="date"
                  value={ruleDraft.startsOn}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, startsOn: event.target.value }))}
                />
              </Field>
              <Field label="End date">
                <input
                  type="date"
                  value={ruleDraft.endsOn}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, endsOn: event.target.value }))}
                />
              </Field>
              <Field label="Number of payments" hint="Leave blank to keep going indefinitely.">
                <input
                  type="number"
                  min="1"
                  value={ruleDraft.maxOccurrences}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, maxOccurrences: event.target.value }))}
                />
              </Field>
              <Field label="Rule status">
                <select
                  value={ruleDraft.status}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, status: event.target.value }))}
                >
                  <option value="active">active</option>
                  <option value="paused">paused</option>
                </select>
              </Field>
              <Field label="Notes">
                <textarea
                  rows="3"
                  value={ruleDraft.notes}
                  onChange={(event) => setRuleDraft((current) => ({ ...current, notes: event.target.value }))}
                />
              </Field>
              {ruleDialogError && <p className="banner error" role="alert">{ruleDialogError}</p>}
              <div className="form-actions">
                <button type="submit" className="primary-button" disabled={busy}>
                  {editingRuleId ? 'Update recurring rule' : 'Save recurring rule'}
                </button>
                <button type="button" className="soft-button" disabled={busy} onClick={closeRuleEditor}>
                  Cancel
                </button>
              </div>
            </form>
            {editingRuleId && ruleDialogTab === 'scheduled' && <div className="recurring-scheduled-tab"><p className="budget-help">Adjust individual upcoming amounts without changing the base rule.</p>
            <div className="table-wrap">
              <table className="data-table recurring-override-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Base amount</th>
                    <th>Override amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {recurringOverrideRows.map((row) => {
                    const changed = Math.abs(parseCurrencyInput(row.amount) - parseCurrencyInput(row.originalAmount)) >= 0.005;
                    return (
                      <tr key={row.rowId}>
                        <td>
                          <div className="table-primary">{formatDateLabel(row.occurrenceDate)}</div>
                          {row.overrideId ? <div className="table-secondary">Saved override</div> : null}
                        </td>
                        <td>{formatCurrency(parseCurrencyInput(row.originalAmount))}</td>
                        <td>
                          <input
                            value={row.amount}
                            onChange={(event) => updateRecurringOverrideRow(row.rowId, { amount: event.target.value })}
                            onBlur={() => updateRecurringOverrideRow(row.rowId, { amount: formatCurrencyInput(row.amount) })}
                          />
                        </td>
                        <td>
                          <span className={changed ? 'pill warning' : 'pill muted'}>
                            {changed ? 'override' : 'base rule'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => updateRecurringOverrideRow(row.rowId, { amount: row.originalAmount })}
                          >
                            Reset
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!recurringOverrideRows.length ? (
                <div className="empty-state">No future transactions are available for this rule.</div>
              ) : null}
            </div>
              {ruleDialogError && <p className="banner error" role="alert">{ruleDialogError}</p>}
              <div className="form-actions"><button type="button" className="primary-button" onClick={saveRecurringOverrideRows} disabled={busy || !recurringOverrideRows.length}>Save scheduled changes</button><button type="button" className="soft-button" disabled={busy} onClick={closeRuleEditor}>Cancel</button></div>
            </div>}
          </SectionCard>
          </TransactionDialog>}

          <SectionCard title="Recurring schedule" className="recurring-schedule" actions={<button type="button" className="primary-button" disabled={busy} onClick={() => { resetRuleEditor(); setRuleDialogTab('details'); setRuleDialogError(''); setRuleDialogOpen(true); }}>Add rule</button>}>
            <div className="table-wrap recurring-table-wrap">
              <table className="data-table recurring-table" aria-label="Recurring rules" role="table"><thead role="rowgroup"><tr role="row"><th scope="col">Rule</th><th scope="col">Direction</th><th scope="col">Category</th><th scope="col">Amount</th><th scope="col">Next occurrence</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead><tbody role="rowgroup">
              {data.recurringRules.map((rule) => {
                const preview = getRulePreview(rule, data.recurringOverrides, data.transactions, 3650, 1);
                return (
                  <tr role="row" key={rule.id}>
                    <td role="cell" className="recurring-rule-name"><div className="table-primary">{rule.title}</div><div className="table-secondary">{describeRecurringRule(rule, accountMap)}</div></td>
                    <td role="cell" className="recurring-direction"><span className={directionClassName(rule.direction)}>{rule.direction}</span></td>
                    <td role="cell" className="recurring-category"><span className="mobile-cell-label">Category</span>{rule.category || '—'}</td>
                    <td role="cell" className="recurring-amount">{formatCurrency(rule.amount)}</td>
                    <td role="cell" className="recurring-occurrence"><span className="mobile-cell-label">Next occurrence</span>{preview[0] ? <><div>{formatDateLabel(preview[0].date)}</div>{Number(preview[0].amount) !== Number(rule.amount) && <div className="table-secondary">{formatCurrency(preview[0].amount)}</div>}</> : '—'}</td>
                    <td role="cell" className="recurring-status"><span className={rule.status === 'active' ? 'pill success' : 'pill muted'}>{rule.status}</span></td>
                    <td role="cell" className="recurring-actions"><div className="card-row-actions"><button type="button" className="link-button" aria-label={`Edit ${rule.title}`} onClick={() => editRule(rule)}>Edit</button><button type="button" className="link-button danger" aria-label={`Delete ${rule.title}`} onClick={() => removeRule(rule.id)}>Delete</button></div></td>
                  </tr>
                );
              })}
              </tbody></table>
              {!data.recurringRules.length ? (
                <div className="empty-state">
                  No recurring rules yet. Add payroll, rent, debt payments, utilities, or transfers so future months fill in automatically.
                </div>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard title="Recurring transaction suggestions" kicker="Bank activity">
            <PlaidRecurringReview plaidState={plaidState} accounts={ledgerAccounts} transactions={data.transactions} onChange={setPlaidState} onCreate={createRuleFromSuggestion} />
          </SectionCard>

          {overrideDraft?.__legacyPanel ? (
          <SectionCard
            title="Occurrence overrides"
            kicker="One-off changes that do not touch the base rule"
            actions={overrideDraft ? (
              <button type="button" className="soft-button" onClick={resetOverrideEditor}>Close</button>
            ) : null}
          >
            {overrideDraft ? (
              <form className="form-grid" onSubmit={saveOverride}>
                <div className="inline-note">
                  Editing <strong>{overrideDraft.ruleTitle}</strong> for <strong>{formatDateLabel(overrideDraft.occurrenceDate)}</strong>.
                </div>
                <Field label="Action">
                  <select
                    value={overrideDraft.action}
                    onChange={(event) => setOverrideDraft((current) => ({ ...current, action: event.target.value }))}
                  >
                    <option value="modify">Modify this occurrence</option>
                    <option value="skip">Skip this occurrence</option>
                  </select>
                </Field>
                {overrideDraft.action === 'modify' ? (
                  <>
                    <Field label="Title">
                      <input
                        value={overrideDraft.title}
                        onChange={(event) => setOverrideDraft((current) => ({ ...current, title: event.target.value }))}
                      />
                    </Field>
                    <Field label="Amount">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={overrideDraft.amount}
                        onChange={(event) => setOverrideDraft((current) => ({ ...current, amount: event.target.value }))}
                      />
                    </Field>
                    <Field label={overrideDraft.direction === 'transfer' ? 'From account' : 'Account'}>
                      <select
                        value={overrideDraft.accountId}
                        onChange={(event) => setOverrideDraft((current) => ({ ...current, accountId: Number(event.target.value) }))}
                      >
                        {activeLedgerAccounts.map((account) => (
                          <option key={account.id} value={account.id}>{account.name}</option>
                        ))}
                      </select>
                    </Field>
                    {overrideDraft.direction === 'transfer' ? (
                      <Field label="To account">
                        <select
                          value={overrideDraft.toAccountId}
                          onChange={(event) => setOverrideDraft((current) => ({ ...current, toAccountId: Number(event.target.value) }))}
                        >
                          {activeLedgerAccounts.filter((account) => account.id !== overrideDraft.accountId).map((account) => (
                            <option key={account.id} value={account.id}>{account.name}</option>
                          ))}
                        </select>
                      </Field>
                    ) : null}
                    <Field label="Status">
                      <select
                        value={overrideDraft.status}
                        onChange={(event) => setOverrideDraft((current) => ({ ...current, status: event.target.value }))}
                      >
                        {lookups.statuses.map((status) => (
                          <option key={status} value={status.toLowerCase()}>{status}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Category">
                      <CategoryPicker
                        value={overrideDraft.category}
                        onChange={(category) => setOverrideDraft((current) => ({ ...current, category }))}
                        options={categoryOptions}
                      />
                    </Field>
                    <Field label="Notes">
                      <textarea
                        rows="3"
                        value={overrideDraft.notes}
                        onChange={(event) => setOverrideDraft((current) => ({ ...current, notes: event.target.value }))}
                      />
                    </Field>
                  </>
                ) : (
                  <div className="inline-note">
                    This one occurrence will be skipped, but future generated transactions will continue normally.
                  </div>
                )}
                <div className="form-actions">
                  <button type="submit" className="primary-button" disabled={busy}>
                    Save override
                  </button>
                  {overrideDraft.id ? (
                    <button type="button" className="link-button danger" onClick={() => removeOverride(overrideDraft.id)}>
                      Delete override
                    </button>
                  ) : null}
                </div>
              </form>
            ) : null}
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Rule</th>
                    <th>Action</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recurringOverrides.map((override) => {
                    const rule = data.recurringRules.find((item) => item.id === override.ruleId);
                    if (!rule) return null;
                    return (
                      <tr key={override.id}>
                        <td>{formatDateLabel(override.occurrenceDate)}</td>
                        <td>{rule.title}</td>
                        <td><span className="pill">{override.action}</span></td>
                        <td>{override.amount !== null && override.amount !== undefined ? formatCurrency(override.amount) : '—'}</td>
                        <td>{override.status ? <span className={statusClassName(override.status)}>{override.status}</span> : '—'}</td>
                        <td>
                          <div className="card-row-actions">
                            <button type="button" className="link-button" onClick={() => openOverride(null, rule, override)}>
                              Edit
                            </button>
                            <button type="button" className="link-button danger" onClick={() => removeOverride(override.id)}>
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!data.recurringOverrides.length ? (
                <div className="empty-state">No one-off overrides saved yet.</div>
              ) : null}
            </div>
          </SectionCard>
          ) : null}
        </div>
      ) : null}

      {hasActiveHousehold && activeView === 'accounts' && accountDialogOpen && <TransactionDialog busy={busy} onClose={resetAccountEditor} label="Account entry">
          <SectionCard
            title={editingAccountId ? 'Edit account' : 'Add account'}
            kicker="Cash and credit-card accounts"
            actions={(
              <button type="button" className="soft-button" onClick={resetAccountEditor}>Close</button>
            )}
          >
            <form className="form-grid" onSubmit={saveAccount}>
              {plaidAccountDraft && <div className="inline-note">Review the opening balance and date before saving. Plaid transaction history can overlap an opening balance; choose a date and amount that avoid counting it twice.</div>}
              <Field label="Account kind" hint={editingAccountId ? 'Account kind cannot be changed after creation.' : plaidAccountDraft ? 'Account kind follows the linked bank account.' : undefined}><select value={accountDraft.trackingType} disabled={Boolean(editingAccountId || plaidAccountDraft)} onChange={(event) => setAccountDraft((current) => ({ ...current, trackingType: event.target.value }))}><option value="cash">Cash account</option><option value="credit">Credit card</option></select></Field>
              <Field label="Name">
                <input
                  value={accountDraft.name}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, name: event.target.value }))}
                  placeholder="Main checking, joint savings, cash envelope..."
                />
              </Field>
              <Field label="Institution">
                <input
                  value={accountDraft.institution}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, institution: event.target.value }))}
                  placeholder="Bank name or where the cash lives"
                />
              </Field>
              {accountDraft.trackingType === 'cash' && <Field label="Type">
                <select
                  value={accountDraft.accountType}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, accountType: event.target.value }))}
                >
                  {lookups.cashAccountTypes.map((type) => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </Field>}
              <Field label={accountDraft.trackingType === 'credit' ? 'Opening amount owed' : 'Opening balance'}>
                <input
                  type="number"
                  step="0.01"
                  value={accountDraft.openingBalance}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, openingBalance: event.target.value }))}
                />
              </Field>
              <Field label="Opening balance date" hint={accountDraft.trackingType === 'credit' ? 'Use the date the opening amount owed was valid. Earlier charges are blocked to avoid double counting; changing this date can change card balances and payment forecasts.' : undefined}>
                <input
                  type="date"
                  value={accountDraft.openingBalanceDate}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, openingBalanceDate: event.target.value }))}
                />
              </Field>
              {accountDraft.trackingType === 'credit' && <>
                <Field label="Statement closing day" hint="Day of the month; short months use their last day."><input type="number" min="1" max="31" required value={accountDraft.statementDay} onChange={(event) => setAccountDraft((current) => ({ ...current, statementDay: event.target.value }))} /></Field>
                <Field label="Statement closing weekend adjustment" hint="Optional estimate only; Amex closing dates can vary. This does not change the payment due-date rule."><select value={accountDraft.statementWeekendAdjustment} onChange={(event) => setAccountDraft((current) => ({ ...current, statementWeekendAdjustment: event.target.value }))}><option value="none">Use entered day</option><option value="previous">Previous weekday</option><option value="next">Next weekday</option></select></Field>
                <Field label="Actual statement closing dates" hint="Optional: enter dates from your statements as YYYY-MM-DD, separated by commas. These override the estimate for those months."><input value={accountDraft.statementClosingDates} placeholder="2026-10-22, 2026-11-20" onChange={(event) => setAccountDraft((current) => ({ ...current, statementClosingDates: event.target.value }))} /></Field>
                <Field label="Payment due day" hint="Uses the following month if it is on or before the closing day."><input type="number" min="1" max="31" required value={accountDraft.dueDay} onChange={(event) => setAccountDraft((current) => ({ ...current, dueDay: event.target.value }))} /></Field>
                <Field label="Pay from cash account" hint="Choose a cash account to enable projected payments."><select value={accountDraft.paymentAccountId} onChange={(event) => setAccountDraft((current) => ({ ...current, paymentAccountId: event.target.value }))}><option value="">No payment forecast</option>{activeCashAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field>
                <Field label="Monthly placeholder estimate" hint="For an open or future statement, the cash forecast uses at least this amount, adjusted for payments. Closed statements use the calculated amount due."><input type="number" min="0" step="0.01" value={accountDraft.minimumEstimate} onChange={(event) => setAccountDraft((current) => ({ ...current, minimumEstimate: event.target.value }))} /></Field>
                <Field label="Payment due-date weekend adjustment" hint="Weekends only; confirm dates with the card issuer. Holidays are not adjusted."><select value={accountDraft.weekendAdjustment} onChange={(event) => setAccountDraft((current) => ({ ...current, weekendAdjustment: event.target.value }))}><option value="none">Use entered day</option><option value="previous">Previous weekday</option><option value="next">Next weekday</option></select></Field>
                <div className="inline-note">Record card payments as transfers from the selected cash account to this card. Review any existing recurring card payment before enabling a forecast to avoid counting it twice.</div>
              </>}
              {accountDraft.trackingType === 'cash' && <><Field label="Warning balance">
                <input
                  type="number"
                  step="0.01"
                  value={accountDraft.warningBalance}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, warningBalance: event.target.value }))}
                />
              </Field>
              <Field label="Minimum floor" hint="Crossing this floor is treated as a higher-severity warning.">
                <input
                  type="number"
                  step="0.01"
                  value={accountDraft.minimumBalance}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, minimumBalance: event.target.value }))}
                />
              </Field></>}
              <Field label="Display color">
                <div className="color-input">
                  <input
                    type="color"
                    value={accountDraft.color}
                    onChange={(event) => setAccountDraft((current) => ({ ...current, color: event.target.value }))}
                  />
                  <input
                    value={accountDraft.color}
                    onChange={(event) => setAccountDraft((current) => ({ ...current, color: event.target.value }))}
                  />
                </div>
              </Field>
              <Field label="Sort order">
                <input
                  type="number"
                  min="0"
                  value={accountDraft.sortOrder}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, sortOrder: event.target.value }))}
                />
              </Field>
              <Field label="Notes">
                <textarea
                  rows="3"
                  value={accountDraft.notes}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, notes: event.target.value }))}
                />
              </Field>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={accountDraft.isActive}
                  onChange={(event) => setAccountDraft((current) => ({ ...current, isActive: event.target.checked }))}
                />
                <span>{accountDraft.trackingType === 'credit' ? 'Include this card in payment forecasts.' : 'Include this account in active cash forecasting.'}</span>
              </label>
              {accountEditorError && <p className="banner error" role="alert">{accountEditorError}</p>}
              <div className="form-actions">
                <button type="submit" className="primary-button" disabled={busy}>
                  {editingAccountId ? 'Update account' : 'Save account'}
                </button>
                <button type="button" className="soft-button" onClick={resetAccountEditor}>
                  Cancel
                </button>
              </div>
            </form>
          </SectionCard>
      </TransactionDialog>}

      {hasActiveHousehold && activeView === 'accounts' && accountsSection === 'accounts' ? (
        <div className="content-grid accounts-page">
          <SectionCard title="Account details" actions={<><button type="button" className="primary-button" onClick={() => { resetAccountEditor(); setAccountDialogOpen(true); }}>Add account</button><button type="button" className="soft-button" onClick={() => { setAccountsSection('connections'); setPlaidConnectRequest((value) => value + 1); }}>Add account from Plaid</button></>}>

            {selectedAccount ? (
              <div className="account-detail-stack">
                <div className="account-detail-header">
                  <div className="account-card-head">
                    <span className="account-dot" style={{ backgroundColor: selectedAccount.color }} />
                    <div>
                      <h3>{selectedAccount.name}</h3>
                      <p>{accountDescription(selectedAccount)}</p>
                    </div>
                  </div>
                  <div className="card-row-actions">
                    <button type="button" className="soft-button" onClick={() => { setAccountsSection('connections'); setPlaidConnectRequest((value) => value + 1); }}>Connect to Plaid</button>
                    <button type="button" className="soft-button" onClick={() => editAccount(selectedAccount)}>
                      Edit
                    </button>
                    <button type="button" className="link-button danger" onClick={() => removeAccount(selectedAccount.id)}>
                      Delete
                    </button>
                  </div>
                </div>

                {(() => {
                  const latestReconciliation = data.reconciliations
                    .filter((item) => item.accountId === selectedAccount.id)
                    .sort((left, right) => right.statementEndingDate.localeCompare(left.statementEndingDate))[0];
                  return (
                    <>
                      <div className="account-detail-metrics">
                        <MetricCard label="Current balance" value={formatCurrency(currentAccountBalances[selectedAccount.id] ?? 0)} meta="Actual and cleared" tone="cool" />
                        {selectedAccount.trackingType !== 'credit' && <>
                          <MetricCard label="Warning balance" value={formatCurrency(selectedAccount.warningBalance ?? lookups.cashWarningThreshold)} tone="sand" />
                          <MetricCard label="Minimum floor" value={formatCurrency(selectedAccount.minimumBalance ?? 0)} tone="rose" />
                        </>}
                        <MetricCard label="Last reconciliation" value={latestReconciliation ? formatDateLabel(latestReconciliation.statementEndingDate) : 'None'} meta={latestReconciliation ? formatCurrency(latestReconciliation.closingBalance) : undefined} tone="teal" />
                      </div>
                      <p className="account-opening-note">
                        Opening {formatCurrency(selectedAccount.openingBalance)} on {formatDateLabel(selectedAccount.openingBalanceDate)}. {selectedAccount.trackingType === 'credit' ? 'Credit balances are separate from cash; projected payments affect cash on their due dates.' : selectedAccount.isActive ? 'This account is active in cash forecasting.' : 'This account is archived from active cash forecasting.'}
                      </p>
                    </>
                  );
                })()}

                <div className="account-groups">
                  {[['Cash accounts', 'cash'], ['Credit accounts', 'credit']].map(([label, type]) => {
                    const accounts = ledgerAccounts.filter((account) => (account.trackingType || 'cash') === type);
                    if (!accounts.length) return null;
                    return <section className="account-group" key={type}>
                      <h3>{label}</h3>
                      <div className="account-list">
                        {accounts.map((account) => <button
                          type="button"
                          key={account.id}
                          className={`account-list-row${!account.isActive ? ' paused' : ''}${selectedAccount?.id === account.id ? ' selected' : ''}`}
                          aria-pressed={selectedAccount?.id === account.id}
                          onClick={() => setSelectedAccountId(account.id)}
                        >
                          <span className="account-dot" style={{ backgroundColor: account.color }} />
                          <span className="account-list-name"><strong>{account.name}</strong><small>{accountDescription(account)}</small></span>
                          <strong className="account-list-balance">{formatCurrency(currentAccountBalances[account.id] ?? 0)}</strong>
                        </button>)}
                      </div>
                    </section>;
                  })}
                </div>
              </div>
            ) : (
              <div className="empty-state">Create your first account to start building a cash forecast.</div>
            )}
          </SectionCard>
        </div>
      ) : null}

      {hasActiveHousehold && activeView === 'loans' ? (
        <div className="content-grid">
          <div className="entry-mode-toggle loan-mode-toggle app-loan-toggle">
            <button
              type="button"
              className={`soft-button${loanTab === 'manager' ? ' active' : ''}`}
              onClick={() => setLoanTab('manager')}
            >
              Loan Manager
            </button>
            <button
              type="button"
              className={`soft-button${loanTab === 'payoff' ? ' active' : ''}`}
              onClick={() => setLoanTab('payoff')}
            >
              Payoff Calculator
            </button>
          </div>
          {loanTab === 'manager' ? (
            <LegacyLoanManager />
          ) : (
            <DebtPayoffCalculator
              rows={debtPayoffRows}
              setRows={setDebtPayoffRows}
              loading={debtPayoffLoading}
              onReloadLoans={refreshDebtPayoffLoanRows}
              extras={debtPayoffExtras}
              setExtras={setDebtPayoffExtras}
              fixedTotalPayment={debtPayoffFixedTotal}
              setFixedTotalPayment={setDebtPayoffFixedTotal}
              method={debtPayoffMethod}
              setMethod={setDebtPayoffMethod}
            />
          )}
        </div>
      ) : null}

      {hasActiveHousehold && activeView === 'budgets' ? (
        <div className="content-grid budget-page">
          <SectionCard
            actions={(
              <div className="budget-toolbar">
                <div className="budget-month-nav">
                  <button type="button" className="soft-button" aria-label="Previous month" onClick={() => setBudgetMonth((month) => shiftMonthKey(month, -1))}>‹</button>
                  <SafeDateInput aria-label="Budget month" type="month" value={budgetMonth} onChange={setBudgetMonth} />
                  <button type="button" className="soft-button" aria-label="Next month" onClick={() => setBudgetMonth((month) => shiftMonthKey(month, 1))}>›</button>
                </div>
                <span className="budget-mode-chip">{data.budgetPreferences?.mode === 'envelope' ? 'Envelope' : 'Tracking'} method</span>
                <label className="budget-month-count">Months <select aria-label="Number of months displayed" value={budgetVisibleMonths} onChange={(event) => setBudgetVisibleMonths(Number(event.target.value))}>{BUDGET_MONTH_COUNTS.map((count) => <option key={count} value={count}>{count} {count === 1 ? 'month' : 'months'}</option>)}</select></label>
                <button type="button" className="soft-button budget-settings-button" aria-label="Budget settings" title="Budget settings" onClick={() => openSettings('budget')}>⚙</button>
              </div>
            )}
          >
            <div className="budget-workspace-months" style={{ '--budget-months': budgetVisibleMonths }}>
              <nav ref={budgetMonthStrip} className="budget-month-strip" aria-label="Choose budget month">{Array.from({ length: 19 }, (_, index) => shiftMonthKey(budgetMonth, index - 6)).map((month) => <button type="button" key={month} aria-current={month === budgetMonth ? 'date' : undefined} className={budgetMonths.includes(month) ? 'selected' : ''} onClick={() => setBudgetMonth(month)}>{new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))} <small>{month.slice(0, 4)}</small></button>)}</nav>
              <div className="budget-sheet-scroll"><div className="budget-sheet" style={{ '--budget-months': budgetVisibleMonths }}>
                <div className={`budget-month-cards${budgetSummariesCollapsed ? ' budget-summaries-collapsed' : ''}`}><div className="budget-month-spacer" aria-hidden="true" />
                  {budgetMonthSpecs.map(({ month, insights }) => {
                    const savings = insights.totals.projectedIncome - insights.totals.projectedExpenses;
                    const budgetedSavings = insights.totals.budgetedIncome - insights.totals.budgetedExpenses;
                    const progress = (actual, budget) => budget > 0 ? Math.min(100, Math.max(0, actual / budget * 100)) : actual > 0 ? 100 : 0;
                    return <div className="budget-month-card" key={month}>
                      <strong>{formatMonthLabel(`${month}-01`)}</strong>
                      <details className="budget-month-menu"><summary aria-label={`Actions for ${month}`}>&#8942;</summary><div>
                        <button type="button" onClick={() => applyBudgetMonthAction(month, 'copy')}>Copy last month&apos;s budget</button>
                        <button type="button" onClick={() => applyBudgetMonthAction(month, 'actual')}>Copy last month&apos;s actual</button>
                        <button type="button" onClick={() => applyBudgetMonthAction(month, 'zero')}>Set budgets to zero</button>
                        {[3, 6, 9, 12].map((count) => <button type="button" key={count} onClick={() => applyBudgetMonthAction(month, count)}>Set budgets to {count}-month actual average</button>)}
                      </div></details>
                      <div className="budget-summary-totals">{[
                        ['Income', insights.totals.actualIncome, insights.totals.budgetedIncome],
                        ['Expenses', insights.totals.actualExpenses, insights.totals.budgetedExpenses],
                      ].map(([label, actual, budget]) => <div key={label}><span><span className="budget-progress-pie" aria-hidden="true" style={{ '--progress': `${progress(actual, budget)}%` }} /> {label}</span><b>{formatCurrency(actual)} <i>of {formatCurrency(budget)}</i></b></div>)}</div>
                      <div className="budget-summary-balances">
                        <div className="budget-to-budget"><span>Budget surplus</span><b className={budgetedSavings < 0 ? 'budget-negative' : ''}>{formatCurrency(budgetedSavings)}</b></div>
                        <div className="budget-to-budget"><span>Projected savings</span><b className={savings < 0 ? 'budget-negative' : ''}>{formatCurrency(savings)}</b></div>
                      </div>
                    </div>;
                  })}
                </div>
                <div className="budget-table-tools"><button type="button" onClick={() => setShowHiddenBudgetItems((value) => !value)}>{showHiddenBudgetItems ? 'Hide hidden items' : 'Show hidden items'}</button></div>
                <ActualBudgetTable onRestoreCategory={restoreBudgetCategory} categoryHasValues={categoryHasValues} categoryOptions={categoryOptions} onSaveTransaction={saveBudgetActivityTransaction} categoryGroups={actualBudgetCategoryGroups} totalGroups={allBudgetGroups} accounts={data.accounts} monthSpecs={budgetMonthSpecs} budgets={data.budgets} transactions={budgetProjection.allEntries} mode={data.budgetPreferences?.mode || 'tracking'} collapsedGroups={budgetCollapsedGroups} onToggleGroup={(group) => setBudgetCollapsedGroups((current) => current.includes(group) ? current.filter((item) => item !== group) : [...current, group])} onRowChange={saveBudgetCategory} onSaveAmount={saveBudgetCell} onMonthAction={applyBudgetMonthAction} onAddGroup={addBudgetGroup} onAddCategory={addBudgetPlannerCategory} onGroupChange={(rowId, group) => saveBudgetCategory(rowId, { group })} groupOptions={budgetGroupOrder} hiddenGroups={hiddenBudgetGroups} hiddenCategories={hiddenBudgetCategories} onEditGroup={(action, group) => editBudgetItem('group', action, allBudgetGroups.find((item) => item.name === group.name))} onEditCategory={(action, row) => editBudgetItem('category', action, row)} onHideGroup={(group) => setBudgetItemHidden('group', group)} onHideCategory={(row) => setBudgetItemHidden('category', row)} onReorderGroup={reorderBudgetGroup} onReorderCategory={reorderBudgetCategory} onMoveCategory={moveBudgetCategory} onSortGroup={(group, reverse) => sortBudgetGroup(allBudgetGroups.find((item) => item.name === group.name), reverse)} />
              </div></div>
            </div>
          </SectionCard>

        </div>
      ) : null}

      {hasActiveHousehold && activeView === 'accounts' && accountsSection === 'connections' && <div className="content-grid accounts-connection-grid">
          <PlaidBankPanel householdId={activeHousehold?.id} accounts={ledgerAccounts} selectedAccount={selectedAccount} plaidState={plaidState} connectRequest={plaidConnectRequest} onConnectHandled={() => setPlaidConnectRequest(0)} onCreateAccount={createAccountFromPlaid} onLedgerChange={loadWorkspace} onPlaidChange={setPlaidState} />
          <SectionCard title="Bank connections" kicker="SimpleFIN · powered by the Actual Budget integration model">
            <p className="budget-help">Use <a href="https://bridge.simplefin.org/simplefin/create" target="_blank" rel="noreferrer">SimpleFIN Bridge</a> to create a setup token, then paste it below. Bank credentials stay encrypted on the CashMap server. Linked accounts import into your existing ledger.</p>
            <form className="bank-connect-form" onSubmit={connectSimplefin}>
              <input aria-label="Connection name" value={simplefinName} onChange={(event) => setSimplefinName(event.target.value)} placeholder="Connection name (optional)" />
              <input aria-label="SimpleFIN setup token" value={simplefinToken} onChange={(event) => setSimplefinToken(event.target.value)} placeholder="Paste SimpleFIN setup token" required />
              <button className="primary-button" disabled={budgetBankBusy || !simplefinToken}>Connect</button>
            </form>
            {(data.bankConnections || []).map((connection) => <div className="bank-connection" key={connection.id}>
              <div className="bank-connection-head"><strong>{connection.name || 'SimpleFIN'}</strong><span>{connection.lastSyncedAt ? `Synced ${formatDateLabel(connection.lastSyncedAt.slice(0, 10))}` : 'Not synced yet'}</span></div>
              {(connection.accounts || []).map((account) => <label className="bank-account-map" key={account.id}><span>{account.institution ? `${account.institution} · ` : ''}{account.name}</span><select aria-label={`CashMap account for ${account.name}`} value={connection.mappings?.[account.id] || ''} onChange={(event) => updateSimplefinMapping(connection.id, { ...connection.mappings, [account.id]: event.target.value })}><option value="">Choose account</option>{activeCashAccounts.map((cashAccount) => <option value={cashAccount.id} key={cashAccount.id}>{cashAccount.name}</option>)}</select></label>)}
              <div className="form-actions"><button type="button" className="soft-button" disabled={budgetBankBusy} onClick={() => syncSimplefin(connection.id)}>Sync now</button><button type="button" className="soft-button danger-button" disabled={budgetBankBusy} onClick={() => disconnectSimplefin(connection.id)}>Disconnect</button>{connection.lastSyncError ? <span className="budget-negative">{connection.lastSyncError}</span> : null}</div>
            </div>)}
          </SectionCard>
      </div>}

      {hasActiveHousehold && activeView === 'accounts' && accountsSection === 'reconcile' ? (
        <div className="content-grid">
          {reconciliationDialogOpen && <TransactionDialog busy={busy} onClose={closeReconciliationEditor} label="Reconciliation entry">
          <SectionCard title="Reconcile Account" kicker="Tie your ledger to a statement balance" actions={<button type="button" className="soft-button" disabled={busy} onClick={closeReconciliationEditor}>Close</button>}>
            <div className="reconcile-dialog-content">
            <form className="form-grid" onSubmit={saveReconciliation}>
              <Field label="Account">
                <select
                  value={reconciliationDraft.accountId}
                  onChange={(event) => {
                    const accountId = Number(event.target.value);
                    const latest = data.reconciliations
                      .filter((item) => item.accountId === accountId)
                      .sort((left, right) => right.statementEndingDate.localeCompare(left.statementEndingDate))[0];
                    setReconciliationDraft((current) => ({
                      ...current,
                      accountId,
                      openingBalance: latest ? String(latest.closingBalance) : '0.00',
                      transactionIds: [],
                    }));
                  }}
                >
                  <option value="">Select account</option>
                  {ledgerAccounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Statement ending date">
                <input
                  type="date"
                  value={reconciliationDraft.statementEndingDate}
                  onChange={(event) => setReconciliationDraft((current) => ({ ...current, statementEndingDate: event.target.value }))}
                />
              </Field>
              <Field label="Opening balance" hint={accountMap[Number(reconciliationDraft.accountId)]?.trackingType === 'credit' ? 'Enter an amount owed as a negative balance.' : undefined}>
                <input
                  type="number"
                  step="0.01"
                  value={reconciliationDraft.openingBalance}
                  onChange={(event) => setReconciliationDraft((current) => ({ ...current, openingBalance: event.target.value }))}
                />
              </Field>
              <Field label="Statement closing balance" hint={accountMap[Number(reconciliationDraft.accountId)]?.trackingType === 'credit' ? 'Enter an amount owed as a negative balance.' : undefined}>
                <input
                  type="number"
                  step="0.01"
                  value={reconciliationDraft.closingBalance}
                  onChange={(event) => setReconciliationDraft((current) => ({ ...current, closingBalance: event.target.value }))}
                />
              </Field>
              <Field label="Notes">
                <textarea
                  rows="2"
                  value={reconciliationDraft.notes}
                  onChange={(event) => setReconciliationDraft((current) => ({ ...current, notes: event.target.value }))}
                />
              </Field>
              <div className="mini-metric-grid">
                <div className="mini-metric">
                  <span>Cleared delta</span>
                  <strong>{formatCurrency(reconciliationClearedDelta)}</strong>
                </div>
                <div className="mini-metric">
                  <span>Expected closing</span>
                  <strong>{formatCurrency(Number(reconciliationDraft.openingBalance || 0) + reconciliationClearedDelta)}</strong>
                </div>
                <div className="mini-metric">
                  <span>Difference</span>
                  <strong>{formatCurrency(reconciliationDifference)}</strong>
                </div>
              </div>
              <div className="form-actions">
                <button type="submit" className="primary-button" disabled={busy || !reconciliationDraft.accountId}>
                  Save reconciliation
                </button>
                <button type="button" className="soft-button" disabled={busy} onClick={closeReconciliationEditor}>
                  Cancel
                </button>
              </div>
            </form>
            {reconciliationDialogError && <p className="banner error" role="alert">{reconciliationDialogError}</p>}
            <div className="table-wrap reconciliation-candidates-wrap">
              <table className="data-table accounts-reconciliation-table reconciliation-candidates-table">
                <thead>
                  <tr>
                    <th>Clear</th>
                    <th>Date</th>
                    <th>Item</th>
                    <th>Flow</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {reconciliationCandidates.map((transaction) => (
                    <tr key={transaction.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={reconciliationDraft.transactionIds.includes(transaction.id)}
                          onChange={() => toggleReconciliationTransaction(transaction.id)}
                        />
                      </td>
                      <td>{formatDateLabel(transaction.date)}</td>
                      <td>
                        <div className="table-primary">{transaction.title}</div>
                        <div className="table-secondary">{transaction.category || 'Uncategorized'}</div>
                      </td>
                      <td>{formatCurrency(getTransactionSignedAmountForAccount(transaction, Number(reconciliationDraft.accountId)))}</td>
                      <td><span className={statusClassName(transaction.status)}>{transaction.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!reconciliationCandidates.length ? (
                <div className="empty-state">No unreconciled actual transactions fall within this statement window.</div>
              ) : null}
            </div>
            </div>
          </SectionCard>
          </TransactionDialog>}

          <CreditStatementReview key={`${statementReviewSelection?.id || 'new'}-${statementReviewVersion}`} initialReconciliation={statementReviewSelection} onStartNew={() => { setStatementReviewSelection(null); setStatementReviewVersion((value) => value + 1); }} onReconciliationSaved={async () => { const payload = await budgetApi.bootstrap(); setData((current) => current.activeHousehold?.id === payload.activeHousehold?.id ? { ...current, transactions: payload.transactions, reconciliations: payload.reconciliations } : current); }} accounts={ledgerAccounts} transactions={data.transactions} onTransactionChange={(transaction) => setData((current) => ({ ...current, transactions: current.transactions.map((item) => item.id === transaction.id ? transaction : item) }))} onAccountChange={(account) => setData((current) => ({ ...current, accounts: current.accounts.map((item) => item.id === account.id ? account : item) }))} />
          <SectionCard title="Reconciliation history" kicker="Saved statement tie-outs" actions={<button type="button" className="primary-button" disabled={busy} onClick={() => { resetReconciliationEditor(); setReconciliationDialogError(''); setReconciliationDialogOpen(true); }}>Add Reconciliation</button>}>
            <div className="table-wrap reconciliation-history-wrap">
              <table className="data-table accounts-reconciliation-table reconciliation-history-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Account</th>
                    <th>Opening</th>
                    <th>Closing</th>
                    <th>Difference</th>
                    <th>Transactions</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.reconciliations.map((reconciliation) => (
                    <tr key={reconciliation.id}>
                      <td>{formatDateLabel(reconciliation.statementEndingDate)}</td>
                      <td>{accountMap[reconciliation.accountId]?.name || 'Unknown account'}</td>
                      <td>{formatCurrency(reconciliation.openingBalance)}</td>
                      <td>{formatCurrency(reconciliation.closingBalance)}</td>
                      <td>{formatCurrency(reconciliation.difference)}</td>
                      <td>{reconciliation.transactionIds.length}</td>
                      <td>
                        {accountMap[reconciliation.accountId]?.trackingType === 'credit' && <button type="button" className="link-button" onClick={() => { setStatementReviewSelection(reconciliation); setStatementReviewVersion((value) => value + 1); requestAnimationFrame(() => document.getElementById('credit-statement-review')?.scrollIntoView({ behavior:'smooth', block:'start' })); }}>Review statement</button>}
                        <button type="button" className="link-button danger" onClick={() => removeReconciliation(reconciliation.id)}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.reconciliations.length ? (
                <div className="empty-state">No saved reconciliations yet.</div>
              ) : null}
            </div>
          </SectionCard>
        </div>
      ) : null}

      </>}

      {settingsOpen && (
        <SettingsWorkspace groups={settingsGroups} selectedId={settingsTab} onSelect={selectSettingsSection} onBack={closeSettings}
          onFormFocus={(element) => rememberInitialField(settingsInitialFields.current, element)} busy={settingsBusy} message={settingsMessage}>
            {settingsTab === 'budget' ? (
              <div className="settings-section">
                <SettingsCard title="Method">
                <p className="budget-help">Choose how category balances behave month to month. Tracking shows each month independently. Envelope carries unspent category balances forward, following Actual Budget’s envelope model.</p>
                <Field label="Budgeting method">
                  <select value={data.budgetPreferences?.mode || 'tracking'} disabled={budgetBankBusy} onChange={(event) => saveBudgetMode(event.target.value)}>
                    <option value="tracking">Tracking budget (default)</option>
                    <option value="envelope">Envelope budget</option>
                  </select>
                </Field>
                </SettingsCard>
                <SettingsCard title="Display">
                <div className="form-grid">
                <Field label="Months displayed on desktop">
                  <select value={budgetVisibleMonths} onChange={(event) => setBudgetVisibleMonths(Number(event.target.value))}>{BUDGET_MONTH_COUNTS.map((count) => <option key={count} value={count}>{count}</option>)}</select>
                </Field>
                <Field label="Opening month"><select value={budgetStartMode} onChange={(event) => setBudgetStartMode(event.target.value)}><option value="remember">Last selected month</option><option value="current">Current month</option></select></Field>
                </div>
                <p className="field-hint">Month count and opening month are saved on this device. Phones show one month at a time.</p>
                <label className="budget-settings-check"><input type="checkbox" checked={showHiddenBudgetItems} onChange={(event) => setShowHiddenBudgetItems(event.target.checked)} /> Show hidden groups and categories</label>
                <label className="budget-settings-check"><input type="checkbox" checked={budgetSummariesCollapsed} onChange={(event) => setBudgetSummariesCollapsed(event.target.checked)} /> Collapse month summaries</label>
                <div className="form-actions"><button type="button" className="soft-button" onClick={() => setBudgetCollapsedGroups([])}>Expand all groups</button><button type="button" className="soft-button" onClick={() => setBudgetCollapsedGroups([...budgetGroupOrder, 'Expenses'])}>Collapse all groups</button></div>
                </SettingsCard>
              </div>
            ) : null}

            {settingsTab === 'categories' ? (
              <div className="settings-section budget-category-settings">
                <SettingsCard title="Add a category">
                  <form className="budget-category-settings-add" onSubmit={async (event) => { event.preventDefault(); if (await addBudgetPlannerCategory(settingsCategoryName, settingsCategoryType === 'income' ? 'Income' : 'Usual Expenses')) { setSettingsCategoryName(''); setSettingsNotice('success', 'Category added.'); } else setSettingsNotice('error', 'Could not add category. Check that the name is unique within its type.'); }}><input aria-label="New category name" placeholder="New category name" required value={settingsCategoryName} onChange={(event) => setSettingsCategoryName(event.target.value)} /><select aria-label="New category type" value={settingsCategoryType} onChange={(event) => setSettingsCategoryType(event.target.value)}><option value="expense">Expense</option><option value="income">Income</option></select><button type="submit" className="primary-button" disabled={settingsBusy}>Add category</button></form>
                </SettingsCard>
                <SettingsCard title="Category types">
                  <div className="budget-category-settings-list">{categoryOptions.flatMap((name) => { const directions = [...new Set(data.budgets.filter((item) => item.category.trim().toLowerCase() === name.toLowerCase()).map((item) => item.direction).filter((type) => type === 'income' || type === 'expense'))]; return (directions.length ? directions : ['']).map((type) => <label key={`${name}|${type}`}><span>{name}{directions.length > 1 ? ` (${type})` : ''}</span><select aria-label={`Type for ${name}${type ? ` ${type}` : ''}`} value={type} disabled={settingsBusy} onChange={(event) => setCategoryType(name, event.target.value)}><option value="" disabled>Choose type</option><option value="income" disabled={directions.length > 1 && type !== 'income'}>Income</option><option value="expense" disabled={directions.length > 1 && type !== 'expense'}>Expense</option></select></label>); })}</div>
                </SettingsCard>
              </div>
            ) : null}

            {settingsTab === 'profile' ? (
              <div className="settings-section">
                <div className="mini-metric-grid">
                  <div className="mini-metric">
                    <span>Signed in as</span>
                    <strong>{session.user.username}</strong>
                  </div>
                  <div className="mini-metric">
                    <span>Role</span>
                    <strong>{session.user.role}</strong>
                  </div>
                </div>
                <SettingsCard title="Personal details">
                <form className="form-grid" onSubmit={saveProfileDetails}>
                  <Field label="First name">
                    <input
                      value={profileDraft.firstName}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, firstName: event.target.value }))}
                      autoComplete="given-name"
                    />
                  </Field>
                  <Field label="Last name">
                    <input
                      value={profileDraft.lastName}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, lastName: event.target.value }))}
                      autoComplete="family-name"
                    />
                  </Field>
                  <Field label="Phone number">
                    <input
                      value={profileDraft.phone}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, phone: event.target.value }))}
                      autoComplete="tel"
                    />
                  </Field>
                  <Field label="Gender">
                    <select
                      value={profileDraft.gender}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, gender: event.target.value }))}
                    >
                      {GENDER_OPTIONS.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Annual household income">
                    <select
                      value={profileDraft.annualHouseholdIncome}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, annualHouseholdIncome: event.target.value }))}
                    >
                      <option value="">Select income range</option>
                      {INCOME_BRACKETS.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </Field>
                  <div className="form-actions">
                    <button type="submit" className="primary-button" disabled={settingsBusy}>
                      Save profile
                    </button>
                  </div>
                </form>
                </SettingsCard>

              </div>
            ) : null}

            {settingsTab === 'preferences' ? (
              <div className="settings-section">
                <SettingsCard title="Theme">
                <Field label="Appearance"><select value={theme} onChange={(event) => setTheme(event.target.value)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></Field>
                </SettingsCard>
                <SettingsCard title="Ask before">
                {ROUTINE_WARNINGS.map(({ id, label }) => (
                  <label className="settings-check-row" key={id}>
                    <span>{label}</span>
                    <input type="checkbox" checked={warnings[id] !== false} onChange={(event) => setWarningEnabled(id, event.target.checked)} />
                  </label>
                ))}
                <p className="field-hint">These choices apply to this browser. Undo is available after either action.</p>
                </SettingsCard>
              </div>
            ) : null}

            {settingsTab === 'security' ? (
              <SettingsCard title="Change password">
                <form className="form-grid settings-aligned-fields" onSubmit={changeOwnPassword}>
                  <Field label="Current password">
                    <input
                      type="password"
                      value={profileDraft.currentPassword}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, currentPassword: event.target.value }))}
                      autoComplete="current-password"
                    />
                  </Field>
                  <Field label="New password" hint={`Minimum ${PASSWORD_MIN_LENGTH} characters.`}>
                    <input
                      type="password"
                      value={profileDraft.newPassword}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, newPassword: event.target.value }))}
                      autoComplete="new-password"
                    />
                  </Field>
                  <Field label="Confirm new password">
                    <input
                      type="password"
                      value={profileDraft.confirmPassword}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, confirmPassword: event.target.value }))}
                      autoComplete="new-password"
                    />
                  </Field>
                  <div className="form-actions">
                    <button type="submit" className="primary-button" disabled={settingsBusy}>
                      Update password
                    </button>
                    <button type="button" className="soft-button" onClick={resetProfileDraft}>
                      Reset form
                    </button>
                  </div>
                </form>
              </SettingsCard>
            ) : null}

            {settingsTab === 'households' ? (
              <div className="settings-section">
                <div className="mini-metric-grid">
                  <div className="mini-metric">
                    <span>Active household</span>
                    <strong>{data.activeHousehold?.name || 'None selected'}</strong>
                  </div>
                  <div className="mini-metric">
                    <span>Your access</span>
                    <strong>{data.activeHousehold?.role || 'No household'}</strong>
                  </div>
                </div>

                <SettingsCard title="Your households">
                <form className="form-grid" onSubmit={createHouseholdFromSettings}>
                  <Field label="Create household">
                    <input
                      value={householdDraft.name}
                      onChange={(event) => setHouseholdDraft({ name: event.target.value })}
                      placeholder="My Household"
                    />
                  </Field>
                  <div className="form-actions">
                    <button type="submit" className="primary-button" disabled={settingsBusy}>
                      Create household
                    </button>
                  </div>
                </form>

                {data.households.length ? (
                  <div className="table-wrap">
                    <table className="data-table settings-data-table" role="table" aria-label="Your households">
                      <thead role="rowgroup">
                        <tr role="row">
                          <th scope="col">Household</th>
                          <th scope="col">Your role</th>
                          <th scope="col">Access</th>
                          <th scope="col">Actions</th>
                        </tr>
                      </thead>
                      <tbody role="rowgroup">
                        {data.households.map((household) => (
                          <tr role="row" key={household.id}>
                            <td role="cell" data-label="Household">
                              <div className="table-primary">{household.name}</div>
                              {data.activeHousehold?.id === household.id ? <div className="table-secondary">Current</div> : null}
                            </td>
                            <td role="cell" data-label="Your role">{household.role}</td>
                            <td role="cell" data-label="Access">{household.canEdit ? 'Edit' : 'View only'}</td>
                            <td role="cell" data-label="Actions">
                              <div className="settings-user-actions">
                                {data.activeHousehold?.id === household.id ? (
                                  <span className="table-secondary">Selected</span>
                                ) : (
                                  <button type="button" className="soft-button" onClick={() => switchActiveHousehold(household.id)}>
                                    Switch
                                  </button>
                                )}
                                <button type="button" className="soft-button" onClick={() => leaveHousehold(household)} disabled={settingsBusy}>
                                  Leave
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                </SettingsCard>

                {data.activeHousehold ? (
                  <SettingsCard title="Members and invitations">
                    {(canManageActiveHousehold || isAdmin) ? (
                      <form className="form-grid" onSubmit={renameActiveHousehold}>
                        <Field label="Rename active household">
                          <input
                            value={householdRenameDraft}
                            onChange={(event) => setHouseholdRenameDraft(event.target.value)}
                          />
                        </Field>
                        <div className="form-actions">
                          <button type="submit" className="primary-button" disabled={settingsBusy}>
                            Save household
                          </button>
                        </div>
                      </form>
                    ) : null}

                    {(canManageActiveHousehold || isAdmin) ? (
                      <form className="form-grid" onSubmit={createInviteLink}>
                        <Field label="Invite role">
                          <select
                            value={householdInviteRole}
                            onChange={(event) => setHouseholdInviteRole(event.target.value)}
                          >
                            {HOUSEHOLD_ROLES.map((role) => (
                              <option key={role} value={role}>{role}</option>
                            ))}
                          </select>
                        </Field>
                        <div className="form-actions">
                          <button type="submit" className="primary-button" disabled={settingsBusy}>
                            Create invite link
                          </button>
                        </div>
                        {latestInviteLink ? (
                          <Field label="Latest invite link">
                            <div className="inline-group">
                              <input value={latestInviteLink} readOnly />
                              <button
                                type="button"
                                className="soft-button"
                                onClick={() => navigator.clipboard?.writeText(latestInviteLink)}
                              >
                                Copy
                              </button>
                            </div>
                          </Field>
                        ) : null}
                      </form>
                    ) : null}

                    {isAdmin ? (
                      <form className="form-grid" onSubmit={addExistingUserToHousehold}>
                        <Field label="Assign existing user">
                          <select
                            value={householdAssignmentDraft.userId}
                            onChange={(event) => setHouseholdAssignmentDraft((current) => ({ ...current, userId: event.target.value }))}
                          >
                            <option value="">Select user</option>
                            {settingsUsers
                              .filter((user) => !householdMembers.some((member) => member.userId === user.id))
                              .map((user) => (
                                <option key={user.id} value={user.id}>{user.username}</option>
                              ))}
                          </select>
                        </Field>
                        <Field label="Role">
                          <select
                            value={householdAssignmentDraft.role}
                            onChange={(event) => setHouseholdAssignmentDraft((current) => ({ ...current, role: event.target.value }))}
                          >
                            {HOUSEHOLD_ROLES.map((role) => (
                              <option key={role} value={role}>{role}</option>
                            ))}
                          </select>
                        </Field>
                        <div className="form-actions">
                          <button type="submit" className="primary-button" disabled={settingsBusy || !householdAssignmentDraft.userId}>
                            Assign user
                          </button>
                        </div>
                      </form>
                    ) : null}

                    <div className="table-wrap">
                      <table className="data-table settings-data-table" role="table" aria-label="Household members">
                        <thead role="rowgroup">
                          <tr role="row">
                            <th scope="col">Member</th>
                            <th scope="col">App role</th>
                            <th scope="col">Household role</th>
                            <th scope="col">Status</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody role="rowgroup">
                          {householdMembers.map((member) => (
                            <tr role="row" key={member.id}>
                              <td role="cell" data-label="Member">
                                <div className="table-primary">{member.username}</div>
                                {member.userId === session.user.id ? <div className="table-secondary">You</div> : null}
                              </td>
                              <td role="cell" data-label="App role">{member.appRole}</td>
                              <td role="cell" data-label="Household role">
                                {(canManageActiveHousehold || isAdmin) ? (
                                  <select
                                    value={member.role}
                                    onChange={(event) => updateMemberRole(member.id, event.target.value)}
                                  >
                                    {HOUSEHOLD_ROLES.map((role) => (
                                      <option key={role} value={role}>{role}</option>
                                    ))}
                                  </select>
                                ) : (
                                  member.role
                                )}
                              </td>
                              <td role="cell" data-label="Status">{member.disabled ? 'Disabled' : 'Active'}</td>
                              <td role="cell" data-label="Actions">
                                {(canManageActiveHousehold || isAdmin) ? (
                                  <button type="button" className="link-button danger" onClick={() => removeMember(member)}>
                                    Remove
                                  </button>
                                ) : (
                                  <span className="table-secondary">Read only</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!householdMembers.length ? (
                        <div className="empty-state">No household members yet.</div>
                      ) : null}
                    </div>

                    <div className="table-wrap">
                      <table className="data-table settings-data-table" role="table" aria-label="Pending invites">
                        <thead role="rowgroup">
                          <tr role="row">
                            <th scope="col">Pending invites</th>
                            <th scope="col">Role</th>
                            <th scope="col">Created by</th>
                            <th scope="col">Expires</th>
                          </tr>
                        </thead>
                        <tbody role="rowgroup">
                          {householdInvites.map((invite) => (
                            <tr role="row" key={invite.id}>
                              <td role="cell" data-label="Pending invites">Invite #{invite.id}</td>
                              <td role="cell" data-label="Role">{invite.role}</td>
                              <td role="cell" data-label="Created by">{invite.createdByUsername || 'Unknown'}</td>
                              <td role="cell" data-label="Expires">{formatDateLabel(invite.expiresAt.slice(0, 10))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!householdInvites.length ? (
                        <div className="empty-state">No pending invites.</div>
                      ) : null}
                    </div>
                  </SettingsCard>
                ) : null}
                {data.activeHousehold ? (
                  <SettingsCard title="Household actions">
                  <div className="form-actions">
                    <button
                      type="button"
                      className="soft-button"
                      onClick={() => leaveHousehold(data.activeHousehold)}
                      disabled={settingsBusy}
                    >
                      Leave household
                    </button>
                    {canManageActiveHousehold ? (
                      <button
                        type="button"
                        className="soft-button danger-button"
                        onClick={() => openArchiveHouseholdConfirm(data.activeHousehold)}
                        disabled={settingsBusy}
                      >
                        Delete household
                      </button>
                    ) : null}
                    {isAdmin ? (
                      <button type="button" className="soft-button" onClick={() => selectSettingsSection('admin-households')}>
                        Open admin household view
                      </button>
                    ) : null}
                  </div>
                  </SettingsCard>
                ) : null}

              </div>
            ) : null}

            {settingsTab === 'admin-households' && isAdmin ? (
              <div className="settings-section">
              <SettingsCard title="Directory">
                <div className="form-grid">
                  <Field label="Sort households" className="settings-directory-sort">
                    <select value={`${adminHouseholdSort.key}:${adminHouseholdSort.direction}`} onChange={(event) => {
                      const [key, direction] = event.target.value.split(':');
                      setAdminHouseholdSort({ key, direction });
                    }}>
                      <option value="name:asc">Name A–Z</option><option value="name:desc">Name Z–A</option>
                      <option value="ownerUsername:asc">Owner A–Z</option><option value="ownerUsername:desc">Owner Z–A</option>
                      <option value="createdAt:desc">Newest created first</option><option value="createdAt:asc">Oldest created first</option>
                      <option value="lastActivityAt:desc">Recently used first</option><option value="lastActivityAt:asc">Least recently used first</option>
                    </select>
                  </Field>
                  <Field label="Search households">
                    <input
                      value={adminHouseholdSearch}
                      onChange={(event) => setAdminHouseholdSearch(event.target.value)}
                      placeholder="Search household, owner, or status"
                    />
                  </Field>
                </div>

                <div className="table-wrap">
                  <table className="data-table settings-data-table" role="table" aria-label="Household directory">
                    <thead role="rowgroup">
                      <tr role="row">
                        <th scope="col"><button type="button" className="link-button" onClick={() => setAdminHouseholdSortKey('name')}>Household</button></th>
                        <th scope="col"><button type="button" className="link-button" onClick={() => setAdminHouseholdSortKey('ownerUsername')}>Owner</button></th>
                        <th scope="col">Status</th>
                        <th scope="col"><button type="button" className="link-button" onClick={() => setAdminHouseholdSortKey('createdAt')}>Created</button></th>
                        <th scope="col"><button type="button" className="link-button" onClick={() => setAdminHouseholdSortKey('lastActivityAt')}>Last Used</button></th>
                        <th scope="col">Members</th>
                        <th scope="col">Accounts</th>
                        <th scope="col">Transactions</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {filteredAdminHouseholds.map((household) => (
                        <tr role="row" key={household.id}>
                          <td role="cell" data-label="Household">
                            <div className="table-primary">{household.name}</div>
                            {adminSelectedHouseholdId === household.id ? <div className="table-secondary">Selected</div> : null}
                          </td>
                          <td role="cell" data-label="Owner">
                            <div className="table-primary">{household.ownerUsername || 'Unknown'}</div>
                            <div className="table-secondary">{[household.ownerFirstName, household.ownerLastName].filter(Boolean).join(' ') || 'No profile name'}</div>
                          </td>
                          <td role="cell" data-label="Status"><span className={`pill ${household.status === 'archived' ? 'muted' : household.status === 'abandoned' ? 'warning' : 'success'}`}>{household.status}</span></td>
                          <td role="cell" data-label="Created">{formatDateLabel(household.createdAt.slice(0, 10))}</td>
                          <td role="cell" data-label="Last used">{formatDateLabel((household.lastActivityAt || household.updatedAt || household.createdAt).slice(0, 10))}</td>
                          <td role="cell" data-label="Members">{household.memberCount}</td>
                          <td role="cell" data-label="Accounts">{household.accountCount}</td>
                          <td role="cell" data-label="Transactions">{household.transactionCount}</td>
                          <td role="cell" data-label="Actions">
                            <div className="settings-user-actions">
                              <button
                                type="button"
                                className="soft-button"
                                onClick={async () => {
                                  setAdminSelectedHouseholdId(household.id);
                                  setHouseholdRenameDraft(household.name);
                                  await refreshActiveHouseholdMembers(household.id);
                                  document.getElementById('admin-household-editor')?.scrollIntoView({ block: 'start' });
                                }}
                              >
                                Edit
                              </button>
                              {!household.isCurrentUserMember && household.status !== 'archived' ? (
                                <button type="button" className="soft-button" onClick={() => addCurrentAdminToHousehold(household.id)}>
                                  Add Self
                                </button>
                              ) : null}
                              {household.isCurrentUserMember ? (
                                <button
                                  type="button"
                                  className="soft-button"
                                  onClick={() => removeCurrentAdminFromHousehold(household)}
                                >
                                  Remove Self
                                </button>
                              ) : null}
                              {household.status === 'archived' ? (
                                <button type="button" className="soft-button" onClick={() => restoreArchivedHousehold(household.id)}>
                                  Restore
                                </button>
                              ) : (
                                <button type="button" className="soft-button danger-button" onClick={() => openArchiveHouseholdConfirm(household)}>
                                  Archive
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!filteredAdminHouseholds.length ? (
                    <div className="empty-state">No households match the current search.</div>
                  ) : null}
                </div>

                </SettingsCard>
                {adminSelectedHousehold ? (
                  <SettingsCard title={`Manage ${adminSelectedHousehold.name}`} id="admin-household-editor">
                    <div className="mini-metric-grid">
                      <div className="mini-metric">
                        <span>Editing household</span>
                        <strong>{adminSelectedHousehold.name}</strong>
                      </div>
                      <div className="mini-metric">
                        <span>Status</span>
                        <strong>{adminSelectedHousehold.status}</strong>
                      </div>
                      <div className="mini-metric">
                        <span>{adminSelectedHousehold.status === 'archived' ? 'Delete after' : 'Last used'}</span>
                        <strong>
                          {formatDateLabel(
                            (
                              adminSelectedHousehold.status === 'archived'
                                ? adminSelectedHousehold.purgeAfter
                                : adminSelectedHousehold.lastActivityAt || adminSelectedHousehold.updatedAt || adminSelectedHousehold.createdAt
                            )?.slice(0, 10) || getTodayKey(),
                          )}
                        </strong>
                      </div>
                    </div>

                    {adminSelectedHousehold.status !== 'archived' ? (
                      <>
                        <form className="form-grid" onSubmit={renameActiveHousehold}>
                          <Field label="Rename household">
                            <input
                              value={householdRenameDraft}
                              onChange={(event) => setHouseholdRenameDraft(event.target.value)}
                            />
                          </Field>
                          <div className="form-actions">
                            <button type="submit" className="primary-button" disabled={settingsBusy}>
                              Save household
                            </button>
                          </div>
                        </form>

                        <form className="form-grid" onSubmit={createInviteLink}>
                          <Field label="Invite role">
                            <select value={householdInviteRole} onChange={(event) => setHouseholdInviteRole(event.target.value)}>
                              {HOUSEHOLD_ROLES.map((role) => (
                                <option key={role} value={role}>{role}</option>
                              ))}
                            </select>
                          </Field>
                          <div className="form-actions">
                            <button type="submit" className="primary-button" disabled={settingsBusy}>
                              Create invite link
                            </button>
                          </div>
                          {latestInviteLink ? (
                            <Field label="Latest invite link">
                              <div className="inline-group">
                                <input value={latestInviteLink} readOnly />
                                <button
                                  type="button"
                                  className="soft-button"
                                  onClick={() => navigator.clipboard?.writeText(latestInviteLink)}
                                >
                                  Copy
                                </button>
                              </div>
                            </Field>
                          ) : null}
                        </form>

                        <form className="form-grid" onSubmit={addExistingUserToHousehold}>
                          <Field label="Assign existing user">
                            <select
                              value={householdAssignmentDraft.userId}
                              onChange={(event) => setHouseholdAssignmentDraft((current) => ({ ...current, userId: event.target.value }))}
                            >
                              <option value="">Select user</option>
                              {settingsUsers
                                .filter((user) => !householdMembers.some((member) => member.userId === user.id))
                                .map((user) => (
                                  <option key={user.id} value={user.id}>{user.username}</option>
                                ))}
                            </select>
                          </Field>
                          <Field label="Role">
                            <select
                              value={householdAssignmentDraft.role}
                              onChange={(event) => setHouseholdAssignmentDraft((current) => ({ ...current, role: event.target.value }))}
                            >
                              {HOUSEHOLD_ROLES.map((role) => (
                                <option key={role} value={role}>{role}</option>
                              ))}
                            </select>
                          </Field>
                          <div className="form-actions">
                            <button type="submit" className="primary-button" disabled={settingsBusy || !householdAssignmentDraft.userId}>
                              Assign user
                            </button>
                          </div>
                        </form>
                      </>
                    ) : null}

                    <div className="table-wrap">
                      <table className="data-table settings-data-table" role="table" aria-label="Household members">
                        <thead role="rowgroup">
                          <tr role="row">
                            <th scope="col">Member</th>
                            <th scope="col">Name</th>
                            <th scope="col">Role</th>
                            <th scope="col">Phone</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody role="rowgroup">
                          {householdMembers.map((member) => (
                            <tr role="row" key={member.id}>
                              <td role="cell" data-label="Member">{member.username}</td>
                              <td role="cell" data-label="Name">{[member.firstName, member.lastName].filter(Boolean).join(' ') || 'No profile name'}</td>
                              <td role="cell" data-label="Role">
                                {adminSelectedHousehold.status === 'archived' ? member.role : (
                                  <select value={member.role} onChange={(event) => updateMemberRole(member.id, event.target.value)}>
                                    {HOUSEHOLD_ROLES.map((role) => (
                                      <option key={role} value={role}>{role}</option>
                                    ))}
                                  </select>
                                )}
                              </td>
                              <td role="cell" data-label="Phone">{member.phone || '—'}</td>
                              <td role="cell" data-label="Actions">
                                {adminSelectedHousehold.status === 'archived' ? '—' : (
                                  <button type="button" className="link-button danger" onClick={() => removeMember(member)}>
                                    Remove
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </SettingsCard>
                ) : null}
              </div>
            ) : null}

            {settingsTab === 'defaults' && isAdmin ? (
              <form className="settings-section" onSubmit={saveAdminSettings}>
                <div className="form-grid settings-aligned-fields">
                  <Field label="Default cash warning">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={adminSettingsDraft.cashWarningThreshold}
                      onChange={(event) => setAdminSettingsDraft((current) => ({ ...current, cashWarningThreshold: event.target.value }))}
                    />
                  </Field>
                  <Field label="Cash account types" hint="Comma-separated.">
                    <textarea
                      rows="4"
                      value={adminSettingsDraft.cashAccountTypes}
                      onChange={(event) => setAdminSettingsDraft((current) => ({ ...current, cashAccountTypes: event.target.value }))}
                    />
                  </Field>
                  <Field label="Category suggestions" hint="Comma-separated.">
                    <textarea
                      rows="4"
                      value={adminSettingsDraft.categorySuggestions}
                      onChange={(event) => setAdminSettingsDraft((current) => ({ ...current, categorySuggestions: event.target.value }))}
                    />
                  </Field>
                </div>
                <div className="form-actions">
                  <button type="submit" className="primary-button" disabled={settingsBusy}>
                    Save defaults
                  </button>
                  <button
                    type="button"
                    className="soft-button"
                    onClick={() => setAdminSettingsDraft(settingsDraftFromLookups(lookups))}
                  >
                    Reset form
                  </button>
                </div>
              </form>
            ) : null}

            {settingsTab === 'users' && isAdmin ? (
              <div className="settings-section">
                <details className="settings-card panel" open={editingUserId ? true : undefined}>
                  <summary>{editingUserId ? 'Edit user' : 'Add user'}</summary>
                <form className="form-grid user-admin-form" onSubmit={saveSettingsUser}>
                  <Field label="Username">
                    <input
                      value={userDraft.username}
                      onChange={(event) => setUserDraft((current) => ({ ...current, username: event.target.value }))}
                    />
                  </Field>
                  <Field label="Role">
                    <select
                      value={userDraft.role}
                      onChange={(event) => setUserDraft((current) => ({ ...current, role: event.target.value }))}
                    >
                      {USER_ROLES.map((role) => (
                        <option key={role} value={role}>{role}</option>
                      ))}
                    </select>
                  </Field>
                  {!editingUserId ? (
                    <>
                      <Field label={`Password (min ${PASSWORD_MIN_LENGTH})`}>
                        <input
                          type="password"
                          value={userDraft.password}
                          onChange={(event) => setUserDraft((current) => ({ ...current, password: event.target.value }))}
                        />
                      </Field>
                      <Field label="Confirm password">
                        <input
                          type="password"
                          value={userDraft.confirmPassword}
                          onChange={(event) => setUserDraft((current) => ({ ...current, confirmPassword: event.target.value }))}
                        />
                      </Field>
                    </>
                  ) : null}
                  <div className="form-actions user-form-actions">
                    <span className="table-secondary">Active admins: {activeAdminCount}</span>
                    <button type="submit" className="primary-button" disabled={settingsBusy}>
                      {editingUserId ? 'Update user' : 'Create user'}
                    </button>
                    {editingUserId ? (
                      <button type="button" className="soft-button" onClick={resetUserDraft}>
                        Cancel edit
                      </button>
                    ) : null}
                  </div>
                </form>
                </details>

                <SettingsCard title="User accounts">
                <div className="table-wrap">
                  <table className="data-table settings-data-table" role="table" aria-label="User accounts">
                    <thead role="rowgroup">
                      <tr role="row">
                        <th scope="col">Username</th>
                        <th scope="col">Role</th>
                        <th scope="col">Status</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {[...settingsUsers].sort((left, right) => left.username.localeCompare(right.username)).map((user) => (
                        <tr role="row" key={user.id}>
                          <td role="cell" data-label="Username">
                            <div className="table-primary">{user.username}</div>
                            {user.id === session.user.id ? <div className="table-secondary">Current user</div> : null}
                          </td>
                          <td role="cell" data-label="Role">{user.role}</td>
                          <td role="cell" data-label="Status">
                            <span className={user.disabled ? 'pill muted' : 'pill success'}>
                              {user.disabled ? 'Disabled' : 'Active'}
                            </span>
                          </td>
                          <td role="cell" data-label="Actions">
                            <div className="settings-user-actions">
                              <button type="button" className="soft-button" onClick={() => editSettingsUser(user)}>
                                Edit
                              </button>
                              <button type="button" className="soft-button" onClick={() => toggleSettingsUserDisabled(user)}>
                                {user.disabled ? 'Enable' : 'Disable'}
                              </button>
                              <button type="button" className="soft-button" onClick={() => startUserPasswordReset(user)}>
                                Reset Password
                              </button>
                              <button type="button" className="soft-button danger-button" onClick={() => deleteSettingsUser(user)}>
                                Delete
                              </button>
                            </div>
                            {resetPasswordDraft.userId === user.id ? (
                              <div className="reset-password-row">
                                <input
                                  type="password"
                                  placeholder="New password"
                                  value={resetPasswordDraft.password}
                                  onChange={(event) => setResetPasswordDraft((current) => ({ ...current, password: event.target.value }))}
                                />
                                <input
                                  type="password"
                                  placeholder="Confirm"
                                  value={resetPasswordDraft.confirmPassword}
                                  onChange={(event) => setResetPasswordDraft((current) => ({ ...current, confirmPassword: event.target.value }))}
                                />
                                <button type="button" className="primary-button" onClick={() => resetSettingsUserPassword(user)}>
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className="link-button"
                                  onClick={() => setResetPasswordDraft({ userId: null, password: '', confirmPassword: '' })}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!settingsUsers.length ? (
                    <div className="empty-state">No users loaded yet.</div>
                  ) : null}
                </div>
                </SettingsCard>
              </div>
            ) : null}
        </SettingsWorkspace>
      )}
      <AppFooter />
      </main>
      {creditForecastDetail && <CreditForecastDetails entry={creditForecastDetail} onClose={() => setCreditForecastDetail(null)} onEditAccount={(account) => { setCreditForecastDetail(null); if (account) editAccount(account); }} onEditEntry={(item) => { setCreditForecastDetail(null); editTransaction(item); setInlineTransactionKey(null); setTransactionDialogOpen(true); }} />}

      {archiveConfirm.open ? (
        <TransactionDialog label={`Delete ${archiveConfirm.householdName}`} busy={settingsBusy} guardEdits={false}
          onClose={() => setArchiveConfirm({ open: false, checked: false, householdId: null, householdName: '' })}>
          <section className="confirm-modal panel">
            <div className="panel-head">
              <div>
                <h2>Delete {archiveConfirm.householdName}</h2>
              </div>
              <button
                type="button"
                className="soft-button"
                onClick={() => setArchiveConfirm({ open: false, checked: false, householdId: null, householdName: '' })}
                disabled={settingsBusy}
              >
                Close
              </button>
            </div>
            <div className="warning-item overdraft">
              <strong>This household will be removed from all member views immediately.</strong>
              <span>Its data will stay archived for 30 days for admin recovery, then it will be permanently deleted and cannot be restored.</span>
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={archiveConfirm.checked}
                onChange={(event) => setArchiveConfirm((current) => ({ ...current, checked: event.target.checked }))}
              />
              <span>I understand this household and all of its data will be unrecoverable after the 30 day archive window.</span>
            </label>
            <div className="form-actions">
              <button
                type="button"
                className="primary-button danger-button"
                onClick={confirmArchiveHousehold}
                disabled={settingsBusy || !archiveConfirm.checked}
              >
                {settingsBusy ? 'Deleting...' : 'Confirm delete'}
              </button>
              <button
                type="button"
                className="soft-button"
                onClick={() => setArchiveConfirm({ open: false, checked: false, householdId: null, householdName: '' })}
                disabled={settingsBusy}
              >
                Cancel
              </button>
            </div>
          </section>
        </TransactionDialog>
      ) : null}



    </div>
  );
}
