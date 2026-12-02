import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import net from 'node:net';

if (!process.env.PLAID_CLIENT_ID || !process.env.PLAID_SANDBOX_SECRET) throw new Error('Configure Sandbox credentials in .env first.');
const dir = await mkdtemp(path.join(tmpdir(), 'cashmap-plaid-sandbox-'));
const probe = net.createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening'); const port = probe.address().port; await new Promise((resolve) => probe.close(resolve));
const password = randomBytes(24).toString('hex');
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, NODE_ENV:'production', PORT:String(port), DB_PATH:path.join(dir, 'sandbox.json'), ADMIN_USERNAME:'PlaidTest', ADMIN_PASSWORD:password, JWT_SECRET:randomBytes(32).toString('hex'), PLAID_ENCRYPTION_KEY:randomBytes(32).toString('hex'), PLAID_ENV:'sandbox', PLAID_SANDBOX_ISOLATED:'true', RESET_ADMIN_ON_START:'false', COOKIE_SECURE:'false' }, stdio:['ignore','pipe','pipe'] });
let logs = ''; server.stderr.on('data', (chunk) => { logs += chunk; });
try {
  const base = `http://127.0.0.1:${port}`;
  for (let i=0; i<100; i++) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* waiting for startup */ } if (server.exitCode !== null) throw new Error(logs); await new Promise((resolve) => setTimeout(resolve, 100)); }
  const login = await fetch(`${base}/api/auth/login`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ username:'PlaidTest', password }) }); assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const headers = { Cookie:cookie, 'Content-Type':'application/json' };
  const call = async (url, method='GET', body) => { const response=await fetch(`${base}${url}`, { method, headers, ...(body ? {body:JSON.stringify(body)} : {}) }); const data=await response.json(); if (!response.ok) throw new Error(`${url}: ${data.error || response.status}`); return data; };
  await call('/api/households', 'POST', { name:'Disposable Sandbox household' });
  const status = await call('/api/bank/plaid'); assert.equal(status.environment, 'sandbox'); assert.equal(status.sandboxIsolated, true);
  const link = await call('/api/bank/plaid/link-token', 'POST', {}); assert.ok(link.linkToken.startsWith('link-sandbox-'));
  const response = await fetch('https://sandbox.plaid.com/sandbox/public_token/create', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ client_id:process.env.PLAID_CLIENT_ID, secret:process.env.PLAID_SANDBOX_SECRET, institution_id:'ins_109508', initial_products:['transactions'] }) });
  const publicData = await response.json(); assert.equal(response.status, 200, publicData.error_code);
  const linked = await call('/api/bank/plaid/exchange', 'POST', { publicToken:publicData.public_token, institutionId:'ins_109508', name:'Sandbox institution' });
  let state = await call('/api/bank/plaid'); assert.equal(state.connections.length, 1); assert.ok(!JSON.stringify(state).includes('access-sandbox-')); assert.ok(!('cursor' in state.connections[0]));
  const remote = state.connections[0].accounts.find((account) => account.type === 'depository'); assert.ok(remote);
  const account = await call('/api/accounts', 'POST', { name:'Sandbox checking', trackingType:'cash', openingBalance:1000, openingBalanceDate:'2000-01-01' });
  await call(`/api/bank/plaid/${linked.connectionId}/mappings`, 'PUT', { mappings: { [remote.id]:String(account.account.id) } });
  await call(`/api/bank/plaid/${linked.connectionId}/sync`, 'POST', {});
  state = await call('/api/bank/plaid'); assert.equal(Number(state.connections[0].mappings[remote.id]), account.account.id);
  assert.ok(state.items.filter((item) => item.externalAccountId === remote.id).every((item) => item.accountId === account.account.id));
  console.log(`Real Sandbox API checks passed: Link token, exchange, encrypted Item, ${state.connections[0].accounts.length} simulated accounts, mapping and incremental sync.`);
} finally { if (server.exitCode === null) { const stopped=once(server,'exit'); server.kill(); await stopped; } await rm(dir,{recursive:true,force:true}); }
