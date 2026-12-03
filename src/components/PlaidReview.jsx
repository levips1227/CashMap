import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { budgetApi } from '../api';
import { formatCurrency } from '../budgetEngine';
import { suggestCategory, suggestCreditAllocation } from './plaidSuggestions';
import { suggestMatches } from './plaidMatching';
import { planBulkReviews } from './plaidBulkReview';
import { filterAndSortReviews } from './reviewList';

function matches(entry, item) {
  const sign = item.direction === 'expense' ? 1 : -1;
  const side = entry.direction === 'transfer' ? (entry.accountId === item.accountId ? 1 : entry.toAccountId === item.accountId ? -1 : 0) : entry.accountId === item.accountId ? (entry.direction === 'expense' ? 1 : -1) : 0;
  return side === sign && Math.abs(Number(entry.amount) - item.amount) < 0.005;
}

function candidatesFor(item, items, transactions) {
  return transactions.filter((entry) => matches(entry, item) && !entry.bankExternalId && !items.some((other) => other.id !== item.id && other.matchedTransactionId === entry.id && other.externalAccountId === item.externalAccountId && other.workflow === 'matched'));
}
function decisionFor(item, items, transactions, categories, drafts, accounts) {
  const candidates = candidatesFor(item, items, transactions);
  const { suggested, confidentMatch } = suggestMatches(item, candidates);
  const suggestion = suggestCategory(item, transactions, categories);
  const draft = drafts[item.id] || {};
  const isCardCredit = item.direction === 'income' && accounts.some((account) => account.id === item.accountId && account.trackingType === 'credit');
  const creditSuggestion = isCardCredit ? suggestCreditAllocation(item, transactions, items) : { allocation:'', source:'' };
  const creditAllocation = draft.creditAllocation ?? (creditSuggestion.source === 'Conflicting history' ? '' : creditSuggestion.allocation || 'previous');
  return { candidates, suggested, suggestion: draft.categoryEdited ? { category:'', source:'' } : suggestion, mode: draft.mode ?? (suggested.length ? 'match' : 'category'), category: draft.category ?? suggestion.category, matchId: draft.matchId ?? confidentMatch, otherAccount: draft.otherAccount || '', title: draft.title ?? item.title, isCardCredit, creditAllocation, creditSuggestion: draft.creditAllocationEdited ? { allocation:'', source:'' } : creditSuggestion };
}

function BulkEditDialog({ count, categories, onApply, onClose }) {
  const ref = useRef(null); const [search, setSearch] = useState(''); const [category, setCategory] = useState('');
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  const dismiss = () => { if (!category || window.confirm('Discard the selected category?')) onClose(); };
  return <dialog ref={ref} className="transaction-dialog" aria-label="Edit selected bank transactions" onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}><section className="panel"><div className="panel-head"><div><div className="kicker">Bulk edit</div><h2>Set category for {count} selected</h2></div><button type="button" className="soft-button" onClick={onClose}>Close</button></div>
    <p className="budget-help">This prepares the selected review rows. Transactions are only added when you choose Match / Post.</p>
    <label className="field"><span className="field-label">Search categories</span><input value={search} onChange={(event) => { setSearch(event.target.value); setCategory(''); }} placeholder="Search categories" /></label>
    <label className="field"><span className="field-label">Category</span><select size={Math.min(8, Math.max(3, categories.length))} value={category} onChange={(event) => setCategory(event.target.value)}>{categories.filter((option) => option.toLowerCase().includes(search.toLowerCase())).map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
    <div className="form-actions"><button type="button" className="primary-button" disabled={!category} onClick={() => onApply(category)}>Apply category</button><button type="button" className="soft-button" onClick={onClose}>Cancel</button></div>
  </section></dialog>;
}

