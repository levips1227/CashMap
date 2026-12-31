import { useEffect, useMemo, useRef, useState } from 'react';
import CategorySearch from './CategorySearch';
import { budgetApi } from '../api';
import { budgetParent, groupOptionLabel } from '../budgetGroups';
import { formatCurrency } from '../budgetEngine';
import { suggestCategory, suggestCreditAllocation } from './plaidSuggestions';
import { matchesBankItem, recurringMatchCandidates } from '../plaidMatchCandidates';
import { matchPayload, suggestMatches } from './plaidMatching';
import { planBulkReviews } from './plaidBulkReview';
import { filterAndSortReviews } from './reviewList';
import { useActionFeedback } from './useActionFeedback';
import { isAppleCardCsv, parseAppleCardCsv } from '../appleCardCsv';
import { buildImportedTransactionsFromWorkbook } from '../transactionImport';

function decisionFor(item, { items, transactions, categories, drafts, accounts, recurringMatches }) {
  const candidates = transactions.filter((entry) => matchesBankItem(entry, item) && !entry.bankExternalId && !items.some((other) => other.id !== item.id && other.matchedTransactionId === entry.id && other.externalAccountId === item.externalAccountId && other.workflow === 'matched'));
  candidates.push(...(recurringMatches.get(item.id) || []));
  const { suggested, confidentMatch } = suggestMatches(item, candidates);
  const suggestion = suggestCategory(item, transactions, categories);
  const draft = drafts[item.id] || {};
  const isCardCredit = item.direction === 'income' && accounts.some((account) => account.id === item.accountId && account.trackingType === 'credit');
  const creditSuggestion = isCardCredit ? suggestCreditAllocation(item, transactions, items) : { allocation:'', source:'' };
  const creditAllocation = draft.creditAllocation ?? (creditSuggestion.source === 'Conflicting history' ? '' : creditSuggestion.allocation || 'previous');
  const isFileImport = ['apple-card-csv', 'file-import'].includes(item.importSource);
  const appleCategory = isFileImport && categories.includes(item.category) ? item.category : '';
  const defaultReviewMode = isFileImport
    ? item.direction === 'transfer' && item.toAccountId ? 'transfer' : 'category'
    : suggested.length ? 'match' : 'category';
  return { candidates, suggested, suggestion: draft.categoryEdited ? { category:'', source:'' } : suggestion, mode: draft.mode ?? defaultReviewMode, category: draft.category ?? appleCategory ?? suggestion.category, matchId: draft.matchId ?? confidentMatch, otherAccount: draft.otherAccount || (isFileImport && item.toAccountId ? String(item.toAccountId) : ''), title: draft.title ?? item.title, isCardCredit, creditAllocation, creditSuggestion: draft.creditAllocationEdited ? { allocation:'', source:'' } : creditSuggestion };
}

function BulkEditDialog({ count, categories, onApply, onClose }) {
  const { confirm } = useActionFeedback();
  const ref = useRef(null); const [search, setSearch] = useState(''); const [category, setCategory] = useState('');
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  const dismiss = async () => {
    if (!category || await confirm({ title: 'Discard the selected category?', message: 'The review rows will keep their current categories.', confirmLabel: 'Discard' })) onClose();
  };
  return <dialog ref={ref} className="transaction-dialog" aria-label="Edit selected bank transactions" onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}><section className="panel"><div className="panel-head"><div><div className="kicker">Bulk edit</div><h2>Set category for {count} selected</h2></div><button type="button" className="soft-button" onClick={onClose}>Close</button></div>
    <p className="budget-help">This prepares the selected review rows. Transactions are only added when you choose Match / Post.</p>
    <label className="field"><span className="field-label">Search categories</span><input value={search} onChange={(event) => { setSearch(event.target.value); setCategory(''); }} placeholder="Search categories" /></label>
    <label className="field"><span className="field-label">Category</span><select size={Math.min(8, Math.max(3, categories.length))} value={category} onChange={(event) => setCategory(event.target.value)}>{categories.filter((option) => option.toLowerCase().includes(search.toLowerCase())).map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
    <div className="form-actions"><button type="button" className="primary-button" disabled={!category} onClick={() => onApply(category)}>Apply category</button><button type="button" className="soft-button" onClick={onClose}>Cancel</button></div>
  </section></dialog>;
}

function ReviewCategoryDialog({ children, onClose }) {
  const { confirm } = useActionFeedback();
  const ref = useRef(null);
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  async function dismiss() {
    if (await confirm({ title: 'Discard the new category?', message: 'The category has not been added to your budget.', confirmLabel: 'Discard' })) onClose();
  }
  return <dialog ref={ref} className="transaction-dialog" aria-label="Add category" onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>{children}</dialog>;
}

