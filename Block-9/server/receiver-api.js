// Receiver API: xác minh chữ ký trên RAW BODY, lưu inbox, COMMIT rồi mới trả 202 (quy tắc 4, 5).
const http = require('http');
const { CFG, verify, sha256, log, evt, marker, readBody, sendJson } = require('./common');
const { openReceiver, tx } = require('./db');

const NAME = 'receiver-api';
const db = openReceiver();
let faults = [];

function validate(e) {
  const s = (v) => typeof v === 'string' && v.length > 0;
  return e && typeof e === 'object' && s(e.event_id) && e.type === 'summary.completed' && e.schema_version === 1 &&
    s(e.occurred_at) && e.data && typeof e.data === 'object' &&
    s(e.data.job_id) && s(e.data.video_id) && Number.isInteger(e.data.version) && typeof e.data.summary === 'string';
}

async function webhook(req, res) {
  const raw = await readBody(req);
  if (faults.length) { // lỗi giả lập có chủ đích (demo)
    const f = faults.shift();
    log(NAME, `GIẢ LẬP LỖI: ${f}`);
    evt(NAME, NAME, `giả lập lỗi: ${f === 'hang' ? 'treo, không trả lời' : 'trả ' + f}`, 'err');
    if (f === '500') return sendJson(res, 500, { error: 'injected failure' });
    if (f === '429') return sendJson(res, 429, { error: 'injected rate limit' }, { 'Retry-After': '1' });
    if (f === 'hang') return void setTimeout(() => req.socket.destroy(), 5000);
  }
  // 1) chữ ký + timestamp, TRƯỚC khi parse JSON
  const v = verify(CFG.SECRET, req.headers['x-webhook-timestamp'], req.headers['x-webhook-signature'], raw);
  if (v !== 'OK') { log(NAME, `từ chối 401 (${v})`); evt(NAME, NAME, `✗ kiểm chữ ký thất bại (${v}) → 401, KHÔNG lưu`, 'err'); return sendJson(res, 401, { error: v }); }
  // 2) parse + kiểm schema
  let ev;
  try { ev = JSON.parse(raw.toString('utf8')); } catch { log(NAME, '400 JSON hỏng'); evt(NAME, NAME, '✗ JSON hỏng → 400, không lưu', 'err'); return sendJson(res, 400, { error: 'invalid json' }); }
  if (!validate(ev)) { log(NAME, '400 sai schema'); evt(NAME, NAME, '✗ sai schema → 400, không lưu', 'err'); return sendJson(res, 400, { error: 'invalid schema' }); }
  // 3) lưu inbox trong transaction, UNIQUE(source,event_id)
  const hash = sha256(raw);
  const r = tx(db, () => {
    const ex = db.prepare('SELECT payload_hash, status FROM inbox WHERE source=? AND event_id=?').get(CFG.SOURCE, ev.event_id);
    if (ex) return ex.payload_hash === hash ? { kind: 'dup', status: ex.status } : { kind: 'conflict' };
    db.prepare("INSERT INTO inbox (source,event_id,payload_hash,raw_body,status,received_at) VALUES (?,?,?,?,'RECEIVED',?)")
      .run(CFG.SOURCE, ev.event_id, hash, raw.toString('utf8'), Date.now());
    return { kind: 'new', status: 'RECEIVED' };
  }); // <- COMMIT xong
  if (r.kind === 'conflict') { log(NAME, `409 ${ev.event_id} trùng ID khác payload`); evt(NAME, NAME, `✗ ${ev.event_id} trùng ID nhưng khác payload → 409`, 'err'); return sendJson(res, 409, { error: 'same event_id, different payload' }); }
  log(NAME, `${ev.event_id} ${r.kind === 'new' ? 'đã lưu inbox' : 'trùng, bỏ qua'} (attempt ${req.headers['x-delivery-attempt'] || '-'})`);
  evt(NAME, 'receiver-db', r.kind === 'new' ? `✓ HMAC hợp lệ · COMMIT inbox ${ev.event_id} = RECEIVED` : `✓ HMAC hợp lệ · ${ev.event_id} đã có → bỏ qua (không thêm dòng)`, 'db');
  marker(NAME, 'receiver.after_commit_before_202'); // F6c: đã commit nhưng chưa kịp trả 202
  return sendJson(res, 202, { event_id: ev.event_id, status: r.status });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let m;
  try {
    if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { service: NAME });
    if (req.method === 'POST' && url.pathname === '/webhooks/summaries') return await webhook(req, res);
    if (req.method === 'POST' && url.pathname === '/admin/fault') {
      const b = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      faults = Array.isArray(b.responses) ? b.responses.filter((x) => ['500', '429', 'hang'].includes(x)) : [];
      log(NAME, `hàng đợi lỗi: [${faults.join(', ')}]`);
      evt(NAME, NAME, faults.length ? `đặt lỗi giả lập cho ${faults.length} request tới: ${faults.join(' → ')}` : 'xóa hàng đợi lỗi giả lập', 'note');
      return sendJson(res, 200, { queued: faults.length });
    }
    if (req.method === 'GET' && (m = url.pathname.match(/^\/inbox\/([^/]+)$/))) {
      const row = db.prepare('SELECT event_id,status,received_at,processed_at FROM inbox WHERE source=? AND event_id=?').get(CFG.SOURCE, m[1]);
      return row ? sendJson(res, 200, row) : sendJson(res, 404, { error: 'not found' });
    }
    if (req.method === 'GET' && (m = url.pathname.match(/^\/videos\/([^/]+)\/summary$/))) {
      const row = db.prepare('SELECT video_id,version,summary,applied_count,last_event_id FROM video_summaries WHERE video_id=?').get(m[1]);
      return row ? sendJson(res, 200, row) : sendJson(res, 404, { error: 'no summary yet' });
    }
    sendJson(res, 404, { error: 'not found' });
  } catch (e) { log(NAME, 'lỗi: ' + e.message); if (!res.headersSent) sendJson(res, 500, { error: e.message }); }
});
server.listen(CFG.RECEIVER_PORT, CFG.HOST, () => log(NAME, `lắng nghe ${CFG.HOST}:${CFG.RECEIVER_PORT}`));
