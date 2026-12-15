// Sender API: job DONE + outbox INSERT trong CÙNG MỘT transaction (quy tắc 1).
const http = require('http');
const { CFG, log, evt, marker, sendJson } = require('./common');
const { openSender, tx } = require('./db');

const NAME = 'sender-api';
const db = openSender();

function completeJob(jobId) {
  return tx(db, () => { // BEGIN IMMEDIATE ... COMMIT (cả hai ghi cùng commit)
    const job = db.prepare('SELECT * FROM jobs WHERE job_id=?').get(jobId);
    if (!job) return null;
    db.prepare("UPDATE jobs SET status='DONE', completed_at=COALESCE(completed_at,?) WHERE job_id=?").run(Date.now(), jobId);
    marker(NAME, 'sender.in_txn'); // F1: kill ở đây => rollback, không có job DONE lẫn outbox
    let ev = db.prepare('SELECT event_id, status FROM outbox WHERE job_id=?').get(jobId);
    if (!ev) {
      const eventId = 'E' + jobId.replace(/^J/, '');
      const raw = JSON.stringify({ // serialize MỘT lần, lưu bất biến
        event_id: eventId, type: 'summary.completed', schema_version: 1,
        occurred_at: new Date().toISOString(),
        data: { job_id: job.job_id, video_id: job.video_id, version: job.version, summary: job.summary },
      });
      const now = Date.now();
      db.prepare("INSERT INTO outbox (event_id,job_id,raw_body,status,next_attempt_at,attempts_in_round,replay_round,created_at) VALUES (?,?,?,'PENDING',?,0,0,?)")
        .run(eventId, jobId, raw, now, now);
      ev = { event_id: eventId, status: 'PENDING' };
    }
    return ev;
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let m;
  try {
    if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { service: NAME });

    if (req.method === 'POST' && (m = url.pathname.match(/^\/jobs\/([^/]+)\/complete$/))) {
      evt('client', 'sender-api', `POST /jobs/${m[1]}/complete`, 'req');
      const ev = completeJob(decodeURIComponent(m[1]));
      if (!ev) { evt('sender-api', 'client', '404 job không tồn tại', 'err'); return sendJson(res, 404, { error: 'job not found' }); }
      evt('sender-api', 'sender-db', `COMMIT 1 transaction: job ${m[1]}=DONE + outbox ${ev.event_id}`, 'db');
      log(NAME, `job ${m[1]} DONE, outbox ${ev.event_id} ${ev.status}`);
      marker(NAME, 'sender.after_commit'); // F2: kill sau commit, relay sẽ gửi sau
      const j = db.prepare('SELECT status FROM jobs WHERE job_id=?').get(m[1]);
      const o = db.prepare('SELECT status FROM outbox WHERE event_id=?').get(ev.event_id);
      evt('sender-api', 'client', `200 OK (event ${ev.event_id})`, 'res');
      return sendJson(res, 200, { event_id: ev.event_id, status: o.status, job_status: j.status });
    }

    if (req.method === 'GET' && (m = url.pathname.match(/^\/events\/([^/]+)$/))) {
      const o = db.prepare('SELECT event_id,status,replay_round FROM outbox WHERE event_id=?').get(m[1]);
      if (!o) return sendJson(res, 404, { error: 'event not found' });
      const attempts = db.prepare('SELECT round,attempt_no,outcome,http_status,started_at,finished_at FROM delivery_attempts WHERE event_id=? ORDER BY attempt_id').all(m[1]);
      return sendJson(res, 200, { ...o, attempts });
    }

    if (req.method === 'POST' && (m = url.pathname.match(/^\/events\/([^/]+)\/replay$/))) {
      evt('client', 'sender-api', `POST /events/${m[1]}/replay`, 'req');
      const out = tx(db, () => {
        const o = db.prepare('SELECT status, replay_round FROM outbox WHERE event_id=?').get(m[1]);
        if (!o) return 404;
        if (o.status !== 'DEAD') return 409;
        // giữ nguyên event_id và raw_body; chỉ mở vòng gửi mới
        db.prepare("UPDATE outbox SET status='PENDING', attempts_in_round=0, replay_round=replay_round+1, next_attempt_at=? WHERE event_id=?").run(Date.now(), m[1]);
        return db.prepare('SELECT replay_round FROM outbox WHERE event_id=?').get(m[1]).replay_round;
      });
      if (out === 404) { evt('sender-api', 'client', '404 event không tồn tại', 'err'); return sendJson(res, 404, { error: 'event not found' }); }
      if (out === 409) { evt('sender-api', 'client', '409 chỉ replay được event DEAD', 'err'); }
      if (out === 409) return sendJson(res, 409, { error: 'only DEAD events can be replayed' });
      log(NAME, `replay ${m[1]} -> vòng ${out}`);
      evt('sender-api', 'sender-db', `COMMIT replay ${m[1]}: DEAD → PENDING (vòng ${out}, giữ nguyên event_id + raw_body)`, 'db');
      evt('sender-api', 'client', '200 OK (replay)', 'res');
      return sendJson(res, 200, { event_id: m[1], status: 'PENDING', replay_round: out });
    }
    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    log(NAME, 'lỗi: ' + e.message);
    sendJson(res, 500, { error: e.message });
  }
});
server.listen(CFG.SENDER_PORT, CFG.HOST, () => log(NAME, `lắng nghe ${CFG.HOST}:${CFG.SENDER_PORT}`));
