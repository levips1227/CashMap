import { formatCurrency, formatDateLabel } from '../budgetEngine';

const SORT_LABELS = { date: 'Date', title: 'Item', amount: 'Amount', account: 'Account', status: 'Status', after: 'Account balance', total: 'Total cash' };

export function MobileLedgerSort({ sort, onSortChange }) {
  return <details className="mobile-ledger-sort-control">
    <summary>Sort <span>{SORT_LABELS[sort.key]} {sort.direction === 'asc' ? '↑' : '↓'}</span></summary>
    <div className="mobile-ledger-sort">
      <label>Sort by<select value={sort.key} onChange={(event) => onSortChange({ ...sort, key: event.target.value })}>
        {Object.entries(SORT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Order<select value={sort.direction} onChange={(event) => onSortChange({ ...sort, direction: event.target.value })}><option value="asc">Ascending</option><option value="desc">Descending</option></select></label>
    </div>
  </details>;
}

export default function MobileTransactionLedger({ entries, isSelectable, isSelected, onToggle, onEdit, onDelete, statusClassName, directionClassName, editingKey, editor, emptyMessage = 'No transactions match this date range and filter yet.' }) {
  return <div className="mobile-ledger">
    <div className="mobile-transaction-list">
      {entries.map((entry) => {
        const edit = editingKey === entry.id ? editor : null;
        return <article className={`mobile-transaction${edit ? ' mobile-transaction-editing' : ''}`} key={entry.id}>
        <div className="mobile-transaction-heading">
          {isSelectable(entry) && <label className="mobile-transaction-select"><input type="checkbox" checked={isSelected(entry)} onChange={() => onToggle(entry)} aria-label={`Select ${entry.title} on ${formatDateLabel(entry.date)}`} /></label>}
          <div className="mobile-transaction-title">{edit ? <div className="ledger-edit-stack">{edit.date}{edit.title}</div> : <><time dateTime={entry.date}>{formatDateLabel(entry.date)}</time><h3>{entry.title}</h3></>}</div>
          <div className="mobile-transaction-summary">{edit ? <div className="ledger-edit-stack">{edit.amount}{edit.direction}{edit.status}</div> : <><strong className="mobile-transaction-amount">{formatCurrency(entry.amount)}</strong><div className="mobile-transaction-badges"><span className={directionClassName(entry.direction)}>{entry.direction === 'opening' ? 'Start' : entry.direction}</span><span className={statusClassName(entry.status)}>{entry.status}</span></div></>}</div>
        </div>
        <div className="mobile-transaction-meta">
          <div className="mobile-transaction-account">{edit ? <div className="ledger-edit-stack">{edit.account}{edit.destination}{edit.category}{edit.notes}</div> : <>
            <span>{entry.account?.name || 'Unassigned'}{entry.toAccount ? ` to ${entry.toAccount.name}` : ''}</span>
            <span className="mobile-transaction-category">{entry.sourceType === 'credit-payment' ? 'Estimated card payment' : `Category: ${entry.category || entry.sourceType}`}</span>
          </>}</div>
          {edit && <div className="card-row-actions">{edit.actions}</div>}
        </div>
        <footer className="mobile-transaction-footer">
          <dl className="mobile-transaction-balances">
            <div><dt>Account balance</dt><dd>{entry.accountBalanceAfter != null ? formatCurrency(entry.accountBalanceAfter) : '-'}</dd></div>
            <div><dt>Total cash</dt><dd>{formatCurrency(entry.totalBalanceAfter)}</dd></div>
          </dl>
          {!edit && (entry.sourceType === 'opening' ? <span className="table-secondary">Starting balance</span> : (
            <div className="card-row-actions">
              <button type="button" className="link-button" onClick={() => onEdit(entry)}>{entry.sourceType === 'credit-payment' ? 'View payment calculation' : 'Edit'}</button>
              {entry.sourceType === 'manual' && <button type="button" className="link-button danger" onClick={() => onDelete(entry.id)}>Delete</button>}
            </div>
          ))}
        </footer>
        {edit?.error}
      </article>;
      })}
    </div>
    {!entries.length && <div className="empty-state">{emptyMessage}</div>}
  </div>;
}
