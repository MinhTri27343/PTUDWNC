import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { config } from '../shared/config.js';
import { randomToken, sha256, signRequest } from '../shared/signing.js';
import { findUser, initializeUsers, issueRefreshToken, revokeFamily, rotateRefreshToken, verifyPassword, resetAuthStore } from './auth-store.js';

const REFRESH_COOKIE = 'refresh_token';
let lastInternalCall = null;
const accessToken = (userId) => jwt.sign({}, config.jwtSecret, { algorithm: 'HS256', subject: userId, issuer: config.issuer, audience: config.audience, expiresIn: config.accessTtlSeconds });
const authRequired = (req, res, next) => {
  const match = /^Bearer (.+)$/.exec(req.get('authorization') ?? '');
  if (!match) { console.warn('[order] rejected access JWT: missing bearer token'); return res.status(401).json({ error: 'unauthorized' }); }
  try { req.user = jwt.verify(match[1], config.jwtSecret, { algorithms: ['HS256'], issuer: config.issuer, audience: config.audience }); next(); }
  catch (error) { console.warn(`[order] rejected access JWT: ${error.message}`); return res.status(401).json({ error: 'unauthorized' }); }
};
const setRefresh = (res, token) => res.cookie(REFRESH_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: config.refreshTtlSeconds * 1000, path: '/' });
const isLoopback = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
const demoGuard = (req, res, next) => (!config.demoControls || !isLoopback(req.ip) ? res.sendStatus(404) : next());
const internalFetch = async ({ body, timestamp = String(Date.now()), nonce = randomToken(), signedBody = body }) => {
  const signature = signRequest({ method: 'POST', path: '/reservations', timestamp, nonce, rawBody: signedBody }, config.hmacSecret);
  const response = await fetch(`${config.inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-service-timestamp': timestamp, 'x-service-nonce': nonce, 'x-service-signature': signature }, body });
  return { status: response.status, body: await response.json(), timestamp, nonce };
};

export const orderApp = express();
orderApp.use(express.json()); orderApp.use(cookieParser());
orderApp.use(express.static('public'));
orderApp.get('/health', (req, res) => res.json({ ok: true }));
orderApp.get('/demo/internal-audit', (req, res) => {
  if (process.env.NODE_ENV !== 'demo') return res.sendStatus(404);
  res.json(lastInternalCall ?? { message: 'No internal request recorded yet.' });
});
orderApp.post('/demo/security-scenarios/:name', demoGuard, async (req, res, next) => {
  const body = JSON.stringify({ sku: 'SKU-RED-CHAIR', quantity: 1 });
  try {
    if (req.params.name === 'unsigned') {
      const response = await fetch(`${config.inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      return res.json({ scenario: 'unsigned request', expected: 401, actual: response.status, result: await response.json() });
    }
    if (req.params.name === 'tampered') {
      const result = await internalFetch({ body: JSON.stringify({ sku: 'SKU-RED-CHAIR', quantity: 2 }), signedBody: body });
      return res.json({ scenario: 'body changed after signing', expected: 401, actual: result.status, result: result.body });
    }
    if (req.params.name === 'stale') {
      const result = await internalFetch({ body, timestamp: String(Date.now() - config.timestampWindowMs - 1_000) });
      return res.json({ scenario: 'timestamp outside window', expected: 401, actual: result.status, result: result.body });
    }
    if (req.params.name === 'replay') {
      const timestamp = String(Date.now()); const nonce = randomToken();
      const first = await internalFetch({ body, timestamp, nonce }); const second = await internalFetch({ body, timestamp, nonce });
      return res.json({ scenario: 'same signed request replayed', expected: [201, 401], actual: [first.status, second.status], first: first.body, replay: second.body });
    }
    return res.status(400).json({ error: 'unknown demo scenario' });
  } catch (error) { next(error); }
});
orderApp.get('/demo/expired-access-token', demoGuard, (req, res) => res.json({ access_token: jwt.sign({}, config.jwtSecret, { algorithm: 'HS256', subject: 'u-demo', issuer: config.issuer, audience: config.audience, expiresIn: -1 }) }));
orderApp.post('/test/reset', (req, res) => { if (process.env.NODE_ENV !== 'test') return res.sendStatus(404); resetAuthStore(); res.sendStatus(204); });
orderApp.post('/login', async (req, res) => {
  const { username, password } = req.body ?? {}; const user = typeof username === 'string' ? findUser(username) : undefined;
  if (typeof password !== 'string' || !await verifyPassword(user, password)) { console.warn('[order] login rejected: invalid credentials'); return res.status(401).json({ error: 'invalid credentials' }); }
  const refresh = issueRefreshToken(user.id); setRefresh(res, refresh.raw); res.json({ access_token: accessToken(user.id), token_type: 'Bearer', expires_in: config.accessTtlSeconds });
});
orderApp.post('/refresh', (req, res) => {
  const rotated = rotateRefreshToken(req.cookies[REFRESH_COOKIE]);
  if (!rotated.ok) { console.warn(`[order] refresh rejected: ${rotated.reason}`); return res.status(401).json({ error: 'invalid refresh token' }); }
  setRefresh(res, rotated.raw); res.json({ access_token: accessToken(rotated.userId), token_type: 'Bearer', expires_in: config.accessTtlSeconds });
});
orderApp.post('/logout', (req, res) => { revokeFamily(req.cookies[REFRESH_COOKIE]); res.clearCookie(REFRESH_COOKIE, { httpOnly: true, sameSite: 'strict', path: '/' }); res.sendStatus(204); });
orderApp.post('/orders', authRequired, async (req, res, next) => {
  const body = JSON.stringify(req.body ?? {}); const timestamp = String(Date.now()); const nonce = randomToken();
  const signature = signRequest({ method: 'POST', path: '/reservations', timestamp, nonce, rawBody: body }, config.hmacSecret);
  lastInternalCall = { method: 'POST', path: '/reservations', timestamp, nonce, body_sha256: sha256(body), canonical_format: 'METHOD\\nPATH\\nTIMESTAMP\\nNONCE\\nSHA256_HEX(BODY_RAW)', signature_sent: true };
  try {
    const inventory = await fetch(`${config.inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-service-timestamp': timestamp, 'x-service-nonce': nonce, 'x-service-signature': signature }, body });
    const data = await inventory.json();
    if (inventory.status === 409) return res.status(409).json(data);
    if (!inventory.ok) throw new Error(`Inventory returned ${inventory.status}`);
    res.status(201).json({ order: { id: `o-${Date.now()}`, user_id: req.user.sub, reservation_id: data.reservation.id, sku: req.body.sku, quantity: req.body.quantity } });
  } catch (error) { next(error); }
});
orderApp.use((error, req, res, next) => { console.error('[order] internal error', error.message); res.status(502).json({ error: 'inventory unavailable' }); });
export const ready = initializeUsers();
