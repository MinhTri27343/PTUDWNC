const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT, DATA, CFG, sign, readBody, sendJson } = require('./common');
const { openSender, openReceiver, resetAll } = require('./db');

const SERVICES = [
  { name: 'sender-api', file: 'server/sender-api.js', port: CFG.SENDER_PORT },
  { name: 'relay', file: 'server/relay.js', port: null },
  { name: 'receiver-api', file: 'server/receiver-api.js', port: CFG.RECEIVER_PORT },
  { name: 'worker', file: 'server/worker.js', port: null },
];
const procs = {}; // name -> {child, pid, since}
const armed = {}; // name -> {marker, autoKill}
const LOGS = [];
let logId = 0;
const EVENTS = [];
let evtId = 0;
function pushEvt(e) {
  EVENTS.push({ id: ++evtId, ts: Date.now(), ...e });
  if (EVENTS.length > 1500) EVENTS.shift();
}
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

function pushLog(service, line) {
  line = String(line).replace(ANSI, '').replace(/\r$/, '');
  if (!line.trim() || /ExperimentalWarning|--trace-warnings|node:sqlite/.test(line) && /Warning/.test(line)) return;
  LOGS.push({ id: ++logId, ts: Date.now(), service, line });
  if (LOGS.length > 2000) LOGS.shift();
}
const ctlLog = (m) => pushLog('control', m);
const pauseFile = (n) => path.join(DATA, 'ctl', `${n}.pause`);
const rmPause = (n) => { try { fs.unlinkSync(pauseFile(n)); } catch {} };

function isUp(name) { const p = procs[name]; return !!(p && p.child.exitCode === null && p.child.signalCode === null); }

function onLine(name, line) {
  const t = line.replace(ANSI, '').trim();
  if (t.startsWith('EVT ')) { try { const e = JSON.parse(t.slice(4)); pushEvt(e); } catch {} return; }
  const pz = /^PAUSED (\S+)/.exec(t);
  if (pz) pushEvt({ from: name, to: name, label: '⏸ dừng tại marker ' + pz[1] + ' (đang chờ bị kill)', kind: 'pause' });
  pushLog(name, line);
  const m = /^MARKER (\S+)/.exec(line.replace(ANSI, '').trim());
  const a = armed[name];
  if (m && a && a.autoKill && a.marker === m[1] && isUp(name)) {
    ctlLog(`SIGKILL ${name} tại marker ${m[1]}`);
    try { procs[name].child.kill('SIGKILL'); } catch {}
    rmPause(name);
    delete armed[name];
  }
}

function startSvc(name) {
  const def = SERVICES.find((s) => s.name === name);
  if (!def || isUp(name)) return;
  const child = spawn(process.execPath, [path.join(ROOT, def.file)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  procs[name] = { child, pid: child.pid, since: Date.now() };
  for (const stream of [child.stdout, child.stderr]) {
    let buf = '';
    stream.setEncoding('utf8');
    stream.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); onLine(name, l); }
    });
    stream.on('end', () => { if (buf) onLine(name, buf); buf = ''; });
  }
  child.on('error', (e) => ctlLog(`${name} spawn error: ${e.message}`));
  child.on('exit', (code, sig) => { ctlLog(`${name} exited code=${code} signal=${sig}`); pushEvt({ from: name, to: name, label: sig === 'SIGKILL' ? '✖ bị SIGKILL (kill thật)' : '■ process dừng' + (sig ? ' (' + sig + ')' : ''), kind: 'kill' }); });
  ctlLog(`${name} started pid=${child.pid}`);
  pushEvt({ from: name, to: name, label: '▶ khởi động (pid ' + child.pid + ')', kind: 'start' });
}
function stopSvc(name, sig) {
  if (!isUp(name)) return;
  ctlLog(`${sig} ${name}`);
  try { procs[name].child.kill(sig); } catch {}
}
function killAll() { for (const s of SERVICES) if (isUp(s.name)) try { procs[s.name].child.kill('SIGKILL'); } catch {} }

