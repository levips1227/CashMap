import { Fragment, useEffect, useRef, useState } from 'react';
import { formatCurrency, getBudgetCarryover } from '../../budgetEngine';
import { useActionFeedback } from '../useActionFeedback';

function findSummary(insights, row) {
  return insights.summaries.find((item) => item.direction === row.direction && item.category.trim().toLowerCase() === row.category.trim().toLowerCase());
}
function values(row, spec, budgets, transactions, mode) {
  const summary = findSummary(spec.insights, row);
  const budgeted = summary?.amount || 0;
  const spent = summary?.actual || 0;
  const projected = summary?.projectedOnly || 0;
  const carryover = getBudgetCarryover({ budgets, transactions, category: row.category, direction: row.direction, monthKey: spec.month, mode });
  return { budgeted, spent, projected, balance: row.direction === 'expense' ? budgeted - spent - projected + carryover : spent + projected - budgeted };
}
function MonthCells({ row, spec, budgets, transactions, mode, onSave, onAction, onShowActivity }) {
  const amounts = values(row, spec, budgets, transactions, mode);
  return <>
    <td className="budget-cell-budget"><input key={`${spec.month}-${row.rowId}-${amounts.budgeted}`} aria-label={`Budget for ${row.category} in ${spec.month}`} className="budget-amount-input" inputMode="decimal" defaultValue={formatCurrency(amounts.budgeted)} onFocus={(event) => { event.currentTarget.value = amounts.budgeted.toFixed(2); event.currentTarget.select(); }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} onBlur={(event) => { const input = event.currentTarget; const value = input.value; const cleaned = value.trim().replace(/[$,\s]/g, ''); input.value = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(cleaned) ? formatCurrency(Number(cleaned)) : formatCurrency(amounts.budgeted); onSave(row, spec.month, value, amounts.budgeted); }} /><details className="budget-cell-actions"><summary aria-label={`Budget actions for ${row.category} in ${spec.month}`}>⌄</summary><div><button type="button" onClick={() => onAction(spec.month, 'copy', row)}>Copy last month&apos;s budget</button><button type="button" onClick={() => onAction(spec.month, 'actual', row)}>Copy last month&apos;s actual</button><button type="button" onClick={() => onAction(spec.month, 'zero', row)}>Set to zero</button>{[3, 6, 9, 12].map((count) => <button type="button" key={count} onClick={() => onAction(spec.month, count, row)}>{count}-month actual average</button>)}</div></details></td>
    {['projected', 'cleared'].map((status) => {
      return <td key={status}><button type="button" className="budget-activity-button" aria-label={`${status} activity for ${row.category} in ${spec.month}`} onClick={() => onShowActivity({ row, month: spec.month, status })}>{formatCurrency(status === 'cleared' ? amounts.spent : amounts.projected)}</button></td>;
    })}
    <td className={amounts.balance < 0 ? 'budget-negative' : ''}>{formatCurrency(amounts.balance)}</td>
  </>;
}

