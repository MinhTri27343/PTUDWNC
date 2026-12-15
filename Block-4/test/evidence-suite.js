import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { signRequest, randomToken } from '../src/shared/signing.js';

const inventoryUrl = 'http://127.0.0.1:3301';
const orderUrl = 'http://127.0.0.1:3300';
const secret = randomBytes(32).toString('hex');
const jwtSecret = randomBytes(32).toString('hex');
const temp = await mkdtemp(path.join(tmpdir(), 'block4-evidence-'));
const children = new Set(); const logs = []; const cases = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function start(service, extra = {}) {
  const child = spawn(process.execPath, [`src/${service}/server.js`], { env: { ...process.env, NODE_ENV: 'test', INTERNAL_HMAC_SECRET: secret, JWT_SECRET: jwtSecret, ORDER_PORT: '3300', INVENTORY_PORT: '3301', INVENTORY_URL: inventoryUrl, ACCESS_TTL_SECONDS: '120', TIMESTAMP_WINDOW_MS: '60000', NONCE_TTL_MS: '120000', DEMO_CONTROLS: 'false', REFRESH_STORE_PATH: path.join(temp, 'refresh.json'), INVENTORY_REQUIRE_SIGNATURE: 'true', ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child); child.on('error', error => logs.push(error.message));
  child.stderr.on('data', chunk => { logs.push(...chunk.toString().trim().split('\n')); });
  let stdout = ''; child.stdout.on('data', chunk => { stdout += chunk; });
  for (let i = 0; i < 100; i++) {
    if (stdout.includes('listening')) return child;
    if (child.exitCode !== null) throw new Error(`${service} exited: ${logs.join('\n')}`);
    await sleep(50);
  }
  throw new Error(`${service} did not start (check ports 3300/3301)`);
}
async function stop(child) { if (!child || child.exitCode !== null) return; const done = once(child, 'exit'); child.kill(); await done; children.delete(child); }
const count = async () => (await (await fetch(`${inventoryUrl}/reservations/count`)).json()).count;
const raw = JSON.stringify({ sku: 'SKU-RED-CHAIR', quantity: 1 });
const cookie = response => response.headers.get('set-cookie').split(';')[0];
function signed(body = raw, changes = {}) {
  const timestamp = String(Date.now()); const nonce = randomToken();
  return { method: 'POST', headers: { 'content-type': 'application/json', 'x-service-timestamp': timestamp, 'x-service-nonce': nonce, 'x-service-signature': signRequest({ method: 'POST', path: '/reservations', timestamp, nonce, rawBody: body }, secret) }, body, ...changes };
}
const post = (body = raw, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
const safe = value => JSON.parse(JSON.stringify(value, (key, entry) => /^(authorization|cookie|password|access_token|x-service-signature)$/i.test(key) ? '[REDACTED]' : entry));
async function check(name, url, options, expected, metadata = {}) {
  const before = await count(); const logStart = logs.length; const at = new Date().toISOString();
  const response = await fetch(url, options); const text = await response.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  await sleep(30);
  const after = await count();
  // Client-side evidence metadata only; API validation still happens via jwt.verify.
  const clientToken = body?.access_token ?? options?.headers?.authorization?.slice(7);
  const exp = metadata.exp ?? (clientToken ? jwt.decode(clientToken)?.exp : undefined);
  const row = { name, at, request: { method: options?.method ?? 'GET', url, headers: safe(options?.headers ?? {}), body: options?.body ? safe(JSON.parse(options.body)) : null }, expected_status: expected, actual_status: response.status, response: safe(body), reservations_before: before, reservations_after: after, server_log: logs.slice(logStart), ...metadata, ...(exp ? { exp, exp_utc: new Date(exp * 1000).toISOString() } : {}), pass: response.status === expected };
  cases.push(row); console.log(`${row.pass ? 'PASS' : 'FAIL'} ${name}: HTTP ${response.status}; reservations ${before} → ${after}`);
  if (expected >= 400) assert.equal(after, before, `${name}: rejected request changed inventory`);
  if (expected === 201) assert.equal(after, before + 1, `${name}: valid reservation must be created exactly once`);
  if (expected >= 400) assert.ok(row.server_log.length > 0, `${name}: missing rejection log`);
  assert.equal(response.status, expected, name);
  return { response, body };
}
let inventory; let order; let failure;
try {
  inventory = await start('inventory', { INVENTORY_REQUIRE_SIGNATURE: 'false' });
  await check('baseline_unsigned_bypass', `${inventoryUrl}/reservations`, post(), 201);
  await stop(inventory);
  inventory = await start('inventory'); order = await start('order');
  await check('missing_signature', `${inventoryUrl}/reservations`, post(), 401);
  const wrong = signed(); wrong.headers['x-service-signature'] = randomToken();
  await check('wrong_signature', `${inventoryUrl}/reservations`, wrong, 401);
  const tampered = signed(); tampered.body = JSON.stringify({ sku: 'SKU-RED-CHAIR', quantity: 2 });
  await check('body_tampered_after_signing', `${inventoryUrl}/reservations`, tampered, 401);
  const stale = signed(); stale.headers['x-service-timestamp'] = String(Date.now() - 61000);
  stale.headers['x-service-signature'] = signRequest({ method: 'POST', path: '/reservations', timestamp: stale.headers['x-service-timestamp'], nonce: stale.headers['x-service-nonce'], rawBody: raw }, secret);
  await check('timestamp_outside_window', `${inventoryUrl}/reservations`, stale, 401);
  const valid = signed();
  await check('valid_signed_once', `${inventoryUrl}/reservations`, valid, 201);
  await check('replay_same_signed_request', `${inventoryUrl}/reservations`, valid, 401);
  await check('missing_jwt', `${orderUrl}/orders`, post(), 401);
  await check('wrong_password', `${orderUrl}/login`, post(JSON.stringify({ username: 'demo', password: 'wrong' })), 401);
  await check('unknown_user', `${orderUrl}/login`, post(JSON.stringify({ username: 'missing', password: 'wrong' })), 401);
  const a = await check('login', `${orderUrl}/login`, post(JSON.stringify({ username: 'demo', password: 'demo-password' })), 200);
  const tokenA = a.body.access_token; const expA = jwt.decode(tokenA).exp;
  const auth = { authorization: `Bearer ${tokenA}` };
  await check('order_enough_stock', `${orderUrl}/orders`, post(raw, auth), 201, { token_label: 'Access A', exp: expA, exp_utc: new Date(expA * 1000).toISOString() });
  await check('order_insufficient_stock', `${orderUrl}/orders`, post(JSON.stringify({ sku: 'SKU-RED-CHAIR', quantity: 999 }), auth), 409);
  const claims = { algorithm: 'HS256', subject: 'u-demo', issuer: 'block4-order-api', audience: 'block4-browser', expiresIn: 120 };
  const forged = jwt.sign({}, randomToken(), claims);
  await check('jwt_wrong_signature', `${orderUrl}/orders`, post(raw, { authorization: `Bearer ${forged}` }), 401, { token_label: 'Forged B', exp: jwt.decode(forged).exp });
  const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'u-demo', exp: expA })).toString('base64url')}.`;
  await check('jwt_alg_none', `${orderUrl}/orders`, post(raw, { authorization: `Bearer ${none}` }), 401, { token_label: 'Unsigned C', exp: expA });
  for (const [field, label] of [['issuer', 'wrong_issuer'], ['audience', 'wrong_audience']]) {
    const token = jwt.sign({}, jwtSecret, { ...claims, [field]: 'incorrect' });
    await check(label, `${orderUrl}/orders`, post(raw, { authorization: `Bearer ${token}` }), 401, { exp: jwt.decode(token).exp });
  }
  const refreshA = cookie(a.response);
  const b = await check('refresh_rotation', `${orderUrl}/refresh`, post('{}', { cookie: refreshA }), 200);
  await check('refresh_reuse_A', `${orderUrl}/refresh`, post('{}', { cookie: refreshA }), 401);
  await check('refresh_family_B_revoked', `${orderUrl}/refresh`, post('{}', { cookie: cookie(b.response) }), 401);
  const c = await check('new_login_before_logout', `${orderUrl}/login`, post(JSON.stringify({ username: 'demo', password: 'demo-password' })), 200);
  const cToken = c.body.access_token; const cExp = jwt.decode(cToken).exp;
  await check('logout', `${orderUrl}/logout`, post('{}', { cookie: cookie(c.response) }), 204);
  await check('refresh_after_logout', `${orderUrl}/refresh`, post('{}', { cookie: cookie(c.response) }), 401);
  await check('unexpired_access_after_logout_still_accepted', `${orderUrl}/orders`, post(raw, { authorization: `Bearer ${cToken}` }), 201, { token_label: 'Access D', exp: cExp, exp_utc: new Date(cExp * 1000).toISOString() });
  await check('refresh_without_cookie', `${orderUrl}/refresh`, post('{}'), 401);
  // Real issued token expires using a configuration hook, never the OS clock.
  await stop(order); order = await start('order', { ACCESS_TTL_SECONDS: '2' });
  const short = await check('login_short_ttl_hook', `${orderUrl}/login`, post(JSON.stringify({ username: 'demo', password: 'demo-password' })), 200);
  const exp = jwt.decode(short.body.access_token).exp;
  await sleep(Math.max(0, exp * 1000 - Date.now()) + 100);
  await check('expired_issued_access_token', `${orderUrl}/orders`, post(raw, { authorization: `Bearer ${short.body.access_token}` }), 401, { token_label: 'Access E', exp, exp_utc: new Date(exp * 1000).toISOString(), ttl_hook_seconds: 2 });
} catch (error) { failure = error; }
finally {
  for (const child of children) await stop(child);
  await mkdir('reports', { recursive: true });
  const versions = JSON.parse(await (await import('node:fs/promises')).readFile('package-lock.json', 'utf8'));
  const libraries = Object.fromEntries(['express', 'bcrypt', 'jsonwebtoken', 'cookie-parser', 'dotenv'].map(name => [name, versions.packages[`node_modules/${name}`].version]));
  const report = { generated_at: new Date().toISOString(), result: failure ? 'FAIL' : 'PASS', node: process.version, libraries, scope: 'HMAC mandatory path + refresh extension; Ed25519/kid rotation not implemented', cases, failure: failure?.message };
  await writeFile('reports/test-evidence.json', JSON.stringify(report, null, 2) + '\n');
  const md = `# Actual integration evidence\n\nGenerated: ${report.generated_at}\n\nResult: ${report.result}; Node ${process.version}\n\n| Case | Expected | Actual | Reservations | Server log | JWT exp |\n|---|---|---|---|---|---|\n` + cases.map(row => `| ${row.name} | ${row.expected_status} | ${row.actual_status} | ${row.reservations_before} → ${row.reservations_after} | ${row.server_log.join('; ').replaceAll('|', '/')} | ${row.exp ?? '—'} |`).join('\n') + '\n\nFull redacted requests, response bodies, UTC times and installed library versions: [test-evidence.json](test-evidence.json).\n';
  await writeFile('reports/test-evidence.md', md);
}
if (failure) throw failure;
console.log(`PASS: ${cases.length} cases; evidence: reports/test-evidence.md`);
