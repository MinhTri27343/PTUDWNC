# Block 9 – Giao sự kiện tin cậy (outbox / inbox / webhook): Kế hoạch triển khai

> **Dành cho agent thực thi:** dùng `superpowers:subagent-driven-development` (khuyến nghị) hoặc `superpowers:executing-plans`. Mỗi bước dùng checkbox `- [ ]`.
> **Trạng thái:** CHỜ REVIEW. Chưa có dòng code nào được viết. Chỉ bắt đầu sau khi người dùng nói "approve".

**Mục tiêu:** Xây hệ thống 4 process (sender API, relay, receiver API, receiver worker) trên 2 DB độc lập, giao sự kiện `summary.completed` đúng ít nhất một lần, chống áp dụng lặp, và chứng minh phục hồi bằng kill process thật.

**Kiến trúc:** Sender ghi `jobs=DONE` và `outbox` trong 1 transaction. Relay quét outbox, gọi webhook có chữ ký HMAC. Receiver API xác minh, lưu `inbox`, commit rồi mới trả `202`. Receiver worker khóa dòng inbox, cập nhật `video_summaries` nếu version lớn hơn, và đánh dấu `PROCESSED` trong cùng một commit.s

**Tech stack (đề xuất, xem Câu hỏi mở #1):** Python 3.13 + `psycopg[binary]==3.3.9` (như Block 8), `http.server` chuẩn (cần đọc raw body), PostgreSQL 17 (1 server, 2 database), Docker Compose, pytest, PowerShell cho script chạy/dừng.

**Spec:** https://pub.nndkhoa9.win/webadv/w8/block-09-reliable-events-interactive.html (nguồn duy nhất). Trang không định nghĩa chi tiết H0 và từng ca F; phần diễn giải ở §"Diễn giải các ca kiểm" là **giả định của kế hoạch** cần bạn duyệt.

## Global Constraints (copy từ spec)

- Bắt đầu từ repo trống; không starter. Không frontend, broker, CDC, nhiều endpoint, nhiều relay. Không gọi LLM thật.
- 4 process dừng được riêng. 2 DB logic độc lập (được dùng chung 1 server), không transaction xuyên DB.
- Fixture: J42 (V7, version 1), J43 (V7, version 2).
- Header: `X-Webhook-Timestamp` (giây Unix, số nguyên), `X-Webhook-Signature` (64 ký tự hex), `X-Delivery-Attempt` (chỉ để đối chiếu log, ví dụ `A2`).
- Chữ ký: `signed_bytes = UTF8(timestamp + ".") || raw_body_bytes`; `signature = hex(HMAC_SHA256(secret, signed_bytes))`. Cửa sổ 300 giây, áp dụng cả timestamp ở tương lai. Kiểm tra **trước khi parse JSON**.
- Payload: `event_id` (vd `E42`), `type`=`summary.completed`, `schema_version`=1, `occurred_at`, `data{job_id, video_id, version, summary}`. Raw body serialize **một lần**, lưu bất biến, retry/replay gửi lại đúng byte đó.
- Enum: job `READY|DONE`; outbox `PENDING|DELIVERED|DEAD`; attempt `STARTED|ACKNOWLEDGED|RETRYABLE|REJECTED|UNKNOWN`; inbox `RECEIVED|PROCESSED`.
- Relay: timeout 2s, không theo redirect. `2xx`→DELIVERED. Timeout/lỗi kết nối/`429`/`5xx`→retry (`429` có `Retry-After` hợp lệ thì chờ ít nhất bằng đó). `3xx` và `4xx` khác→DEAD. Tối đa 4 lần mỗi vòng, chờ 1, 3, 9 giây theo `next_attempt_at` lưu bền. Hết lượt→DEAD. Replay chỉ cho event `DEAD`, giữ `event_id`.
- Mã phản hồi: sender `200`; receiver `202/400/401/409/404`; replay event không DEAD→`409`.
- Route quản trị chỉ mở trên loopback. `.env.example` không chứa secret thật.
- Phải nộp bảng ánh xạ nếu đổi tên bảng/route (kế hoạch này giữ nguyên tên của đề để khỏi cần bảng).

## Quyết định thiết kế (cần bạn duyệt)

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Python + `http.server`, cùng stack Block 8 | Cả nhóm đã quen, `rfile.read(Content-Length)` cho raw body chính xác |
| D2 | Port: sender `127.0.0.1:3100`, receiver `127.0.0.1:3200`, Postgres `127.0.0.1:55432`. Route `/admin/*` yêu cầu header `X-Admin-Token` | Trong Docker, request từ host không đến từ `127.0.0.1` của container, nên "loopback" được hiện thực bằng cách chỉ publish port lên `127.0.0.1` của host cộng token |
| D3 | Marker kill: `markers.hit(name)` in `MARKER <name>`; nếu file `/ctl/pause_at` chứa đúng `name` thì process ngủ vô hạn. Harness thấy marker trong log rồi chạy `docker kill` | Đáp ứng "chờ marker rồi kill process thật", không sửa logic nghiệp vụ |
| D4 | Fault injection ở receiver: `POST /admin/fault {"responses":["500","429","hang"]}`, mỗi webhook request tiêu thụ 1 phần tử | Tạo timeout/429/5xx có kiểm soát cho F4, F8 |
| D5 | Event id = `E` + số của job (`J42`→`E42`); `delivery_attempts.round` tăng mỗi lần replay | Khớp ví dụ `E42` trong spec |
| D6 | Mỗi ca chạy tuần tự, reset fixture cả 2 DB trước ca | Spec yêu cầu reset riêng từng ca |

## Diễn giải các ca kiểm (giả định, spec chỉ nêu tên và quy tắc)

| Ca | Quy tắc | Kịch bản đề xuất | Kỳ vọng chính |
|---|---|---|---|
| H0 | baseline | Chạy luồng bình thường J42 | outbox `DELIVERED`, 1 attempt `ACKNOWLEDGED`, inbox `PROCESSED`, V7 version 1, `applied_count=1` |
| F1 | 1 | Kill sender API tại marker giữa transaction (sau UPDATE job, trước COMMIT) | Rollback: job vẫn `READY`, không có dòng outbox. Gọi lại `complete` thì thành công |
| F2 | 1 | Kill sender API sau COMMIT, relay đang tắt. Sau đó bật relay | Job `DONE` + outbox `PENDING` còn nguyên, relay gửi, `DELIVERED` chỉ sau `2xx` |
| F3 | 2 | Kill relay tại marker sau commit `STARTED`, trước HTTP. Restart | Attempt `STARTED`→`UNKNOWN`, gửi lại cùng `event_id`, inbox 1 dòng |
| F4 | 3, 5 | Receiver trả `500`,`429`,`hang` rồi OK | Lịch sử attempt đúng thứ tự, khoảng chờ ≥1s/3s/9s, cuối cùng `DELIVERED`. Gửi trùng thì inbox vẫn 1 dòng |
| F5 | 4 | Sai chữ ký, sửa body, timestamp cũ, timestamp tương lai | Cả 4 trả `401`, inbox 0 dòng. Request hợp lệ trả `202` |
| F6 | 5 | (a) trùng cùng payload, (b) cùng ID khác payload (ký hợp lệ), (c) kill receiver sau commit inbox, trước `202` | (a) `202`, 1 dòng. (b) `409`. (c) relay retry, vẫn 1 dòng |
| F7 | 6 | Kill worker tại marker sau UPDATE nghiệp vụ, trước COMMIT. Restart | Rollback, chạy lại thì `applied_count=1`, inbox `PROCESSED` |
| F8 | 3 | Ép 4 lần lỗi→`DEAD`. Restart relay giữa các lần chờ. Gọi replay | Lịch chờ không mất sau restart. Replay giữ `event_id` và hash raw body, round mới, `DELIVERED` |
| F9 | 6 | Giao J43 (v2) xong rồi mới giao J42 (v1) | V7 vẫn version 2, `applied_count` không tăng cho J42, inbox J42 `PROCESSED` |
| F10 | 7 | Tắt worker, hoàn tất J42 | Sender `DELIVERED`, receiver inbox `RECEIVED`, `GET /videos/V7/summary`→`404`. Bật worker thì `200` |

## Review Focus (đầu vào spec không nêu, dễ lỗi nhất)

1. Body hợp lệ chữ ký nhưng JSON thiếu field hoặc sai kiểu (`data.version` là chuỗi) → `400`, không lưu inbox (Task 5).
2. Summary tiếng Việt có dấu/Unicode: chữ ký phải tính trên byte gốc, không phải chuỗi đã re-serialize (Task 2, 5).
3. Hai request `complete` đồng thời cho cùng job → đúng 1 dòng outbox, cả hai trả `200` (Task 3).
4. Header thiếu/sai định dạng (timestamp không phải số, signature không phải 64 hex) → `401`, không `500` (Task 2, 5).
5. `Retry-After` không hợp lệ (âm, chữ, HTTP-date) → bỏ qua, dùng lịch 1/3/9 (Task 4). Replay event không tồn tại → `404`.

## Cấu trúc file

```
Block-9/
  plan.md                       (file này)
  docker-compose.yml  .env.example  .gitignore  README.md
  db/sender/001_init.sql        jobs, outbox, delivery_attempts
  db/receiver/001_init.sql      inbox, video_summaries
  db/seed/sender_seed.sql       J42, J43
  src/Dockerfile  src/requirements.txt
  src/common/{config,db,signing,markers,http}.py
  src/sender_api/server.py      src/relay/relay.py
  src/receiver_api/server.py    src/receiver_worker/worker.py
  src/migrate.py                tạo 2 DB + chạy SQL + seed
  tests/unit/                   test từng service (Postgres thật, relay dùng stub HTTP)
  tests/cases/{h0,f1..f10}.py   kịch bản harness
  tests/harness/{docker_ctl,markers,snapshot,evidence}.py
  scripts/{up,down,reset,start-service,stop-service,run-case,run-all,collect-evidence}.ps1
  docs/{design.md,expected-vs-observed.md,limits.md}
  evidence/<case>/              expected.md, observed.md, db-sender.json, db-receiver.json, attempts.csv, kill-log.txt
```

## Cách phân công subagent

**Nguyên tắc:** subagent chỉ chạy song song khi file không giao nhau và interface đã chốt. Việc chạy ca kiểm dùng chung Docker/port nên **chạy tuần tự**, chỉ **viết** ca là song song được.

| Làn | Ai | Làm gì | Sở hữu file | Phụ thuộc |
|---|---|---|---|---|
| Wave 0 | Agent chính (tôi) | Task 1–2: khung repo, schema, compose, `common/*` | `db/`, `docker-compose.yml`, `src/common/`, `src/migrate.py` | Không |
| Wave 1-A | Subagent A | Task 3: Sender API | `src/sender_api/`, `tests/unit/test_sender_api.py` | Wave 0 |
| Wave 1-B | Subagent B | Task 4: Relay | `src/relay/`, `tests/unit/test_relay.py` | Wave 0 |
| Wave 1-C | Subagent C | Task 5: Receiver API | `src/receiver_api/`, `tests/unit/test_receiver_api.py` | Wave 0 |
| Wave 1-D | Subagent D | Task 6: Receiver worker | `src/receiver_worker/`, `tests/unit/test_worker.py` | Wave 0 |
| Wave 1-E | Subagent E | Task 7: harness + script PowerShell | `tests/harness/`, `scripts/` | Wave 0 |
| Wave 2 | Agent chính | Task 8: bật cả stack, chạy H0, sửa lỗi tích hợp | sửa theo cần | Wave 1 |
| Wave 3 | 3 subagent song song (viết ca), agent chính chạy tuần tự | Task 9–11: viết `tests/cases/*` | `tests/cases/` (mỗi subagent 1 nhóm file) | Wave 2 |
| Wave 4 | Subagent F + reviewer | Task 12: docs/evidence; Task 13: review toàn nhánh | `docs/`, `evidence/` | Wave 3 |

**Hợp đồng giữa các làn (chốt ở Wave 0, không ai được đổi riêng):** schema SQL, chữ ký hàm trong `common/`, route + mã phản hồi, tên marker, tên biến môi trường.

**Tên marker cố định:** `sender.in_txn` (F1), `sender.after_commit` (F2), `relay.after_started_commit` (F3), `relay.after_http_before_mark` (F4/F8), `receiver.after_commit_before_202` (F6c), `worker.in_txn` (F7).

**Phương án thay thế đã cân nhắc:**
- *Mỗi người trong nhóm 5 người tự giao 1 làn rồi dùng agent hỗ trợ*: song song tự nhiên nhưng cần họp chốt hợp đồng trước. Có thể kết hợp: Wave 1 chia cho 4–5 thành viên, mỗi người tự dùng agent cho làn của mình.
- *Chạy ca song song bằng nhiều compose project*: nhanh hơn nhưng phải đổi port và dung lượng Docker lớn, không cần cho 11 ca ngắn. Không chọn.
- *Một agent làm hết*: ít lỗi giao tiếp nhưng chậm và dồn context. Không chọn.

---

## Task 1: Khung repo, schema, compose, migrator

**Files:** Create `docker-compose.yml`, `.env.example`, `.gitignore`, `src/Dockerfile`, `src/requirements.txt`, `src/migrate.py`, `db/sender/001_init.sql`, `db/receiver/001_init.sql`, `db/seed/sender_seed.sql`, `scripts/{up,down,reset}.ps1`; Test: `tests/unit/test_schema.py`.

**Interfaces – Produces:** hai DB `sender_db`, `receiver_db`; service compose `postgres`, `migrator`, `sender-api`, `relay`, `receiver-api`, `receiver-worker`, `test`; volume `./.ctl:/ctl`.

Schema (tên cột cố định cho mọi task):
- `jobs(job_id text PK, video_id text, version int, summary text, status text CHECK IN ('READY','DONE'), completed_at timestamptz)`
- `outbox(event_id text PK, job_id text UNIQUE REFERENCES jobs, raw_body text NOT NULL, status text CHECK IN ('PENDING','DELIVERED','DEAD'), next_attempt_at timestamptz, attempts_in_round int DEFAULT 0, replay_round int DEFAULT 0, created_at timestamptz)`
- `delivery_attempts(attempt_id bigserial PK, event_id text REFERENCES outbox, round int, attempt_no int, outcome text CHECK IN (5 giá trị), http_status int NULL, error text NULL, started_at timestamptz, finished_at timestamptz NULL)`
- `inbox(source text, event_id text, payload_hash text, raw_body text, status text CHECK IN ('RECEIVED','PROCESSED'), received_at timestamptz, processed_at timestamptz NULL, PRIMARY KEY/UNIQUE (source,event_id))`
- `video_summaries(video_id text PK, version int, summary text, applied_count int DEFAULT 0, last_event_id text)`

- [ ] **Step 1:** Viết `tests/unit/test_schema.py` – các test `test_tables_exist_in_each_db`, `test_outbox_job_id_unique`, `test_inbox_source_event_unique`, `test_status_check_rejects_unknown_value`, `test_seed_has_J42_J43_ready`.
- [ ] **Step 2:** Chạy `docker compose run --rm test pytest tests/unit/test_schema.py -v` → FAIL (chưa có DB).
- [ ] **Step 3:** Viết SQL, `migrate.py` (tạo 2 DB nếu chưa có, chạy SQL theo thứ tự, seed idempotent), compose (healthcheck Postgres, migrator `depends_on: service_healthy`).
- [ ] **Step 4:** `scripts/up.ps1` rồi chạy lại test → PASS. `scripts/reset.ps1` truncate cả 2 DB và seed lại; kiểm tra chạy 2 lần liên tiếp vẫn ra đúng 2 job.
- [ ] **Step 5:** Checkpoint (commit chỉ khi bạn cho phép).

## Task 2: Thư viện dùng chung

**Files:** Create `src/common/{config,db,signing,markers,http}.py`; Test `tests/unit/test_signing.py`, `tests/unit/test_markers.py`.

**Interfaces – Produces:**
- `signing.sign(secret: str, timestamp: int, raw_body: bytes) -> str` (64 hex).
- `signing.verify(secret: str, ts_header: str | None, sig_header: str | None, raw_body: bytes, now: int, window: int = 300) -> VerifyResult` với `VerifyResult` là enum `OK | MALFORMED | BAD_SIGNATURE | STALE`; mọi giá trị khác `OK` ứng với `401`. Dùng `hmac.compare_digest`.
- `markers.hit(name: str) -> None` (in `MARKER <name>` rồi flush; nếu `/ctl/pause_at` chứa `name` thì ngủ vô hạn).
- `db.sender_db() -> psycopg.Connection`, `db.receiver_db() -> psycopg.Connection` (đọc biến môi trường, autocommit tắt).
- `http.read_raw_body(handler) -> bytes`, `http.send_json(handler, status: int, obj: dict, headers: dict | None = None)`, `http.require_admin(handler) -> bool` (so `X-Admin-Token`, tự trả `401` nếu sai).

- [ ] **Step 1:** Viết test: `test_sign_known_vector` (vector tự tính cố định), `test_verify_accepts_valid`, `test_verify_rejects_tampered_body`, `test_verify_rejects_old_timestamp_301s`, `test_verify_rejects_future_timestamp_301s`, `test_verify_accepts_boundary_300s`, `test_verify_malformed_headers_never_raise` (timestamp `abc`, `-1`, chữ ký 63 ký tự, chữ ký không hex, thiếu header), `test_sign_uses_exact_bytes_unicode` (summary tiếng Việt, kiểm byte gốc ≠ byte re-serialize khi khác khoảng trắng), `test_marker_pauses_only_on_matching_name`.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Cài đặt. Công thức chữ ký đúng như Global Constraints.
- [ ] **Step 4:** Chạy → PASS.
- [ ] **Step 5:** Checkpoint.

## Task 3: Sender API (Subagent A)

**Files:** Create `src/sender_api/server.py`; Test `tests/unit/test_sender_api.py`.

**Interfaces – Consumes:** Task 1 schema, Task 2 `db/http/markers`. **Produces:** `POST /jobs/:job_id/complete`, `GET /events/:event_id`, `POST /events/:event_id/replay` (admin token không cần, nhưng chỉ chấp nhận event `DEAD`).

Hành vi:
- `complete`: một transaction: `SELECT … FOR UPDATE` job → `UPDATE jobs SET status='DONE'` → `markers.hit('sender.in_txn')` → `INSERT outbox … ON CONFLICT (job_id) DO NOTHING` → COMMIT → `markers.hit('sender.after_commit')`. Job không tồn tại→`404`. Đã `DONE`→`200` cùng `event_id`. Raw body serialize một lần bằng `json.dumps(..., ensure_ascii=False, separators=(',',':'))` rồi encode UTF-8.
- `GET /events/:id`: trả `event_id`, `status`, `replay_round`, danh sách `attempts` (round, attempt_no, outcome, http_status). Không có→`404`.
- `replay`: chỉ khi `DEAD` → `PENDING`, `attempts_in_round=0`, `replay_round+1`, `next_attempt_at=now()`, **không đổi** `raw_body`/`event_id`. Không phải `DEAD`→`409`.

- [ ] **Step 1:** Test: `test_complete_creates_done_and_outbox_atomically`, `test_complete_twice_same_event`, `test_concurrent_complete_one_outbox_row` (2 thread), `test_complete_unknown_job_404`, `test_rollback_leaves_no_partial_state` (ép lỗi sau UPDATE, job vẫn `READY`), `test_raw_body_has_required_fields_and_vietnamese_unicode_unescaped`, `test_replay_requires_dead_409`, `test_replay_keeps_event_id_and_raw_body`, `test_get_unknown_event_404`.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Cài đặt `ThreadingHTTPServer` cổng 3100, hàm `complete_job(conn, job_id: str) -> tuple[str, str]` (event_id, status) tách riêng để test được không cần HTTP.
- [ ] **Step 4:** Chạy → PASS.
- [ ] **Step 5:** Checkpoint.

## Task 4: Relay (Subagent B)

**Files:** Create `src/relay/relay.py`; Test `tests/unit/test_relay.py` (stub HTTP server trả mã theo kịch bản).

**Interfaces – Consumes:** schema, `signing.sign`, `markers.hit`. **Produces:** hàm thuần `classify(status: int | None, retry_after: str | None, error: bool) -> Outcome` và vòng lặp `run()`.

Hành vi:
- Khởi động: mọi attempt `STARTED` → `UNKNOWN` (đóng `finished_at`), event liên quan đến lượt tiếp theo theo cùng luật retry.
- Mỗi vòng: chọn 1 outbox `PENDING` có `next_attempt_at <= now()` → **commit** attempt `STARTED` và `attempts_in_round+1` → `markers.hit('relay.after_started_commit')` → POST (timeout 2s, `allow_redirects` tắt, header timestamp/signature/`X-Delivery-Attempt: A<n>`, body = `raw_body` đúng byte) → `markers.hit('relay.after_http_before_mark')` → cập nhật outcome + trạng thái outbox.
- Bảng quyết định: `2xx`→`ACKNOWLEDGED`+`DELIVERED`; timeout/kết nối/`429`/`5xx`→`RETRYABLE`; `3xx`/`4xx` khác→`REJECTED`+`DEAD`. Retryable: nếu `attempts_in_round>=4`→`DEAD`, ngược lại `next_attempt_at = now + max(backoff[attempts_in_round-1], retry_after)` với backoff `[1,3,9]`. `Retry-After` chỉ nhận số nguyên giây ≥0.

- [ ] **Step 1:** Test: `test_classify_table` (200,202,204,301,400,404,429,500,503,timeout), `test_retry_after_larger_than_backoff_wins`, `test_invalid_retry_after_ignored` (`-5`, `abc`, HTTP-date), `test_fourth_failure_marks_dead`, `test_next_attempt_at_persisted_in_db` (tạo relay mới đọc lại lịch), `test_startup_closes_started_as_unknown`, `test_resend_uses_identical_raw_body_and_event_id`, `test_redirect_not_followed_is_rejected_dead`, `test_signature_header_verifies_with_common_verify`.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Cài đặt (dùng `http.client`, không thư viện ngoài).
- [ ] **Step 4:** Chạy → PASS.
- [ ] **Step 5:** Checkpoint.

## Task 5: Receiver API (Subagent C)

**Files:** Create `src/receiver_api/server.py`; Test `tests/unit/test_receiver_api.py`.

**Interfaces – Produces:** `POST /webhooks/summaries`, `GET /inbox/:event_id`, `GET /videos/:video_id/summary`, `POST /admin/fault` (cần `X-Admin-Token`).

Thứ tự trong webhook (không đổi thứ tự): đọc raw body → `signing.verify` (≠OK→`401`, không đụng DB) → parse JSON và kiểm schema (`event_id`, `type=='summary.completed'`, `schema_version==1`, `occurred_at`, `data.job_id/video_id` là chuỗi, `data.version` là int, `data.summary` là chuỗi; sai→`400`) → `markers.hit('receiver.after_verify')`→ `INSERT inbox … ON CONFLICT (source,event_id) DO NOTHING` rồi so `payload_hash` (SHA-256 raw body): trùng hash→`202`; khác hash→`409` → COMMIT → `markers.hit('receiver.after_commit_before_202')` → `202`. `source` = hằng `sender-1`.
- `fault`: xếp hàng phản hồi giả (`"500"`, `"429"` kèm `Retry-After: 1`, `"hang"` = ngủ 5s) tiêu thụ trước mọi xử lý.
- `GET /videos/:id/summary`: chưa có→`404`; có→`{video_id, version, summary, applied_count}`.

- [ ] **Step 1:** Test: `test_valid_request_202_and_row_received`, `test_bad_signature_401_no_row`, `test_tampered_body_401_no_row`, `test_stale_and_future_timestamp_401`, `test_malformed_headers_401_not_500`, `test_missing_field_400_no_row`, `test_version_as_string_400`, `test_duplicate_same_payload_202_one_row`, `test_same_id_different_payload_409`, `test_unicode_summary_valid_signature_accepted`, `test_202_only_after_commit` (đọc DB từ kết nối thứ hai ngay khi nhận phản hồi), `test_admin_requires_token`, `test_fault_queue_consumed_in_order`.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Cài đặt cổng 3200.
- [ ] **Step 4:** Chạy → PASS.
- [ ] **Step 5:** Checkpoint.

## Task 6: Receiver worker (Subagent D)

**Files:** Create `src/receiver_worker/worker.py`; Test `tests/unit/test_worker.py`.

**Interfaces – Produces:** `process_one(conn) -> str | None` (trả `event_id` đã xử lý hoặc `None` khi hết việc) và vòng lặp `run()` ngủ 0.5s khi rỗng.

Một transaction: `SELECT … FROM inbox WHERE status='RECEIVED' ORDER BY received_at LIMIT 1 FOR UPDATE SKIP LOCKED` → parse `raw_body` → upsert `video_summaries` chỉ khi `version` mới > hiện có (`applied_count+1`, `last_event_id`) → `markers.hit('worker.in_txn')` → `UPDATE inbox SET status='PROCESSED', processed_at=now()` → COMMIT. Dòng đã `PROCESSED` không bao giờ được chọn lại. Event version cũ hơn vẫn được đánh `PROCESSED` nhưng không đổi `video_summaries`.

- [ ] **Step 1:** Test: `test_applies_and_marks_processed_in_one_commit`, `test_rollback_before_commit_leaves_received_and_no_apply`, `test_old_version_does_not_overwrite_newer_but_marks_processed`, `test_equal_version_not_applied_twice`, `test_two_workers_never_process_same_row` (2 thread, `applied_count==1`), `test_processed_row_skipped`, `test_returns_none_when_empty`.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Cài đặt.
- [ ] **Step 4:** Chạy → PASS.
- [ ] **Step 5:** Checkpoint.

## Task 7: Harness và script (Subagent E)

**Files:** Create `tests/harness/{docker_ctl,markers,snapshot,evidence}.py`, `scripts/{start-service,stop-service,run-case,run-all,collect-evidence}.ps1`.

**Interfaces – Produces:**
- `docker_ctl.kill(service: str) -> None` (`docker compose kill -s SIGKILL`), `start(service)`, `stop(service)`, `logs(service) -> str`.
- `markers.arm(service: str, name: str) -> None` (ghi `/ctl/pause_at`), `markers.wait(service: str, name: str, timeout: float = 30) -> None` (poll log tìm `MARKER <name>`), `markers.disarm(service)`.
- `snapshot.dump(case: str) -> None` (ghi `evidence/<case>/db-sender.json`, `db-receiver.json`, `attempts.csv`).
- `evidence.write_case(case: str, expected: list[tuple[str,str]], observed: list[tuple[str,str]], kill_log: list[str]) -> None` sinh `expected.md`, `observed.md`; so khớp, **không tự sửa expected** để khớp observed.
- Hàm `run_case(case_module)` reset fixture → chạy → snapshot → ghi evidence, in PASS/FAIL.

- [ ] **Step 1:** Test: `test_arm_wait_roundtrip_with_fake_log`, `test_snapshot_dump_shapes`, `test_evidence_marks_mismatch_as_fail_not_edited`.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Cài đặt.
- [ ] **Step 4:** Chạy → PASS. Chạy thử `scripts/run-case.ps1 -Case demo` với ca giả.
- [ ] **Step 5:** Checkpoint.

## Task 8: Tích hợp và H0 (Agent chính)

**Files:** Create `tests/cases/h0.py`; có thể sửa file của Wave 1 khi lỗi tích hợp.

- [ ] **Step 1:** `scripts/up.ps1`; `docker compose ps` cả 6 service healthy/running.
- [ ] **Step 2:** Viết `h0.py` theo bảng H0 ở trên.
- [ ] **Step 3:** `scripts/run-case.ps1 -Case h0` → kỳ vọng PASS, evidence H0 được sinh. Nếu FAIL, tìm nguyên nhân gốc rồi sửa đúng làn (không vá triệu chứng).
- [ ] **Step 4:** Chạy lại toàn bộ `tests/unit` → PASS.
- [ ] **Step 5:** Checkpoint.

## Task 9: F1, F2, F3 (kill thật, sender/relay)

**Files:** Create `tests/cases/{f1,f2,f3}.py`.
- [ ] **Step 1:** Viết 3 ca theo bảng ở trên, mỗi ca `markers.arm` → gọi API → `markers.wait` → `docker_ctl.kill` → restart → assert DB.
- [ ] **Step 2:** Chạy từng ca → PASS. F1/F2/F3 phải có `kill-log.txt` ghi thời điểm marker và thời điểm kill.
- [ ] **Step 3:** Checkpoint.

## Task 10: F4, F5, F6, F8 (retry, chữ ký, trùng, replay)

**Files:** Create `tests/cases/{f4,f5,f6,f8}.py`.
- [ ] **Step 1:** F5 dùng `signing.sign` để tự tạo request hợp lệ/không hợp lệ. F6c arm `receiver.after_commit_before_202`. F4/F8 dùng `/admin/fault`.
- [ ] **Step 2:** F4 assert khoảng cách `started_at` giữa các attempt ≥ 1s, 3s, 9s (cho phép sai số +1s phía trên, không cho nhỏ hơn).
- [ ] **Step 3:** Chạy từng ca → PASS. Checkpoint.

## Task 11: F7, F9, F10

**Files:** Create `tests/cases/{f7,f9,f10}.py`.
- [ ] **Step 1:** F7 arm `worker.in_txn`, kill, restart. F9 chèn J43 rồi J42 theo đúng thứ tự giao. F10 `docker_ctl.stop('receiver-worker')`.
- [ ] **Step 2:** Chạy → PASS. Checkpoint.

## Task 12: Tài liệu, evidence, giới hạn (Subagent F)

**Files:** Create `README.md`, `docs/design.md`, `docs/expected-vs-observed.md`, `docs/limits.md`.
- [ ] **Step 1:** `docs/design.md`: sơ đồ 2 DB, ranh giới transaction, vị trí trả `202` và đánh dấu `DELIVERED`, đoạn giải thích attempt dang dở / bản sao / version cũ / replay.
- [ ] **Step 2:** `scripts/run-all.ps1` chạy H0, F1–F10 tuần tự, `collect-evidence.ps1` gom bảng expected/observed vào `docs/expected-vs-observed.md`.
- [ ] **Step 3:** `docs/limits.md`: một relay, retry hữu hạn, chống lặp chỉ trong DB, không exactly-once đầu cuối, khoảng hở LLM của Block 8 không được outbox/inbox giải quyết.
- [ ] **Step 4:** Ca nào FAIL thì ghi nguyên trạng, không sửa expected.

## Task 13: Review cuối

- [ ] **Step 1:** Dùng `superpowers:requesting-code-review` trên toàn nhánh, đối chiếu từng dòng Global Constraints.
- [ ] **Step 2:** Chạy `scripts/run-all.ps1` từ trạng thái sạch (`down -v` rồi `up`) → toàn bộ PASS hoặc FAIL được ghi trung thực.
- [ ] **Step 3:** Kiểm `.env.example` không có secret thật, `git status` không có file lạ.

## Self-review

- **Phủ spec:** 7 quy tắc → Task 3 (R1), 4 (R2, R3), 2+5 (R4), 5 (R5), 6 (R6), F10/Task 11 (R7). Bài nộp: mã (1–7), thiết kế + giải thích + giới hạn (12), bằng chứng + kill log (7, 9–11), trình bày mở mã tại 4 vị trí (Task 3 transaction, Task 5 inbox trước 202, Task 6 transaction worker, Task 2 verify).
- **Nhất quán tên:** marker, hàm `sign/verify`, `process_one`, `complete_job`, enum đều định nghĩa một lần ở Interfaces.
- **Rủi ro còn lại:** diễn giải H0/F1–F10 là giả định (xem Câu hỏi mở #2); route `/admin/*` dùng token thay cho loopback thuần (D2).

## Câu hỏi mở (cần bạn trả lời khi review)

1. **Ngôn ngữ:** Python như Block 8 (đề xuất), hay nhóm muốn Node/Go/khác?
2. **Diễn giải ca kiểm:** trang đề không mô tả chi tiết H0 và F1–F10. Bạn có tài liệu/ghi chú lớp mô tả cụ thể hơn, hay chấp nhận bảng giả định ở trên? Nếu có thể, hỏi thầy xác nhận F1/F2.
3. **Phân công:** dùng agent như bảng "Cách phân công subagent", hay nhóm 5 người chia làn tay rồi mỗi người dùng agent riêng?
4. **Commit:** bạn muốn tôi commit sau mỗi task, hay chỉ làm việc trên working tree và để bạn tự commit?
5. **Phạm vi chạy:** repo này đã có nhiều thay đổi `D` chưa commit ở `block-4/`. Tôi sẽ chỉ tạo/sửa file trong `Block-9/`, không đụng chỗ khác. Đúng ý bạn chứ?
