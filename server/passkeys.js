import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { getUserById, saveUserPasskeys } from './db.js';

const ttl = 120000;
const cookie = 'passkeyAttempt';

export function installPasskeys(app, { db, requireAuth, setSessionCookie, secure }) {
  const configured = process.env.PASSKEY_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');
  const site = configured ? new URL(configured) : null;
  if (site && (site.origin !== configured || (site.protocol !== 'https:' && site.hostname !== 'localhost'))) {
    throw new Error('PASSKEY_ORIGIN must be an HTTPS origin without a trailing slash or path, or HTTP localhost.');
  }
  const rpID = site?.hostname;
  const pending = new Map();
  const base = '/api/auth/passkeys';
  app.get(base, (req, res) => res.json({ origin: site?.origin || null }));
  if (!site) return;

  function endpoint(handler) {
    return async (req, res) => {
      if (req.get('origin') !== site.origin) return res.status(403).json({ error: 'Invalid passkey origin.' });
      res.set('Cache-Control', 'no-store');
      try { await handler(req, res); }
      catch { res.status(400).json({ error: 'Could not verify this passkey. Try again or use your password.' }); }
    };
  }

  function begin(res, options, user = null) {
    for (const [key, attempt] of pending) if (attempt.expires <= Date.now()) pending.delete(key);
    if (pending.size >= 1000) return res.status(429).json({ error: 'Please retry in two minutes.' });
    const key = randomBytes(32).toString('base64url');
    pending.set(key, { challenge: options.challenge, expires: Date.now() + ttl, userId: user?.id,
      passwordHash: user?.password_hash, handle: options.user?.id });
    res.cookie(cookie, key, { httpOnly: true, sameSite: 'strict', secure, maxAge: ttl, path: base });
    res.json(options);
  }

  function consume(req) {
    const key = req.cookies[cookie];
    const attempt = pending.get(key);
    pending.delete(key);
    if (!attempt || attempt.expires <= Date.now() || attempt.userId !== req.user?.id) throw new Error('Expired challenge');
    return { response: req.body.response, expectedChallenge: attempt.challenge, expectedRPID: rpID,
      expectedOrigin: site.origin, requireUserVerification: true, attempt };
  }

  app.post(base + '/register/options', requireAuth, endpoint(async (req, res) => {
    const user = req.user;
    const password = req.body?.password;
    if (!user.password_hash || !password || !await bcrypt.compare(password, user.password_hash)) {
      return res.status(403).json({ error: 'Enter your current CashMap password to add a passkey.' });
    }
    const keys = user.passkeys || [];
    const options = await generateRegistrationOptions({
      rpName: 'CashMap', rpID, userName: user.username,
      userID: keys.length ? Buffer.from(keys[0].handle, 'base64url') : randomBytes(32),
      excludeCredentials: keys.map(({ id }) => ({ id })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    begin(res, options, user);
  }));

  app.post(base + '/register/verify', requireAuth, endpoint(async (req, res) => {
    const { attempt, ...options } = consume(req);
    const result = await verifyRegistrationResponse(options);
    const user = getUserById(db, attempt.userId);
    if (!result.verified || !user || user.disabled || user.password_hash !== attempt.passwordHash) throw new Error('Invalid registration');
    const { id, publicKey, counter } = result.registrationInfo.credential;
    if (db.state.users.some((u) => u.passkeys?.some((k) => k.id === id))) throw new Error('Duplicate passkey');
    const credential = { id, publicKey: Buffer.from(publicKey).toString('base64url'), counter, handle: attempt.handle };
    saveUserPasskeys(db, user.id, [...(user.passkeys || []), credential]);
    res.json({ ok: true });
  }));

  app.post(base + '/login/options', endpoint(async (req, res) => {
    begin(res, await generateAuthenticationOptions({ rpID, userVerification: 'required' }));
  }));
  app.post(base + '/login/verify', endpoint(async (req, res) => {
    const options = consume(req);
    const { id, response } = options.response;
    const owner = db.state.users.find((u) => !u.disabled && u.passkeys?.some((k) => k.id === id));
    const key = owner?.passkeys.find((k) => k.id === id);
    if (!key || response.userHandle !== key.handle) throw new Error('Unknown passkey');
    const result = await verifyAuthenticationResponse({
      ...options, credential: { id, publicKey: Buffer.from(key.publicKey, 'base64url'), counter: key.counter },
    });
    const user = getUserById(db, owner.id);
    const current = user?.passkeys?.find((k) => k.id === id);
    if (!result.verified || !current || user.disabled || current.counter !== key.counter || current.publicKey !== key.publicKey) throw new Error('Invalid assertion');
    const counter = result.authenticationInfo.newCounter;
    if (counter !== key.counter) saveUserPasskeys(db, user.id, user.passkeys.map((k) => k.id === id ? { ...k, counter } : k));
    setSessionCookie(res, user);
    res.json({ ok: true });
  }));
}
