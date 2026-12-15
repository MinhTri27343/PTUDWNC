const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const CFG = {
  HOST: '127.0.0.1',
  CONTROL_PORT: Number(process.env.PORT_CONTROL) || 4000,
  SENDER_PORT: Number(process.env.PORT_SENDER) || 4100,
  RECEIVER_PORT: Number(process.env.PORT_RECEIVER) || 4200,
  SECRET: process.env.WEBHOOK_SECRET || 'dev-secret-block9',
  RECEIVER_URL: `http://127.0.0.1:${Number(process.env.PORT_RECEIVER) || 4200}/webhooks/summaries`,
  BACKOFF_MS: [1000, 3000, 9000],
  MAX_ATTEMPTS: 4,
  TIMEOUT_MS: 2000,
  WINDOW_S: 300,
  SOURCE: 'sender-1',
};

// signed_bytes = UTF8(timestamp + ".") || raw_body_bytes
function sign(secret, ts, rawBody) {
  const signed = Buffer.concat([Buffer.from(String(ts) + '.', 'utf8'), rawBody]);
  return crypto.createHmac('sha256', secret).update(signed).digest('hex');
}

// returns 'OK' | 'MALFORMED' | 'BAD_SIGNATURE' | 'STALE'  (anything but OK => 401)
function verify(secret, tsHeader, sigHeader, rawBody, nowS = Math.floor(Date.now() / 1000)) {
  if (typeof tsHeader !== 'string' || !/^\d{1,12}$/.test(tsHeader)) return 'MALFORMED';
  if (typeof sigHeader !== 'string' || !/^[0-9a-f]{64}$/.test(sigHeader)) return 'MALFORMED';
  const expected = Buffer.from(sign(secret, tsHeader, rawBody), 'hex');
  const given = Buffer.from(sigHeader, 'hex');
  if (!crypto.timingSafeEqual(expected, given)) return 'BAD_SIGNATURE';
  if (Math.abs(nowS - Number(tsHeader)) > CFG.WINDOW_S) return 'STALE';
  return 'OK';
}

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

// Sự kiện có cấu trúc cho sơ đồ tuần tự ở trang vận hành: EVT {from,to,label,kind}
// lane: client | sender-api | sender-db | relay | receiver-api | receiver-db | worker
// kind: req | res | db | note | err
function evt(from, to, label, kind = 'req') { console.log('EVT ' + JSON.stringify({ from, to, label, kind })); }

function log(service, msg) { console.log(`[${service}] ${msg}`); }

// Kill-point marker. Prints "MARKER <name>". If data/ctl/<service>.pause holds this
// marker name, the whole process blocks forever (holding any open DB transaction)
// until the control server SIGKILLs it.
function marker(service, name) {
  console.log(`MARKER ${name}`);
  let armed = '';
  try { armed = fs.readFileSync(path.join(DATA, 'ctl', `${service}.pause`), 'utf8').trim(); } catch {}
  if (armed === name) {
    console.log(`PAUSED ${name}`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); // blocks forever
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res, status, obj, headers = {}) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, ...headers });
  res.end(body);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { ROOT, DATA, CFG, sign, verify, sha256, log, evt, marker, readBody, sendJson, sleep };
