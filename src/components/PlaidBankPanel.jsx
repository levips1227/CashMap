import { useCallback, useEffect, useRef, useState } from 'react';
import { budgetApi } from '../api';
import { useActionFeedback } from './useActionFeedback';

let linkScriptPromise;
function loadPlaidLink() {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  if (!linkScriptPromise) linkScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'; script.async = true;
    script.onload = () => resolve(window.Plaid); script.onerror = () => { linkScriptPromise = null; script.remove(); reject(new Error('Could not load Plaid Link.')); }; document.head.appendChild(script);
  });
  return linkScriptPromise;
}
export default function PlaidBankPanel({ preview = false, householdId, accounts, selectedAccount, onCreateAccount, plaidState, connectRequest, onConnectHandled, onLedgerChange, onPlaidChange }) {
  const { confirm } = useActionFeedback();
  const [state, setState] = useState(null); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const resumed = useRef(false);
  const refresh = useCallback(async () => { const result = await budgetApi.getPlaid(); setState(result); onPlaidChange(result); return result; }, [onPlaidChange]);
  useEffect(() => { if (preview) return; let cancelled = false; budgetApi.getPlaid().then((result) => { if (!cancelled) setState(result); }).catch((error) => { if (!cancelled) setMessage(error.message); }); return () => { cancelled = true; }; }, [householdId, preview]);
  useEffect(() => { if (plaidState) setState(plaidState); }, [plaidState]);
  const run = async (task, changedLedger = false) => {
    setBusy(true); setMessage('');
    try { const result = await task(); await refresh(); if (changedLedger) await onLedgerChange(); return result; }
    catch (error) { setMessage(error.message || 'Plaid request failed.'); try { await refresh(); if (changedLedger) await onLedgerChange(); } catch { /* Preserve the original error; refresh can be retried. */ } return null; }
    finally { setBusy(false); }
  };
  const startLink = async (token, receivedRedirectUri) => {
    const plaid = await loadPlaidLink();
    if (!plaid?.create) throw new Error('Plaid Link is unavailable.');
    const handler = plaid.create({ token, ...(receivedRedirectUri ? { receivedRedirectUri } : {}),
      onSuccess: async (publicToken, metadata) => {
        try { await run(() => budgetApi.exchangePlaidToken({ publicToken, institutionId: metadata.institution?.institution_id || '', name: metadata.institution?.name || 'Plaid connection' })); }
        finally { sessionStorage.removeItem('cashmap.plaid.link'); if (receivedRedirectUri) window.history.replaceState({}, '', window.location.pathname); }
      },
      onExit: (error) => { if (error) setMessage(error.display_message || 'Plaid Link was closed.'); sessionStorage.removeItem('cashmap.plaid.link'); if (receivedRedirectUri) window.history.replaceState({}, '', window.location.pathname); },
    });
    handler.open();
  };
  useEffect(() => {
    if (preview) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('oauth_state_id') || resumed.current) return;
    resumed.current = true;
    try { const saved = JSON.parse(sessionStorage.getItem('cashmap.plaid.link') || 'null'); if (!saved || saved.householdId !== householdId) throw new Error('The Plaid Link session could not be restored. Start the connection again.'); startLink(saved.token, window.location.href).catch((error) => setMessage(error.message)); }
    catch (error) { setMessage(error.message); }
    // Resume only once on the OAuth return.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId, preview]);
  const connect = () => run(async () => { const result = await budgetApi.createPlaidLinkToken(); sessionStorage.setItem('cashmap.plaid.link', JSON.stringify({ token:result.linkToken, householdId })); await startLink(result.linkToken); });
  useEffect(() => {
    if (preview || !connectRequest || !state) return;
    onConnectHandled();
    if (state.configured && state.enabled) connect();
    else setMessage('Plaid is unavailable until the server configuration and environment are enabled.');
    // The request is consumed once after the connection state loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectRequest, state, preview]);
  return <section className="panel plaid-panel"><div className="panel-head"><div><div className="kicker">Bank connections</div><h2>Plaid</h2></div><span className="budget-mode-chip">{state?.environment === 'production' ? 'Production' : 'Sandbox'}</span></div>
    <p className="budget-help">Connect checking, savings, or credit-card accounts. Bank activity is reviewed before it is matched to or added to your ledger.</p>
    <p className="budget-help">Mapped accounts automatically get transactions once per Eastern-time day when an editable household is first opened. New transactions go to Review Transactions. Use Get transactions to check again manually. Both checks retrieve what Plaid has already collected; your bank may not have supplied the newest activity yet.</p>
    <p className="budget-help">Update account list checks Plaid for linked accounts; it does not import transactions. Reload display only refreshes the connection information already in CashMap.</p>
    {selectedAccount && <p className="inline-note">Selected CashMap account: <strong>{selectedAccount.name}</strong>. Connect your bank, then select this account in the matching bank account’s dropdown, or create a separate CashMap account from a bank account below.</p>}
    {message && <p className="banner error" role="alert">{message}</p>}
    {state && !state.configured && <p className="inline-note">Plaid credentials and a stable encryption key must be configured on the server.</p>}
    {state?.environment === 'sandbox' && !state.enabled && <p className="inline-note">Sandbox is disabled for this database. Run the separate Sandbox instance described in the README to keep simulated transactions away from your real data.</p>}
    {state?.environment === 'production' && !state.enabled && <p className="inline-note">Production is disabled until the integration is reviewed and explicitly enabled on the server.</p>}
    <div className="form-actions"><button type="button" className="primary-button" disabled={busy || !state?.configured || !state?.enabled} onClick={connect}>Connect or add account with Plaid</button><button type="button" className="soft-button" disabled={busy} onClick={() => run(async () => {})}>Reload display</button></div>
    {(state?.connections || []).map((connection) => <div className="bank-connection" key={connection.id}><div className="bank-connection-head"><strong>{connection.name}</strong><span>{connection.disconnected ? 'Disconnected' : connection.lastSyncedAt ? `Checked Plaid ${connection.lastSyncedAt.slice(0, 10)}` : 'Not synced yet'}</span></div>
      {(connection.accounts || []).map((remote) => <div className="bank-account-map" key={remote.id}><span>{remote.name}{remote.mask ? ` · ${remote.mask}` : ''} ({remote.type})</span><div className="bank-map-actions"><select aria-label={`CashMap account for ${remote.name}`} value={connection.mappings?.[remote.id] || ''} disabled={busy || connection.disconnected} onChange={(event) => run(() => budgetApi.savePlaidMappings(connection.id, { ...connection.mappings, [remote.id]:event.target.value }))}><option value="">Choose account</option>{accounts.filter((account) => remote.type === 'credit' ? account.trackingType === 'credit' : (account.trackingType || 'cash') === 'cash').map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}</select>{!connection.mappings?.[remote.id] && !connection.disconnected && <button type="button" className="soft-button" disabled={busy} onClick={() => onCreateAccount(connection, remote)}>Add account</button>}</div></div>)}
      {connection.lastAutoSyncError && <p className="banner error" role="alert">{connection.lastAutoSyncError}</p>}
      {!connection.disconnected && <div className="form-actions"><button type="button" className="soft-button" disabled={busy} onClick={() => run(() => budgetApi.refreshPlaidAccounts(connection.id))}>Update account list</button><button type="button" className="soft-button" disabled={busy || !Object.values(connection.mappings || {}).some(Boolean)} onClick={() => run(() => budgetApi.syncPlaid(connection.id), true)}>Get transactions</button><button type="button" className="soft-button danger-button" disabled={busy} onClick={async () => { if (await confirm({ title: 'Disconnect this Plaid connection?', message: 'This connection will stop importing activity. Existing ledger entries will be kept.', confirmLabel: 'Disconnect', danger: true })) run(() => budgetApi.disconnectPlaid(connection.id)); }}>Disconnect</button></div>}</div>)}
  </section>;
}
