# CONTRACT (nội bộ, chốt hợp đồng giữa các làn – KHÔNG đổi riêng)

Node 22 (CommonJS, không npm, không thư viện ngoài, SQLite bằng `node:sqlite`). Mọi service bind `127.0.0.1`. Thư mục gốc: `Block-9/`.
Đã có sẵn (đọc, đừng sửa): `server/common.js` (CFG, sign, verify, marker, readBody, sendJson, log, sleep), `server/db.js` (openSender, openReceiver, tx, resetAll).

## Process
| name | file | cổng | ghi chú |
|---|---|---|---|
| `sender-api` | `server/sender-api.js` | 4100 | DB `data/sender.db` |
| `relay` | `server/relay.js` | – | DB `data/sender.db`, gọi receiver |
| `receiver-api` | `server/receiver-api.js` | 4200 | DB `data/receiver.db` |
| `worker` | `server/worker.js` | – | DB `data/receiver.db` |
| control + web | `start.js` + `server/control.js` | 4000 | spawn 4 process trên, phục vụ `public/` |

Mỗi service in log ra stdout dạng `[<name>] thông điệp`. Marker in `MARKER <tên>`, nếu đang "armed" thì in thêm `PAUSED <tên>` rồi treo (đợi bị SIGKILL).
Arm bằng cách ghi tên marker vào file `data/ctl/<name>.pause`. Tên marker: `sender.in_txn`, `sender.after_commit`, `relay.after_started_commit`, `relay.after_http_before_mark`, `receiver.after_commit_before_202`, `worker.in_txn`.

## Schema (thời gian là epoch **ms** integer)
sender.db: `jobs(job_id, video_id, version, summary, status READY|DONE, completed_at)`; `outbox(event_id, job_id UNIQUE, raw_body, status PENDING|DELIVERED|DEAD, next_attempt_at, attempts_in_round, replay_round, created_at)`; `delivery_attempts(attempt_id, event_id, round, attempt_no, outcome STARTED|ACKNOWLEDGED|RETRYABLE|REJECTED|UNKNOWN, http_status, error, started_at, finished_at)`.
receiver.db: `inbox(source, event_id, payload_hash, raw_body, status RECEIVED|PROCESSED, received_at, processed_at)`; `video_summaries(video_id, version, summary, applied_count, last_event_id)`.
Fixture: J42 (V7, v1), J43 (V7, v2), cả hai `READY`. Event id = `E` + số job (`E42`).

## Sender API (4100)
- `POST /jobs/:job_id/complete` → `200 {event_id, status:"PENDING"|..., job_status:"DONE"}`; job lạ `404`. Idempotent.
- `GET /events/:event_id` → `200 {event_id, status, replay_round, attempts:[{round,attempt_no,outcome,http_status,started_at,finished_at}]}`; `404`.
- `POST /events/:event_id/replay` → `200 {event_id, status:"PENDING", replay_round}`; không DEAD `409`; không có `404`.
- `GET /health` → `200 {service:"sender-api"}`.

## Receiver API (4200)
- `POST /webhooks/summaries` (headers `X-Webhook-Timestamp`, `X-Webhook-Signature`, `X-Delivery-Attempt`) → `202 {event_id, status}` | `400` | `401` | `409`.
- `GET /inbox/:event_id` → `200 {event_id,status,received_at,processed_at}` | `404`.
- `GET /videos/:video_id/summary` → `200 {video_id,version,summary,applied_count,last_event_id}` | `404 {error}`.
- `POST /admin/fault` body `{"responses":["500","429","hang"]}` → mỗi webhook request tiêu thụ 1 phần tử trước khi xử lý (`500`→500, `429`→429 + `Retry-After: 1`, `hang`→không trả lời 5s rồi hủy socket). Mảng rỗng = xóa hàng đợi. Trả `200 {queued:n}`.
- `GET /health` → `200 {service:"receiver-api"}`.