// ---------- DB snapshot ----------
function trunc(rows, fields) {
  for (const r of rows) for (const f of fields) if (typeof r[f] === 'string' && r[f].length > 80) r[f] = r[f].slice(0, 80) + '…';
  return rows;
}
function q(db, sql, fields = []) {
  try { return trunc(db.prepare(sql).all().map((r) => ({ ...r })), fields); } catch { return []; }
}
function snapshot() {
  const out = { sender: { jobs: [], outbox: [], delivery_attempts: [] }, receiver: { inbox: [], video_summaries: [], mailbox: [] } };
  let s = null, r = null;
  try {
    s = openSender();
    out.sender.jobs = q(s, 'SELECT * FROM jobs ORDER BY job_id');
    out.sender.outbox = q(s, 'SELECT * FROM outbox ORDER BY created_at, event_id', ['raw_body']);
    out.sender.delivery_attempts = q(s, 'SELECT * FROM delivery_attempts ORDER BY attempt_id');
  } catch {} finally { try { s && s.close(); } catch {} }
  try {
    r = openReceiver();
    out.receiver.inbox = q(r, 'SELECT * FROM inbox ORDER BY received_at, event_id', ['raw_body']);
    out.receiver.video_summaries = q(r, 'SELECT * FROM video_summaries ORDER BY video_id');
    out.receiver.mailbox = q(r, 'SELECT id,event_id,to_addr,subject,sent_at FROM mailbox ORDER BY id');
  } catch {} finally { try { r && r.close(); } catch {} }
  return out;
}
function withSender(fn) {
  let s; try { s = openSender(); return fn(s); } finally { try { s && s.close(); } catch {} }
}

// ---------- HTTP helpers ----------
async function proxy(url, opts = {}) {
  try {
    const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(3000) });
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body };
  } catch {
    return { status: 503, body: { error: 'service down' } };
  }
}
const SENDER = `http://127.0.0.1:${CFG.SENDER_PORT}`;
const RECEIVER = `http://127.0.0.1:${CFG.RECEIVER_PORT}`;
const post = (url, obj) => proxy(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj || {}) });

function rawPost(headers, body) {
  return new Promise((resolve) => {
    const req = http.request({ host: CFG.HOST, port: CFG.RECEIVER_PORT, path: '/webhooks/summaries', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': body.length, ...headers }, timeout: 8000 }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const t = Buffer.concat(chunks).toString('utf8'); let b; try { b = JSON.parse(t); } catch { b = t; }
        resolve({ status: res.statusCode, body: b });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ status: 503, body: { error: 'service down', detail: e.message } }));
    req.end(body);
  });
}

async function inject(kind, eventId) {
  eventId = eventId || 'E42';
  let raw = withSender((s) => { const r = s.prepare('SELECT raw_body FROM outbox WHERE event_id=?').get(eventId); return r ? r.raw_body : null; });
  if (raw == null) {
    if (kind !== 'valid') return { status: 400, body: { error: `no outbox row for ${eventId}` } };
    const job = withSender((s) => s.prepare('SELECT * FROM jobs WHERE job_id=?').get('J' + eventId.replace(/^E/, '')));
    if (!job) return { status: 404, body: { error: 'no job for event' } };
    raw = JSON.stringify({ event_id: eventId, type: 'summary.completed', schema_version: 1, occurred_at: new Date().toISOString(),
      data: { job_id: job.job_id, video_id: job.video_id, version: job.version, summary: job.summary } });
  }
  let body = Buffer.from(raw, 'utf8');
  let ts = Math.floor(Date.now() / 1000);
  if (kind === 'stale') ts -= 400;
  else if (kind === 'future') ts += 400;
  else if (kind === 'conflict') {
    const o = JSON.parse(raw);
    if (o.data) o.data.summary = (o.data.summary || '') + ' [conflict]';
    body = Buffer.from(JSON.stringify(o), 'utf8');
  } else if (!['valid', 'bad_signature', 'tampered', 'duplicate'].includes(kind)) return { status: 400, body: { error: 'unknown kind' } };
  let sig = sign(CFG.SECRET, ts, body);
  if (kind === 'bad_signature') sig = 'a'.repeat(64);
  if (kind === 'tampered') { body = Buffer.from(body); const i = Math.min(10, body.length - 1); body[i] = body[i] === 0x41 ? 0x42 : 0x41; }
  return rawPost({ 'X-Webhook-Timestamp': String(ts), 'X-Webhook-Signature': sig, 'X-Delivery-Attempt': '1' }, body);
}

