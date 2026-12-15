# Báo cáo kỹ thuật Block-9 — Giao sự kiện tin cậy với outbox, inbox và webhook

Bài thực hành: **Giao sự kiện "video đã tóm tắt xong" từ Sender sang Receiver mà không mất, không xử lý trùng, không áp dụng bản cũ đè bản mới.** Báo cáo mô tả đúng cơ chế đang chạy trong mã nguồn và đối chiếu từng ca kiểm (H0, F1–F10) với bằng chứng thật trong `evidence/`.

Nguồn yêu cầu: [Học liệu Block-9](https://pub.nndkhoa9.win/webadv/w8/block-09-reliable-events-interactive.html). Cách chạy: `README.md`. Kịch bản demo: `SCRIPT.md`.

## 1. Kiến trúc

4 process Node độc lập, 2 database SQLite riêng (`node:sqlite`, không thư viện ngoài, không Docker), cộng 1 control server phục vụ web.

| Thành phần | Cổng | Việc phải làm | DB |
|---|---|---|---|
| sender-api | 4100 | Hoàn tất job và ghi sự kiện vào outbox trong **một** transaction | `sender.db`: `jobs`, `outbox`, `delivery_attempts` |
| relay | — | Quét outbox, ký HMAC, POST webhook, ghi từng lần thử, retry/DEAD | `sender.db` |
| receiver-api | 4200 | Kiểm chữ ký, lưu inbox, trả `202` | `receiver.db`: `inbox` |
| receiver worker | — | Xử lý nghiệp vụ từ inbox: cập nhật bản tóm tắt + gửi email | `receiver.db`: `video_summaries`, `mailbox` |
| control | 4000 | Web khách hàng `/`, hộp thư `/mail`, vận hành `/ops`, quản lý process, kill/tạo lỗi | — |

```
Khách hàng → sender-api → [sender.db: job DONE + outbox PENDING]  (1 transaction)
                                │
                              relay ── POST + HMAC ──► receiver-api → [receiver.db: inbox RECEIVED] → 202
                                                                           │
                                                                        worker → [video_summaries + mailbox + inbox PROCESSED] (1 transaction)
```

Trạng thái: job `READY|DONE`; outbox `PENDING|DELIVERED|DEAD`; attempt `STARTED|ACKNOWLEDGED|RETRYABLE|REJECTED|UNKNOWN`; inbox `RECEIVED|PROCESSED`. Dữ liệu mẫu: J42 (video V7, version 1), J43 (V7, version 2); `event_id = "E" + số job`.

## 2. Bốn cơ chế và ranh giới transaction

| Cơ chế | Cách làm trong code | Lỗi nó chặn |
|---|---|---|
| **Transactional outbox** | `sender-api.js`: `UPDATE jobs → DONE` và `INSERT outbox` nằm trong cùng `BEGIN IMMEDIATE … COMMIT`. Không gọi HTTP trong transaction | Job xong nhưng sự kiện mất (dual write) |
| **Relay + retry bền** | `relay.js`: ghi attempt `STARTED` và **commit trước** khi gọi HTTP. Lịch retry lưu trong DB (`next_attempt_at`): chờ 1s, 3s, 9s; tối đa 4 lần; timeout 2s; không theo redirect; tôn trọng `Retry-After`. Hết 4 lần → `DEAD`. Khởi động lại: `STARTED` còn dang dở → `UNKNOWN` | Mất lịch khi relay chết; gửi mà không có dấu vết |
| **Webhook ký HMAC-SHA256** | `common.js`: `signed_bytes = UTF8(timestamp + ".") ‖ raw_body`; header `X-Webhook-Timestamp`, `X-Webhook-Signature` (64 hex), `X-Delivery-Attempt`; cửa sổ ±300s; kiểm chữ ký trên **raw body trước khi parse JSON** | Giả mạo, sửa body, replay cũ/tương lai |
| **Inbox idempotent** | `receiver-api.js`: `UNIQUE(source, event_id)`; commit inbox **rồi mới** trả `202`; trùng cùng nội dung → `202` không thêm dòng; cùng id khác payload → `409`. `worker.js`: một transaction = áp dụng nếu `version` mới hơn + email + `PROCESSED` | Xử lý trùng, ACK sớm, bản cũ đè bản mới |

Thứ tự kiểm ở webhook: hàng đợi lỗi giả lập → verify chữ ký → parse/validate → transaction inbox (insert/trùng/xung đột) → marker → `202`.

**DELIVERED ≠ PROCESSED.** Sender chỉ biết receiver *đã nhận và lưu bền* (`202`). Việc xử lý nghiệp vụ là bước riêng của worker; worker tắt thì sự kiện vẫn `DELIVERED`, inbox `RECEIVED`, và hệ thống không mất gì (F10).

## 3. Quy tắc đã chọn khi giao tiếp lỗi

| Tình huống | Hành vi |
|---|---|
| `2xx` | `ACKNOWLEDGED`, outbox `DELIVERED` |
| `5xx`, `429`, timeout, mất kết nối | `RETRYABLE`, lên lịch lần sau |
| `4xx` khác (trừ `429`) | `REJECTED`, không thử lại như lỗi tạm |
| Relay chết giữa chừng (không biết đã gửi chưa) | `UNKNOWN`, gửi lại **cùng `event_id`, cùng raw body** |
| `DEAD` | Người vận hành `replay`: giữ `event_id` và `raw_body`, tăng `replay_round` |

Hệ quả: giao **at-least-once**; tính đúng đắn đến từ việc receiver **idempotent**, không phải từ việc "gửi đúng một lần".

## 4. Kết quả các ca kiểm

Mỗi ca viết `expected.md` **trước**, rồi chạy và ghi `observed.md`, `db-sender.json`, `db-receiver.json`, `kill-log.txt` vào `evidence/<ca>/`. Kill dùng marker: process in `MARKER <tên>` rồi treo cho tới khi bị `SIGKILL` thật (không giả lập bằng lệnh `exit`). Lần chạy đầy đủ gần nhất: **11/11 PASS**.

| Ca | Tình huống | Điểm kill / lỗi | Kết quả quan sát (trích `observed.md`) | |
|---|---|---|---|---|
| H0 | Đường thành công | — | HTTP 200 `E42`; outbox `DELIVERED`; 1 attempt `ACKNOWLEDGED`; inbox `PROCESSED`; V7 version 1, `applied_count = 1`; 1 email | PASS |
| F1 | Sender chết **trong** transaction | `sender.in_txn` | Sau restart: J42 vẫn `READY`, outbox 0 dòng (rollback sạch). Gọi lại complete → `DONE` + `E42` → `DELIVERED` | PASS |
| F2 | Sender chết **ngay sau** commit | `sender.after_commit` | J42 `DONE`, outbox `PENDING` (relay tắt). Bật relay → `DELIVERED`, 1 attempt `ACKNOWLEDGED`. Sự kiện không mất dù client không nhận được phản hồi | PASS |
| F3 | Relay chết sau ghi `STARTED`, trước HTTP | `relay.after_started_commit` | Có 1 attempt `STARTED`, outbox `PENDING`. Restart: `STARTED → UNKNOWN`, gửi lại cùng `E42`, `DELIVERED`; inbox đúng 1 dòng | PASS |
| F4 | Retry backoff | Receiver trả 500, 429, treo, rồi OK | 4 attempt: `RETRYABLE(500)`, `RETRYABLE(429)`, `RETRYABLE` (timeout), `ACKNOWLEDGED(202)`; khoảng cách 1245 / 3117 / 11056 ms; gửi trùng → `202`, inbox vẫn 1 dòng | PASS |
| F5 | Chữ ký / timestamp sai | `bad_signature`, `tampered`, `stale` (−400s), `future` (+400s) | Cả 4 → `401`, inbox **0 dòng**; request hợp lệ → `202` | PASS |
| F6 | Idempotency, xung đột, commit-trước-202 | Kill `receiver.after_commit_before_202` | valid `202`, duplicate `202` (1 dòng), cùng id khác payload `409`. Receiver chết sau commit: relay retry, E43 `DELIVERED`, inbox vẫn 1 dòng | PASS |
| F7 | Worker chết giữa transaction | `worker.in_txn` | Rollback: inbox `RECEIVED`, chưa có V7, **0 email**. Restart: `PROCESSED`, version 1, `applied_count = 1`, đúng 1 email | PASS |
| F8 | `DEAD`, lịch bền qua restart, replay | Receiver luôn 500; kill relay sau lần 1 | Sau restart relay vẫn theo lịch (gaps 1129 / 3178 / 9068 ms), đủ 4 attempt → `DEAD`. Replay: `replay_round = 1`, `raw_body` giống hệt (260/260 ký tự), sau đó `DELIVERED` | PASS |
| F9 | Sự kiện cũ đến sau | Hoàn tất J43 (v2) trước J42 (v1) | V7 giữ version 2, `applied_count = 1`; E42 vẫn `DELIVERED/PROCESSED` nhưng bị bỏ qua nghiệp vụ; chỉ 1 email (E43) | PASS |
| F10 | Worker tắt, ACK tách khỏi xử lý | Dừng worker | Outbox `DELIVERED`, inbox `RECEIVED`, `GET /videos/V7/summary` → `404`. Bật worker → `PROCESSED`, `200` version 1 | PASS |

Lưu ý: ở F4 khoảng cách lần 4 là 11056 ms (> 9000 ms) vì lần thử thứ 3 chờ timeout 2s trước khi tính lịch; tiêu chí kiểm là "ít nhất ≈ 1s/3s/9s", không phải "đúng bằng".

### Vì sao V7 có 2 version?

Đề bài cố định hai job J42 (v1) và J43 (v2) cho cùng video V7 để có một ca "bản cũ đến sau" (F9). Người dùng cũng có thể bấm **＋ Thêm video** để tạo job mới (J44, J45, …).

## 5. Quan sát và chứng minh bằng giao diện

- `/ops` có **sơ đồ tuần tự** sinh từ các sự kiện `EVT` thật do từng process phát ra (7 làn: client, sender-api, sender-db, relay, receiver-api, receiver-db, worker), thấy rõ mũi tên COMMIT, phản hồi lỗi, ghi chú kill.
- Panel **Tạo lỗi**: đặt bẫy kill (6 marker), xếp hàng lỗi 500/429/treo, gửi webhook giả (sai chữ ký, bị sửa body, timestamp cũ/tương lai, trùng, xung đột), replay, reset dữ liệu.
- `/mail` hiển thị email báo cáo; mỗi sự kiện **áp dụng** đúng một email vì email ghi cùng transaction với nghiệp vụ.

## 6. Những phần mô phỏng (nói thẳng)

| Phần | Thực tế trong bài | Ghi chú |
|---|---|---|
| Tóm tắt video 5 giây, thanh tiến trình | Mô phỏng ở control server (`SUMMARIZE_MS = 5000`) | Không gọi LLM thật |
| Gửi email | Ghi dòng vào bảng `mailbox`, xem ở `/mail` | Không có SMTP |
| Database | SQLite; `BEGIN IMMEDIATE` (khóa ghi) thay cho `SELECT … FOR UPDATE` của Postgres | Cùng hiệu quả loại trừ lẫn nhau cho bài này |
| Ca F1, F2 | Đề chỉ nêu tên H0/F1–F10; nội dung F1/F2 là cách **nhóm diễn giải** (kill trước/sau commit của sender) | Có ghi trong `CONTRACT.md` |
| Secret webhook | `dev-secret-block9` mặc định | Chỉ cho demo, đổi bằng `WEBHOOK_SECRET` |

## 7. Giới hạn còn lại

1. **Một relay duy nhất.** Chạy nhiều relay cần cơ chế khóa/lease để không gửi trùng cùng lúc; chưa làm (trùng nếu có vẫn bị inbox chặn).
2. **Retry hữu hạn (4 lần).** Hết lượt là `DEAD`, cần người vận hành replay; chưa có cảnh báo tự động.
3. **Không có exactly-once đầu cuối.** Chỉ có at-least-once + idempotent. Dedup dựa vào `UNIQUE(source, event_id)` trong DB, không có cơ chế dọn/TTL cho inbox.
4. **Chữ ký dùng secret chung.** Chưa có xoay khóa (key rotation) hay nhiều secret song song.
5. **Thứ tự chỉ bảo vệ ở mức nghiệp vụ.** Worker bỏ qua version cũ, nhưng không bảo đảm các sự kiện *đến* theo thứ tự.
6. **Phần LLM của Block 8 chưa giải quyết.** Block này chỉ lo giao sự kiện "đã tóm tắt xong", không xử lý việc tóm tắt thật.
7. **Dữ liệu demo trên localhost.** Mọi service chỉ nghe `127.0.0.1`; không có TLS/xác thực người dùng cho web vận hành.

## 8. Cấu trúc file liên quan

```
start.js, server/{sender-api,relay,receiver-api,worker,db,common,control}.js
public/{index,ops,mail}.html
cases/{defs,lib,run,index}.js      # H0, F1–F10 (expected viết trước)
evidence/<ca>/{expected.md,observed.md,db-sender.json,db-receiver.json,kill-log.txt}
README.md  SCRIPT.md  CONTRACT.md  REPORT.md
```

Chạy lại toàn bộ bằng chứng: bật `node start.js`, rồi `npm run cases` (hoặc `node cases/run.js F1 F7`).
