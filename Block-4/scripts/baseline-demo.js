/* Runs the evidence required by Block 4 without using real credentials or secrets. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const temp = await fs.mkdtemp(path.join(tmpdir(), 'block4-baseline-'));

const orderPort = 3200;
const inventoryPort = 3201;
const inventoryUrl = `http://127.0.0.1:${inventoryPort}`;
const orderUrl = `http://127.0.0.1:${orderPort}`;
const directBody = { sku: 'SKU-RED-CHAIR', quantity: 1 };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const start = (file, variables) => spawn(process.execPath, [file], {
  cwd: process.cwd(), stdio: 'ignore', env: { ...process.env, ...variables, NODE_ENV: 'demo', ORDER_PORT: String(orderPort), INVENTORY_PORT: String(inventoryPort), INVENTORY_URL: inventoryUrl, REFRESH_STORE_PATH: path.join(temp, 'refresh.json'), DEMO_CONTROLS: 'false' }
});
const stop = async (child) => { if (!child || child.exitCode !== null) return; const done = once(child, 'exit'); child.kill(); await done; };
async function ready(url) { for (let i = 0; i < 60; i++) { try { if ((await fetch(`${url}/health`)).ok) return; } catch {} await wait(100); } throw new Error(`Service unavailable: ${url}`); }
async function json(url, options) { const response = await fetch(url, options); return { status: response.status, body: await response.json() }; }

let inventory;
let order;
try {
  // Baseline: direct Inventory request is accepted because verification is disabled.
  inventory = start('src/inventory/server.js', { INVENTORY_REQUIRE_SIGNATURE: 'false' });
  await ready(inventoryUrl);
  const before = await json(`${inventoryUrl}/reservations/count`);
  console.log('\n=== BASELINE: Inventory CHƯA xác thực ===');
  console.log(`GET /reservations/count (trước): ${before.body.count}`);
  const direct = await json(`${inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(directBody) });
  console.log(`POST /reservations trực tiếp, KHÔNG chữ ký: HTTP ${direct.status}`);
  const after = await json(`${inventoryUrl}/reservations/count`);
  console.log(`GET /reservations/count (sau): ${after.body.count}`);
  console.log(`Kết luận: kho bị trừ dù bỏ qua Order API = ${direct.status === 201 && after.body.count === before.body.count + 1 ? 'CÓ' : 'KHÔNG'}`);
  assert.equal(direct.status, 201); assert.equal(after.body.count, before.body.count + 1);
  await stop(inventory); inventory = null;

  // Secured flow: a real Order API call signs the Inventory request.
  inventory = start('src/inventory/server.js', { INVENTORY_REQUIRE_SIGNATURE: 'true' });
  order = start('src/order/server.js', { INVENTORY_REQUIRE_SIGNATURE: 'true' });
  await Promise.all([ready(inventoryUrl), ready(orderUrl)]);
  const login = await json(`${orderUrl}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'demo', password: 'demo-password' }) });
  console.log('\n=== SECURED: lời gọi Order API → Inventory hợp lệ ===');
  console.log(`POST /login: HTTP ${login.status}`);
  const securedBefore = await json(`${inventoryUrl}/reservations/count`);
  const validOrder = await json(`${orderUrl}/orders`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${login.body.access_token}` }, body: JSON.stringify({ sku: 'SKU-BLUE-LAMP', quantity: 1 }) });
  const internalCall = await json(`${orderUrl}/demo/internal-audit`);
  const securedAfter = await json(`${inventoryUrl}/reservations/count`);
  const rejected = await json(`${inventoryUrl}/reservations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(directBody) });
  const rejectedAfter = await json(`${inventoryUrl}/reservations/count`);
  console.log(`Secured valid: ${securedBefore.body.count} → ${securedAfter.body.count}; unsigned HTTP ${rejected.status}: ${securedAfter.body.count} → ${rejectedAfter.body.count}`);
  assert.equal(validOrder.status, 201); assert.equal(securedAfter.body.count, securedBefore.body.count + 1);
  assert.equal(rejected.status, 401); assert.equal(rejectedAfter.body.count, securedAfter.body.count);
  console.log(`POST /orders với JWT: HTTP ${validOrder.status}`);
  console.log('Thành phần Order API đã ký cho Inventory:');
  console.log(JSON.stringify(internalCall.body, null, 2));

  const report = {
    generated_at: new Date().toISOString(),
    baseline: {
      description: 'Inventory ran with signature verification disabled. The request bypassed Order API.',
      direct_request: { method: 'POST', path: '/reservations', body: directBody, status: direct.status },
      reservations_before: before.body.count,
      reservations_after: after.body.count,
      conclusion: direct.status === 201 && after.body.count === before.body.count + 1 ? 'VULNERABILITY_REPRODUCED' : 'UNEXPECTED_RESULT'
    },
    secured_valid_order: {
      reservations_before: securedBefore.body.count,
      reservations_after: securedAfter.body.count,
      unsigned_rejected_status: rejected.status,
      reservations_after_rejected_request: rejectedAfter.body.count,
      order_api_status: validOrder.status,
      inventory_call_components_recorded_by_order_api: internalCall.body,
      conclusion: validOrder.status === 201 ? 'VALID_SIGNED_REQUEST_ACCEPTED' : 'UNEXPECTED_RESULT'
    }
  };
  await fs.mkdir('reports', { recursive: true });
  await fs.writeFile(path.join('reports', 'baseline-evidence.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log('\nEvidence written: reports/baseline-evidence.json');
} finally { await stop(order); await stop(inventory); }