// ---------- giả lập "tóm tắt video": 0 -> 100% trong 5 giây rồi mới hoàn tất job ----------
const SUMMARIZE_MS = 5000;
const titles = { V7: 'Giới thiệu hệ thống giao sự kiện tin cậy' }; // video_id -> tiêu đề (bộ nhớ control)
const SAMPLE_TITLES = ['Hướng dẫn thiết kế cơ sở dữ liệu', 'Kiến trúc microservice cơ bản', 'Bài giảng Web nâng cao – tuần 9', 'Họp nhóm đồ án: tổng kết sprint', 'Webinar: xử lý sự kiện bất đồng bộ', 'Demo ứng dụng quản lý đơn hàng', 'Phỏng vấn chuyên gia hạ tầng đám mây', 'Review mã nguồn dự án Block 9'];
let titleIdx = 0;
const sim = {}; // job_id -> { startedAt, done, sending }
function simView(jobId, status) {
  const s = sim[jobId];
  if (status === 'DONE') return { progress: 100, phase: 'done' };
  if (!s) return { progress: 0, phase: 'idle' };
  const p = Math.min(100, Math.floor(((Date.now() - s.startedAt) / SUMMARIZE_MS) * 100));
  return { progress: p, phase: p >= 100 ? 'sending' : 'summarizing', startedAt: s.startedAt };
}
async function simTick() {
  for (const [jobId, s] of Object.entries(sim)) {
    if (s.done || s.sending || Date.now() - s.startedAt < SUMMARIZE_MS) continue;
    s.sending = true;
    try {
      const r = await post(SENDER + '/jobs/' + encodeURIComponent(jobId) + '/complete', {});
      if (r.status === 200) { s.done = true; ctlLog('tóm tắt ' + jobId + ' xong -> sender complete'); }
    } catch {} finally { s.sending = false; }
  }
}

async function reset() {
  for (const k of Object.keys(sim)) delete sim[k];
  for (const k of Object.keys(titles)) if (k !== 'V7') delete titles[k];
  titleIdx = 0;
  resetAll();
  for (const s of SERVICES) rmPause(s.name);
  for (const k of Object.keys(armed)) delete armed[k];
  await post(`${RECEIVER}/admin/fault`, { responses: [] });
  ctlLog('reset fixture');
}

