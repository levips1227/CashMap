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

function EditField({ label, wide, children }) {
  if (!children) return null;
  return <div className={wide ? 'mobile-ledger-edit-field wide' : 'mobile-ledger-edit-field'}>
    <span className="field-label" aria-hidden="true">{label}</span>
    {children}
  </div>;
}

export default function MobileTransactionLedger({ entries, isSelectable, isSelected, onToggle, onEdit, onDelete, statusClassName, directionClassName, editingKey, editor, emptyMessage = 'No transactions match this date range and filter yet.' }) {
  return <div className="mobile-ledger">
    <div className="mobile-transaction-list">
      {entries.map((entry) => {
        const edit = editingKey === entry.id ? editor : null;
        const selection = isSelectable(entry) && <label className="mobile-transaction-select"><input type="checkbox" checked={isSelected(entry)} onChange={() => onToggle(entry)} aria-label={`Select ${entry.title} on ${formatDateLabel(entry.date)}`} /></label>;
        return <article className={`mobile-transaction${edit ? ' mobile-transaction-editing' : ''}`} key={entry.id}
          tabIndex={edit ? -1 : undefined} aria-label={edit ? `Editing ${entry.title}` : undefined}>
          {edit ? <>
            <div className="mobile-ledger-edit-fields">
              <div className="mobile-ledger-edit-title">
                <EditField label="Title">{edit.title}</EditField>
                {selection}
              </div>
              <EditField label="Date">{edit.date}</EditField>
              <EditField label="Amount">{edit.amount}</EditField>
              <EditField label="Direction">{edit.direction}</EditField>
              <EditField label="Status">{edit.status}</EditField>
              <EditField label={edit.destination ? 'From account' : 'Account'} wide>{edit.account}</EditField>
              <EditField label="To account" wide>{edit.destination}</EditField>
              <EditField label="Category" wide>{edit.category}</EditField>
              <EditField label="Notes" wide>{edit.notes}</EditField>
              {edit.statementFields}
            </div>
            {edit.error}
            {edit.bankLinks}
            <div className="card-row-actions mobile-ledger-edit-actions">{edit.actions}</div>
          </> : <>
            <div className="mobile-transaction-heading">
              {selection}
              <div className="mobile-transaction-title"><time dateTime={entry.date}>{formatDateLabel(entry.date)}</time><h3>{entry.title}</h3></div>
              <div className="mobile-transaction-summary"><strong className="mobile-transaction-amount">{formatCurrency(entry.amount)}</strong><div className="mobile-transaction-badges"><span className={directionClassName(entry.direction)}>{entry.direction === 'opening' ? 'Start' : entry.direction}</span><span className={statusClassName(entry.status)}>{entry.status}</span></div></div>
            </div>
            <div className="mobile-transaction-meta">
              <div className="mobile-transaction-account">
                <span>{entry.account?.name || 'Unassigned'}{entry.toAccount ? ` to ${entry.toAccount.name}` : ''}</span>
                <span className="mobile-transaction-category">{entry.sourceType === 'credit-payment' ? 'Estimated card payment' : `Category: ${entry.category || entry.sourceType}`}</span>
              </div>
            </div>
          </>}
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
        </article>;
      })}
    </div>
    {!entries.length && <div className="empty-state">{emptyMessage}</div>}
  </div>;
}
