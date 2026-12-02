import crypto from 'node:crypto';

const hosts = { sandbox: 'https://sandbox.plaid.com', production: 'https://production.plaid.com' };
export function plaidConfig(env = process.env) {
  const environment = String(env.PLAID_ENV || 'sandbox').toLowerCase();
  if (!hosts[environment]) throw new Error('PLAID_ENV must be sandbox or production.');
  const secret = environment === 'sandbox' ? env.PLAID_SANDBOX_SECRET : env.PLAID_PRODUCTION_SECRET;
  return { environment, clientId: env.PLAID_CLIENT_ID || '', secret: secret || '', key: env.PLAID_ENCRYPTION_KEY || '', redirectUri: env.PLAID_REDIRECT_URI || '' };
}
export function ensurePlaidConfigured(config) {
  if (!config.clientId || !config.secret) throw new Error(`Plaid ${config.environment} credentials are not configured on the server.`);
  if (config.key.length < 32) throw new Error('PLAID_ENCRYPTION_KEY must be a stable secret of at least 32 characters.');
}
export function encryptPlaidToken(token, config) {
  ensurePlaidConfigured(config);
  const key = crypto.createHash('sha256').update(config.key).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${encrypted.toString('base64')}`;
}
export function decryptPlaidToken(value, config) {
  ensurePlaidConfigured(config);
  const [iv, tag, data] = String(value || '').split('.');
  if (!iv || !tag || !data) throw new Error('Plaid connection credentials are unavailable.');
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', crypto.createHash('sha256').update(config.key).digest(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch { throw new Error('Plaid connection credentials could not be decrypted. Check the server encryption key.'); }
}
export async function plaidRequest(config, endpoint, payload, fetchImpl = fetch) {
  ensurePlaidConfigured(config);
  let response;
  try {
    response = await fetchImpl(`${hosts[config.environment]}${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: config.clientId, secret: config.secret, ...payload }), redirect: 'error', signal: AbortSignal.timeout(30000) });
  } catch { throw new Error('Could not reach Plaid. Check your network connection and try again.'); }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(`Plaid request failed (${body.error_code || response.status}).`); error.code = body.error_code; throw error; }
  return body;
}
export async function readPlaidUpdates(config, accessToken, initialCursor, request = plaidRequest, accountId = null) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let cursor = initialCursor || '';
    const result = { added: [], modified: [], removed: [], cursor };
    try {
      for (let page = 0; page < 100; page += 1) {
        const response = await request(config, '/transactions/sync', { access_token: accessToken, ...(cursor ? { cursor } : {}), count: 500, ...(accountId ? { options:{ account_id:accountId } } : {}) });
        result.added.push(...(response.added || [])); result.modified.push(...(response.modified || [])); result.removed.push(...(response.removed || []));
        cursor = response.next_cursor; result.cursor = cursor;
        if (!response.has_more) return result;
      }
      throw new Error('Plaid returned too many transaction pages. No updates were applied.');
    } catch (error) {
      if (error.code !== 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' || attempt === 2) throw error;
    }
  }
  throw new Error('Plaid sync could not be completed.');
}
