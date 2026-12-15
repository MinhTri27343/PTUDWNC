# F3 - Relay chết sau khi ghi STARTED

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | relay bị SIGKILL ở marker relay.after_started_commit; có 1 attempt STARTED, outbox PENDING | attempts=STARTED, outbox=PENDING | ✓ |
| 2 | sau restart relay: attempt đầu chuyển STARTED -> UNKNOWN | attempt đầu = UNKNOWN | ✓ |
| 3 | outbox E42 cuối cùng DELIVERED với attempt cuối ACKNOWLEDGED | outbox=DELIVERED, attempts=UNKNOWN, ACKNOWLEDGED(202) | ✓ |
| 4 | inbox có đúng 1 dòng E42 (cùng event_id) | 1 dòng inbox E42 | ✓ |
