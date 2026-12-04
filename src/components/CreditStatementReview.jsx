import { useState } from 'react';
import { budgetApi } from '../api';
import { formatCurrency, getMonthKey, getTodayKey } from '../budgetEngine';
import { getCreditStatementPeriod } from '../creditForecast';
import { buildCreditStatementReview, shiftStatementDate } from './budget/creditStatementReview';
import { useActionFeedback } from './useActionFeedback';

export default function CreditStatementReview({ accounts, transactions, onTransactionChange, onAccountChange, initialReconciliation, onReconciliationSaved, onStartNew }) {
  const { confirm } = useActionFeedback();
  const cards = accounts.filter((account) => account.trackingType === 'credit');
  const [open, setOpen] = useState(Boolean(initialReconciliation));
  const [periodDirty, setPeriodDirty] = useState(false);
  const [comparisonDirty, setComparisonDirty] = useState(false);
  const [accountId, setAccountId] = useState(() => initialReconciliation ? String(initialReconciliation.accountId) : '');
  const [month, setMonth] = useState(() => initialReconciliation?.statementEndingDate?.slice(0, 7) || getMonthKey(getTodayKey()));
  const [customPeriod, setCustomPeriod] = useState(() => initialReconciliation?.statementStartingDate ? { start:initialReconciliation.statementStartingDate, end:initialReconciliation.statementEndingDate } : null);
  const [opening, setOpening] = useState(() => initialReconciliation ? String(initialReconciliation.openingBalance) : '');
  const [closing, setClosing] = useState(() => initialReconciliation ? String(initialReconciliation.closingBalance) : '');
  const [excluded, setExcluded] = useState(() => initialReconciliation ? transactions.filter((item) => !initialReconciliation.transactionIds.includes(item.id)).map((item) => item.id) : []);
  const [showNearby, setShowNearby] = useState(false);
  const [savedSelection, setSavedSelection] = useState(initialReconciliation || null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const account = cards.find((item) => item.id === Number(accountId));
  const period = customPeriod || (account ? getCreditStatementPeriod(account.creditDetails, month) : null);
  const start = period?.start || '';
  const end = period?.end || '';
  const valid = Boolean(start && end && start <= end);
  const review = buildCreditStatementReview({ transactions, accountId:Number(accountId), start, end, excludedIds:excluded, requiredIds:savedSelection?.transactionIds || [] });
  const selectedEntries = review.entries.filter((entry) => (entry.inStatement || savedSelection?.transactionIds.includes(entry.id)) && !excluded.includes(entry.id));
  const selectedTotal = Math.round(selectedEntries.reduce((sum, entry) => sum + entry.signedAmount, 0) * 100) / 100;
  const entries = showNearby ? review.entries : review.entries.filter((entry) => entry.inStatement || savedSelection?.transactionIds.includes(entry.id));
  const hasBalances = opening !== '' && closing !== '' && Number.isFinite(Number(opening)) && Number.isFinite(Number(closing));
  const difference = hasBalances ? Math.round((Number(opening) + selectedTotal - Number(closing)) * 100) / 100 : null;
  const changeContext = () => { setPeriodDirty(false); setComparisonDirty(false); setSavedSelection(null); setCustomPeriod(null); setExcluded([]); setOpening(''); setClosing(''); setNotice(''); setError(''); };
  const changePeriod = (patch) => { setPeriodDirty(true); setSavedSelection(null); setCustomPeriod({ start, end, ...patch }); setExcluded([]); setNotice(''); setError(''); };
  const canDiscard = () => !periodDirty && !comparisonDirty || confirm({ title: 'Discard statement review changes?', message: 'Your unsaved statement changes will be lost.', confirmLabel: 'Discard' });
  const closeReview = async () => {
    if (busy || !await canDiscard()) return;
    setOpen(false); setAccountId(''); changeContext();
    if (initialReconciliation) onStartNew?.();
  };
  const startNewReview = async () => {
    if (busy || !await canDiscard()) return;
    setAccountId(''); setMonth(getMonthKey(getTodayKey())); changeContext(); setOpen(true);
  };
  async function changeSelection(setSelection, value) {
    if (!await canDiscard()) return;
    setSelection(value);
    changeContext();
  }
  async function assign(entry, date) {
    if (!date || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { transaction } = await budgetApi.updateTransaction(entry.id, { ...entry, statementDate:date === entry.date ? null : date });
      onTransactionChange(transaction);
      setExcluded((current) => current.filter((id) => id !== entry.id));
      setNotice(`Statement assignment updated for ${entry.title}.`);
    } catch (err) { setError(err.message || 'Could not update statement assignment.'); }
    finally { setBusy(false); }
  }
  async function setCreditAllocation(entry, value) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { transaction } = await budgetApi.updateTransaction(entry.id, { ...entry, statementCreditAllocation:value });
      onTransactionChange(transaction);
      setNotice(`Credit allocation updated for ${entry.title}.`);
    } catch (err) { setError(err.message || 'Could not update credit allocation.'); }
    finally { setBusy(false); }
  }
  async function saveReconciliation() {
    if (!valid || !account || !hasBalances || Math.abs(difference) > 0.01) return;
    const selected = selectedEntries;
    if (selected.some((entry) => entry.reconciliationId)) { setError('A selected transaction is already in a saved reconciliation. Remove it from this comparison or review the existing reconciliation.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await budgetApi.createReconciliation({ accountId:account.id, statementStartingDate:start, statementEndingDate:end, openingBalance:Number(opening), closingBalance:Number(closing), clearedDelta:selectedTotal, difference, transactionIds:selected.map((entry) => entry.id), notes:'Credit-card statement review' });
      await onReconciliationSaved();
      setComparisonDirty(false);
      setNotice('Reconciliation saved and selected transactions marked cleared.');
    } catch (err) { setError(err.message || 'Could not save reconciliation.'); }
    finally { setBusy(false); }
  }
  async function savePeriod() {
    if (!valid || !account) return;
    const previous = shiftStatementDate(start, -1);
    if (!previous || previous.slice(0, 7) === end.slice(0, 7)) { setError('The previous and current closing dates must be in different months.'); return; }
    const replacements = new Set([previous.slice(0, 7), end.slice(0, 7)]);
    const dates = [...(account.creditDetails?.statementClosingDates || []).filter((date) => !replacements.has(date.slice(0, 7))), previous, end].sort();
    setBusy(true); setError(''); setNotice('');
    try {
      const { account:updated } = await budgetApi.updateAccount(account.id, { ...account, creditDetails:{ ...account.creditDetails, statementClosingDates:dates } });
      onAccountChange(updated);
      setPeriodDirty(false);
      setNotice('Statement closing dates saved for card forecasts.');
    } catch (err) { setError(err.message || 'Could not save statement closing dates.'); }
    finally { setBusy(false); }
  }
  if (!cards.length) return null;
  if (!open) return <section id="credit-statement-review" className="panel credit-statement-review"><div className="panel-head"><div><div className="kicker">Credit cards</div><h2>Statement review</h2></div><button type="button" className="soft-button" onClick={() => setOpen(true)}>Review a statement</button></div></section>;
  return <section id="credit-statement-review" className="panel credit-statement-review"><div className="panel-head"><div><div className="kicker">Credit cards</div><h2>Review a statement</h2></div><button type="button" className="soft-button" disabled={busy} aria-label="Close statement review" onClick={closeReview}>Close</button></div>
    <p className="budget-help">Compare card activity with a statement and move transactions between statement periods. Ledger dates and account balances stay unchanged. Payments and credits can change the remaining amount due after closing.</p>
    <div className="credit-statement-controls"><label>Credit card<select value={accountId} onChange={(event) => changeSelection(setAccountId, event.target.value)}><option value="">Select credit card</option>{cards.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Statement month<input type="month" value={month} onChange={(event) => changeSelection(setMonth, event.target.value)} /></label><label>Period starts<input type="date" value={start} onChange={(event) => changePeriod({ start:event.target.value })} /></label><label>Period ends<input type="date" value={end} onChange={(event) => changePeriod({ end:event.target.value })} /></label><label>Statement opening balance<input type="number" step="0.01" value={opening} onChange={(event) => { setComparisonDirty(true); setOpening(event.target.value); }} placeholder="Amount owed as negative" /></label><label>Statement closing balance<input type="number" step="0.01" value={closing} onChange={(event) => { setComparisonDirty(true); setClosing(event.target.value); }} placeholder="Amount owed as negative" /></label></div>
    {account && <>{savedSelection && <p className="inline-note">Reviewing saved reconciliation from {savedSelection.statementEndingDate}.{!savedSelection.statementStartingDate && ' The start date was not saved with this older reconciliation; check the period.'}</p>}<p className="field-hint">Enter balances as negative amounts owed. The comparison includes actual and cleared ledger transactions, not projected entries or ignored bank items. Unchecking a row only removes it from this comparison. Saving a reconciliation marks selected transactions cleared; the difference must be zero. Credit allocation affects the projected payment; an explicit statement date takes precedence.</p><div className="form-actions"><button type="button" className="soft-button" disabled={busy || !valid} onClick={savePeriod}>Save period dates for forecasts</button><button type="button" className="primary-button" disabled={busy || Boolean(savedSelection) || !valid || !hasBalances || Math.abs(difference) > 0.01} onClick={saveReconciliation}>Save reconciliation</button>{savedSelection && <button type="button" className="soft-button" disabled={busy} onClick={startNewReview}>Start new review</button>}<label className="inline-checkbox"><input type="checkbox" checked={showNearby} onChange={(event) => setShowNearby(event.target.checked)} /> Show transactions near this period</label></div>
    {!valid && <p className="banner error">Enter a valid statement start and end date.</p>}{notice && <p className="banner success" role="status">{notice}</p>}{error && <p className="banner error" role="alert">{error}</p>}
    {valid && <><div className="mini-metric-grid"><div className="mini-metric"><span>Selected activity</span><strong>{formatCurrency(selectedTotal)}</strong></div><div className="mini-metric"><span>Calculated closing</span><strong>{hasBalances ? formatCurrency(Number(opening) + selectedTotal) : '-'}</strong></div><div className="mini-metric"><span>Difference</span><strong>{difference === null ? '-' : formatCurrency(difference)}</strong></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Include</th><th>Ledger date</th><th>Statement date</th><th>Transaction</th><th>Amount</th><th>Statement assignment</th><th>Credit applies to</th></tr></thead><tbody>{entries.map((entry) => {
      const movable = !entry.reconciliationId && entry.accountId === Number(accountId) && ['expense', 'income'].includes(entry.direction);
      return <tr key={entry.id}><td>{(entry.inStatement || savedSelection?.transactionIds.includes(entry.id)) ? <input type="checkbox" aria-label={`Include ${entry.title}`} checked={!excluded.includes(entry.id)} onChange={(event) => { setComparisonDirty(true); setExcluded((current) => event.target.checked ? current.filter((id) => id !== entry.id) : [...current, entry.id]); }} /> : '-'}</td><td>{entry.date}</td><td>{entry.statementActivityDate}{entry.statementDate && ' (adjusted)'}</td><td>{entry.title}</td><td>{formatCurrency(entry.signedAmount)}</td><td>{movable ? <div className="card-row-actions">{entry.inStatement ? <><button type="button" className="link-button" disabled={busy} onClick={() => assign(entry, shiftStatementDate(start, -1))}>Previous statement</button><button type="button" className="link-button" disabled={busy} onClick={() => assign(entry, shiftStatementDate(end, 1))}>Next statement</button></> : <button type="button" className="link-button" disabled={busy} onClick={() => assign(entry, entry.statementActivityDate < start ? start : end)}>Move into this statement</button>}{entry.statementDate && <button type="button" className="link-button" disabled={busy} onClick={() => assign(entry, entry.date)}>Use ledger date</button>}</div> : entry.reconciliationId ? 'Remove its saved reconciliation before moving' : 'Payment date'}</td><td>{entry.accountId === Number(accountId) && entry.direction === 'income' ? <select aria-label={`Credit allocation for ${entry.title}`} disabled={busy || Boolean(entry.statementDate)} title={entry.statementDate ? 'The explicit statement date controls this credit.' : 'Choose whether this credit reduces the previous statement payment.'} value={entry.statementDate ? 'date' : (entry.statementCreditAllocation || 'previous')} onChange={(event) => setCreditAllocation(entry, event.target.value)}><option value="date" disabled>Use statement date</option><option value="previous">Previous payment</option><option value="current">Current statement</option></select> : '-'}</td></tr>;
    })}</tbody></table>{!entries.length && <div className="empty-state">No transactions in this statement period.</div>}</div></>}
    </>}
  </section>;
}