function ReviewItem({ item, accounts, categories, busy, onResolve, decision, onChange, selected, onSelect, onEditAccount, onAddCategory, linkedEntry }) {
  const { candidates, suggested, suggestion, mode, category, matchId, otherAccount, title, isCardCredit, creditAllocation, creditSuggestion } = decision;
  const [expanded, setExpanded] = useState(false);
  const [findOther, setFindOther] = useState(false);
  const account = accounts.find((entry) => entry.id === item.accountId);
  const openingConflict = account?.openingBalanceDate && item.date < account.openingBalanceDate;
  const selectedMatch = candidates.find((entry) => String(entry.id) === matchId);
  const canPost = categories.includes(category) && item.workflow === 'review' && !item.matchedTransactionId;
  const postedChange = item.workflow === 'changed' && !item.pending && Boolean(item.matchedTransactionId);
  const updateBlocked = item.updateBlockedReason || (!linkedEntry && 'The linked ledger entry is unavailable.');
  const update = () => onResolve(item, { action: 'update', expectedUpdatedAt: item.updatedAt, expectedTransactionUpdatedAt: linkedEntry?.updatedAt });
  const act = () => mode === 'match' ? onResolve(item, matchPayload(selectedMatch)) : mode === 'transfer' ? onResolve(item, { action:'transfer', otherAccountId:Number(otherAccount), title }) : onResolve(item, { action:'create', category, title, ...(isCardCredit ? { statementCreditAllocation:creditAllocation } : {}) });
  return <>
    <tr role="row" className={`review-table-row${selected ? ' selected' : ''}`}>
      <td role="cell" className="review-selection"><label><input type="checkbox" aria-label={`Select ${item.title} ${item.date}`} disabled={busy} checked={selected} onChange={(event) => onSelect(event.target.checked)} /></label></td>
      <td role="cell" className="review-date">{postedChange ? item.date : <button type="button" className="review-row-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '\u25be' : '\u25b8'} {item.date}</button>}</td>
      <td role="cell" className="review-description">{postedChange ? <><strong>{linkedEntry?.title || item.title}</strong>{linkedEntry?.title && linkedEntry.title !== item.title && <small>Bank: {item.title}</small>}</> : <><input className="review-name-input" aria-label={`Name for ${item.title}`} value={title} onChange={(event) => onChange({ title: event.target.value })} />{(title !== item.title || item.title.length > 28) && <small className="review-bank-name">Bank: {item.title}</small>}</>}</td>
      <td role="cell" className="review-account">{account?.name || 'Map account first'}{item.direction === 'transfer' && item.toAccountId ? ` → ${accounts.find((entry) => entry.id === item.toAccountId)?.name || 'Destination'}` : ''}<small className="review-bank-status">{item.importSource ? 'File import' : item.pending ? 'Pending' : 'Posted'}{item.workflow === 'changed' ? ' · Changed at bank' : item.workflow === 'removed-linked' ? ' · Removed at bank' : ''}</small>{openingConflict && <><small>Before account opening date {account.openingBalanceDate}</small><button type="button" className="link-button" onClick={() => onEditAccount(account)}>Edit opening balance</button></>}</td>
      <td role="cell" className="review-amount"><span className={`review-signed-amount ${item.direction}`}>{item.direction === 'expense' ? '−' : item.direction === 'transfer' ? '↔' : '+'}{formatCurrency(item.amount)}</span></td>
      <td role="cell" className="review-choice">
        {postedChange ? <div className="review-posted-change">
          <strong>Update linked entry</strong>
          {linkedEntry && <small>Ledger: {formatCurrency(linkedEntry.amount)} · {linkedEntry.date} · {linkedEntry.status}</small>}
          <small>{updateBlocked || 'Apply the posted amount and date, and mark the entry cleared.'}</small>
        </div> : item.workflow === 'removed-linked' ? 'Review removed item' : <>
          <div className="review-inline-choice">
            <div className="review-mode-buttons" role="group" aria-label={`Review action for ${item.title}`}>
              <button type="button" aria-pressed={mode === 'match'} onClick={() => { onChange({ mode:'match' }); setExpanded(true); }}>Match</button>
              <button type="button" aria-pressed={mode === 'category'} onClick={() => { onChange({ mode:'category' }); setExpanded(false); }}>Categorize</button>
              <button type="button" aria-pressed={mode === 'transfer'} onClick={() => { onChange({ mode:'transfer' }); setExpanded(false); }}>Transfer</button>
            </div>
            {mode === 'category' ? <CategorySearch value={category} onChange={(value) => onChange({ category:value, categoryEdited:true })} options={categories} label={`Category for ${item.title}`} onAdd={(name) => onAddCategory(item, name)} /> : mode === 'match' ? <button type="button" className="review-match-trigger" onClick={() => setExpanded(true)}>{selectedMatch ? `${selectedMatch.date} · ${selectedMatch.title}` : `Choose a match (${suggested.length} suggested)`}</button> : <select aria-label={`Transfer account for ${item.title}`} value={otherAccount} onChange={(event) => onChange({ otherAccount:event.target.value })}><option value="">Select transfer account</option>{accounts.filter((entry) => entry.id !== item.accountId && entry.trackingType !== 'loan').map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>}
          </div>
          {mode === 'category' && isCardCredit && <label className="review-credit-allocation"><span>Credit applies to</span><select aria-label={`Credit allocation for ${item.title}`} value={creditAllocation} onChange={(event) => onChange({ creditAllocation:event.target.value, creditAllocationEdited:true })}><option value="" disabled>Choose statement</option><option value="previous">Previous statement payment</option><option value="current">Current statement</option></select>{creditSuggestion.source && <small>{creditSuggestion.source === 'History' ? 'Suggested from credit history' : 'Previous choices differ; choose a statement'}</small>}</label>}
          {mode === 'category' && suggestion.source && <small>{suggestion.source === 'Conflicting history' ? 'Multiple categories in history; choose one' : `Suggested from ${suggestion.source.toLowerCase()}`}</small>}
        </>}
      </td>
      <td role="cell" className="review-actions">{postedChange ? <button type="button" className="primary-button" disabled={busy || Boolean(updateBlocked)} onClick={update}>Update</button> : item.workflow === 'removed-linked' ? <>{['create', 'transfer'].includes(item.resolution) && <button type="button" className="soft-button" disabled={busy || !linkedEntry} onClick={() => onResolve(item, { action:'unpost' })}>Remove entry</button>}<button type="button" className="soft-button" disabled={busy} onClick={() => onResolve(item, { action:'ignore' })}>Keep entry</button></> : <button type="button" className="primary-button" disabled={busy || (mode !== 'match' && !title.trim()) || (mode === 'category' && isCardCredit && !creditAllocation) || (openingConflict && mode !== 'match') || !item.accountId || (mode === 'match' ? !selectedMatch : mode === 'transfer' ? !otherAccount || item.workflow !== 'review' || Boolean(item.matchedTransactionId) : !canPost)} onClick={act}>{mode === 'match' ? 'Match' : 'Post'}</button>}<button type="button" className="link-button" disabled={busy} onClick={() => onResolve(item, { action:'ignore' })}>Ignore</button></td>
    </tr>
    {expanded && !postedChange && <tr role="row" className="review-detail-row"><td role="cell" colSpan="7"><div className="review-detail">
      {item.workflow === 'changed' && <p>Bank details changed. Your existing ledger entry was preserved; review it before resolving.</p>}
      {item.workflow === 'removed-linked' ? <p>Plaid removed this item. Remove the entry if it should no longer appear in the ledger, or keep it if the charge is still valid.</p> : <>
        {!item.accountId && <p>Map this bank account in Accounts &gt; Bank connections before adding or matching.</p>}
        <div className="review-match-card">
          <div className="review-match-heading"><div><h4>{suggested.length} suggested {suggested.length === 1 ? 'match' : 'matches'}</h4><p>Choose the matching transaction, then select Match above.</p></div><label className="review-other-toggle"><input type="checkbox" checked={findOther} onChange={(event) => setFindOther(event.target.checked)} /> Show other matches</label></div>
          {(findOther ? candidates : suggested).length ? <div className="review-match-list" role="radiogroup" aria-label={`Matching transactions for ${item.title}`}><div className="review-match-columns" aria-hidden="true"><span></span><span>Transaction</span><span>Date</span><span>Status</span><span>Amount</span></div>{(findOther ? candidates : suggested).map((entry) => <label className={`review-match-option${selectedMatch === entry ? ' is-selected' : ''}`} key={entry.id}><input type="radio" name={`match-${item.id}`} checked={selectedMatch === entry} onChange={() => onChange({ matchId:String(entry.id), mode:'match' })} /><span className="review-match-name">{entry.title}{entry.direction === 'transfer' && <small>Transfer</small>}</span><span>{entry.date}</span><span className="review-match-status">{entry.status}</span><span className="review-match-amount">{formatCurrency(entry.amount)}</span></label>)}</div> : <p className="review-no-matches">No matching transactions found.</p>}
        </div>
      </>}
    </div></td></tr>}
  </>;
}

function ReviewHistory({ title, items, columns, cellsFor, empty }) {
  return <details className="review-ignored">
    <summary>{title} ({items.length})</summary>
    {items.length ? <div className="table-wrap compact-table-wrap">
      <table className="data-table compact-table" aria-label={title} role="table">
        <thead role="rowgroup"><tr role="row">{columns.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody role="rowgroup">{items.map((item) => (
          <tr key={item.id} role="row">{cellsFor(item).map((cell, index) => (
            <td key={columns[index]} role="cell"><span className="mobile-cell-label" aria-hidden="true">{columns[index]}</span>{cell}</td>
          ))}</tr>
        ))}</tbody>
      </table>
    </div> : <p>{empty}</p>}
  </details>;
}

function ReviewImportDialog({ file, format, accountId, accounts, error, busy, onFileChange, onAccountChange, onImport, onClose }) {
  const ref = useRef(null);
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  return <dialog ref={ref} className="transaction-dialog" aria-labelledby="review-import-title" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="panel">
      <div className="panel-head"><div><div className="kicker">Review import</div><h2 id="review-import-title">Import transactions</h2></div><button type="button" className="soft-button" onClick={onClose}>Close</button></div>
      <p className="budget-help">Choose an Excel or CSV file. Imported rows are staged here so you can review them before they reach the ledger.</p>
      <label className="field"><span className="field-label">Transaction file</span><input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => onFileChange(event.target.files?.[0] || null)} /></label>
      {format === 'apple-card' && <label className="field"><span className="field-label">Apple Card account</span><select value={accountId} onChange={(event) => onAccountChange(event.target.value)}><option value="">Select Apple Card account</option>{accounts.filter((account) => account.trackingType === 'credit').map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select><small className="field-hint">Purchases and credits use this account. Payments use its configured payment account.</small></label>}
      {format === 'standard' && <p className="field-hint">Standard files need account names matching the accounts already in CashMap. The import template is available in Ledger batch entry.</p>}
      {error && <p className="banner error" role="alert">{error}</p>}
      <div className="form-actions"><button type="button" className="primary-button" disabled={busy || !file || (format === 'apple-card' && !accountId)} onClick={onImport}>{busy ? 'Adding to review…' : 'Add to review'}</button><button type="button" className="soft-button" onClick={onClose}>Cancel</button></div>
    </section>
  </dialog>;
}

export default function PlaidReview({ householdId, items, accounts, transactions, recurringRules, recurringOverrides, categories, accountFilter, onAccountFilterChange, onPlaidChange, onLedgerChange, onEditAccount, onEditTransaction, onAddCategory, groups, canRefresh, onRefresh }) {
  const { confirm, notifyUndo } = useActionFeedback();
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState(''); const [selected, setSelected] = useState([]); const [drafts, setDrafts] = useState({}); const [editOpen, setEditOpen] = useState(false);
  const [newCategory, setNewCategory] = useState(null); const [categoryType, setCategoryType] = useState('expense'); const [categoryGroup, setCategoryGroup] = useState('');
  const [sort, setSort] = useState({ key:'date', direction:'desc' });
  const [importOpen, setImportOpen] = useState(false); const [importFile, setImportFile] = useState(null); const [importFormat, setImportFormat] = useState(''); const [importAccountId, setImportAccountId] = useState(''); const [detectingFile, setDetectingFile] = useState(false); const [importingFile, setImportingFile] = useState(false); const [importError, setImportError] = useState('');
  const fileStorageKey = `cashmap.file-review.${householdId}`;
  const [fileItems, setFileItems] = useState(() => {
    try {
      const current = localStorage.getItem(fileStorageKey);
      const migrated = current || localStorage.getItem(`cashmap.apple-card-review.${householdId}`) || '[]';
      const saved = JSON.parse(migrated);
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  useEffect(() => { try { localStorage.setItem(fileStorageKey, JSON.stringify(fileItems)); } catch { /* Browser-local review history is optional. */ } }, [fileItems, fileStorageKey]);
  const allItems = useMemo(() => [...items, ...fileItems], [items, fileItems]);
  const isFileItem = (item) => ['apple-card-csv', 'file-import'].includes(item.importSource);
  const reviews = allItems.filter((item) => ['review', 'changed', 'removed-linked'].includes(item.workflow));
  const visible = filterAndSortReviews(reviews, accounts, { search, accountFilter, sortKey:sort.key, sortDirection:sort.direction });
  const ignored = allItems.filter((item) => item.workflow === 'ignored');
  const resolved = allItems.filter((item) => item.workflow === 'matched' && (accountFilter === 'all' || item.accountId === Number(accountFilter) || item.toAccountId === Number(accountFilter)));
  const selectedItems = visible.filter((item) => selected.includes(item.id));
  const recurringMatches = useMemo(() => recurringMatchCandidates(allItems, { accounts, transactions, recurringRules, recurringOverrides }),
    [allItems, accounts, transactions, recurringRules, recurringOverrides]);
  const reviewContext = { items:allItems, transactions, categories, drafts, accounts, recurringMatches };
  const ledgerById = new Map(transactions.map((transaction) => [transaction.id, transaction]));
  const accountName = (item) => accounts.find((account) => account.id === item.accountId)?.name || 'Unmapped';
  function sortBy(key) { setSort((current) => ({ key, direction:current.key === key && current.direction === 'asc' ? 'desc' : 'asc' })); }
  function sortHeader(key, label) { return <button type="button" className="review-sort" onClick={() => sortBy(key)}>{label} <span aria-hidden="true">{sort.key === key ? (sort.direction === 'asc' ? '▲' : '▼') : '↕'}</span></button>; }
  const change = (item, patch) => setDrafts((current) => ({ ...current, [item.id]: { ...current[item.id], ...patch } }));
  function updateFileItem(id, patch) {
    setFileItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }
  async function selectImportFile(file) {
    setImportFile(file); setImportFormat(''); setImportAccountId(''); setImportError('');
    if (!file) return;
    setDetectingFile(true);
    try {
      const appleCard = await isAppleCardCsv(file);
      setImportFormat(appleCard ? 'apple-card' : 'standard');
      if (appleCard) {
        const likelyCard = accounts.find((account) => account.trackingType === 'credit' && /apple\s*card/i.test(account.name))
          || (accounts.filter((account) => account.trackingType === 'credit').length === 1 ? accounts.find((account) => account.trackingType === 'credit') : null);
        if (likelyCard) setImportAccountId(String(likelyCard.id));
      }
    } catch (err) { setImportError(err.message || 'Could not read the selected file.'); }
    finally { setDetectingFile(false); }
  }
  async function stageImportFile() {
    if (!importFile || !importFormat || (importFormat === 'apple-card' && !importAccountId)) return;
    setImportingFile(true); setImportError(''); setError(''); setNotice('');
    try {
      const parsed = importFormat === 'apple-card'
        ? await parseAppleCardCsv(importFile, accounts, importAccountId)
        : await buildImportedTransactionsFromWorkbook(importFile, accounts);
      const fingerprint = (item) => [item.date, String(item.title || '').trim().toLowerCase(), item.direction, Number(item.amount).toFixed(2), item.accountId, item.toAccountId || '', String(item.category || '').trim().toLowerCase()].join('|');
      const existing = new Set(fileItems.map(fingerprint));
      const additions = parsed.filter((item) => !existing.has(fingerprint(item)));
      const skipped = parsed.length - additions.length;
      if (!additions.length) {
        setNotice(`No new transactions to add. All ${skipped} row${skipped === 1 ? ' was' : 's were'} already in this browser’s review history.`);
        return;
      }
      const createdAt = Date.now();
      const staged = additions.map((transaction, index) => ({
        ...transaction,
        id: `file-${householdId}-${createdAt}-${index}`,
        connectionId: null,
        externalAccountId: `${importFormat}-${transaction.accountId}`,
        importSource: importFormat === 'apple-card' ? 'apple-card-csv' : 'file-import',
        importStatus: transaction.status,
        pending: false,
        workflow: 'review',
      }));
      setFileItems((current) => [...current, ...staged]);
      setImportFile(null); setImportFormat(''); setImportAccountId(''); setImportOpen(false);
      setNotice(`${staged.length} transaction${staged.length === 1 ? '' : 's'} added to review${skipped ? `; ${skipped} duplicate${skipped === 1 ? '' : 's'} skipped` : ''}. Nothing has been posted yet.`);
      setSelected([]);
    } catch (err) { setImportError(err.message || 'Could not stage the selected file.'); }
    finally { setImportingFile(false); }
  }
  async function resolveFileItem(item, payload, { refreshLedger = true } = {}) {
    if (payload.action === 'ignore') return updateFileItem(item.id, { workflow:'ignored' });
    if (payload.action === 'restore' || payload.action === 'unmatch') return updateFileItem(item.id, { workflow:'review', matchedTransactionId:null, resolution:null });
    if (payload.action === 'unpost') {
      await budgetApi.deleteTransaction(item.matchedTransactionId);
      updateFileItem(item.id, { workflow:'review', matchedTransactionId:null, resolution:null });
      if (refreshLedger) await onLedgerChange();
      return;
    }
    if (payload.action === 'match') {
      updateFileItem(item.id, { workflow:'matched', matchedTransactionId:payload.transactionId || null, matchedOccurrenceKey:payload.occurrenceKey || null, resolution:'match' });
      return;
    }
    const direction = payload.action === 'transfer' ? 'transfer' : item.direction;
    const toAccountId = direction === 'transfer' ? Number(payload.otherAccountId || item.toAccountId) || null : null;
    if (direction === 'transfer' && !toAccountId) throw new Error('Choose the destination account for this transfer.');
    const response = await budgetApi.createTransaction({
      date:item.date,
      title:payload.title || item.title,
      amount:item.amount,
      direction,
      status:item.importStatus || 'cleared',
      accountId:item.accountId,
      toAccountId,
      category:payload.category || item.category,
      notes:item.notes || '',
      ...(payload.statementCreditAllocation ? { statementCreditAllocation:payload.statementCreditAllocation } : {}),
    });
    updateFileItem(item.id, { workflow:'matched', matchedTransactionId:response.transaction.id, resolution:direction === 'transfer' ? 'transfer' : 'create', title:payload.title || item.title, category:payload.category || item.category });
    if (refreshLedger) await onLedgerChange();
  }
  async function refreshTransactions() {
    setRefreshing(true); setBusy(true); setError(''); setNotice('');
    try {
      const { succeeded, accounts: checked, failed } = await onRefresh();
      if (succeeded) setNotice(`Checked ${checked} bank ${checked === 1 ? 'account' : 'accounts'} across ${succeeded} ${succeeded === 1 ? 'connection' : 'connections'}.`);
      if (failed.length) setError(failed.map(({ name, message }) => `${name}: ${message}`).join(' '));
      if (!succeeded && !failed.length) setNotice('No mapped Plaid accounts are available to refresh.');
    } catch (err) { setError(err.message || 'Could not refresh bank transactions.'); }
    finally { setRefreshing(false); setBusy(false); }
  }
  async function resolve(item, payload) {
    if (payload.action === 'ignore') return ignoreItems([item]);
    setBusy(true); setError(''); setNotice('');
    try {
      if (isFileItem(item)) {
        await resolveFileItem(item, payload);
        if (payload.action === 'create' || payload.action === 'transfer') setNotice('Transaction posted to the ledger.');
        return;
      }
      await budgetApi.resolvePlaidItem(item.connectionId, item.id, payload);
      onPlaidChange(await budgetApi.getPlaid());
      await onLedgerChange();
      if (payload.action === 'update') setNotice('Ledger transaction updated and cleared.');
    }
    catch (err) { setError(err.message || 'Could not resolve transaction.'); }
    finally { setBusy(false); }
  }
  async function resolveSelected() {
    setBusy(true); setError(''); setNotice('');
    const completed = []; const problems = [];
    const planned = planBulkReviews(selectedItems.map((item) => ({ item, account:accounts.find((entry) => entry.id === item.accountId), decision:decisionFor(item, reviewContext) })), categories);
    for (const { item, payload, error:planError } of planned) {
      if (planError) problems.push(`${item.title}: ${planError}`);
      if (payload) {
        try {
          if (isFileItem(item)) await resolveFileItem(item, payload, { refreshLedger:false });
          else await budgetApi.resolvePlaidItem(item.connectionId, item.id, payload);
          completed.push(item.id);
        }
        catch (err) { problems.push(`${item.title}: ${err.message || 'Could not process.'} Check the review list before retrying.`); }
      }
    }
    setSelected((current) => current.filter((id) => !completed.includes(id)));
    try { if (completed.some((id) => !String(id).startsWith('apple-'))) onPlaidChange(await budgetApi.getPlaid()); await onLedgerChange(); }
    catch { problems.push('Could not refresh the review list. Refresh before retrying.'); }
    if (completed.length) setNotice(`${completed.length} transaction${completed.length === 1 ? '' : 's'} matched or posted.`);
    if (problems.length) setError(problems.join(' '));
    setBusy(false);
  }
  async function ignoreItems(toIgnore) {
    if (!toIgnore.length || busy) return;
    const linked = toIgnore.some((item) => item.workflow !== 'review' || item.matchedTransactionId);
    const noun = toIgnore.length === 1 ? 'transaction' : 'transactions';
    if (!await confirm({
      title: `Ignore ${toIgnore.length === 1 ? 'this' : 'these'} ${noun}?`,
      message: linked ? 'Linked ledger entries will stay in place. The selection will leave the review queue.' : 'Move the selection to Ignored. Undo will be available after the move.',
      confirmLabel: 'Ignore',
      skipKey: linked ? undefined : 'bank-ignore',
    })) return;
    setBusy(true); setError(''); setNotice('');
    const completed = []; const localCompleted = []; const problems = [];
    for (const item of toIgnore) {
      if (isFileItem(item)) {
        updateFileItem(item.id, { workflow:'ignored' });
        localCompleted.push(item.id);
        continue;
      }
      try {
        const result = await budgetApi.resolvePlaidItem(item.connectionId, item.id, { action:'ignore', onlyUnlinked: item.workflow === 'review' && !item.matchedTransactionId });
        completed.push({ connectionId: item.connectionId, id: item.id, updatedAt: result.updatedAt });
      }
      catch (err) { problems.push(`${item.title}: ${err.message || 'Could not ignore.'}`); }
    }
    const completedIds = new Set(completed.map(({ id }) => id));
    setSelected((current) => current.filter((id) => !completedIds.has(id) && !localCompleted.includes(id)));
    try { if (completed.length) onPlaidChange(await budgetApi.getPlaid()); await onLedgerChange(); }
    catch { problems.push('Could not refresh the review list. Refresh before retrying.'); }
    if (problems.length) setError(problems.join(' '));
    setBusy(false);
    if (completed.length || localCompleted.length) {
      const pending = new Set(completed);
      const localPending = new Set(localCompleted);
      notifyUndo(`${completed.length + localCompleted.length} ${completed.length + localCompleted.length === 1 ? 'transaction moved' : 'transactions moved'} to Ignored.`, async () => {
        const failures = await Promise.allSettled([...pending].map(async (item) => {
          await budgetApi.resolvePlaidItem(item.connectionId, item.id, { action:'restore', expectedUpdatedAt: item.updatedAt });
          pending.delete(item);
        }));
        if (pending.size || completed.length) onPlaidChange(await budgetApi.getPlaid());
        if (localPending.size) {
          setFileItems((current) => current.map((item) => localPending.has(item.id) ? { ...item, workflow:'review' } : item));
          localPending.clear();
        }
        await onLedgerChange();
        const failed = failures.find((result) => result.status === 'rejected');
        if (failed) throw failed.reason;
      });
    }
  }
  function applyCategory(category) {
    setDrafts((current) => { const next = { ...current }; for (const item of selectedItems) next[item.id] = { ...next[item.id], mode:'category', category, categoryEdited:true }; return next; });
    setEditOpen(false);
  }
  return <section className="panel review-panel"><div className="panel-head"><h2>Review transactions</h2><div className="review-header-actions">
    <button type="button" className="link-button review-refresh" disabled={busy} onClick={() => { setImportFile(null); setImportFormat(''); setImportAccountId(''); setImportError(''); setImportOpen(true); }}>Import file</button>
    <button type="button" className="link-button review-refresh" disabled={busy || !canRefresh} onClick={refreshTransactions}
      title={canRefresh ? 'Check all mapped Plaid accounts' : 'Refresh requires an enabled, mapped Plaid connection and edit access'}>{refreshing ? 'Refreshing…' : 'Refresh transactions'}</button>
    </div></div>
    <p className="budget-help">Pending bank transactions stay projected until they clear. File imports remain here until you review and post or match them.</p>
    {importOpen && <ReviewImportDialog file={importFile} format={importFormat} accountId={importAccountId} accounts={accounts} error={importError} busy={busy || detectingFile || importingFile} onFileChange={selectImportFile} onAccountChange={setImportAccountId} onImport={stageImportFile} onClose={() => setImportOpen(false)} />}
    {error && <p className="banner error" role="alert">{error}</p>}
    {notice && <p className="banner success" role="status">{notice}</p>}
    {newCategory && <ReviewCategoryDialog onClose={() => setNewCategory(null)}><section className="panel"><div className="panel-head"><h2>Add category</h2><button type="button" className="soft-button" onClick={() => setNewCategory(null)}>Close</button></div><form onSubmit={async (event) => { event.preventDefault(); const group = categoryType === 'income' ? 'Income' : (categoryGroup || 'Expenses'); if (await onAddCategory(newCategory.name, group)) { change(newCategory.item, { category: newCategory.name, categoryEdited: true }); setNewCategory(null); } }}><label className="field"><span className="field-label">Name</span><input required value={newCategory.name} onChange={(event) => setNewCategory({ ...newCategory, name: event.target.value })} /></label><label className="field"><span className="field-label">Type</span><select value={categoryType} onChange={(event) => setCategoryType(event.target.value)}><option value="expense">Expense</option><option value="income">Income</option></select></label>{categoryType === 'expense' && <label className="field"><span className="field-label">Expense group</span><select value={categoryGroup} onChange={(event) => setCategoryGroup(event.target.value)}><option value="">Default group</option>{groups.filter((name) => budgetParent(name) !== 'Income').map((name) => <option key={name} value={name}>{groupOptionLabel(name)}</option>)}</select></label>}<div className="form-actions"><button className="primary-button" type="submit">Add category</button><button className="soft-button" type="button" onClick={() => setNewCategory(null)}>Cancel</button></div></form></section></ReviewCategoryDialog>}
    {editOpen && <BulkEditDialog count={selectedItems.length} categories={categories} onApply={applyCategory} onClose={() => setEditOpen(false)} />}
    {reviews.length > 0 && <>
      <div className="review-toolbar">
        <input aria-label="Search bank transactions" placeholder="Search transactions" value={search} onChange={(event) => { setSearch(event.target.value); setSelected([]); }} />
        <select aria-label="Filter review transactions by account" value={accountFilter} onChange={(event) => { onAccountFilterChange(event.target.value); setSelected([]); }}><option value="all">All accounts</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>
        <select className="review-mobile-sort" aria-label="Sort review transactions" value={`${sort.key}-${sort.direction}`} onChange={(event) => {
          const [key, direction] = event.target.value.split('-');
          setSort({ key, direction });
        }}>
          <option value="date-desc">Newest first</option><option value="date-asc">Oldest first</option>
          <option value="name-asc">Bank name A–Z</option><option value="name-desc">Bank name Z–A</option>
          <option value="account-asc">Account A–Z</option><option value="account-desc">Account Z–A</option>
        </select>
      </div>
      <div className="review-bulk">
        <label className="review-select-all"><input type="checkbox" aria-label="Select all visible transactions" disabled={busy || !visible.length} checked={visible.length > 0 && visible.every((item) => selected.includes(item.id))} onChange={(event) => setSelected((current) => event.target.checked ? [...new Set([...current, ...visible.map((item) => item.id)])] : current.filter((id) => !visible.some((item) => item.id === id)))} /> Select all</label>
        <span aria-live="polite">{selectedItems.length ? `${selectedItems.length} selected` : `${visible.length} of ${reviews.length} to review`}</span>
        <div className="review-bulk-actions" hidden={!selectedItems.length}>
          <button type="button" className="soft-button" disabled={busy} onClick={() => setEditOpen(true)}>Edit</button>
          <button type="button" className="soft-button" disabled={busy} onClick={() => ignoreItems(selectedItems)}>Ignore selected</button>
          <button type="button" className="primary-button" disabled={busy} onClick={resolveSelected}>Match / Post</button>
        </div>
      </div>
    </>}
    {visible.length > 0 ? <div className="review-table-wrap">
      <table className="review-table" aria-label="Bank transactions to review" role="table">
        <thead role="rowgroup"><tr role="row">
          <th scope="col"><span className="visually-hidden">Select</span></th>
          <th scope="col" aria-sort={sort.key === 'date' ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>{sortHeader('date', 'Date')}</th>
          <th scope="col" aria-sort={sort.key === 'name' ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>{sortHeader('name', 'Bank description')}</th>
          <th scope="col" aria-sort={sort.key === 'account' ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>{sortHeader('account', 'Account')}</th>
          <th scope="col" className="review-amount">Amount</th><th scope="col">Review method</th><th scope="col">Actions</th>
        </tr></thead>
        <tbody role="rowgroup">{visible.map((item) => <ReviewItem key={item.id} item={item} linkedEntry={ledgerById.get(item.matchedTransactionId)} accounts={accounts} categories={categories} busy={busy} onResolve={resolve} onEditAccount={onEditAccount} onAddCategory={(item, name) => { setCategoryType(item.direction); setCategoryGroup(''); setNewCategory({ item, name }); }} decision={decisionFor(item, reviewContext)} onChange={(patch) => change(item, patch)} selected={selected.includes(item.id)} onSelect={(checked) => setSelected((current) => checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />)}</tbody>
      </table>
    </div> : <div className="empty-state">{reviews.length ? 'No transactions match your search.' : 'No Plaid transactions need review.'}</div>}
    <ReviewHistory title="Matched and posted transactions" items={resolved} columns={['Date', 'Bank description', 'Ledger transaction', 'Account', 'Amount', 'Actions']} empty="No matched or posted transactions for this account." cellsFor={(item) => {
      const entry = ledgerById.get(item.matchedTransactionId);
      const unpost = ['create', 'transfer'].includes(item.resolution);
      return [
        item.date, item.title, entry?.title || 'Unavailable', accountName(item), formatCurrency(item.amount),
        <div className="card-row-actions">
          {entry && <button type="button" className="link-button" onClick={() => onEditTransaction({ ...entry, sourceType:'manual' })}>Edit</button>}
          <button type="button" className="link-button" disabled={busy} onClick={async () => {
            if (await confirm({
              title: unpost ? 'Unpost this bank transaction?' : 'Unmatch this bank item?',
              message: unpost ? 'Its ledger entry will be removed and linked bank items will return to review.' : 'The bank item will return to review and the ledger entry will be kept.',
              confirmLabel: unpost ? 'Unpost' : 'Unmatch', danger: unpost,
            })) resolve(item, { action: unpost ? 'unpost' : 'unmatch' });
          }}>{unpost ? 'Unpost' : 'Unmatch'}</button>
        </div>,
      ];
    }} />
    <ReviewHistory title="Ignored transactions" items={ignored} columns={['Date', 'Transaction', 'Account', 'Amount', 'Actions']} empty="No ignored transactions." cellsFor={(item) => [
      item.date, item.title, accountName(item), `${item.direction === 'expense' ? '−' : '+'}${formatCurrency(item.amount)}`,
      <button type="button" className="link-button" disabled={busy} onClick={() => resolve(item, { action:'restore' })}>Restore to review</button>,
    ]} />
  </section>;
}
