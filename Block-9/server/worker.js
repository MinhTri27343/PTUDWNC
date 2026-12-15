// Receiver worker: một transaction = (khóa ghi) + cập nhật nghiệp vụ nếu version mới hơn + PROCESSED (quy tắc 6).
const { log, evt, marker, sleep } = require('./common');
const { openReceiver, tx } = require('./db');

const NAME = 'worker';
const db = openReceiver();

function processOne() {
  // BEGIN IMMEDIATE giữ khóa ghi SQLite suốt transaction (tương đương SELECT ... FOR UPDATE)
  return tx(db, () => {
    const row = db.prepare("SELECT source,event_id,raw_body FROM inbox WHERE status='RECEIVED' ORDER BY received_at LIMIT 1").get();
    if (!row) return null;
    const { data } = JSON.parse(row.raw_body);
    const cur = db.prepare('SELECT version FROM video_summaries WHERE video_id=?').get(data.video_id);
    let applied = false;
    if (!cur) {
      db.prepare('INSERT INTO video_summaries (video_id,version,summary,applied_count,last_event_id) VALUES (?,?,?,1,?)').run(data.video_id, data.version, data.summary, row.event_id);
      applied = true;
    } else if (data.version > cur.version) {
      db.prepare('UPDATE video_summaries SET version=?, summary=?, applied_count=applied_count+1, last_event_id=? WHERE video_id=?').run(data.version, data.summary, row.event_id, data.video_id);
      applied = true;
    }
    if (applied) { // email báo cáo ghi cùng commit => mỗi sự kiện đúng một email, không bị gửi lại khi trùng/restart
      db.prepare('INSERT OR IGNORE INTO mailbox (event_id,to_addr,subject,body,sent_at) VALUES (?,?,?,?,?)').run(row.event_id, 'khachhang@videosum.local',
        `[VideoSum] Video ${data.video_id} đã có bản tóm tắt (phiên bản ${data.version})`,
        `Xin chào,

Video ${data.video_id} đã được tóm tắt xong (job ${data.job_id}, phiên bản ${data.version}).

Nội dung tóm tắt:
${data.summary}

Mã sự kiện: ${row.event_id}

— Đội ngũ VideoSum`, Date.now());
    }
    marker(NAME, 'worker.in_txn'); // F7: kill ở đây => rollback, chưa PROCESSED, chưa áp dụng
    db.prepare("UPDATE inbox SET status='PROCESSED', processed_at=? WHERE source=? AND event_id=?").run(Date.now(), row.source, row.event_id);
    return { event_id: row.event_id, applied, version: data.version };
  });
}

(async () => {
  log(NAME, 'khởi động');
  for (;;) {
    try {
      const r = processOne();
      if (r) evt(NAME, 'receiver-db', `COMMIT 1 transaction: ${r.applied ? `áp dụng version ${r.version} + gửi email + ` : `bỏ qua (version ${r.version} cũ hơn) + `}${r.event_id}=PROCESSED`, 'db');
      if (r) log(NAME, `${r.event_id} PROCESSED ${r.applied ? `(áp dụng version ${r.version})` : `(version ${r.version} cũ hơn, bỏ qua nghiệp vụ)`}`);
      else await sleep(400);
    } catch (e) { log(NAME, 'lỗi: ' + e.message); await sleep(500); }
  }
})();