function CategorySearch({ value, onChange, options, title, onAdd }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const root = useRef(null); const menu = useRef(null);
  const filtered = options.filter((option) => option.toLowerCase().includes(value.toLowerCase()));
  const show = () => { const rect = root.current.getBoundingClientRect(); const height = Math.min(220, window.innerHeight * .45); setPosition({ left: rect.left, top: rect.bottom + height > window.innerHeight ? Math.max(0, rect.top - height) : rect.bottom, width: rect.width }); setOpen(true); };
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (!root.current?.contains(event.target) && !menu.current?.contains(event.target)) setOpen(false); };
    const dismiss = (event) => { if (!(event.target instanceof Node) || !menu.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', close); window.addEventListener('resize', dismiss); window.addEventListener('scroll', dismiss, true);
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('resize', dismiss); window.removeEventListener('scroll', dismiss, true); };
  }, [open]);
  return <div className="review-category" ref={root}>
    <input aria-label={`Category for ${title}`} role="combobox" aria-expanded={open} aria-autocomplete="list" value={value} placeholder="Select category" onFocus={show} onClick={show} onChange={(event) => { onChange(event.target.value); show(); }} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }} />
    <button type="button" className="review-category-arrow" aria-label="Show categories" onClick={() => open ? setOpen(false) : show()}>&#9662;</button>
    {open && position && createPortal(<div ref={menu} className="review-category-options" role="listbox" style={{ position:'fixed', ...position, zIndex:1000 }}>{filtered.length ? filtered.map((option) => <button type="button" role="option" aria-selected={value === option} key={option} onClick={() => { onChange(option); setOpen(false); }}>{option}</button>) : <><span>No matching categories</span>{value.trim() && <button type="button" onClick={() => { setOpen(false); onAdd(value.trim()); }}>Add category "{value.trim()}"</button>}</>}</div>, document.body)}
  </div>;
}

function ReviewCategoryDialog({ children, onClose }) {
  const ref = useRef(null);
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  return <dialog ref={ref} className="transaction-dialog" aria-label="Add category" onCancel={(event) => { event.preventDefault(); if (window.confirm('Discard the new category?')) onClose(); }} onClick={(event) => { if (event.target === event.currentTarget && window.confirm('Discard the new category?')) onClose(); }}>{children}</dialog>;
}

