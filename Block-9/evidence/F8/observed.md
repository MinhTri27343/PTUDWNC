# F8 - DEAD, lịch bền qua restart, replay

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | sau attempt RETRYABLE đầu, kill relay: outbox PENDING với attempts_in_round trong [1,3] | outbox=PENDING, attempts_in_round=1 | ✓ |
| 2 | sau khi bật lại relay: outbox E42 thành DEAD với đúng 4 attempt, không cái nào ACKNOWLEDGED | 4 attempt: RETRYABLE(500), RETRYABLE(500), RETRYABLE(500), RETRYABLE(500) | ✓ |
| 3 | attempt thứ 2 bắt đầu >= ~0.9s sau attempt 1 (lịch backoff còn hiệu lực sau restart) | gaps(ms)=1129, 3178, 9068 | ✓ |
| 4 | replay trả 200 với event_id E42, replay_round 1, status PENDING | HTTP 200, {"event_id":"E42","status":"PENDING","replay_round":1} | ✓ |
| 5 | replay giữ nguyên raw_body (giống hệt trước replay) | raw_body giống (260/260 ký tự) | ✓ |
| 6 | sau replay: outbox E42 DELIVERED, replay_round 1, inbox có đúng 1 dòng E42 | outbox=DELIVERED, replay_round=1, inbox=1 dòng | ✓ |