// ---------- static ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8' };
function serveStatic(res, urlPath) {
  const pub = path.join(ROOT, 'public');
  let rel = urlPath === '/' ? 'index.html' : urlPath === '/ops' ? 'ops.html' : urlPath === '/mail' ? 'mail.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
  const file = path.resolve(pub, rel);
  if (!file.startsWith(pub + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { sendJson(res, 404, { error: 'not found' }); return; }
  const data = fs.readFileSync(file);
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
  res.end(data);
}

// ---------- cases ----------
let casesBusy = false;
function loadCases() { try { return require('../cases/index.js'); } catch (e) { if (e.code === 'MODULE_NOT_FOUND' && /cases/.test(e.message)) return null; throw e; } }
async function withCases(res, fn) {
  let c;
  try { c = loadCases(); } catch (e) { return sendJson(res, 500, { error: e.message }); }
  if (!c) return sendJson(res, 501, { error: 'cases module not available' });
  if (casesBusy) return sendJson(res, 409, { error: 'case run in progress' });
  casesBusy = true;
  try { sendJson(res, 200, await fn(c)); } catch (e) { sendJson(res, 500, { error: e.message }); } finally { casesBusy = false; }
}

// ---------- router ----------
async function handle(req, res) {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname, m = req.method;
  if (!p.startsWith('/api/')) return serveStatic(res, p);
  let body = {};
  if (m === 'POST') { try { const b = (await readBody(req)).toString('utf8'); body = b ? JSON.parse(b) : {}; } catch { return sendJson(res, 400, { error: 'bad json' }); } }
  let mm;
  const out = (r) => sendJson(res, r.status, r.body);

  if (m === 'GET' && p === '/api/state') {
    const now = Date.now();
    const a = {}; for (const s of SERVICES) a[s.name] = armed[s.name] ? armed[s.name].marker : null;
    return sendJson(res, 200, { services: SERVICES.map((s) => ({ name: s.name, up: isUp(s.name), pid: isUp(s.name) ? procs[s.name].pid : null, port: s.port, sinceMs: isUp(s.name) ? now - procs[s.name].since : null })),
      db: snapshot(), armed: a, lastLogId: logId, now });
  }
  if (m === 'GET' && p === '/api/logs') {
    const since = Number(u.searchParams.get('since')) || 0;
    return sendJson(res, 200, { logs: LOGS.filter((l) => l.id > since), lastLogId: logId });
  }
  if (m === 'POST' && (mm = /^\/api\/svc\/([^/]+)\/(start|stop|kill)$/.exec(p))) {
    const [, name, action] = mm;
    if (!SERVICES.some((s) => s.name === name)) return sendJson(res, 404, { error: 'unknown service' });
    if (action === 'start') startSvc(name);
    else { stopSvc(name, action === 'stop' ? 'SIGTERM' : 'SIGKILL'); if (action === 'kill') await new Promise((r) => setTimeout(r, 100)); }
    if (action !== 'start') { const pr = procs[name]; if (pr && isUp(name)) await new Promise((r) => pr.child.once('exit', r).on && setTimeout(r, 1500)); }
    return sendJson(res, 200, { ok: true, up: isUp(name) });
  }
  if (m === 'POST' && p === '/api/arm') {
    if (!SERVICES.some((s) => s.name === body.service) || !body.marker) return sendJson(res, 400, { error: 'service/marker required' });
    fs.mkdirSync(path.join(DATA, 'ctl'), { recursive: true });
    fs.writeFileSync(pauseFile(body.service), String(body.marker));
    armed[body.service] = { marker: String(body.marker), autoKill: !!body.autoKill };
    ctlLog(`armed ${body.service} @ ${body.marker}${body.autoKill ? ' (autoKill)' : ''}`);
    pushEvt({ from: body.service, to: body.service, label: '🪤 đặt bẫy: ' + body.marker + (body.autoKill ? ' (tự kill khi chạm)' : ''), kind: 'note' });
    return sendJson(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/disarm') {
    rmPause(body.service); delete armed[body.service]; ctlLog(`disarmed ${body.service}`);
    pushEvt({ from: body.service, to: body.service, label: 'gỡ bẫy', kind: 'note' });
    return sendJson(res, 200, { ok: true });
  }
  if (m === 'GET' && p === '/api/events') {
    const since = Number(u.searchParams.get('since') || 0);
    return sendJson(res, 200, { events: EVENTS.filter((e) => e.id > since), lastEventId: evtId });
  }
  if (m === 'POST' && p === '/api/reset') { await reset(); pushEvt({ from: 'client', to: 'client', label: '↺ reset toàn bộ dữ liệu về J42, J43', kind: 'note' }); return sendJson(res, 200, { ok: true }); }
  if (m === 'POST' && p === '/api/fault') return out(await post(`${RECEIVER}/admin/fault`, { responses: body.responses || [] }));
  if (m === 'POST' && p === '/api/inject') {
    const names = { valid: 'hợp lệ', bad_signature: 'sai chữ ký', tampered: 'body bị sửa', stale: 'timestamp cũ', future: 'timestamp tương lai', duplicate: 'gửi trùng', conflict: 'cùng ID khác payload' };
    pushEvt({ from: 'client', to: 'receiver-api', label: 'POST webhook thủ công (' + (names[body.kind] || body.kind) + ')', kind: 'req' });
    const r = await inject(body.kind, body.event_id);
    pushEvt({ from: 'receiver-api', to: 'client', label: 'HTTP ' + r.status, kind: r.status >= 200 && r.status < 300 ? 'res' : 'err' });
    return out(r);
  }
  if (m === 'POST' && (mm = /^\/api\/events\/([^/]+)\/replay$/.exec(p))) return out(await post(`${SENDER}/events/${encodeURIComponent(mm[1])}/replay`, {}));
  if (m === 'GET' && p === '/api/customer/jobs') {
    let rows = [];
    try {
      rows = withSender((s) => s.prepare(`SELECT j.job_id, j.video_id, j.version, j.summary, j.status, o.event_id, o.status AS ev_status
        FROM jobs j LEFT JOIN outbox o ON o.job_id=j.job_id ORDER BY j.job_id`).all()
        .map((r) => ({ job_id: r.job_id, video_id: r.video_id, version: r.version, summary: r.summary, status: r.status,
          event: r.event_id ? { event_id: r.event_id, status: r.ev_status } : null, title: titles[r.video_id] || ('Video ' + r.video_id), ...simView(r.job_id, r.status) })));
    } catch {}
    return sendJson(res, 200, rows);
  }
  if (m === 'POST' && (mm = /^\/api\/customer\/jobs\/([^/]+)\/complete$/.exec(p))) return out(await post(`${SENDER}/jobs/${encodeURIComponent(mm[1])}/complete`, {}));
  if (m === 'GET' && (mm = /^\/api\/customer\/videos\/([^/]+)$/.exec(p))) {
    const r = await proxy(`${RECEIVER}/videos/${encodeURIComponent(mm[1])}/summary`);
    if (r.status === 503) return out(r);
    return sendJson(res, 200, r.status === 200 && typeof r.body === 'object' ? { found: true, ...r.body } : { found: false });
  }
  if (m === 'POST' && p.startsWith('/api/customer/jobs/') && p.endsWith('/summarize')) {
    const id = decodeURIComponent(p.split('/')[4]);
    let st; try { st = withSender((s) => (s.prepare('SELECT status FROM jobs WHERE job_id=?').get(id) || {}).status); } catch {}
    if (!st) return sendJson(res, 404, { error: 'job not found' });
    if (st === 'DONE' || sim[id]) return sendJson(res, 409, { error: 'đã tóm tắt hoặc đang tóm tắt' });
    sim[id] = { startedAt: Date.now(), done: false, sending: false };
    ctlLog('bắt đầu tóm tắt ' + id + ' (5 giây)');
    return sendJson(res, 200, { ok: true, job_id: id });
  }
  if (m === 'POST' && p === '/api/customer/videos') {
    const title = (typeof body.title === 'string' && body.title.trim()) ? body.title.trim().slice(0, 80) : SAMPLE_TITLES[titleIdx++ % SAMPLE_TITLES.length];
    let made;
    try {
      made = withSender((s) => {
        const ids = s.prepare('SELECT job_id FROM jobs').all().map((r) => Number(String(r.job_id).replace(/^J/, '')) || 0);
        const n = Math.max(43, ...ids) + 1;
        const jobId = 'J' + n, videoId = 'V' + (n - 36);
        s.prepare("INSERT INTO jobs (job_id,video_id,version,summary,status,completed_at) VALUES (?,?,?,?, 'READY', NULL)")
          .run(jobId, videoId, 1, 'Bản tóm tắt video ' + videoId + ' (phiên bản 1) – ' + title + ': nội dung chính đã được hệ thống trích xuất và tóm lược tự động.');
        titles[videoId] = title;
        return { job_id: jobId, video_id: videoId, title };
      });
    } catch (e) { return sendJson(res, 500, { error: e.message }); }
    ctlLog('thêm video ' + made.video_id + ' (' + made.job_id + '): ' + made.title);
    return sendJson(res, 200, made);
  }
  if (m === 'GET' && p === '/api/mailbox') {
    let rows = [];
    try { const r = openReceiver(); try { rows = r.prepare('SELECT id,event_id,to_addr,subject,body,sent_at FROM mailbox ORDER BY id DESC').all().map((x) => ({ ...x })); } finally { r.close(); } } catch {}
    return sendJson(res, 200, rows);
  }
  if (m === 'GET' && p === '/api/cases') {
    let c; try { c = loadCases(); } catch (e) { return sendJson(res, 500, { error: e.message }); }
    return c ? sendJson(res, 200, c.list()) : sendJson(res, 501, { error: 'cases module not available' });
  }
  if (m === 'POST' && p === '/api/cases/run-all') return withCases(res, async (c) => { const rs = []; for (const x of c.list()) rs.push(await c.run(x.id)); return rs; });
  if (m === 'POST' && (mm = /^\/api\/cases\/([^/]+)\/run$/.exec(p))) return withCases(res, (c) => c.run(decodeURIComponent(mm[1])));
  return sendJson(res, 404, { error: 'not found' });
}

function startControl() {
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => { try { sendJson(res, 500, { error: e.message }); } catch {} });
  });
  setInterval(() => { simTick().catch(() => {}); }, 400);
  server.listen(CFG.CONTROL_PORT, CFG.HOST);
  return server;
}

module.exports = { startControl, startSvc, killAll, SERVICES, ctlLog };
