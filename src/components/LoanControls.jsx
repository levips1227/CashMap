import { useEffect, useId, useRef, useState } from 'react';
import { formatCurrency } from '../budgetEngine';

function LoanPopup({ label, trigger, children, className, disabled }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  const id = useId();
  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const dismiss = (event) => {
      if (!root.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  return <div className={`loan-popup ${className}`} ref={root} onKeyDown={(event) => {
    if (open && event.key === 'Escape') { event.stopPropagation(); close(); }
  }}>
    <button type="button" className="soft-button" ref={button} aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled} onClick={() => setOpen(!open)}>{trigger}</button>
    {open && <div id={id} className="loan-popover">{children(close)}</div>}
  </div>;
}

function LoanSearch({ loans, selected, choose }) {
  const [query, setQuery] = useState('');
  const matches = loans.filter((loan) => [loan.BorrowerName, loan.LoanID].some((name) => name?.toLowerCase().includes(query.trim().toLowerCase())));
  return <>
    <input type="search" autoFocus aria-label="Search loans" placeholder="Search borrower or loan ID" value={query}
      onChange={(event) => setQuery(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && matches.length) choose(matches[0]);
        if (event.key === 'ArrowDown') event.currentTarget.nextElementSibling.querySelector('button')?.focus();
      }} />
    <div className="loan-results">
      {!matches.length && <p role="status">No matching loans</p>}
      {matches.map((loan) => <button key={loan.id} type="button" aria-current={selected?.id === loan.id ? 'true' : undefined} onClick={() => choose(loan)}>
        <strong>{loan.BorrowerName}</strong>
        <small>{loan.LoanID} · {formatCurrency(loan.OriginalPrincipal)} · {(loan.APR * 100).toFixed(2)}%</small>
      </button>)}
    </div>
  </>;
}

export function LoanPicker({ loans, selected, onSelect, disabled }) {
  const name = selected ? `${selected.BorrowerName} · ${selected.LoanID}` : 'Select loan';
  return <LoanPopup className="loan-picker" label={`Select loan, ${name}`} disabled={disabled || !loans.length}
    trigger={<><span>{name}</span><svg aria-hidden="true" width="12" height="8" viewBox="0 0 12 8" fill="none">
      <path d="M1 1.5 6 6.5 11 1.5" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg></>}>
    {(close) => <LoanSearch loans={loans} selected={selected} choose={(loan) => { close(); onSelect(loan.id); }} />}
  </LoanPopup>;
}

export function LoanActions({ onDuplicate, onDelete, disabled }) {
  return <LoanPopup className="loan-actions" label="Loan actions" trigger="⋮" disabled={disabled}>
    {(close) => <>
      <button type="button" onClick={() => { close(); onDuplicate(); }}>Duplicate loan</button>
      <button type="button" className="loan-delete" onClick={() => { close(); onDelete(); }}>Delete loan</button>
    </>}
  </LoanPopup>;
}

export function DeletedLoans({ items, onRestore, disabled }) {
  return <details className="deleted-loans">
    <summary>Deleted loans ({items.length})</summary>
    {!items.length && <p>No deleted loans.</p>}
    {items.slice().reverse().map(({ loan, deletedAt, deletionId, payments, draws }) => <div key={deletionId}>
      <div><strong>{loan.BorrowerName} · {loan.LoanID}</strong>
        <small>Deleted {new Date(deletedAt).toLocaleDateString()} · {payments.length} payments · {draws.length} draws</small></div>
      <button className="soft-button" type="button" disabled={disabled} onClick={() => onRestore(loan, deletionId)}>Restore</button>
    </div>)}
  </details>;
}
