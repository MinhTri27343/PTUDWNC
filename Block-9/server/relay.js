// Relay: quét outbox, gửi webhook có chữ ký, ghi lịch sử từng lần gửi (quy tắc 2, 3).
const { CFG, sign, log, evt, marker, sleep } = require('./common');
const { openSender, tx } = require('./db');

const NAME = 'relay';
const db = openSender();

// Khởi động lại: attempt dang dở STARTED -> UNKNOWN; hết lượt thì DEAD, còn lượt thì hẹn gửi lại.
function recover() {
  const now = Date.now();
  const stuck = db.prepare("SELECT attempt_id, event_id FROM delivery_attempts WHERE outcome='STARTED'").all();
  for (const a of stuck) {
    tx(db, () => {
      db.prepare("UPDATE delivery_attempts SET outcome='UNKNOWN', finished_at=?, error='relay restart: kết quả không xác định' WHERE attempt_id=?").run(now, a.attempt_id);
      const o = db.prepare('SELECT status, attempts_in_round FROM outbox WHERE event_id=?').get(a.event_id);
      if (o && o.status === 'PENDING') {
        if (o.attempts_in_round >= CFG.MAX_ATTEMPTS) db.prepare("UPDATE outbox SET status='DEAD' WHERE event_id=?").run(a.event_id);
        else db.prepare('UPDATE outbox SET next_attempt_at=? WHERE event_id=?').run(now + CFG.BACKOFF_MS[o.attempts_in_round - 1], a.event_id);
      }
    });
    log(NAME, `attempt dang dở #${a.attempt_id} của ${a.event_id} -> UNKNOWN`);
    evt('relay', 'sender-db', `khởi động lại: attempt dang dở của ${a.event_id}: STARTED → UNKNOWN`, 'db');
  }
}

function retryAfterMs(h) { return typeof h === 'string' && /^\d{1,6}$/.test(h.trim()) ? Number(h) * 1000 : 0; }

async function deliverOne(o) {
  const n = o.attempts_in_round + 1;
  evt('relay', 'sender-db', `đọc outbox ${o.event_id} (PENDING, đến hạn gửi)`, 'db');
  const attemptId = tx(db, () => { // commit STARTED TRƯỚC khi gọi HTTP
    db.prepare('UPDATE outbox SET attempts_in_round=? WHERE event_id=?').run(n, o.event_id);
    return Number(db.prepare("INSERT INTO delivery_attempts (event_id,round,attempt_no,outcome,started_at) VALUES (?,?,?,'STARTED',?)")
      .run(o.event_id, o.replay_round, n, Date.now()).lastInsertRowid);
  });
  log(NAME, `gửi ${o.event_id} (vòng ${o.replay_round}, lần ${n}/${CFG.MAX_ATTEMPTS})`);
  evt('relay', 'sender-db', `COMMIT attempt #${n} = STARTED (trước khi gọi HTTP)`, 'db');
  marker(NAME, 'relay.after_started_commit'); // F3

  evt('relay', 'receiver-api', `POST webhook ${o.event_id} · lần ${n} · HMAC`, 'req');
  const raw = Buffer.from(o.raw_body, 'utf8');
  const ts = Math.floor(Date.now() / 1000);
  let status = null, retryAfter = 0, error = null;
  try {
    const res = await fetch(CFG.RECEIVER_URL, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(CFG.TIMEOUT_MS), body: raw,
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Timestamp': String(ts),
        'X-Webhook-Signature': sign(CFG.SECRET, ts, raw), 'X-Delivery-Attempt': 'A' + n },
    });
    status = res.status; retryAfter = retryAfterMs(res.headers.get('retry-after'));
    await res.arrayBuffer().catch(() => {});
  } catch (e) { error = e.name === 'TimeoutError' ? 'timeout 2s' : (e.cause && e.cause.code) || e.message; }

  evt('receiver-api', 'relay', status !== null ? `HTTP ${status}` : `${error} (không có phản hồi)`, status !== null && status < 300 ? 'res' : 'err');
  marker(NAME, 'relay.after_http_before_mark'); // đã có phản hồi nhưng chưa ghi DB

  let outcome, outboxStatus = 'PENDING', next = null;
  if (status !== null && status >= 200 && status < 300) { outcome = 'ACKNOWLEDGED'; outboxStatus = 'DELIVERED'; }
  else if (status !== null && status >= 300 && status < 500 && status !== 429) { outcome = 'REJECTED'; outboxStatus = 'DEAD'; }
  else { // timeout, lỗi kết nối, 429, 5xx
    outcome = 'RETRYABLE';
    if (n >= CFG.MAX_ATTEMPTS) outboxStatus = 'DEAD';
    else next = Date.now() + Math.max(CFG.BACKOFF_MS[n - 1], retryAfter);
  }
  tx(db, () => {
    db.prepare('UPDATE delivery_attempts SET outcome=?, http_status=?, error=?, finished_at=? WHERE attempt_id=?').run(outcome, status, error, Date.now(), attemptId);
    if (next) db.prepare('UPDATE outbox SET status=?, next_attempt_at=? WHERE event_id=?').run(outboxStatus, next, o.event_id);
    else db.prepare('UPDATE outbox SET status=? WHERE event_id=?').run(outboxStatus, o.event_id);
  });
  evt('relay', 'sender-db', `COMMIT attempt = ${outcome}` + (outboxStatus !== 'PENDING' ? `; outbox ${o.event_id} = ${outboxStatus}` : next ? `; hẹn gửi lại sau ${Math.round((next - Date.now()) / 100) / 10}s` : ''), 'db');
  log(NAME, `${o.event_id} lần ${n}: ${status ?? error} -> ${outcome}${outboxStatus !== 'PENDING' ? ' => ' + outboxStatus : next ? ` (thử lại sau ${next - Date.now()}ms)` : ''}`);
}

(async () => {
  log(NAME, 'khởi động');
  recover();
  for (;;) {
    try {
      const o = db.prepare("SELECT * FROM outbox WHERE status='PENDING' AND next_attempt_at<=? ORDER BY next_attempt_at LIMIT 1").get(Date.now());
      if (o) await deliverOne(o); else await sleep(300);
    } catch (e) { log(NAME, 'lỗi: ' + e.message); await sleep(500); }
  }
})();
