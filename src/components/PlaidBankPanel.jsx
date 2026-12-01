import { useCallback, useEffect, useRef, useState } from 'react';
import { budgetApi } from '../api';
import { formatCurrency } from '../budgetEngine';

let linkScriptPromise;
function loadPlaidLink() {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  if (!linkScriptPromise) linkScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'; script.async = true;
    script.onload = () => resolve(window.Plaid); script.onerror = () => { linkScriptPromise = null; script.remove(); reject(new Error('Could not load Plaid Link.')); }; document.head.appendChild(script);
  });
  return linkScriptPromise;
}
function entryMatchesAccount(entry, item) {
  const sign = item.direction === 'expense' ? 1 : -1;
  const side = entry.direction === 'transfer' ? (entry.accountId === item.accountId ? 1 : entry.toAccountId === item.accountId ? -1 : 0) : entry.accountId === item.accountId ? (entry.direction === 'expense' ? 1 : -1) : 0;
  return side === sign && Math.abs(Number(entry.amount) - item.amount) < 0.005;
}
function ReviewRow({ item, accounts, transactions, busy, onResolve }) {
  const [match, setMatch] = useState(''); const [otherAccount, setOtherAccount] = useState(''); const [category, setCategory] = useState('');
  const local = accounts.find((account) => account.id === item.accountId);
  const candidates = transactions.filter((entry) => entryMatchesAccount(entry, item));
  return <div className="plaid-review-row"><div className="plaid-review-heading"><strong>{item.title}</strong><span>{item.date} · {formatCurrency(item.amount)} · {item.direction} · {item.pending ? 'Pending' : 'Posted'} · {local?.name || 'Map account first'}</span>{item.workflow === 'changed' && <span>Bank details changed; the existing ledger entry was preserved.</span>}{item.workflow === 'removed-linked' && <span>Plaid removed this item; your ledger entry was preserved.</span>}</div>
    {item.workflow !== 'removed-linked' && <div className="plaid-review-controls"><label>Match existing<select aria-label={`Match ${item.title}`} value={match} onChange={(event) => setMatch(event.target.value)}><option value="">Select transaction</option>{candidates.map((entry) => <option key={entry.id} value={entry.id}>{entry.date} · {entry.title} · {entry.status}</option>)}</select></label><button type="button" className="soft-button" disabled={busy || !item.accountId || !match} onClick={() => onResolve(item, { action:'match', transactionId:Number(match) })}>Match</button>
      <label>Category<input aria-label={`Category for ${item.title}`} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Optional" /></label><button type="button" className="soft-button" disabled={busy || !item.accountId} onClick={() => onResolve(item, { action:'create', category })}>Add transaction</button>
      <label>Transfer account<select aria-label={`Transfer account for ${item.title}`} value={otherAccount} onChange={(event) => setOtherAccount(event.target.value)}><option value="">Select account</option>{accounts.filter((account) => account.id !== item.accountId && account.trackingType !== 'loan').map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label><button type="button" className="soft-button" disabled={busy || !item.accountId || !otherAccount} onClick={() => onResolve(item, { action:'transfer', otherAccountId:Number(otherAccount) })}>Add transfer</button></div>}
    <button type="button" className="link-button" disabled={busy} onClick={() => onResolve(item, { action:'ignore' })}>{item.workflow === 'removed-linked' ? 'Keep ledger entry' : 'Ignore bank item'}</button>
  </div>;
}

export default function PlaidBankPanel({ householdId, accounts, transactions, onLedgerChange }) {
  const [state, setState] = useState(null); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const resumed = useRef(false);
  const refresh = useCallback(async () => { const result = await budgetApi.getPlaid(); setState(result); return result; }, []);
  useEffect(() => { let cancelled = false; budgetApi.getPlaid().then((result) => { if (!cancelled) setState(result); }).catch((error) => { if (!cancelled) setMessage(error.message); }); return () => { cancelled = true; }; }, [householdId]);
  const run = async (task, changedLedger = false) => {
    setBusy(true); setMessage('');
    try { const result = await task(); await refresh(); if (changedLedger) await onLedgerChange(); return result; }
    catch (error) { setMessage(error.message || 'Plaid request failed.'); return null; }
    finally { setBusy(false); }
  };
  const startLink = async (token, receivedRedirectUri) => {
    const plaid = await loadPlaidLink();
    if (!plaid?.create) throw new Error('Plaid Link is unavailable.');
    const handler = plaid.create({ token, ...(receivedRedirectUri ? { receivedRedirectUri } : {}),
      onSuccess: async (publicToken, metadata) => {
        try { await run(() => budgetApi.exchangePlaidToken({ publicToken, name: metadata.institution?.name || 'Plaid connection' })); }
        finally { sessionStorage.removeItem('cashmap.plaid.link'); if (receivedRedirectUri) window.history.replaceState({}, '', window.location.pathname); }
      },
      onExit: (error) => { if (error) setMessage(error.display_message || 'Plaid Link was closed.'); sessionStorage.removeItem('cashmap.plaid.link'); if (receivedRedirectUri) window.history.replaceState({}, '', window.location.pathname); },
    });
    handler.open();
  };
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('oauth_state_id') || resumed.current) return;
    resumed.current = true;
    try { const saved = JSON.parse(sessionStorage.getItem('cashmap.plaid.link') || 'null'); if (!saved || saved.householdId !== householdId) throw new Error('The Plaid Link session could not be restored. Start the connection again.'); startLink(saved.token, window.location.href).catch((error) => setMessage(error.message)); }
    catch (error) { setMessage(error.message); }
    // Resume only once on the OAuth return.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId]);
  const connect = () => run(async () => { const result = await budgetApi.createPlaidLinkToken(); sessionStorage.setItem('cashmap.plaid.link', JSON.stringify({ token:result.linkToken, householdId })); await startLink(result.linkToken); });
  const resolve = (item, payload) => run(() => budgetApi.resolvePlaidItem(item.connectionId, item.id, payload), true);
  const reviews = (state?.items || []).filter((item) => ['review', 'changed', 'removed-linked'].includes(item.workflow));
  return <section className="panel plaid-panel"><div className="panel-head"><div><div className="kicker">Bank connections</div><h2>Plaid</h2></div><span className="budget-mode-chip">{state?.environment === 'production' ? 'Production' : 'Sandbox'}</span></div>
    <p className="budget-help">Connect checking, savings, or credit-card accounts. New and uncertain activity is reviewed before it enters your ledger. An exact, unambiguous posted match can clear an existing entry.</p>
    {message && <p className="banner error" role="alert">{message}</p>}
    {state && !state.configured && <p className="inline-note">Plaid credentials and a stable encryption key must be configured on the server.</p>}
    {state?.environment === 'sandbox' && !state.enabled && <p className="inline-note">Sandbox is disabled for this database. Run the separate Sandbox instance described in the README to keep simulated transactions away from your real data.</p>}
    {state?.environment === 'production' && !state.enabled && <p className="inline-note">Production is disabled until the integration is reviewed and explicitly enabled on the server.</p>}
    <div className="form-actions"><button type="button" className="primary-button" disabled={busy || !state?.configured || !state?.enabled} onClick={connect}>Connect with Plaid</button><button type="button" className="soft-button" disabled={busy} onClick={() => run(refresh)}>Refresh</button></div>
    {(state?.connections || []).map((connection) => <div className="bank-connection" key={connection.id}><div className="bank-connection-head"><strong>{connection.name}</strong><span>{connection.disconnected ? 'Disconnected' : connection.lastSyncedAt ? `Synced ${connection.lastSyncedAt.slice(0, 10)}` : 'Not synced yet'}</span></div>
      {(connection.accounts || []).map((remote) => <label className="bank-account-map" key={remote.id}><span>{remote.name}{remote.mask ? ` · ${remote.mask}` : ''} ({remote.type})</span><select aria-label={`CashMap account for ${remote.name}`} value={connection.mappings?.[remote.id] || ''} disabled={busy || connection.disconnected} onChange={(event) => run(() => budgetApi.savePlaidMappings(connection.id, { ...connection.mappings, [remote.id]:event.target.value }))}><option value="">Choose account</option>{accounts.filter((account) => remote.type === 'credit' ? account.trackingType === 'credit' : (account.trackingType || 'cash') === 'cash').map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}</select></label>)}
      {!connection.disconnected && <div className="form-actions"><button type="button" className="soft-button" disabled={busy} onClick={() => run(() => budgetApi.refreshPlaidAccounts(connection.id))}>Refresh accounts</button><button type="button" className="soft-button" disabled={busy} onClick={() => run(() => budgetApi.syncPlaid(connection.id), true)}>Sync transactions</button><button type="button" className="soft-button danger-button" disabled={busy} onClick={() => { if (window.confirm('Disconnect this Plaid connection? Existing ledger entries will be preserved.')) run(() => budgetApi.disconnectPlaid(connection.id)); }}>Disconnect</button></div>}</div>)}
    {reviews.length > 0 && <div className="plaid-review-list"><h3>Review imported activity ({reviews.length})</h3><p className="budget-help">Pending items remain projected. Choose a transfer for card payments; match the other bank side to the same transfer when it arrives.</p>{reviews.map((item) => <ReviewRow key={item.id} item={item} accounts={accounts} transactions={transactions} busy={busy} onResolve={resolve} />)}</div>}
  </section>;
}
