import { useEffect, useRef, useState } from 'react';
import { formatCurrency, getBudgetCarryover } from '../../budgetEngine';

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
    <td className="budget-cell-budget"><input key={`${spec.month}-${row.rowId}-${amounts.budgeted}`} aria-label={`Budget for ${row.category} in ${spec.month}`} className="budget-amount-input" inputMode="decimal" defaultValue={amounts.budgeted.toFixed(2)} onFocus={(event) => event.target.select()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} onBlur={(event) => onSave(row, spec.month, event.currentTarget.value, amounts.budgeted)} /><details className="budget-cell-actions"><summary aria-label={`Budget actions for ${row.category} in ${spec.month}`}>⌄</summary><div><button type="button" onClick={() => onAction(spec.month, 'copy', row)}>Copy last month</button><button type="button" onClick={() => onAction(spec.month, 'zero', row)}>Set to zero</button>{[3, 6, 12].map((count) => <button type="button" key={count} onClick={() => onAction(spec.month, count, row)}>{count}-month average</button>)}</div></details></td>
    {['cleared', 'projected'].map((status) => {
      return <td key={status}><button type="button" className="budget-activity-button" aria-label={`${status} activity for ${row.category} in ${spec.month}`} onClick={() => onShowActivity({ row, month: spec.month, status })}>{formatCurrency(status === 'cleared' ? amounts.spent : amounts.projected)}</button></td>;
    })}
    <td className={amounts.balance < 0 ? 'budget-negative' : ''}>{formatCurrency(amounts.balance)}</td>
  </>;
}

function ActivityDialog({ activity, transactions, accounts, onClose }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const entries = transactions.filter((entry) => entry.date.startsWith(activity.month) && entry.direction === activity.row.direction && String(entry.category || 'Uncategorized').trim().toLowerCase() === activity.row.category.trim().toLowerCase() && (activity.status === 'cleared' ? entry.status === 'cleared' : entry.status !== 'cleared'));
  return <dialog ref={ref} className="budget-activity-dialog" aria-label="Budget transactions" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="budget-activity-heading"><div><h3>{activity.row.category} transactions</h3><p>{activity.month} · {activity.status === 'cleared' ? 'Spent (cleared)' : 'Projected (not cleared)'}</p></div><button type="button" className="soft-button" onClick={onClose}>Close</button></div>
    {entries.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Transaction</th><th>Account</th><th>Status</th><th>Amount</th></tr></thead><tbody>{entries.map((entry) => <tr key={`${entry.sourceType}-${entry.id}`}><td>{entry.date}</td><td>{entry.title}{entry.isGenerated ? ' · recurring' : ''}</td><td>{accounts.find((account) => account.id === entry.accountId)?.name || 'Unknown account'}</td><td>{entry.status}</td><td>{formatCurrency(entry.amount)}</td></tr>)}</tbody></table></div> : <p>No transactions match this amount.</p>}
    <div className="budget-activity-total">Total: <strong>{formatCurrency(entries.reduce((total, entry) => total + Number(entry.amount || 0), 0))}</strong></div>
  </dialog>;
}

