import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import jwt from 'jsonwebtoken';
import { config } from '../src/shared/config.js';
import { signRequest, randomToken } from '../src/shared/signing.js';

const inventoryPort = 3101;
const orderPort = 3100;
const inventoryUrl = `http://127.0.0.1:${inventoryPort}`;
const orderUrl = `http://127.0.0.1:${orderPort}`;
const evidence = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const record = (name, status) => { evidence.push({ name, status }); assert.ok(status >= 200 && status < 300, `${name}: got ${status}`); };
const start = (file, env) => {
  const child = spawn(process.execPath, [file], { env: { ...process.env, ...env, NODE_ENV: 'test', ORDER_PORT: String(orderPort), INVENTORY_PORT: String(inventoryPort), INVENTORY_URL: inventoryUrl }, stdio: 'pipe' });
  child.stderr.on('data', (chunk) => process.stderr.write(chunk)); return child;
};
const stop = (child) => child?.kill('SIGTERM');
async function healthy(url) { for (let i = 0; i < 60; i++) { try { if ((await fetch(`${url}/health`)).ok) return; } catch {} await sleep(100); } throw new Error(`health check failed: ${url}`); }
const cookieOf = (response) => (response.headers.get('set-cookie') ?? '').split(';')[0];
const callInventory = async ({ body = '{"sku":"SKU-RED-CHAIR","quantity":1}', timestamp = String(Date.now()), nonce = randomToken(), signatureBody = body, signature = null } = {}) => {
  const signed = signature ?? signRequest({ method: 'POST', path: '/reservations', timestamp, nonce, rawBody: signatureBody }, config.hmacSecret);
  return fetch(`${inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-service-timestamp': timestamp, 'x-service-nonce': nonce, 'x-service-signature': signed }, body });
};

let inventory;
let order;
try {
  // 1) Baseline deliberately allows the direct request; this documents the original vulnerability.
  inventory = start('src/inventory/server.js', { INVENTORY_REQUIRE_SIGNATURE: 'false' }); await healthy(inventoryUrl);
  assert.equal((await (await fetch(`${inventoryUrl}/reservations/count`)).json()).count, 0);
  const baseline = await fetch(`${inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sku":"SKU-RED-CHAIR","quantity":1}' });
  record('baseline_direct_inventory_request_was_accepted', baseline.status);
  assert.equal((await (await fetch(`${inventoryUrl}/reservations/count`)).json()).count, 1);
  stop(inventory); await sleep(200);

  // 2) Secured Inventory rejects attacks and accepts one correctly signed request.
  inventory = start('src/inventory/server.js', { INVENTORY_REQUIRE_SIGNATURE: 'true' }); await healthy(inventoryUrl);
  assert.equal((await (await fetch(`${inventoryUrl}/reservations/count`)).json()).count, 0);
  let response = await fetch(`${inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sku":"SKU-RED-CHAIR","quantity":1}' }); assert.equal(response.status, 401); evidence.push({ name: 'missing_signature_rejected', status: response.status });
  const raw = '{"sku":"SKU-RED-CHAIR","quantity":1}'; const nonce = randomToken(); const timestamp = String(Date.now());
  response = await callInventory({ body: raw, timestamp, nonce }); record('valid_signed_inventory_request', response.status);
  response = await callInventory({ body: raw, timestamp, nonce }); assert.equal(response.status, 401); evidence.push({ name: 'replay_rejected', status: response.status });
  response = await callInventory({ body: '{"sku":"SKU-RED-CHAIR","quantity":2}', signatureBody: raw }); assert.equal(response.status, 401); evidence.push({ name: 'tampered_body_rejected', status: response.status });
  const oldTimestamp = String(Date.now() - config.timestampWindowMs - 1_000);
  response = await callInventory({ timestamp: oldTimestamp }); assert.equal(response.status, 401); evidence.push({ name: 'stale_timestamp_rejected', status: response.status });
  assert.equal((await (await fetch(`${inventoryUrl}/reservations/count`)).json()).count, 1);
  response = await fetch(`${inventoryUrl}/demo/baseline-mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"enabled":true}' }); record('ui_baseline_mode_can_be_enabled_locally', response.status);
  response = await fetch(`${inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw }); record('ui_baseline_direct_request_is_accepted', response.status);
  response = await fetch(`${inventoryUrl}/demo/baseline-mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"enabled":false}' }); record('ui_protection_can_be_restored_locally', response.status);
  response = await fetch(`${inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw }); assert.equal(response.status, 401); evidence.push({ name: 'ui_direct_request_rejected_after_protection_restore', status: response.status });

  // 3) Browser/user authentication and service-to-service order flow.
  order = start('src/order/server.js', { INVENTORY_REQUIRE_SIGNATURE: 'true' }); await healthy(orderUrl);
  response = await fetch(`${orderUrl}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw }); assert.equal(response.status, 401); evidence.push({ name: 'missing_access_jwt_rejected', status: response.status });
  response = await fetch(`${orderUrl}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"username":"demo","password":"wrong"}' }); assert.equal(response.status, 401); evidence.push({ name: 'bad_login_rejected', status: response.status });
  response = await fetch(`${orderUrl}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"username":"demo","password":"demo-password"}' }); record('login_issues_access_jwt', response.status); const login = await response.json(); const refreshA = cookieOf(response);
  response = await fetch(`${orderUrl}/orders`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${login.access_token}` }, body: '{"sku":"SKU-BLUE-LAMP","quantity":1}' }); record('order_with_valid_jwt_and_internal_signature', response.status);
  const forged = jwt.sign({}, 'not-the-jwt-secret', { algorithm: 'HS256', subject: 'u-demo', issuer: config.issuer, audience: config.audience });
  response = await fetch(`${orderUrl}/orders`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${forged}` }, body: raw }); assert.equal(response.status, 401); evidence.push({ name: 'bad_jwt_signature_rejected', status: response.status });
  const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"u-demo"}').toString('base64url')}.`;
  response = await fetch(`${orderUrl}/orders`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${none}` }, body: raw }); assert.equal(response.status, 401); evidence.push({ name: 'alg_none_rejected', status: response.status });
  const expired = jwt.sign({}, config.jwtSecret, { algorithm: 'HS256', subject: 'u-demo', issuer: config.issuer, audience: config.audience, expiresIn: -1 });
  response = await fetch(`${orderUrl}/orders`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${expired}` }, body: raw }); assert.equal(response.status, 401); evidence.push({ name: 'expired_jwt_rejected', status: response.status });

  response = await fetch(`${orderUrl}/refresh`, { method: 'POST', headers: { cookie: refreshA } }); record('refresh_rotates_token', response.status); const refreshB = cookieOf(response);
  response = await fetch(`${orderUrl}/refresh`, { method: 'POST', headers: { cookie: refreshA } }); assert.equal(response.status, 401); evidence.push({ name: 'reused_refresh_revokes_family', status: response.status });
  response = await fetch(`${orderUrl}/refresh`, { method: 'POST', headers: { cookie: refreshB } }); assert.equal(response.status, 401); evidence.push({ name: 'replacement_refresh_rejected_after_reuse', status: response.status });
  response = await fetch(`${orderUrl}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"username":"demo","password":"demo-password"}' }); const refreshC = cookieOf(response);
  response = await fetch(`${orderUrl}/logout`, { method: 'POST', headers: { cookie: refreshC } }); assert.equal(response.status, 204); evidence.push({ name: 'logout_revokes_refresh_family', status: response.status });
  response = await fetch(`${orderUrl}/refresh`, { method: 'POST', headers: { cookie: refreshC } }); assert.equal(response.status, 401); evidence.push({ name: 'refresh_after_logout_rejected', status: response.status });
  console.log(JSON.stringify({ result: 'pass', evidence }, null, 2));
} finally { stop(order); stop(inventory); }