function ActivityDialog({ activity, transactions, accounts, categories, budgets, onClose, onSaveTransaction }) {
  const { confirm } = useActionFeedback();
  const ref = useRef(null);
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { ref.current?.showModal(); }, []);
  const categoryKey = activity.row.category.trim().toLowerCase();
  const ambiguous = new Set(budgets.filter((item) => String(item.category || '').trim().toLowerCase() === categoryKey && ['income', 'expense'].includes(item.direction)).map((item) => item.direction)).size > 1;
  const entries = transactions.filter((entry) => (!ambiguous || entry.direction === activity.row.direction) && entry.date.startsWith(activity.month) && ['income', 'expense'].includes(entry.direction) && String(entry.category || 'Uncategorized').trim().toLowerCase() === activity.row.category.trim().toLowerCase() && (activity.status === 'cleared' ? entry.status === 'cleared' : entry.status !== 'cleared'));
  const beginEdit = (entry) => { setEditing(entry); setError(''); setDraft({ date: entry.date, title: entry.title, amount: String(entry.amount), direction: entry.direction, status: entry.status, accountId: entry.accountId, toAccountId: entry.toAccountId || '', category: entry.category || '', statementCreditAllocation: entry.statementCreditAllocation || 'previous', statementDate: entry.statementDate || '', notes: entry.notes || '', recurringRuleId: entry.recurringRuleId || null, occurrenceKey: entry.occurrenceKey || '' }); };
  const save = async (event) => { event.preventDefault(); setSaving(true); setError(''); try { await onSaveTransaction(editing, draft); setEditing(null); setDraft(null); } catch (err) { setError(err.message || 'Could not save transaction.'); } finally { setSaving(false); } };
  async function dismiss() {
    if (saving) return;
    if (!editing || await confirm({ title: 'Discard transaction changes?', message: 'Your unsaved changes will be lost.', confirmLabel: 'Discard' })) onClose();
  }
  return <dialog ref={ref} className="budget-activity-dialog" aria-label="Budget transactions" onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
    <div className="budget-activity-heading"><div><h3>{activity.row.category} transactions</h3><p>{activity.month} ? {activity.status === 'cleared' ? 'Actual (cleared)' : 'Projected (not cleared)'}</p></div><button type="button" className="soft-button" disabled={saving} onClick={onClose}>Close</button></div>
    {editing ? <form className="budget-activity-editor" onSubmit={save}><h4>Edit transaction</h4>{editing.isGenerated && <p className="budget-help">Saving creates a one-off transaction for this occurrence; the recurring schedule stays unchanged.</p>}{error && <p className="banner error" role="alert">{error}</p>}<div className="budget-activity-fields">
      <label>Date<input type="date" required value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} /></label>
      <label>Transaction<input required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
      <label>Amount<input type="number" min="0.01" step="0.01" required value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} /></label>
      <label>Direction<select value={draft.direction} onChange={(event) => setDraft({ ...draft, direction: event.target.value })}><option value="expense">Expense</option><option value="income">Income</option></select></label>
      <label>Account<select required value={draft.accountId} onChange={(event) => setDraft({ ...draft, accountId: event.target.value })}>{accounts.filter((account) => account.trackingType !== 'loan').map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
      <label>Status<select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="projected">Projected</option><option value="actual">Actual</option><option value="cleared">Cleared</option></select></label>
      <label>Category<input required list="budget-activity-categories" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} /><datalist id="budget-activity-categories">{categories.map((name) => <option key={name} value={name} />)}</datalist></label>
      {draft.direction !== 'transfer' && accounts.find((account) => account.id === Number(draft.accountId))?.trackingType === 'credit' && <label>Statement activity date<input type="date" title="Optional: changes the statement cycle only, not the ledger date or account balance. For credits, it overrides the allocation choice." value={draft.statementDate || ''} onChange={(event) => setDraft({ ...draft, statementDate: event.target.value })} /></label>}
      {draft.direction === 'income' && accounts.find((account) => account.id === Number(draft.accountId))?.trackingType === 'credit' && <label>Credit applies to<select disabled={Boolean(draft.statementDate)} value={draft.statementDate ? 'date' : (draft.statementCreditAllocation || 'previous')} onChange={(event) => setDraft({ ...draft, statementCreditAllocation: event.target.value })}><option value="date" disabled>Use statement activity date</option><option value="previous">Previous statement payment</option><option value="current">Current statement</option></select></label>}
      <label>Notes<input value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
    </div><div className="form-actions"><button type="submit" className="primary-button" disabled={saving}>Save transaction</button><button type="button" className="soft-button" disabled={saving} onClick={() => { setEditing(null); setDraft(null); }}>Cancel</button></div></form> : <>{entries.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Transaction</th><th>Account</th><th>Status</th><th>Amount</th><th></th></tr></thead><tbody>{entries.map((entry) => <tr key={`${entry.sourceType}-${entry.id}`}><td>{entry.date}</td><td>{entry.title}{entry.isGenerated ? ' ? recurring' : ''}</td><td>{accounts.find((account) => account.id === entry.accountId)?.name || 'Unknown account'}</td><td>{entry.status}</td><td>{formatCurrency(entry.amount * (entry.direction === activity.row.direction ? 1 : -1))}</td><td>{(entry.sourceType === 'manual' || entry.isGenerated) && <button type="button" className="link-button" onClick={() => beginEdit(entry)}>Edit</button>}</td></tr>)}</tbody></table></div> : <p>No transactions match this amount.</p>}<div className="budget-activity-total">Total: <strong>{formatCurrency(entries.reduce((total, entry) => total + Number(entry.amount || 0) * (entry.direction === activity.row.direction ? 1 : -1), 0))}</strong></div></>}
  </dialog>;
}

