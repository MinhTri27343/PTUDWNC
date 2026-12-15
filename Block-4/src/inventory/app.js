import express from 'express';
import { config } from '../shared/config.js';
import { signRequest, sameSignature } from '../shared/signing.js';

const stock = new Map([
  ['SKU-RED-CHAIR', 5],
  ['SKU-BLUE-LAMP', 1]
]);
const reservations = [];
const seenNonces = new Map();
let signatureRequired = config.requireSignature;
const logReject = (reason) => console.warn(`[inventory] rejected internal request: ${reason}`);

function rawBodySaver(req, res, buffer) { req.rawBody = buffer.toString('utf8'); }

function requireServiceSignature(req, res, next) {
  if (!signatureRequired) return next();
  const timestamp = req.get('x-service-timestamp');
  const nonce = req.get('x-service-nonce');
  const signature = req.get('x-service-signature');
  const now = Date.now();
  for (const [storedNonce, expiry] of seenNonces) if (expiry <= now) seenNonces.delete(storedNonce);
  if (!timestamp || !nonce || !signature) { logReject('missing signing header'); return res.status(401).json({ error: 'unauthenticated' }); }
  const timestampNumber = Number(timestamp);
  if (!Number.isSafeInteger(timestampNumber) || Math.abs(now - timestampNumber) > config.timestampWindowMs) {
    logReject('timestamp outside window'); return res.status(401).json({ error: 'unauthenticated' });
  }
  if (seenNonces.has(nonce)) { logReject('replayed nonce'); return res.status(401).json({ error: 'unauthenticated' }); }
  const expected = signRequest({ method: req.method, path: req.path, timestamp, nonce, rawBody: req.rawBody }, config.hmacSecret);
  if (!sameSignature(signature, expected)) { logReject('invalid signature'); return res.status(401).json({ error: 'unauthenticated' }); }
  seenNonces.set(nonce, now + config.nonceTtlMs);
  next();
}

export const inventoryApp = express();
inventoryApp.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
inventoryApp.use(express.json({ verify: rawBodySaver }));
inventoryApp.get('/health', (req, res) => res.json({ ok: true }));
inventoryApp.get('/reservations/count', (req, res) => res.json({ count: reservations.length }));
inventoryApp.post('/demo/baseline-mode', (req, res) => {
  const loopback = req.ip === '127.0.0.1' || req.ip === '::1' || req.ip === '::ffff:127.0.0.1';
  if (!config.demoControls || !loopback || typeof req.body?.enabled !== 'boolean') return res.sendStatus(404);
  signatureRequired = !req.body.enabled;
  seenNonces.clear();
  console.warn(`[inventory] demo mode: signature verification ${signatureRequired ? 'enabled' : 'disabled'}`);
  res.json({ baseline_mode: req.body.enabled, signature_verification: signatureRequired });
});
inventoryApp.post('/test/reset', (req, res) => {
  if (process.env.NODE_ENV !== 'test') return res.sendStatus(404);
  reservations.length = 0; stock.set('SKU-RED-CHAIR', 5); stock.set('SKU-BLUE-LAMP', 1); seenNonces.clear(); signatureRequired = config.requireSignature; res.sendStatus(204);
});
inventoryApp.post('/reservations', requireServiceSignature, (req, res) => {
  const { sku, quantity } = req.body ?? {};
  if (!Number.isInteger(quantity) || quantity < 1 || typeof sku !== 'string') return res.status(400).json({ error: 'invalid reservation' });
  const available = stock.get(sku) ?? 0;
  if (available < quantity) { console.warn('[inventory] reservation rejected: insufficient stock'); return res.status(409).json({ error: 'insufficient stock' }); }
  stock.set(sku, available - quantity);
  const reservation = { id: `r-${reservations.length + 1}`, sku, quantity };
  reservations.push(reservation);
  res.status(201).json({ reservation });
});
