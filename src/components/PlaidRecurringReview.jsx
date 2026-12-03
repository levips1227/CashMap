import { useState } from 'react';
import { budgetApi } from '../api';
import { formatCurrency, formatDateLabel } from '../budgetEngine';

export default function PlaidRecurringReview({ plaidState, accounts, transactions, onChange, onCreate }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const connections = (plaidState?.connections || []).filter((connection) => !connection.disconnected && Object.values(connection.mappings || {}).some(Boolean));
  const suggestions = connections.flatMap((connection) => (connection.recurringStreams || []).filter((stream) => Number(connection.mappings?.[stream.externalAccountId])).map((stream) => ({ ...stream, connection })));
  const change = async (operation) => {
    setBusy('Working'); setError('');
    try { await operation(); onChange(await budgetApi.getPlaid()); }
    catch (failure) { setError(failure.message || 'Could not update recurring suggestions.'); }
    finally { setBusy(''); }
  };
  const rows = (streams, ignored = false) => streams.map((stream) => {
    const accountId = Number(stream.connection.mappings?.[stream.externalAccountId]);
    const account = accounts.find((item) => item.id === accountId);
    const matches = (plaidState?.items || []).filter((item) => item.connectionId === stream.connection.id && stream.transactionIds.includes(item.externalId));
    const categories = matches.map((item) => transactions.find((tx) => tx.id === item.matchedTransactionId)?.category).filter(Boolean);
    const category = categories.sort((a, b) => categories.filter((x) => x === b).length - categories.filter((x) => x === a).length)[0] || '';
    return <tr key={`${stream.connection.id}:${stream.streamId}`}><td><details><summary>{stream.description}{!stream.isActive && <span className="table-secondary"> (inactive)</span>}</summary><div className="recurring-matches"><p>Matching imported transactions ({matches.length} of {stream.transactionIds.length} reported by Plaid)</p>{matches.length ? matches.map((item) => <div key={item.id}>{formatDateLabel(item.date)} · {item.title} · {formatCurrency(item.amount)} <span className="table-secondary">({item.workflow})</span></div>) : <span>These transactions are not in the imported history yet.</span>}</div></details></td><td>{account?.name || 'Unmapped account'}</td><td>{stream.direction}</td><td>{formatCurrency(stream.amount)}</td><td>{stream.frequency.replaceAll('_', ' ').toLowerCase()}</td><td>{stream.firstDate ? formatDateLabel(stream.firstDate) : '—'}</td><td>{stream.lastDate ? formatDateLabel(stream.lastDate) : '—'}</td><td>{stream.nextDate ? formatDateLabel(stream.nextDate) : '—'}</td><td>{category || (stream.category ? `Plaid: ${stream.category.replaceAll('_', ' ').toLowerCase()}` : '—')}</td><td><div className="card-row-actions">{ignored ? <button className="link-button" type="button" disabled={!!busy} onClick={() => change(() => budgetApi.setPlaidRecurringWorkflow(stream.connection.id, stream.streamId, 'review'))}>Restore</button> : <><button className="link-button" type="button" disabled={!!busy || !account} onClick={() => onCreate(stream, accountId, category)}>Create rule</button><button className="link-button" type="button" disabled={!!busy} onClick={() => change(() => budgetApi.setPlaidRecurringWorkflow(stream.connection.id, stream.streamId, 'ignored'))}>Ignore</button></>}</div></td></tr>;
  });
  const table = (streams, ignored) => <div className="table-wrap"><table className="data-table plaid-recurring-table"><thead><tr><th>Description</th><th>Account</th><th>Direction</th><th>Last amount</th><th>Frequency</th><th>First date</th><th>Last date</th><th>Predicted next</th><th>Category</th><th>Actions</th></tr></thead><tbody>{rows(streams, ignored)}</tbody></table>{!streams.length && <div className="empty-state">No {ignored ? 'ignored ' : ''}recurring suggestions.</div>}</div>;
  const pending = suggestions.filter((item) => item.workflow === 'review');
  const ignored = suggestions.filter((item) => item.workflow === 'ignored');
  return <details className="recurring-review"><summary>Review Recurring Transactions ({pending.length})</summary><p className="table-secondary">Find recurring activity from connected banks and review it before creating a rule. Plaid recurring data requires access to its optional add-on. Only mapped accounts are shown.</p><div className="recurring-refresh">{connections.length ? connections.map((connection) => <button type="button" className="soft-button" key={connection.id} disabled={!!busy} onClick={() => change(() => budgetApi.refreshPlaidRecurring(connection.id))}>Get recurring suggestions: {connection.name}</button>) : <span>Connect and map a Plaid account to get suggestions.</span>}</div>{error && <p className="banner error" role="alert">{error}</p>}{table(pending, false)}<details className="recurring-review-ignored"><summary>Ignored recurring transactions ({ignored.length})</summary>{table(ignored, true)}</details></details>;
}