function ReviewItem({ item, accounts, categories, busy, onResolve, decision, onChange, selected, onSelect, onEditAccount, onAddCategory }) {
  const { candidates, suggested, suggestion, mode, category, matchId, otherAccount, title, isCardCredit, creditAllocation, creditSuggestion } = decision;
  const [expanded, setExpanded] = useState(false);
  const [findOther, setFindOther] = useState(false);
  const account = accounts.find((entry) => entry.id === item.accountId);
  const openingConflict = account?.openingBalanceDate && item.date < account.openingBalanceDate;
  const selectedMatch = candidates.find((entry) => entry.id === Number(matchId));
  const canPost = categories.includes(category) && item.workflow === 'review' && !item.matchedTransactionId;
  const act = () => mode === 'match' ? onResolve(item, { action:'match', transactionId:Number(matchId) }) : mode === 'transfer' ? onResolve(item, { action:'transfer', otherAccountId:Number(otherAccount), title }) : onResolve(item, { action:'create', category, title, ...(isCardCredit ? { statementCreditAllocation:creditAllocation } : {}) });
  return <>
    <tr className={`review-table-row${expanded ? ' selected' : ''}`}>
      <td><input type="checkbox" aria-label={`Select ${item.title} ${item.date}`} disabled={busy} checked={selected} onChange={(event) => onSelect(event.target.checked)} /></td>
      <td><button type="button" className="review-row-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '\u25be' : '\u25b8'} {item.date}</button></td>
      <td><input className="review-name-input" aria-label={`Name for ${item.title}`} value={title} onChange={(event) => onChange({ title: event.target.value })} /><small>Bank: {item.title}</small><small>{item.pending ? 'Pending' : 'Posted'}{item.workflow === 'changed' ? ' - Changed at bank' : item.workflow === 'removed-linked' ? ' - Removed at bank' : ''}</small></td>
      <td>{account?.name || 'Map account first'}{openingConflict && <><small>Before account opening date {account.openingBalanceDate}</small><button type="button" className="link-button" onClick={() => onEditAccount(account)}>Edit opening balance</button></>}</td><td className="review-amount">{item.direction === 'expense' ? formatCurrency(item.amount) : '-'} </td><td className="review-amount">{item.direction === 'income' ? formatCurrency(item.amount) : '-'} </td>
      <td className="review-choice">{item.workflow === 'removed-linked' ? 'Review removed item' : <><div className="review-inline-choice">{mode === 'category' ? <CategorySearch value={category} onChange={(value) => onChange({ category:value, categoryEdited:true })} options={categories} title={item.title} onAdd={(name) => onAddCategory(item, name)} /> : mode === 'match' ? <button type="button" className="review-match-trigger" onClick={() => setExpanded(true)}>{selectedMatch ? `${selectedMatch.date} - ${selectedMatch.title}` : `${suggested.length} suggested ${suggested.length === 1 ? 'match' : 'matches'} - select`}</button> : <select aria-label={`Transfer account for ${item.title}`} value={otherAccount} onChange={(event) => onChange({ otherAccount:event.target.value })}><option value="">Select transfer account</option>{accounts.filter((entry) => entry.id !== item.accountId && entry.trackingType !== 'loan').map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>}
        <div className="review-mode-buttons"><button type="button" className={mode === 'match' ? 'active' : ''} onClick={() => { onChange({ mode:'match' }); setExpanded(true); }}>Match</button><button type="button" className={mode === 'category' ? 'active' : ''} onClick={() => { onChange({ mode:'category' }); setExpanded(false); }}>Categorize</button><button type="button" className={mode === 'transfer' ? 'active' : ''} onClick={() => { onChange({ mode:'transfer' }); setExpanded(false); }}>Transfer</button></div></div>{mode === 'category' && isCardCredit && <label className="review-credit-allocation"><span>Credit applies to</span><select aria-label={`Credit allocation for ${item.title}`} value={creditAllocation} onChange={(event) => onChange({ creditAllocation:event.target.value, creditAllocationEdited:true })}><option value="" disabled>Choose statement</option><option value="previous">Previous statement payment</option><option value="current">Current statement</option></select>{creditSuggestion.source && <small>{creditSuggestion.source === 'History' ? 'Suggested from credit history' : 'Previous choices differ; choose a statement'}</small>}</label>}{mode === 'category' && suggestion.source && <small>{suggestion.source === 'Conflicting history' ? 'Multiple categories in history; choose one' : `Suggested from ${suggestion.source.toLowerCase()}`}</small>}</>}</td>
      <td className="review-actions">{item.workflow === 'removed-linked' ? <button type="button" className="soft-button" disabled={busy} onClick={() => onResolve(item, { action:'ignore' })}>Keep entry</button> : <button type="button" className="soft-button" disabled={busy || (mode !== 'match' && !title.trim()) || (mode === 'category' && isCardCredit && !creditAllocation) || (openingConflict && mode !== 'match') || !item.accountId || (mode === 'match' ? !selectedMatch : mode === 'transfer' ? !otherAccount || item.workflow !== 'review' || Boolean(item.matchedTransactionId) : !canPost)} onClick={act}>{mode === 'match' ? 'Match' : 'Post'}</button>}<button type="button" className="link-button" disabled={busy} onClick={() => onResolve(item, { action:'ignore' })}>Ignore</button></td>
    </tr>
    {expanded && <tr className="review-detail-row"><td colSpan="8"><div className="review-detail">
      {item.workflow === 'changed' && <p>Bank details changed. Your existing ledger entry was preserved; review it before resolving.</p>}
      {item.workflow === 'removed-linked' ? <p>Plaid removed this item. Your ledger entry was preserved.</p> : <>
        {!item.accountId && <p>Map this bank account in Accounts &gt; Bank connections before adding or matching.</p>}
        <div className="review-match-card">
          <div className="review-match-heading"><div><h4>{suggested.length} suggested {suggested.length === 1 ? 'match' : 'matches'}</h4><p>Choose the matching transaction, then select Match above.</p></div><label className="review-other-toggle"><input type="checkbox" checked={findOther} onChange={(event) => setFindOther(event.target.checked)} /> Show other matches</label></div>
          {(findOther ? candidates : suggested).length ? <div className="review-match-list" role="radiogroup" aria-label={`Matching transactions for ${item.title}`}><div className="review-match-columns" aria-hidden="true"><span></span><span>Transaction</span><span>Date</span><span>Status</span><span>Amount</span></div>{(findOther ? candidates : suggested).map((entry) => <label className={`review-match-option${Number(matchId) === entry.id ? ' is-selected' : ''}`} key={entry.id}><input type="radio" name={`match-${item.id}`} checked={Number(matchId) === entry.id} onChange={() => onChange({ matchId:String(entry.id), mode:'match' })} /><span className="review-match-name">{entry.title}{entry.direction === 'transfer' && <small>Transfer</small>}</span><span>{entry.date}</span><span className="review-match-status">{entry.status}</span><span className="review-match-amount">{formatCurrency(entry.amount)}</span></label>)}</div> : <p className="review-no-matches">No matching transactions found.</p>}
        </div>
      </>}
    </div></td></tr>}
  </>;
}

export default function PlaidReview({ items, accounts, transactions, categories, accountFilter, onAccountFilterChange, onPlaidChange, onLedgerChange, onEditAccount, onEditTransaction, onAddCategory, groups }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [search, setSearch] = useState('');
  const [notice, setNotice] = useState(''); const [selected, setSelected] = useState([]); const [drafts, setDrafts] = useState({}); const [editOpen, setEditOpen] = useState(false);
  const [newCategory, setNewCategory] = useState(null); const [categoryType, setCategoryType] = useState('expense'); const [categoryGroup, setCategoryGroup] = useState('');
  const [sort, setSort] = useState({ key:'date', direction:'desc' });
  const reviews = items.filter((item) => ['review', 'changed', 'removed-linked'].includes(item.workflow));
  const visible = filterAndSortReviews(reviews, accounts, { search, accountFilter, sortKey:sort.key, sortDirection:sort.direction });
  const ignored = items.filter((item) => item.workflow === 'ignored');
  const resolved = items.filter((item) => item.workflow === 'matched' && (accountFilter === 'all' || item.accountId === Number(accountFilter)));
  const selectedItems = visible.filter((item) => selected.includes(item.id));
  function sortBy(key) { setSort((current) => ({ key, direction:current.key === key && current.direction === 'asc' ? 'desc' : 'asc' })); }
  function sortHeader(key, label) { return <button type="button" className="review-sort" onClick={() => sortBy(key)}>{label} <span aria-hidden="true">{sort.key === key ? (sort.direction === 'asc' ? '▲' : '▼') : '↕'}</span></button>; }
  const change = (item, patch) => setDrafts((current) => ({ ...current, [item.id]: { ...current[item.id], ...patch } }));
  async function resolve(item, payload) {
    setBusy(true); setError(''); setNotice('');
    try { await budgetApi.resolvePlaidItem(item.connectionId, item.id, payload); onPlaidChange(await budgetApi.getPlaid()); await onLedgerChange(); }
    catch (err) { setError(err.message || 'Could not resolve transaction.'); }
    finally { setBusy(false); }
  }
  async function resolveSelected() {
    setBusy(true); setError(''); setNotice('');
    const completed = []; const problems = [];
    const planned = planBulkReviews(selectedItems.map((item) => ({ item, account:accounts.find((entry) => entry.id === item.accountId), decision:decisionFor(item, items, transactions, categories, drafts, accounts) })), categories);
    for (const { item, payload, error:planError } of planned) {
      if (planError) problems.push(`${item.title}: ${planError}`);
      if (payload) {
        try { await budgetApi.resolvePlaidItem(item.connectionId, item.id, payload); completed.push(item.id); }
        catch (err) { problems.push(`${item.title}: ${err.message || 'Could not process.'} Check the review list before retrying.`); }
      }
    }
    setSelected((current) => current.filter((id) => !completed.includes(id)));
    try { onPlaidChange(await budgetApi.getPlaid()); await onLedgerChange(); }
    catch { problems.push('Could not refresh the review list. Refresh before retrying.'); }
    if (completed.length) setNotice(`${completed.length} transaction${completed.length === 1 ? '' : 's'} matched or posted.`);
    if (problems.length) setError(problems.join(' '));
    setBusy(false);
  }
  async function ignoreSelected() {
    if (!selectedItems.length) return;
    setBusy(true); setError(''); setNotice('');
    const completed = []; const problems = [];
    for (const item of selectedItems) {
      try { await budgetApi.resolvePlaidItem(item.connectionId, item.id, { action:'ignore' }); completed.push(item.id); }
      catch (err) { problems.push(`${item.title}: ${err.message || 'Could not ignore.'}`); }
    }
    setSelected((current) => current.filter((id) => !completed.includes(id)));
    try { onPlaidChange(await budgetApi.getPlaid()); await onLedgerChange(); }
    catch { problems.push('Could not refresh the review list. Refresh before retrying.'); }
    if (completed.length) setNotice(`${completed.length} transaction${completed.length === 1 ? '' : 's'} moved to Ignored.`);
    if (problems.length) setError(problems.join(' '));
    setBusy(false);
  }
  function applyCategory(category) {
    setDrafts((current) => { const next = { ...current }; for (const item of selectedItems) next[item.id] = { ...next[item.id], mode:'category', category, categoryEdited:true }; return next; });
    setEditOpen(false);
  }
  return <section className="panel review-panel"><div className="panel-head"><div><div className="kicker">Bank transactions</div><h2>Review transactions</h2></div></div>
    <p className="budget-help">Select a transaction to match it, categorize and add it, or record it as a transfer. Pending items remain projected.</p>
    {error && <p className="banner error" role="alert">{error}</p>}
    {notice && <p className="banner success" role="status">{notice}</p>}
    {newCategory && <ReviewCategoryDialog onClose={() => setNewCategory(null)}><section className="panel"><div className="panel-head"><h2>Add category</h2><button type="button" className="soft-button" onClick={() => setNewCategory(null)}>Close</button></div><form onSubmit={async (event) => { event.preventDefault(); const group = categoryType === 'income' ? 'Income' : (categoryGroup || groups.find((name) => name !== 'Income' && !name.startsWith('Income: ')) || 'Usual Expenses'); if (await onAddCategory(newCategory.name, group)) { change(newCategory.item, { category: newCategory.name, categoryEdited: true }); setNewCategory(null); } }}><label className="field"><span className="field-label">Name</span><input required value={newCategory.name} onChange={(event) => setNewCategory({ ...newCategory, name: event.target.value })} /></label><label className="field"><span className="field-label">Type</span><select value={categoryType} onChange={(event) => setCategoryType(event.target.value)}><option value="expense">Expense</option><option value="income">Income</option></select></label>{categoryType === 'expense' && <label className="field"><span className="field-label">Expense group</span><select value={categoryGroup} onChange={(event) => setCategoryGroup(event.target.value)}><option value="">Default group</option>{groups.filter((name) => name !== 'Income' && !name.startsWith('Income: ')).map((name) => <option key={name}>{name}</option>)}</select></label>}<div className="form-actions"><button className="primary-button" type="submit">Add category</button><button className="soft-button" type="button" onClick={() => setNewCategory(null)}>Cancel</button></div></form></section></ReviewCategoryDialog>}
    {editOpen && <BulkEditDialog count={selectedItems.length} categories={categories} onApply={applyCategory} onClose={() => setEditOpen(false)} />}
    <div className="review-toolbar"><input aria-label="Search bank transactions" placeholder="Search transactions" value={search} onChange={(event) => { setSearch(event.target.value); setSelected([]); }} /><select aria-label="Filter review transactions by account" value={accountFilter} onChange={(event) => { onAccountFilterChange(event.target.value); setSelected([]); }}><option value="all">All accounts</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select><span>{visible.length} of {reviews.length} to review</span><span>{selectedItems.length} selected</span><button type="button" className="soft-button" disabled={busy || !selectedItems.length} onClick={() => setEditOpen(true)}>Edit</button><button type="button" className="soft-button" disabled={busy || !selectedItems.length} onClick={ignoreSelected}>Ignore selected</button><button type="button" className="primary-button" disabled={busy || !selectedItems.length} onClick={resolveSelected}>Match / Post</button></div>
    {reviews.length ? <div className="review-table-wrap"><table className="review-table"><thead><tr><th><input type="checkbox" aria-label="Select all visible transactions" checked={visible.length > 0 && visible.every((item) => selected.includes(item.id))} onChange={(event) => setSelected((current) => event.target.checked ? [...new Set([...current, ...visible.map((item) => item.id)])] : current.filter((id) => !visible.some((item) => item.id === id)))} /></th><th aria-sort={sort.key === "date" ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>{sortHeader("date", "Date")}</th><th aria-sort={sort.key === "name" ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>{sortHeader("name", "Bank description")}</th><th aria-sort={sort.key === "account" ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>{sortHeader("account", "Account")}</th><th className="review-amount">Spent</th><th className="review-amount">Received</th><th>Match / categorize</th><th>Action</th></tr></thead><tbody>{visible.map((item) => <ReviewItem key={item.id} item={item} accounts={accounts} categories={categories} busy={busy} onResolve={resolve} onEditAccount={onEditAccount} onAddCategory={(item, name) => { setCategoryType(item.direction); setCategoryGroup(''); setNewCategory({ item, name }); }} decision={decisionFor(item, items, transactions, categories, drafts, accounts)} onChange={(patch) => change(item, patch)} selected={selected.includes(item.id)} onSelect={(checked) => setSelected((current) => checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />)}</tbody></table>{!visible.length && <div className="empty-state">No transactions match your search.</div>}</div> : <div className="empty-state">No Plaid transactions need review.</div>}
    <details className="review-ignored"><summary>Matched and posted transactions ({resolved.length})</summary>{resolved.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Bank description</th><th>Ledger transaction</th><th>Account</th><th>Amount</th><th>Actions</th></tr></thead><tbody>{resolved.map((item) => { const entry = transactions.find((transaction) => transaction.id === item.matchedTransactionId); const action = ['create', 'transfer'].includes(item.resolution) ? 'unpost' : 'unmatch'; return <tr key={item.id}><td>{item.date}</td><td>{item.title}</td><td>{entry?.title || 'Unavailable'}</td><td>{accounts.find((account) => account.id === item.accountId)?.name || 'Unmapped'}</td><td>{formatCurrency(item.amount)}</td><td><div className="card-row-actions">{entry && <button type="button" className="link-button" onClick={() => onEditTransaction({ ...entry, sourceType:'manual' })}>Edit</button>}<button type="button" className="link-button" disabled={busy} onClick={() => { const message = action === 'unmatch' ? 'Unmatch this bank item and keep the ledger transaction?' : 'Unpost this item and remove its ledger transaction? Linked bank items return to review.'; if (window.confirm(message)) resolve(item, { action }); }}>{action === 'unmatch' ? 'Unmatch' : 'Unpost'}</button></div></td></tr>; })}</tbody></table></div> : <p>No matched or posted transactions for this account.</p>}</details>
    <details className="review-ignored"><summary>Ignored transactions ({ignored.length})</summary>{ignored.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Transaction</th><th>Account</th><th>Amount</th><th></th></tr></thead><tbody>{ignored.map((item) => <tr key={item.id}><td>{item.date}</td><td>{item.title}</td><td>{accounts.find((account) => account.id === item.accountId)?.name || 'Unmapped'}</td><td>{item.direction === 'expense' ? '-' : '+'}{formatCurrency(item.amount)}</td><td><button type="button" className="link-button" disabled={busy} onClick={() => resolve(item, { action: 'restore' })}>Restore to review</button></td></tr>)}</tbody></table></div> : <p>No ignored transactions.</p>}</details>
  </section>;
}
