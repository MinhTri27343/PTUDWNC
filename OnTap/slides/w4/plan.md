# Tuần 4: Authorization và Concurrency (điều chỉnh tiến độ)

> Cập nhật sau khi hoàn thành OAuth2 ở tuần 3: Block 6 là **Authorization & Access Control**, dùng [kế hoạch mới](block-06-authorization-plan.md) và [deck HTML tương tác](block-06-authorization-interactive.html). Block 7 dự kiến là **Concurrency Control**. Phần lịch Concurrency Block 6 và Distributed Transactions Block 7 bên dưới là **kế hoạch cũ để tham khảo**, chưa được điều chỉnh lại; không sử dụng số block cũ để giảng. Distributed Transactions sẽ cần xếp lại từ Block 8.

## Nguồn và phạm vi

- Nguồn: [Buổi 4, Block 6–7](../../web-advanced-11-sessions-21-blocks.md#buổi-4), dòng 349–434.
- Deck: [Block 6 — Concurrency](block-06-concurrency.md), [Block 7 — Distributed transactions](block-07-distributed-transactions.md).
- 240 phút gồm hai block 120 phút; mỗi block 30 phút GV, 65 phút thực hành, 25 phút trình bày/exit. Giải lao ngoài 240 phút.
- Tiếng Việt, keyword-first, theme `pepsi`, trace/bảng/mã ngắn; Raft/Paxos chỉ conceptual, 3PC chỉ lý do tồn tại và trade-off. Không implement consensus hoặc production 3PC.

## Phụ thuộc và đầu ra

Tuần 3 đã có xác thực server-to-server, JWT với refresh token và OAuth2. Tuần này nhiều request **đều hợp lệ** vẫn có thể phá invariant; xác thực đúng không thay atomicity. Sinh viên cần hiểu transaction SQL, chạy nhiều process/instances trên cùng DB, đọc log operation ID và viết test hành vi trên fixture reset.

Sau tuần này nhóm có thể:

- Tái hiện overselling/lost update, giải thích interleaving thay vì gọi chung là “server chậm”.
- Giữ invariant một vé không bán cho hai người dưới 100 request đồng thời qua nhiều app instances; có đúng một purchase committed trên fixture healthy.
- Kill instance đang xử lý và chứng minh transaction/lock không giữ vô thời hạn, tách committed state khỏi số response nhận được.
- So sánh pessimistic lock, optimistic version và atomic operation; giải thích process-local lock, distributed lock, lease, fencing, leader election và consensus ở đúng mức.
- Giải thích local ACID không bao phủ DB của nhiều service; trình bày prepare/commit và trạng thái in-doubt của 2PC, assumptions/giới hạn 3PC.
- Thiết kế và hiện thực Saga checkout, compensation và trạng thái recovery; chạy **ít nhất ba automated failure tests**, rồi kill một service giữa flow và chứng minh trạng thái cuối business-consistent.

## Chuẩn bị

### GV cần chuẩn bị

- Starter ticket app cố ý đọc `remaining` rồi ghi tách rời; fixture một vé, DB chung, hai hoặc nhiều app instances, load runner dùng barrier phát 100 requests; operation ID và counters success/reject/timeout.
- Script reset DB an toàn trong lab; query kiểm số purchase, tồn kho, owner vé. Cung cấp flags dừng tại sau-read, sau-update-trước-commit, sau-commit-trước-response để tái hiện crash deterministically.
- DB hỗ trợ transaction/row locking, cấu hình transaction/lock/connection timeout được ghi rõ; scaffold dùng conditional update và tạo purchase trong **cùng local transaction**. Có constraint phù hợp như unique ticket allocation, không chỉ mutex trong process.
- Service checkout starter gồm Order/Inventory/Payment, DB/state store riêng, routes reserve/release/charge/refund/query status, operation IDs và idempotent business operations chuẩn bị sẵn. Đường baseline tạo order → reserve → charge → confirm thiếu compensation.
- Coordinator skeleton có state store bền vững, resume entry point và fault flags; cung cấp domain handlers/contracts để nhóm chỉ hiện thực Saga transitions/compensation trong 65 phút. Chưa yêu cầu broker/outbox: tuần 5 sẽ thêm delivery semantics.
- Automated test harness có reset fixture và injection reserve fail, payment fail, confirm fail. Cung cấp pause/kill Payment sau charge durable nhưng trước response; query outcome bằng operation ID, không suy từ timeout.
- Để so 2PC/3PC, chuẩn bị timeline/role cards cho coordinator/participants, không dựng production distributed transaction manager.

### Sinh viên cần chuẩn bị

Review cơ chế xác thực tuần 3 và schema purchase/order. Không dùng 100 requests tuần tự để thay concurrent workload. Agent theo `inspect → plan → implement → run → test → verify`; nhóm duyệt invariant, interleaving và recovery policy, tự bảo vệ observed state. Không coi agent nói “thread-safe” hoặc “Saga rollback” là evidence.

## Block 6 — Concurrency control và coordination

### What / Why / pitfalls

Race condition là kết quả phụ thuộc interleaving; lost update xảy ra khi writer ghi đè thay đổi người khác dựa trên snapshot cũ. Transaction tạo boundary local ACID nhưng chỉ bọc read/write ở isolation không phù hợp chưa đủ ngăn oversell. Pessimistic lock giữ hàng; optimistic version/conditional atomic update quyết định thắng tại DB. Process-local lock chỉ bảo vệ một process. Lease hết hạn không ngăn paused stale writer; fencing là token/version để nơi ghi từ chối writer cũ, chỉ thảo luận conceptual. Leader election chọn người điều phối; consensus giúp các node thống nhất log/quyết định trong failure model, không tự giải quyết mọi invariant app. Raft/Paxos không thuộc phần hiện thực.

**Hướng lab ưu tiên:** conditional `UPDATE ... WHERE remaining > 0` + kiểm affected rows + insert purchase trong cùng DB transaction, thêm constraint đúng invariant. Nhóm có thể chọn pessimistic hoặc optimistic nếu chứng minh cùng behavior. Tại thời điểm DB commit là điểm quyết định bền vững; response mất sau commit không có nghĩa vé chưa bán.

### Lịch 120 phút

| Phút | Hoạt động | Nội dung/đầu ra |
| --- | --- | --- |
| 0–5 | GV: invariant/interleaving | Một vé, hai buyers, race và lost update |
| 5–10 | GV: local transaction | Read-check-write chưa đủ; commit/rollback và isolation |
| 10–16 | GV: DB coordination | Pessimistic, optimistic version, conditional atomic update |
| 16–21 | GV: nhiều instances | Mutex local không phối hợp mọi process; DB shared decision |
| 21–26 | GV: lease/leader | Distributed lock, expiry, stale writer, fencing conceptual |
| 26–30 | GV: consensus/crash | Mục đích Raft/Paxos conceptual; commit khác HTTP response |
| 30–40 | Reproduce | 100 requests barrier vào baseline; đọc DB và overselling |
| 40–50 | Plan | Agent inspect transaction boundary; nhóm duyệt invariant và crash points |
| 50–70 | Implement | Atomic update/locking, purchase tx, error mapping; chạy >=2 instances |
| 70–80 | Run/test | Healthy 100 requests, DB invariant và counter; kiểm multi-instance |
| 80–95 | Verify/crash | Kill trước/sau commit, quan sát lock release và recovery |
| 95–115 | Trình bày | Race trước, evidence sau, lựa chọn control và giới hạn |
| 115–120 | Exit | Lease expiry/stale writer; response timeout có nghĩa gì? |

### Ma trận hành vi và failure injection

| Ca | Quan sát expected | Evidence |
| --- | --- | --- |
| Baseline 100 concurrent | Interleaving cho phép hơn một purchase hoặc lost update | Log barrier, buyer IDs, DB count; không chỉ response |
| Healthy một instance | Đúng một purchase committed, remaining=0, không âm | DB assertions và số success/reject |
| Healthy >=2 instances | Cùng invariant, requests thật tới nhiều process | Instance IDs trong trace và shared DB count |
| Kill sau update trước commit | DB rollback/release; request khác tiến triển | Crash marker, transaction state, thử mua lại |
| Kill sau commit trước response | DB có một purchase dù caller timeout | Operation ID/status query; không bán thêm vé |
| Instance giữ chờ lock | Lock/transaction/connection timeout theo config | Timestamps và query quan sát waiter/release |
| Lease stale writer, conceptual | Writer cũ bị storage fencing từ chối nếu cơ chế có | Timeline phân tích; không claim đã implement |

Healthy run yêu cầu đúng một buyer thắng trên fixture một vé và 100 valid purchase attempts. Crash run yêu cầu **không hơn một purchase**, release lock hữu hạn và kết quả cuối được xác định bằng DB; không bắt response success=1 khi response đã bị mất. Nếu crash trước commit, các attempt hợp lệ tiếp theo có thể mua vé; nếu crash sau commit, không resell. Đề xuất lock/transaction timeout 10 giây và cửa sổ quan sát phục hồi 15 giây nếu DB/lab phù hợp; ghi cấu hình thật, đây không phải SLA chung. Không thay bằng distributed lease chỉ để né transaction correctness.

## Block 7 — 2PC, 3PC và Saga

### What / Why / pitfalls

Local ACID bảo vệ dữ liệu trong DB boundary; không rollback được charge durable ở Payment DB độc lập. 2PC prepare yêu cầu participant hứa có thể commit và ghi trạng thái; coordinator quyết định commit/abort, participant đã prepared có thể blocking khi mất coordinator. 3PC thêm pre-commit để hạn chế trạng thái không biết trong assumptions synchrony/failure nhất định, không miễn nhiễm arbitrary network partitions. Saga là chuỗi local transactions và business compensation, đạt business-consistent state theo thời gian, **không** time travel hay ACID rollback. Choreography dùng sự kiện giữa service; orchestration dùng coordinator rõ state machine; lab chọn orchestration vì failure flow dễ quan sát.

Flow nguồn: `Create Order → Reserve Inventory → Charge Payment → Confirm Order`.

**Policy trạng thái:** thành công là `CONFIRMED` + một reservation giữ theo order + một payment charged. Thất bại đã bù là `CANCELLED` + reservation released + payment không charged hoặc đã refunded. `COMPENSATING/RECOVERING` là trung gian có pending work, không trình bày như terminal success. Charge timeout có outcome unknown: query operation ID trước khi quyết định; retry dùng cùng ID theo contract starter, không charge mới mù quáng.

### Lịch 120 phút

| Phút | Hoạt động | Nội dung/đầu ra |
| --- | --- | --- |
| 0–5 | GV: local/multi-service | ACID boundary, inconsistency checkout baseline |
| 5–11 | GV: 2PC | Prepare/commit, logs và participant votes |
| 11–15 | GV: failure 2PC/3PC | Blocking, coordinator failure; pre-commit và assumptions |
| 15–21 | GV: Saga | Local steps, compensation, eventual consistency |
| 21–25 | GV: kiểu phối hợp | Choreography/orchestration; state machine lab |
| 25–30 | GV: failure reasoning | Unknown payment outcome, idempotent compensation, terminal invariants |
| 30–40 | Baseline | Inject payment/confirm failure; ghi orphan reservation/charge |
| 40–50 | Plan | Vẽ transitions và compensation, duyệt oracle ba tests |
| 50–70 | Implement | Orchestrator transitions, persistent state, release/refund và resume |
| 70–80 | Run/test | Tạo >=3 automated failure tests và chạy happy path |
| 80–95 | Verify | Chạy matrix, kill service giữa flow, recover và đọc state mọi service |
| 95–115 | Trình bày | Kill demo; business-consistent terminal state và trade-off |
| 115–120 | Exit | Compensation khác rollback; 2PC/3PC failure assumptions |

### Ma trận bài tập và tests

| ID / lỗi | Automated yêu cầu | Trạng thái cuối/oracle |
| --- | --- | --- |
| H — happy path | Control | Order CONFIRMED; một reservation; một charge |
| F1 — reserve bị từ chối | Có | Order CANCELLED; không reservation giữ; không charge |
| F2 — payment thất bại rõ sau reserve | Có | Order CANCELLED; reservation released; không charge |
| F3 — confirm lỗi sau charge | Có | Order CANCELLED; reservation released; charge refunded đúng một business effect |
| F4 — kill Payment sau durable charge trước response | Demo bắt buộc; test bổ sung nếu kịp | Outcome được query/reconcile; cuối CONFIRMED hoặc CANCELLED theo policy, không double charge |
| F5 — compensation tạm lỗi | Khuyến nghị trong verification | COMPENSATING còn pending; phục hồi rồi released/refunded, không fake terminal |
| F6 — coordinator restart | GV cung cấp resume, kiểm bằng demo nếu dùng | State persisted dẫn tới tiếp tục/bù, không quên reservation/charge |

Ba automated failure tests tối thiểu phải assert state ở Order, Inventory và Payment, không chỉ assert exception. Test F3 kiểm refund là operation mới có liên kết payment, không xóa lịch sử charge. F4 thực sự kill một service giữa transaction, dùng pause marker để đúng vị trí; khôi phục service, query outcome rồi resume Saga. Nếu chọn cancel-on-unknown sau reconciliation, phải bù payment đã charge và release inventory; nếu chọn tiếp tục, confirm chỉ một lần. Đề xuất recovery quan sát trong 15 giây sau restore khi starter dùng polling 1 giây; giới hạn này là mục tiêu lab, không đảm bảo chung của Saga.

## Nộp bài và trình bày

Block 6: interleaving baseline, commands/load barrier, instance IDs, DB state, 100-request counters, crash point, lock timeout config và recovery timestamps. Block 7: state machine, forward/compensation table, >=3 automated failure test outputs, service kill trace, outcome query và terminal state của cả ba service. Ghi phần GV chuẩn bị, phần nhóm hiện thực, giới hạn và các pending states chưa hoàn tất; không gọi pending compensation là pass.

Năm phần: **Problem** (race/inconsistency), **Solution** (decision boundary/Saga), **Demo** (100 concurrent hoặc kill service), **Evidence** (DB invariants/automated tests), **Trade-off** (contention, blocking hoặc compensation delay). Hai block đều 20 phút trình bày chia theo số nhóm + 5 phút exit.

Rubric hình thành đề xuất, không phải điểm chính thức:

| Tiêu chí | Đạt | Cần sửa |
| --- | --- | --- |
| Concurrency | Một allocation dưới 100 requests/nhiều instances | Mutex local hoặc chỉ test một request |
| Crash | Phân biệt before/after commit, release hữu hạn | Timeout coi là chưa bán, lock không quan sát |
| Transactions | Đúng 2PC blocking/3PC assumptions | 3PC được gọi partition-safe mặc định |
| Saga | Có state/recovery/compensation và terminal oracle | “Rollback” bằng xóa lịch sử hoặc success giả |
| Tests/evidence | >=3 failure tests, kill demo, state mọi service | Chỉ exception hoặc log một service |
| Agent reasoning | Nhóm duyệt invariants và defend observed evidence | Tin claim “atomic”/“distributed-safe” của agent |

## Exit và tuần tiếp theo

- Vì sao transaction có read rồi write vẫn có thể oversell nếu thiếu locking/conditional check?
- Process-local mutex đúng một instance nhưng sai nhiều instances ở đâu?
- Lease đã hết hạn: paused writer có thể làm gì khi tỉnh lại, fencing ngăn ở đâu?
- Participant prepared trong 2PC có thể tự abort an toàn khi coordinator mất liên lạc không?
- Refund khác xóa charge trước đó về business semantics thế nào?
- Tuần 5 thêm broker, duplicate delivery, idempotency và outbox: persistent Saga state hôm nay chưa tự bảo đảm gửi message/external side effect đúng một lần.
