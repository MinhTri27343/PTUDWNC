// Định nghĩa ca kiểm. `expected[i]` được viết TRƯỚC; run(c) gọi c.check(observed, pass) đúng thứ tự.
// Không bao giờ chỉnh expected cho khớp observed.
const outs = (atts) => atts.map((a) => a.outcome + (a.http_status ? `(${a.http_status})` : '')).join(', ') || '(không có)';
const gapsOf = (atts) => atts.slice(1).map((a, i) => a.started_at - atts[i].started_at);

const DEFS = [
  {
    id: 'H0', title: 'Happy path', rule: 'Giao thành công đầu-cuối: complete -> outbox -> webhook -> inbox -> worker.',
    expected: [
      'POST /jobs/J42/complete trả 200 với event_id E42',
      'outbox E42 ở trạng thái DELIVERED',
      'đúng 1 delivery attempt, outcome ACKNOWLEDGED',
      'inbox E42 ở trạng thái PROCESSED',
      'video V7 có version 1 và applied_count 1',
      'hộp thư có đúng 1 email báo cáo cho E42',
    ],
    async run(c) {
      const r = await c.complete('J42');
      c.check(`HTTP ${r.status}, event_id=${r.body && r.body.event_id}`, r.status === 200 && r.body.event_id === 'E42');
      await c.waitDelivered(); await c.waitProcessed();
      const o = await c.outbox();
      c.check(`outbox status=${o.status}`, o.status === 'DELIVERED');
      const a = await c.attempts();
      c.check(`${a.length} attempt: ${outs(a)}`, a.length === 1 && a[0].outcome === 'ACKNOWLEDGED');
      const i = await c.inboxRow();
      c.check(`inbox status=${i && i.status}`, !!i && i.status === 'PROCESSED');
      const v = await c.summaryRow();
      c.check(v ? `version=${v.version}, applied_count=${v.applied_count}` : 'không có dòng V7', !!v && v.version === 1 && v.applied_count === 1);
      const mb = await c.mailbox();
      c.check(`${mb.length} email: ${mb.map((m) => m.event_id).join(', ')}`, mb.length === 1 && mb[0].event_id === 'E42');
    },
  },
  {
    id: 'F1', title: 'Sender chết trong transaction', rule: 'Transaction chưa commit thì không để lại gì; gọi lại complete được.',
    expected: [
      'sender-api bị SIGKILL (down) khi đang ở marker sender.in_txn',
      'sau khi khởi động lại: job J42 vẫn READY và outbox có 0 dòng',
      'gọi lại complete J42 trả 200, job J42 DONE và outbox có event E42',
      'E42 cuối cùng được giao (DELIVERED)',
    ],
    async run(c) {
      await c.arm('sender-api', 'sender.in_txn');
      await c.complete('J42'); // kết nối sẽ đứt
      await c.waitDown('sender-api');
      c.check('sender-api down sau khi gọi complete', true);
      await c.startAndWait('sender-api');
      const d = await c.db();
      const j = d.sender.jobs.find((x) => x.job_id === 'J42');
      c.check(`job J42 status=${j && j.status}, outbox=${d.sender.outbox.length} dòng`, !!j && j.status === 'READY' && d.sender.outbox.length === 0);
      const r = await c.complete('J42');
      const d2 = await c.db();
      const j2 = d2.sender.jobs.find((x) => x.job_id === 'J42');
      c.check(`HTTP ${r.status}, job=${j2 && j2.status}, outbox=${d2.sender.outbox.map((o) => o.event_id)}`, r.status === 200 && j2.status === 'DONE' && d2.sender.outbox.some((o) => o.event_id === 'E42'));
      await c.waitDelivered();
      c.check('outbox E42 DELIVERED', true);
    },
  },
  {
    id: 'F2', title: 'Sender chết sau commit', rule: 'Commit xong là sự kiện bền; relay giao sau khi sender hồi phục.',
    expected: [
      'sender-api bị SIGKILL sau commit (marker sender.after_commit)',
      'sau restart sender: job J42 DONE và outbox E42 PENDING (relay đang tắt)',
      'bật relay: outbox E42 chuyển DELIVERED',
      'có đúng 1 attempt ACKNOWLEDGED',
    ],
    async run(c) {
      await c.svc('relay', 'stop');
      await c.waitDown('relay');
      await c.arm('sender-api', 'sender.after_commit');
      await c.complete('J42');
      await c.waitDown('sender-api');
      c.check('sender-api down sau commit', true);
      await c.startAndWait('sender-api');
      const d = await c.db();
      const j = d.sender.jobs.find((x) => x.job_id === 'J42');
      const o = d.sender.outbox.find((x) => x.event_id === 'E42');
      c.check(`job=${j && j.status}, outbox=${o && o.status}`, !!j && j.status === 'DONE' && !!o && o.status === 'PENDING');
      await c.startAndWait('relay');
      await c.waitDelivered();
      const o2 = await c.outbox();
      c.check(`outbox=${o2.status}`, o2.status === 'DELIVERED');
      const a = await c.attempts();
      c.check(`${a.length} attempt: ${outs(a)}`, a.length === 1 && a[0].outcome === 'ACKNOWLEDGED');
    },
  },
  {
    id: 'F3', title: 'Relay chết sau khi ghi STARTED', rule: 'Attempt STARTED mồ côi -> UNKNOWN; gửi lại cùng event_id, receiver khử trùng.',
    expected: [
      'relay bị SIGKILL ở marker relay.after_started_commit; có 1 attempt STARTED, outbox PENDING',
      'sau restart relay: attempt đầu chuyển STARTED -> UNKNOWN',
      'outbox E42 cuối cùng DELIVERED với attempt cuối ACKNOWLEDGED',
      'inbox có đúng 1 dòng E42 (cùng event_id)',
    ],
    async run(c) {
      await c.arm('relay', 'relay.after_started_commit');
      await c.complete('J42');
      await c.waitDown('relay');
      const a0 = await c.attempts(); const o0 = await c.outbox();
      c.check(`attempts=${outs(a0)}, outbox=${o0 && o0.status}`, a0.length === 1 && a0[0].outcome === 'STARTED' && o0 && o0.status === 'PENDING');
      await c.startAndWait('relay');
      await c.waitDelivered();
      const a = await c.attempts();
      c.check(`attempt đầu = ${a[0] && a[0].outcome}`, !!a[0] && a[0].outcome === 'UNKNOWN');
      const o = await c.outbox();
      c.check(`outbox=${o.status}, attempts=${outs(a)}`, o.status === 'DELIVERED' && a[a.length - 1].outcome === 'ACKNOWLEDGED');
      const ib = (await c.inbox()).filter((r) => r.event_id === 'E42');
      c.check(`${ib.length} dòng inbox E42`, ib.length === 1);
    },
  },
  {
    id: 'F4', title: 'Retry với backoff 1s/3s/9s', rule: 'Lỗi tạm thời (500, 429, timeout) được thử lại theo backoff; trùng lặp không nhân đôi.',
    expected: [
      '3 attempt đầu đều RETRYABLE (500, 429, timeout/hang), attempt thứ 4 ACKNOWLEDGED',
      'khoảng cách start-to-start giữa các attempt >= ~0.9s, >= ~2.9s, >= ~8.9s',
      'outbox E42 DELIVERED',
      'inject duplicate trả 202 và inbox vẫn đúng 1 dòng E42',
    ],
    async run(c) {
      await c.fault(['500', '429', 'hang']);
      await c.complete('J42');
      await c.waitDelivered('E42', 45000);
      const a = await c.attempts();
      const want = ['RETRYABLE', 'RETRYABLE', 'RETRYABLE', 'ACKNOWLEDGED'];
      c.check(`${a.length} attempt: ${outs(a)}`, a.length === 4 && want.every((w, i) => a[i].outcome === w));
      const g = gapsOf(a); const min = [900, 2900, 8900];
      c.check(`gaps(ms)=${g.join(', ')}`, g.length === 3 && min.every((m, i) => g[i] >= m));
      const o = await c.outbox();
      c.check(`outbox=${o.status}`, o.status === 'DELIVERED');
      const r = await c.inject('duplicate');
      const ib = (await c.inbox()).filter((x) => x.event_id === 'E42');
      c.check(`inject duplicate -> HTTP ${r.status}, inbox=${ib.length} dòng`, r.status === 202 && ib.length === 1);
    },
  },
  {
    id: 'F5', title: 'Chữ ký / timestamp không hợp lệ', rule: 'Webhook sai chữ ký, bị sửa, quá cũ, quá mới đều bị 401 và không ghi inbox.',
    expected: [
      'bad_signature trả 401',
      'tampered trả 401',
      'stale (ts -400s) trả 401',
      'future (ts +400s) trả 401',
      'inbox có 0 dòng sau 4 request bị từ chối',
      'valid trả 202',
    ],
    async run(c) {
      await c.svc('relay', 'stop'); await c.waitDown('relay');
      const r0 = await c.complete('J42'); // để outbox có E42 (relay tắt nên không tự giao)
      if (r0.status !== 200) throw new Error(`complete trả ${r0.status}`);
      const st = {};
      for (const k of ['bad_signature', 'tampered', 'stale', 'future']) {
        const r = await c.inject(k); st[k] = r.status;
        c.check(`${k} -> ${st[k]}`, st[k] === 401);
      }
      const ib = await c.inbox();
      c.check(`inbox ${ib.length} dòng`, ib.length === 0);
      const rv = await c.inject('valid');
      c.check(`valid -> ${rv.status}`, rv.status === 202);
    },
  },
  {
    id: 'F6', title: 'Idempotency và xung đột payload', rule: 'Trùng event_id + cùng payload là idempotent; khác payload là 409; chết trước 202 thì retry không nhân đôi.',
    expected: [
      'inject valid trả 202',
      'inject duplicate trả 202',
      'inbox chỉ có 1 dòng E42 sau valid + duplicate',
      'inject conflict (cùng event_id, summary khác) trả 409',
      'receiver-api bị SIGKILL tại receiver.after_commit_before_202 khi nhận E43',
      'sau restart receiver, relay retry: E43 DELIVERED và inbox có đúng 1 dòng E43',
    ],
    async run(c) {
      await c.svc('relay', 'stop'); await c.waitDown('relay');
      await c.complete('J42');
      const rv = await c.inject('valid'); const rd = await c.inject('duplicate');
      c.check(`valid -> ${rv.status}`, rv.status === 202);
      c.check(`duplicate -> ${rd.status}`, rd.status === 202);
      const n = (await c.inbox()).filter((x) => x.event_id === 'E42').length;
      c.check(`${n} dòng inbox E42`, n === 1);
      const rc = await c.inject('conflict');
      c.check(`conflict -> ${rc.status}`, rc.status === 409);
      await c.startAndWait('relay');
      await c.waitDelivered('E42');
      await c.arm('receiver-api', 'receiver.after_commit_before_202');
      await c.complete('J43');
      await c.waitDown('receiver-api', 20000);
      c.check('receiver-api down sau khi commit E43, trước khi trả 202', true);
      await c.startAndWait('receiver-api');
      await c.waitDelivered('E43', 40000);
      const m = (await c.inbox()).filter((x) => x.event_id === 'E43').length;
      const o = await c.outbox('E43');
      c.check(`outbox E43=${o.status}, inbox E43=${m} dòng`, o.status === 'DELIVERED' && m === 1);
    },
  },
  {
    id: 'F7', title: 'Worker chết giữa transaction', rule: 'Rollback hoàn toàn; xử lý lại chỉ áp dụng đúng 1 lần.',
    expected: [
      'worker bị SIGKILL tại worker.in_txn',
      'trong lúc worker chết: inbox E42 là RECEIVED và chưa có dòng V7 (rollback)',
      'sau restart worker: inbox E42 PROCESSED',
      'V7 version 1, applied_count 1',
      'hộp thư: 0 email khi worker chết (rollback), đúng 1 email sau khi xử lý lại',
    ],
    async run(c) {
      await c.arm('worker', 'worker.in_txn');
      await c.complete('J42');
      await c.waitDown('worker', 20000);
      c.check('worker down tại marker', true);
      const i = await c.inboxRow(); const v = await c.summaryRow();
      const mb0 = await c.mailbox();
      c.check(`inbox=${i && i.status}, V7=${v ? 'có' : 'chưa có'}, email=${mb0.length}`, !!i && i.status === 'RECEIVED' && !v && mb0.length === 0);
      await c.startAndWait('worker');
      await c.waitProcessed();
      const i2 = await c.inboxRow();
      c.check(`inbox=${i2.status}`, i2.status === 'PROCESSED');
      const v2 = await c.summaryRow();
      c.check(v2 ? `version=${v2.version}, applied_count=${v2.applied_count}` : 'không có V7', !!v2 && v2.version === 1 && v2.applied_count === 1);
      const mb1 = await c.mailbox();
      c.check(`${mb1.length} email: ${mb1.map((m) => m.event_id).join(', ')}`, mb1.length === 1 && mb1[0].event_id === 'E42');
    },
  },
  {
    id: 'F8', title: 'DEAD, lịch bền qua restart, replay', rule: 'Hết 4 lần thì DEAD; lịch retry bền; replay giữ nguyên event_id và raw_body.',
    expected: [
      'sau attempt RETRYABLE đầu, kill relay: outbox PENDING với attempts_in_round trong [1,3]',
      'sau khi bật lại relay: outbox E42 thành DEAD với đúng 4 attempt, không cái nào ACKNOWLEDGED',
      'attempt thứ 2 bắt đầu >= ~0.9s sau attempt 1 (lịch backoff còn hiệu lực sau restart)',
      'replay trả 200 với event_id E42, replay_round 1, status PENDING',
      'replay giữ nguyên raw_body (giống hệt trước replay)',
      'sau replay: outbox E42 DELIVERED, replay_round 1, inbox có đúng 1 dòng E42',
    ],
    async run(c) {
      await c.fault(['500', '500', '500', '500']);
      await c.complete('J42');
      await c.waitFor(async () => (await c.attempts()).some((a) => a.outcome === 'RETRYABLE'), 15000, 'attempt RETRYABLE đầu tiên');
      await c.svc('relay', 'kill'); await c.waitDown('relay');
      const o0 = await c.outbox();
      c.check(`outbox=${o0.status}, attempts_in_round=${o0.attempts_in_round}`, o0.status === 'PENDING' && o0.attempts_in_round >= 1 && o0.attempts_in_round <= 3);
      const before = await c.rawBodyOf('E42');
      await c.startAndWait('relay');
      await c.waitFor(async () => (await c.outbox()).status === 'DEAD', 45000, 'outbox E42 DEAD');
      const a = await c.attempts();
      c.check(`${a.length} attempt: ${outs(a)}`, a.length === 4 && a.every((x) => x.outcome !== 'ACKNOWLEDGED'));
      const g = gapsOf(a);
      c.check(`gaps(ms)=${g.join(', ')}`, g.length >= 1 && g[0] >= 900);
      await c.fault([]);
      const r = await c.api('POST', '/events/E42/replay');
      c.check(`HTTP ${r.status}, ${JSON.stringify(r.body)}`, r.status === 200 && r.body.event_id === 'E42' && r.body.replay_round === 1 && r.body.status === 'PENDING');
      const after = await c.rawBodyOf('E42');
      c.check(`raw_body ${before === after ? 'giống' : 'KHÁC'} (${(before || '').length}/${(after || '').length} ký tự)`, !!before && before === after);
      await c.waitDelivered('E42', 30000);
      const o = await c.outbox(); const ib = (await c.inbox()).filter((x) => x.event_id === 'E42');
      c.check(`outbox=${o.status}, replay_round=${o.replay_round}, inbox=${ib.length} dòng`, o.status === 'DELIVERED' && o.replay_round === 1 && ib.length === 1);
    },
  },
  {
    id: 'F9', title: 'Sự kiện cũ đến sau', rule: 'Phiên bản cũ (v1) đến sau v2 không ghi đè kết quả mới.',
    expected: [
      'complete J43: inbox E43 PROCESSED, V7 version 2, applied_count 1',
      'complete J42 (v1) sau đó: outbox E42 DELIVERED và inbox E42 PROCESSED',
      'V7 vẫn version 2 và applied_count vẫn 1',
      'hộp thư chỉ có 1 email (E43); sự kiện version cũ E42 không gửi thêm email',
    ],
    async run(c) {
      await c.complete('J43');
      await c.waitDelivered('E43'); await c.waitProcessed('E43');
      const v = await c.summaryRow();
      c.check(v ? `version=${v.version}, applied_count=${v.applied_count}` : 'không có V7', !!v && v.version === 2 && v.applied_count === 1);
      await c.complete('J42');
      await c.waitDelivered('E42'); await c.waitProcessed('E42');
      const o = await c.outbox('E42'); const i = await c.inboxRow('E42');
      c.check(`outbox=${o.status}, inbox=${i.status}`, o.status === 'DELIVERED' && i.status === 'PROCESSED');
      const v2 = await c.summaryRow();
      c.check(v2 ? `version=${v2.version}, applied_count=${v2.applied_count}` : 'không có V7', !!v2 && v2.version === 2 && v2.applied_count === 1);
      const mb = await c.mailbox();
      c.check(`${mb.length} email: ${mb.map((m) => m.event_id).join(', ')}`, mb.length === 1 && mb[0].event_id === 'E43');
    },
  },
  {
    id: 'F10', title: 'Worker tắt: ACK tách khỏi xử lý', rule: '202 nghĩa là đã lưu bền, không phải đã xử lý xong.',
    expected: [
      'với worker tắt: outbox E42 DELIVERED và inbox E42 RECEIVED',
      'GET /videos/V7/summary trả 404 (chưa xử lý)',
      'bật worker: inbox E42 PROCESSED',
      'GET /videos/V7/summary trả 200 với version 1',
    ],
    async run(c) {
      await c.svc('worker', 'stop'); await c.waitDown('worker');
      await c.complete('J42');
      await c.waitDelivered();
      await c.sleep(1500);
      const o = await c.outbox(); const i = await c.inboxRow();
      c.check(`outbox=${o.status}, inbox=${i && i.status}`, o.status === 'DELIVERED' && !!i && i.status === 'RECEIVED');
      const r = await c.http('GET', `http://127.0.0.1:${process.env.PORT_RECEIVER || 4200}/videos/V7/summary`);
      c.check(`HTTP ${r.status}`, r.status === 404);
      await c.startAndWait('worker');
      await c.waitProcessed();
      const i2 = await c.inboxRow();
      c.check(`inbox=${i2.status}`, i2.status === 'PROCESSED');
      const r2 = await c.http('GET', `http://127.0.0.1:${process.env.PORT_RECEIVER || 4200}/videos/V7/summary`);
      c.check(`HTTP ${r2.status}, version=${r2.body && r2.body.version}`, r2.status === 200 && r2.body.version === 1);
    },
  },
];

module.exports = { DEFS };
