// Helpers cho ca kiểm: HTTP, polling, evidence. Chỉ nói chuyện với control (4000) + cổng service.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CONTROL = `http://127.0.0.1:${process.env.PORT_CONTROL || 4000}`;
const SENDER = `http://127.0.0.1:${process.env.PORT_SENDER || 4100}`;
const RECEIVER = `http://127.0.0.1:${process.env.PORT_RECEIVER || 4200}`;
const SERVICES = ['sender-api', 'relay', 'receiver-api', 'worker'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function http(method, url, body, timeoutMs = 15000) {
  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, body: json !== null ? json : text };
  } catch (e) {
    return { status: 0, body: null, error: String((e && e.cause && e.cause.code) || (e && e.message) || e) };
  }
}
const api = (method, p, body, t) => http(method, CONTROL + '/api' + p, body, t);

async function controlUp() {
  const r = await api('GET', '/state', undefined, 3000);
  return r.status === 200;
}

async function waitFor(pred, timeoutMs, label, intervalMs = 250) {
  const t0 = Date.now();
  let lastErr = null;
  for (;;) {
    try { const v = await pred(); if (v) return v; } catch (e) { lastErr = e; }
    if (Date.now() - t0 > timeoutMs) {
      throw new Error(`Hết thời gian ${timeoutMs}ms khi chờ: ${label}` + (lastErr ? ` (lỗi cuối: ${lastErr.message})` : ''));
    }
    await sleep(intervalMs);
  }
}

async function getState() {
  const r = await api('GET', '/state');
  if (r.status !== 200) throw new Error(`GET /api/state trả ${r.status} ${r.error || ''}`);
  return r.body;
}
const isUp = (st, name) => !!(st.services.find((s) => s.name === name) || {}).up;

async function healthy() {
  const a = await http('GET', SENDER + '/health', undefined, 1500);
  const b = await http('GET', RECEIVER + '/health', undefined, 1500);
  return a.status === 200 && b.status === 200;
}

async function ensureAllUp(timeoutMs = 30000) {
  const st = await getState();
  for (const n of SERVICES) if (!isUp(st, n)) await api('POST', `/svc/${n}/start`);
  await waitFor(async () => {
    const s = await getState();
    return SERVICES.every((n) => isUp(s, n)) && (await healthy());
  }, timeoutMs, 'cả 4 service up');
}

async function resetAndUp() {
  const r = await api('POST', '/reset');
  if (r.status !== 200) throw new Error(`POST /api/reset trả ${r.status} ${r.error || ''}`);
  await ensureAllUp();
}

async function cleanup() {
  for (const n of SERVICES) { try { await api('POST', '/disarm', { service: n }); } catch {} }
  try { await api('POST', '/fault', { responses: [] }); } catch {}
  await ensureAllUp();
}

// ---- đọc trực tiếp DB (chỉ để lấy raw_body đầy đủ) ----
function senderRows(sql, ...args) {
  const { openSender } = require('../server/db');
  const db = openSender();
  try { return db.prepare(sql).all(...args); } finally { db.close(); }
}
const rawBodyOf = (eventId) => (senderRows('SELECT raw_body FROM outbox WHERE event_id=?', eventId)[0] || {}).raw_body;

// ---- evidence ----
const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
function writeEvidence(def, result, st) {
  const dir = path.join(ROOT, 'evidence', def.id);
  fs.mkdirSync(dir, { recursive: true });
  const db = (st && st.db) || { sender: {}, receiver: {} };
  fs.writeFileSync(path.join(dir, 'db-sender.json'), JSON.stringify(db.sender, null, 2));
  fs.writeFileSync(path.join(dir, 'db-receiver.json'), JSON.stringify(db.receiver, null, 2));
  fs.writeFileSync(path.join(dir, 'expected.md'),
    `# ${def.id} - ${def.title}\n\nLuật: ${def.rule}\n\n` + def.expected.map((e, i) => `${i + 1}. ${e}`).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'observed.md'),
    `# ${def.id} - ${def.title}\n\nKết quả: **${result.pass ? 'PASS' : 'FAIL'}**\n\n| # | Expected | Observed | |\n|---|---|---|---|\n` +
    result.steps.map((s, i) => `| ${i + 1} | ${esc(s.expected)} | ${esc(s.observed)} | ${s.pass ? '✓' : '✗'} |`).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'kill-log.txt'), result.killLog.join('\n') + (result.killLog.length ? '\n' : ''));
  return dir;
}

async function collectKillLog(sinceId) {
  const r = await api('GET', `/logs?since=${sinceId}`);
  const logs = (r.body && r.body.logs) || [];
  return logs
    .filter((l) => (l.service === 'control' && /SIGKILL|start|exited/i.test(l.line)) || /\b(MARKER|PAUSED)\b/.test(l.line))
    .map((l) => `${new Date(l.ts).toISOString()} [${l.service}] ${l.line}`);
}