// Layout and interaction patterns follow Actual Budget's BudgetTable and SidebarCategory.
export default function ActualBudgetTable({ categoryGroups, totalGroups, monthSpecs, budgets, transactions, accounts, mode, collapsedGroups, onToggleGroup, onRowChange, onSaveAmount, onMonthAction, onGroupChange, onAddGroup, onAddCategory, onEditGroup, onEditCategory, onHideGroup, onHideCategory, onReorderGroup, onReorderCategory, onMoveCategory, onSortGroup, hiddenGroups, hiddenCategories, groupOptions, onSaveTransaction, categoryOptions = [], onRestoreCategory, categoryHasValues = () => false }) {
  const [addingGroup, setAddingGroup] = useState(null);
  const [groupName, setGroupName] = useState('');
  const [addingCategory, setAddingCategory] = useState(null);
  const [categoryName, setCategoryName] = useState('');
  const [dragged, setDragged] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [activity, setActivity] = useState(null);
  const submitGroup = async (event) => {
    event.preventDefault();
    if (await onAddGroup(groupName, addingGroup)) { setGroupName(''); setAddingGroup(null); }
  };
  const submitCategory = async (event) => {
    event.preventDefault();
    const hidden = hiddenForGroup(addingCategory).find((row) => row.category.toLowerCase() === categoryName.trim().toLowerCase());
    const saved = hidden ? await onRestoreCategory(hidden, addingCategory) : await onAddCategory(categoryName, addingCategory);
    if (saved) { setCategoryName(''); setAddingCategory(null); }
  };
  const categoryKey = (row) => `${row.direction}|${row.category.trim().toLowerCase()}`;
  const dragStart = (event, item) => {
    event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', 'cashmap-budget');
    const cell = event.currentTarget.closest('th, td');
    if (cell) {
      const preview = cell.cloneNode(true);
      preview.classList.add('budget-drag-preview');
      preview.style.width = `${cell.getBoundingClientRect().width}px`;
      document.body.appendChild(preview);
      event.dataTransfer.setDragImage(preview, 15, 12);
      requestAnimationFrame(() => preview.remove());
    }
    setDragged(item);
  };
  const dragOver = (event, type, id) => {
    if (!dragged || (type === 'category' && dragged.type !== 'category')) return;
    event.preventDefault(); event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const after = type === 'group' && dragged.type === 'category' ? true : event.clientY > bounds.top + bounds.height / 2;
    setDropTarget((current) => current?.type === type && current.id === id && current.after === after ? current : { type, id, after });
  };
  const dropOnGroup = (event, group) => {
    if (!dragged || (group.name === 'Income' && dragged.type === 'group')) return;
    event.preventDefault(); event.stopPropagation();
    if (dragged.type === 'group') onReorderGroup(dragged.group, group.name, dropTarget?.after ? 'after' : 'before');
    else onReorderCategory(dragged.row, group.categories[0]?.cashMapRow || null, group.name);
    setDragged(null); setDropTarget(null);
  };
  const dropOnCategory = (event, row, group) => {
    if (dragged?.type !== 'category') return;
    event.preventDefault(); event.stopPropagation();
    if (dragged.row.rowId !== row.rowId) onReorderCategory(dragged.row, row, group.name, Boolean(dropTarget?.after));
    setDragged(null); setDropTarget(null);
  };
  const groupForm = (parent) => addingGroup === parent && <tr className="budget-add-group-row"><td colSpan={1 + monthSpecs.length * 4}><form onSubmit={submitGroup}><input autoFocus aria-label={`New group name under ${parent}`} placeholder="New group name" value={groupName} onChange={(event) => setGroupName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { setAddingGroup(null); setGroupName(''); } }} /><button type="submit" disabled={!groupName.trim()}>Add</button><button type="button" onClick={() => { setAddingGroup(null); setGroupName(''); }}>Cancel</button></form></td></tr>;
  const hiddenForGroup = (name) => (totalGroups || categoryGroups).flatMap((group) => group.categories).map((item) => item.cashMapRow).filter((row) => hiddenCategories.includes(categoryKey(row)) && !categoryHasValues(row) && row.direction === (name === 'Income' || name.startsWith('Income: ') ? 'income' : 'expense'));
  const categoryForm = (name) => {
    if (addingCategory !== name) return null;
    const matches = hiddenForGroup(name).filter((row) => row.category.toLowerCase().includes(categoryName.trim().toLowerCase()));
    return <tr className="budget-inline-category"><td colSpan={1 + monthSpecs.length * 4}><form onSubmit={submitCategory}><div className="budget-add-category-search"><input autoFocus aria-label={`New category in ${name}`} role="combobox" aria-expanded="true" aria-autocomplete="list" placeholder="Search hidden or add category" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { setAddingCategory(null); setCategoryName(''); } }} /><div className="budget-add-category-options" role="listbox">{matches.map((row) => <button type="button" role="option" aria-selected="false" key={categoryKey(row)} onClick={async () => { if (await onRestoreCategory(row, name)) { setAddingCategory(null); setCategoryName(''); } }}>Show {row.category}</button>)}{!matches.length && <span>No matching hidden categories</span>}{categoryName.trim() && !matches.length && <button type="submit">Add category "{categoryName.trim()}"</button>}</div></div><button type="button" onClick={() => { setAddingCategory(null); setCategoryName(''); }}>Cancel</button></form></td></tr>;
  };
  const dropClass = (type, id) => dropTarget?.type === type && dropTarget.id === id ? (dropTarget.after ? ' budget-drop-after' : ' budget-drop-before') : '';
  return <div className="table-wrap budget-scroll">
    <table className="data-table budget-table budget-actual-table" style={{ '--budget-months': monthSpecs.length }}>
      <colgroup><col className="budget-category-col" />{monthSpecs.flatMap((spec) => Array.from({ length: 4 }, (_, index) => <col key={`${spec.month}-${index}`} />))}</colgroup>
      <thead><tr><th>Category</th>{monthSpecs.flatMap((spec) => [
        ['Budgeted', 'The amount budgeted for this month.'],
        ['Projected', 'Transactions for this month that have not yet cleared.'],
        ['Actual', 'Transactions that have cleared this month.'],
        ['Balance', 'Expenses: budgeted minus projected and actual, plus any carryover. Income: projected and actual minus budgeted.'],
      ].map(([label, explanation]) => <th key={`${spec.month}-${label}`} title={explanation} tabIndex={0} aria-label={`${label}: ${explanation}`}>{label}</th>))}</tr></thead>
      {categoryGroups.map((group) => {
        const rows = group.categories.map((category) => category.cashMapRow);
        return <Fragment key={group.id}>{(group.is_income ? (group.name === 'Income' || !collapsedGroups.includes('Income')) : !collapsedGroups.includes('Expenses')) && <tbody key={group.id} className="budget-category-group">
          {group.name !== 'Expenses' && <tr className={`budget-group-row${group.name !== 'Income' ? ' budget-expense-subgroup' : ' budget-parent-group'}${hiddenGroups.includes(group.name) ? ' budget-hidden-item' : ''}${dropClass('group', group.name)}`} onDragOver={(event) => dragOver(event, 'group', group.name)} onDrop={(event) => dropOnGroup(event, group)}><th><div className="budget-group-header">
            {group.name !== 'Income' && <span className="budget-drag-handle" draggable onDragStart={(event) => dragStart(event, { type: 'group', group: group.name })} onDragEnd={() => { setDragged(null); setDropTarget(null); }} title={`Drag to reorder ${group.name}`} aria-label={`Drag to reorder ${group.name}`}>⠿</span>}
            <button type="button" className="budget-group-toggle" aria-expanded={!collapsedGroups.includes(group.name)} onClick={() => onToggleGroup(group.name)}>{collapsedGroups.includes(group.name) ? '▸' : '▾'} {group.name.replace(/^Income: /, '')}</button>
            <details className="budget-group-menu"><summary aria-label={`Options for group ${group.name}`}>⌄</summary><div>
              {group.name === 'Income' && <button type="button" onClick={() => setAddingGroup('Income')}>Add group</button>}
              {group.name !== 'Income' && <><button type="button" onClick={() => onEditGroup('rename', group)}>Rename</button><button type="button" onClick={() => onHideGroup(group)}>{hiddenGroups.includes(group.name) ? 'Show' : 'Hide'}</button><button type="button" onClick={() => onEditGroup('delete', group)}>Delete</button></>}
              {group.name !== 'Income' && <><button type="button" onClick={() => onReorderGroup(group.name, null, 'up')}>Move up</button><button type="button" onClick={() => onReorderGroup(group.name, null, 'down')}>Move down</button></>}
              <button type="button" onClick={() => onSortGroup(group, false)}>Sort A to Z</button><button type="button" onClick={() => onSortGroup(group, true)}>Sort Z to A</button>
            </div></details>
            <button type="button" className="budget-add-category-button" aria-label={`Add category to ${group.name}`} title="Add category" onClick={() => { if (collapsedGroups.includes(group.name)) onToggleGroup(group.name); setAddingCategory(group.name); setCategoryName(''); }}>+</button>
          </div></th>
            {monthSpecs.flatMap((spec) => {
              const total = (group.name === 'Income' ? (totalGroups || categoryGroups).filter((item) => item.is_income || item.name === 'Income').flatMap((item) => item.allCategories || item.categories) : (group.allCategories || group.categories)).reduce((sum, item) => { const value = values(item.cashMapRow, spec, budgets, transactions, mode); for (const key of Object.keys(sum)) sum[key] += value[key]; return sum; }, { budgeted: 0, projected: 0, spent: 0, balance: 0 });
              return Object.entries(total).map(([key, value]) => <td key={`${spec.month}-${key}`} className={key === 'balance' && value < 0 ? 'budget-negative' : ''}>{formatCurrency(value)}</td>);
            })}
          </tr>}
          {group.name === 'Income' && groupForm('Income')}
          {categoryForm(group.name)}
          {!collapsedGroups.includes(group.name) && rows.map((row) => <tr key={row.rowId} className={`${hiddenCategories.includes(categoryKey(row)) && !categoryHasValues(row) ? 'budget-hidden-item' : ''}${dropClass('category', row.rowId)}`} onDragOver={(event) => dragOver(event, 'category', row.rowId)} onDrop={(event) => dropOnCategory(event, row, group)}>
            <td className="budget-category-name"><span className="budget-drag-handle" draggable onDragStart={(event) => dragStart(event, { type: 'category', row })} onDragEnd={() => { setDragged(null); setDropTarget(null); }} title={`Drag to move ${row.category}`} aria-label={`Drag to move ${row.category}`}>⠿</span><span>{row.category}</span><details className="budget-category-menu"><summary aria-label={`Options for ${row.category}`}>⌄</summary><div className="budget-category-popover"><button type="button" onClick={() => onEditCategory('rename', row)}>Rename</button><button type="button" onClick={() => onHideCategory(row)}>{hiddenCategories.includes(categoryKey(row)) ? 'Show' : 'Hide'}</button><button type="button" onClick={() => onEditCategory('delete', row)}>Delete</button><button type="button" onClick={() => onMoveCategory(row, 'up')}>Move up</button><button type="button" onClick={() => onMoveCategory(row, 'down')}>Move down</button>{<><label>Group<select aria-label={`Group for ${row.category}`} value={row.group || (row.direction === 'income' ? 'Income' : 'Expenses')} onChange={(event) => onGroupChange(row.rowId, event.target.value)}>{groupOptions.filter((name) => row.direction === 'income' ? (name === 'Income' || name.startsWith('Income: ')) : (name !== 'Income' && !name.startsWith('Income: '))).map((name) => <option key={name} value={name}>{name.replace(/^Income: /, '')}</option>)}</select></label>{row.direction === 'expense' && <label><input type="checkbox" checked={Boolean(row.carryover)} onChange={(event) => onRowChange(row.rowId, { carryover: event.target.checked })} /> Carry balance forward</label>}</>}<label>Notes<textarea aria-label={`Notes for ${row.category}`} defaultValue={row.notes || ''} onBlur={(event) => { if (event.target.value !== (row.notes || '')) onRowChange(row.rowId, { notes: event.target.value }); }} /></label></div></details></td>
            {monthSpecs.map((spec) => <MonthCells key={`${row.rowId}-${spec.month}`} row={row} spec={spec} budgets={budgets} transactions={transactions} mode={mode} onSave={onSaveAmount} onAction={onMonthAction} onShowActivity={setActivity} />)}
          </tr>)}
        </tbody>}{(group.is_income || group.name === 'Income') && !(categoryGroups[categoryGroups.indexOf(group) + 1]?.is_income) && <tbody className="budget-category-group"><tr className="budget-group-row budget-parent-group"><th><div className="budget-group-header"><button type="button" className="budget-group-toggle" aria-expanded={!collapsedGroups.includes('Expenses')} onClick={() => onToggleGroup('Expenses')}>{collapsedGroups.includes('Expenses') ? '\u25b8' : '\u25be'} Expenses</button><details className="budget-group-menu"><summary aria-label="Options for group Expenses">&#8964;</summary><div><button type="button" onClick={() => setAddingGroup('Expenses')}>Add group</button></div></details><button type="button" className="budget-add-category-button" aria-label="Add category to Expenses" title="Add category" onClick={() => { if (collapsedGroups.includes('Expenses')) onToggleGroup('Expenses'); setAddingCategory('Expenses'); setCategoryName(''); }}>+</button></div></th>{monthSpecs.flatMap((spec) => {
        const total = (totalGroups || categoryGroups).filter((group) => !group.is_income && group.name !== 'Income').flatMap((group) => group.allCategories || group.categories).reduce((sum, item) => { const value = values(item.cashMapRow, spec, budgets, transactions, mode); for (const key of Object.keys(sum)) sum[key] += value[key]; return sum; }, { budgeted: 0, projected: 0, spent: 0, balance: 0 });
        return Object.entries(total).map(([key, value]) => <td key={`${spec.month}-${key}`} className={key === 'balance' && value < 0 ? 'budget-negative' : ''}>{formatCurrency(value)}</td>);
      })}</tr>{groupForm('Expenses')}</tbody>}</Fragment>;
      })}
    </table>
    {!categoryGroups.some((group) => group.categories.length) && <div className="empty-state">Add a category or create a transaction to start your budget.</div>}
    {activity && <ActivityDialog activity={activity} transactions={transactions} accounts={accounts} categories={categoryOptions} budgets={budgets} onSaveTransaction={onSaveTransaction} onClose={() => setActivity(null)} />}
  </div>;
}