## Control API (4000) – JSON, gọi từ `public/*` và `cases/*`
- `GET /api/state` → `{services:[{name,up,pid,port,sinceMs}], db:{sender:{jobs:[],outbox:[],delivery_attempts:[]}, receiver:{inbox:[],video_summaries:[]}}, armed:{"<service>":"<marker>"|null}, lastLogId:n, now:ms}`. DB đọc bằng kết nối riêng, lỗi/khoá thì trả mảng rỗng, không được 500.
- `GET /api/logs?since=<id>` → `{logs:[{id,ts,service,line}], lastLogId}` (ring buffer 2000 dòng; `service` có thêm `control`/`harness`).
- `POST /api/svc/:name/:action` (`start|stop|kill`; stop=SIGTERM, kill=SIGKILL) → `{ok:true,up:bool}`.
- `POST /api/arm` `{service, marker, autoKill:boolean}`; `POST /api/disarm` `{service}`. `autoKill`: control thấy dòng `MARKER <tên>` của service đó thì SIGKILL ngay, ghi log `control: SIGKILL <service> tại marker <tên>`, gỡ arm.
- `POST /api/reset` → reset fixture (resetAll + xóa file arm + `POST receiver /admin/fault {"responses":[]}` best-effort) → `{ok:true}`.
- `POST /api/fault` `{responses:[...]}` → proxy tới receiver `/admin/fault`.
- `POST /api/inject` `{kind, event_id?}` → control tự dựng webhook gửi thẳng `receiver-api` (không qua relay), trả `{status, body}`. `kind`: `valid` (event theo job J42 hoặc `event_id`), `bad_signature`, `tampered` (ký đúng rồi sửa 1 byte body), `stale` (ts −400s), `future` (ts +400s), `duplicate` (gửi lại y hệt event đã có trong outbox), `conflict` (cùng event_id, summary khác, ký hợp lệ). Mặc định dùng `raw_body` của event trong outbox (mặc định `E42`); `valid` nếu outbox chưa có thì tự dựng body từ job.
- `POST /api/events/:id/replay` → proxy sender replay.
- Khách hàng: `GET /api/customer/jobs` → `[{job_id,video_id,version,summary,status,event:{event_id,status}|null}]`; `POST /api/customer/jobs/:id/complete` → proxy sender complete; `GET /api/customer/videos/:id` → `{found:bool, ...receiver body}`.
- Ca kiểm: `GET /api/cases` → `[{id,title,rule,expected:[string]}]`; `POST /api/cases/:id/run` → kết quả `run()`; `POST /api/cases/run-all` → `[kết quả]`. Chạy tuần tự, mutex (đang chạy thì `409`).
- Phục vụ tĩnh: `/` → `public/index.html` (web khách hàng), `/ops` → `public/ops.html`.

## Module ca kiểm `cases/index.js`
`list()` → như `/api/cases`; `async run(id)` → `{id,title,pass:boolean,steps:[{expected,observed,pass}],killLog:[string],evidenceDir}`. Chỉ giao tiếp qua HTTP với control (`http://127.0.0.1:4000/api/*`) và đọc state từ `/api/state`; ghi evidence vào `evidence/<id>/` (`expected.md`, `observed.md`, `db-sender.json`, `db-receiver.json`, `kill-log.txt`). Tuyệt đối không sửa expected cho khớp observed. CLI: `node cases/run.js [H0 F1 ...]` (mặc định chạy hết; nếu control chưa chạy thì in lỗi rõ ràng).

## Diễn giải ca (giả định, cần ghi vào SCRIPT.md)
- H0: complete J42 → outbox DELIVERED, 1 attempt ACKNOWLEDGED, inbox PROCESSED, V7 version 1, applied_count 1.
- F1: arm `sender.in_txn` autoKill, `complete` J42 → sender chết; restart; job vẫn READY, outbox 0 dòng; gọi lại complete OK.
- F2: stop relay; arm `sender.after_commit` autoKill; complete J42 → sender chết sau commit; job DONE + outbox PENDING; start sender, relay → DELIVERED sau 2xx.
- F3: arm `relay.after_started_commit` autoKill; complete → relay chết; restart relay → attempt STARTED thành UNKNOWN, gửi lại cùng event_id, inbox 1 dòng, DELIVERED.
- F4: fault `["500","429","hang"]` rồi complete → attempts RETRYABLE×3 rồi ACKNOWLEDGED, khoảng cách ≥1s,≥3s,≥9s…(4 lần tổng cộng: 3 lỗi + 1 thành công; chờ 1s,3s,9s giữa các lần); inject `duplicate` → 202, inbox vẫn 1 dòng.
- F5: inject `bad_signature`, `tampered`, `stale`, `future` → đều 401, inbox 0 dòng; `valid` → 202.
- F6: (a) inject valid rồi `duplicate` → cả hai 202, 1 dòng; (b) `conflict` → 409; (c) arm `receiver.after_commit_before_202` autoKill rồi complete → receiver chết, restart, relay retry → inbox 1 dòng.
- F7: arm `worker.in_txn` autoKill; complete; worker chết giữa transaction; restart → inbox PROCESSED, applied_count 1.
- F8: fault `["500","500","500","500"]` + complete → 4 attempt, outbox DEAD; kill+start relay trước lần thử thứ 2 để chứng minh lịch bền; replay → cùng event_id & raw_body, replay_round 1, DELIVERED.
- F9: complete J43 và đợi PROCESSED (V7 v2); rồi complete J42 → V7 vẫn version 2, applied_count vẫn 1, inbox E42 PROCESSED.
- F10: stop worker; complete J42 → outbox DELIVERED, inbox RECEIVED, `GET /videos/V7/summary` 404; start worker → 200.
Mọi ca: `POST /api/reset` đầu ca, start đủ 4 service nếu đang tắt; cuối ca để hệ thống ở trạng thái 4 service chạy.