// ---- ngữ cảnh một ca ----
class Ctx {
  constructor(def) { this.def = def; this.steps = []; }
  // ghi bước kế tiếp: expected lấy từ định nghĩa (viết trước), observed/pass từ thực tế
  check(observed, pass) {
    const i = this.steps.length;
    this.steps.push({ expected: this.def.expected[i] !== undefined ? this.def.expected[i] : '(thiếu expected)', observed: String(observed), pass: !!pass });
  }
  state() { return getState(); }
  async db() { return (await getState()).db; }
  async outbox(id = 'E42') { return ((await this.db()).sender.outbox || []).find((o) => o.event_id === id); }
  async attempts(id = 'E42') { return ((await this.db()).sender.delivery_attempts || []).filter((a) => a.event_id === id).sort((a, b) => a.attempt_id - b.attempt_id); }
  async inbox() { return (await this.db()).receiver.inbox || []; }
  async mailbox() { return (await this.db()).receiver.mailbox || []; }
  async inboxRow(id = 'E42') { return (await this.inbox()).find((r) => r.event_id === id); }
  async summaryRow(v = 'V7') { return ((await this.db()).receiver.video_summaries || []).find((r) => r.video_id === v); }
  async isUp(name) { return isUp(await getState(), name); }
  complete(job = 'J42') { return http('POST', `${SENDER}/jobs/${job}/complete`, {}, 10000); }
  waitFor(pred, ms, label) { return waitFor(pred, ms, label); }
  api(m, p, b, t) { return api(m, p, b, t); }
  http(m, u, b, t) { return http(m, u, b, t); }
  svc(name, action) { return api('POST', `/svc/${name}/${action}`); }
  arm(service, marker) { return api('POST', '/arm', { service, marker, autoKill: true }); }
  fault(responses) { return api('POST', '/fault', { responses }); }
  inject(kind, event_id) { return api('POST', '/inject', event_id ? { kind, event_id } : { kind }); }
  async waitDown(name, ms = 15000) { await waitFor(async () => !(await this.isUp(name)), ms, `${name} bị kill (down)`); }
  async waitUp(name, ms = 20000) {
    await waitFor(() => this.isUp(name), ms, `${name} up`);
    const url = name === 'sender-api' ? SENDER : name === 'receiver-api' ? RECEIVER : null;
    if (url) await waitFor(async () => (await http('GET', url + '/health', undefined, 1500)).status === 200, ms, `${name} /health`);
  }
  async startAndWait(name) { await this.svc(name, 'start'); await this.waitUp(name); }
  async waitDelivered(id = 'E42', ms = 30000) { return waitFor(async () => { const o = await this.outbox(id); return o && o.status === 'DELIVERED'; }, ms, `outbox ${id} DELIVERED`); }
  async waitProcessed(id = 'E42', ms = 30000) { return waitFor(async () => { const r = await this.inboxRow(id); return r && r.status === 'PROCESSED'; }, ms, `inbox ${id} PROCESSED`); }
  sleep(ms) { return sleep(ms); }
  rawBodyOf(id) { return rawBodyOf(id); }
}

async function runCase(def) {
  const ctx = new Ctx(def);
  let startId = 0;
  let snap = null;
  try {
    try { startId = (await getState()).lastLogId || 0; } catch {}
    await resetAndUp();
    await def.run(ctx);
  } catch (e) {
    ctx.check(`Lỗi/timeout: ${e.message}`, false);
  }
  while (ctx.steps.length < def.expected.length) {
    const i = ctx.steps.length;
    ctx.steps.push({ expected: def.expected[i], observed: '(không thực hiện được do lỗi trước đó)', pass: false });
  }
  try { await cleanup(); } catch (e) { ctx.steps.push({ expected: 'Cuối ca: cả 4 service chạy, armed đã xóa', observed: `Lỗi: ${e.message}`, pass: false }); }
  try { snap = await getState(); } catch {}
  let killLog = [];
  try { killLog = await collectKillLog(startId); } catch {}
  const result = { id: def.id, title: def.title, pass: ctx.steps.every((s) => s.pass), steps: ctx.steps, killLog, evidenceDir: '' };
  try { result.evidenceDir = writeEvidence(def, result, snap); } catch (e) { result.evidenceDir = `lỗi ghi evidence: ${e.message}`; }
  return result;
}

module.exports = { api, http, waitFor, ensureAllUp, getState, controlUp, runCase, sleep, ROOT, SENDER, RECEIVER, SERVICES, rawBodyOf, senderRows };