// Layout and interaction patterns follow Actual Budget's BudgetTable and SidebarCategory.
export default function ActualBudgetTable({ categoryGroups, totalGroups, monthSpecs, budgets, transactions, accounts, mode, collapsedGroups, onToggleGroup, onRowChange, onSaveAmount, onMonthAction, onGroupChange, onAddGroup, onAddCategory, onEditGroup, onEditCategory, onHideGroup, onHideCategory, onReorderGroup, onReorderCategory, onMoveCategory, onSortGroup, hiddenGroups, hiddenCategories, groupOptions }) {
  const [addingGroup, setAddingGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [addingCategory, setAddingCategory] = useState(null);
  const [categoryName, setCategoryName] = useState('');
  const [dragged, setDragged] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [activity, setActivity] = useState(null);
  const submitGroup = async (event) => {
    event.preventDefault();
    if (await onAddGroup(groupName)) { setGroupName(''); setAddingGroup(false); }
  };
  const submitCategory = async (event) => {
    event.preventDefault();
    if (await onAddCategory(categoryName, addingCategory)) { setCategoryName(''); setAddingCategory(null); }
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
    if (!dragged) return;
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
  const dropClass = (type, id) => dropTarget?.type === type && dropTarget.id === id ? (dropTarget.after ? ' budget-drop-after' : ' budget-drop-before') : '';
  return <div className="table-wrap budget-scroll">
    <table className="data-table budget-table budget-actual-table" style={{ '--budget-months': monthSpecs.length }}>
      <colgroup><col className="budget-category-col" />{monthSpecs.flatMap((spec) => Array.from({ length: 4 }, (_, index) => <col key={`${spec.month}-${index}`} />))}</colgroup>
      <thead><tr><th>Category</th>{monthSpecs.flatMap((spec) => {
        const totals = (totalGroups || categoryGroups).filter((group) => group.name !== 'Income').flatMap((group) => group.allCategories || group.categories).reduce((sum, item) => { const value = values(item.cashMapRow, spec, budgets, transactions, mode); for (const key of Object.keys(sum)) sum[key] += value[key]; return sum; }, { budgeted: 0, spent: 0, projected: 0, balance: 0 });
        return Object.entries(totals).map(([key, value]) => <th key={`${spec.month}-${key}`} title="Expense categories total"><span>{key === 'budgeted' ? 'Budgeted' : key === 'spent' ? 'Spent' : key === 'projected' ? 'Projected' : 'Balance'}</span><strong className={key === 'balance' && value < 0 ? 'budget-negative' : ''}>{formatCurrency(value)}</strong></th>);
      })}</tr></thead>
      {categoryGroups.map((group) => {
        const rows = group.categories.map((category) => category.cashMapRow);
        return <tbody key={group.id} className="budget-category-group">
          <tr className={`budget-group-row${hiddenGroups.includes(group.name) ? ' budget-hidden-item' : ''}${dropClass('group', group.name)}`} onDragOver={(event) => dragOver(event, 'group', group.name)} onDrop={(event) => dropOnGroup(event, group)}><th><div className="budget-group-header">
            <span className="budget-drag-handle" draggable onDragStart={(event) => dragStart(event, { type: 'group', group: group.name })} onDragEnd={() => { setDragged(null); setDropTarget(null); }} title={`Drag to reorder ${group.name}`} aria-label={`Drag to reorder ${group.name}`}>⠿</span>
            <button type="button" className="budget-group-toggle" aria-expanded={!collapsedGroups.includes(group.name)} onClick={() => onToggleGroup(group.name)}>{collapsedGroups.includes(group.name) ? '▸' : '▾'} {group.name}</button>
            <details className="budget-group-menu"><summary aria-label={`Options for group ${group.name}`}>⌄</summary><div>
              {group.name !== 'Income' && <><button type="button" onClick={() => onEditGroup('rename', group)}>Rename</button><button type="button" onClick={() => onHideGroup(group)}>{hiddenGroups.includes(group.name) ? 'Show' : 'Hide'}</button><button type="button" onClick={() => onEditGroup('delete', group)}>Delete</button></>}
              <button type="button" onClick={() => onReorderGroup(group.name, null, 'up')}>Move up</button><button type="button" onClick={() => onReorderGroup(group.name, null, 'down')}>Move down</button>
              <button type="button" onClick={() => onSortGroup(group, false)}>Sort A to Z</button><button type="button" onClick={() => onSortGroup(group, true)}>Sort Z to A</button>
            </div></details>
            <button type="button" className="budget-add-category-button" aria-label={`Add category to ${group.name}`} title="Add category" onClick={() => { setAddingCategory(group.name); setCategoryName(''); }}>+</button>
          </div></th>
            {monthSpecs.flatMap((spec) => {
              const total = (group.allCategories || group.categories).reduce((sum, item) => { const value = values(item.cashMapRow, spec, budgets, transactions, mode); for (const key of Object.keys(sum)) sum[key] += value[key]; return sum; }, { budgeted: 0, spent: 0, projected: 0, balance: 0 });
              return Object.entries(total).map(([key, value]) => <td key={`${spec.month}-${key}`} className={key === 'balance' && value < 0 ? 'budget-negative' : ''}>{formatCurrency(value)}</td>);
            })}
          </tr>
          {addingCategory === group.name && <tr className="budget-inline-category"><td colSpan={1 + monthSpecs.length * 4}><form onSubmit={submitCategory}><input autoFocus aria-label={`New category in ${group.name}`} placeholder="New category name" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { setAddingCategory(null); setCategoryName(''); } }} /><button type="submit" disabled={!categoryName.trim()}>Add</button><button type="button" onClick={() => { setAddingCategory(null); setCategoryName(''); }}>Cancel</button></form></td></tr>}
          {!collapsedGroups.includes(group.name) && rows.map((row) => <tr key={row.rowId} className={`${hiddenCategories.includes(categoryKey(row)) ? 'budget-hidden-item' : ''}${dropClass('category', row.rowId)}`} onDragOver={(event) => dragOver(event, 'category', row.rowId)} onDrop={(event) => dropOnCategory(event, row, group)}>
            <td className="budget-category-name"><span className="budget-drag-handle" draggable onDragStart={(event) => dragStart(event, { type: 'category', row })} onDragEnd={() => { setDragged(null); setDropTarget(null); }} title={`Drag to move ${row.category}`} aria-label={`Drag to move ${row.category}`}>⠿</span><span>{row.category}</span><details className="budget-category-menu"><summary aria-label={`Options for ${row.category}`}>⌄</summary><div className="budget-category-popover"><button type="button" onClick={() => onEditCategory('rename', row)}>Rename</button><button type="button" onClick={() => onHideCategory(row)}>{hiddenCategories.includes(categoryKey(row)) ? 'Show' : 'Hide'}</button><button type="button" onClick={() => onEditCategory('delete', row)}>Delete</button><button type="button" onClick={() => onMoveCategory(row, 'up')}>Move up</button><button type="button" onClick={() => onMoveCategory(row, 'down')}>Move down</button>{row.direction === 'expense' && <><label>Group<select aria-label={`Group for ${row.category}`} value={row.group || 'Usual Expenses'} onChange={(event) => onGroupChange(row.rowId, event.target.value)}>{groupOptions.filter((name) => name !== 'Income').map((name) => <option key={name} value={name}>{name}</option>)}</select></label><label><input type="checkbox" checked={Boolean(row.carryover)} onChange={(event) => onRowChange(row.rowId, { carryover: event.target.checked })} /> Carry balance forward</label></>}<label>Notes<textarea aria-label={`Notes for ${row.category}`} defaultValue={row.notes || ''} onBlur={(event) => { if (event.target.value !== (row.notes || '')) onRowChange(row.rowId, { notes: event.target.value }); }} /></label></div></details></td>
            {monthSpecs.map((spec) => <MonthCells key={`${row.rowId}-${spec.month}`} row={row} spec={spec} budgets={budgets} transactions={transactions} mode={mode} onSave={onSaveAmount} onAction={onMonthAction} onShowActivity={setActivity} />)}
          </tr>)}
        </tbody>;
      })}
      <tbody className="budget-add-group-row">
        {addingGroup && <tr><td colSpan={1 + monthSpecs.length * 4}><form onSubmit={submitGroup}><input autoFocus aria-label="New group name" placeholder="New group name" value={groupName} onChange={(event) => setGroupName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { setAddingGroup(false); setGroupName(''); } }} /><button type="submit" disabled={!groupName.trim()}>Add</button><button type="button" onClick={() => { setAddingGroup(false); setGroupName(''); }}>Cancel</button></form></td></tr>}
        <tr><td colSpan={1 + monthSpecs.length * 4}><button type="button" onClick={() => setAddingGroup(true)}>Add group</button></td></tr>
      </tbody>
    </table>
    {!categoryGroups.some((group) => group.categories.length) && <div className="empty-state">Add a category or create a transaction to start your budget.</div>}
    {activity && <ActivityDialog activity={activity} transactions={transactions} accounts={accounts} onClose={() => setActivity(null)} />}
  </div>;
}
