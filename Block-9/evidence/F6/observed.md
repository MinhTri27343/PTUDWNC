# F6 - Idempotency và xung đột payload

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | inject valid trả 202 | valid -> 202 | ✓ |
| 2 | inject duplicate trả 202 | duplicate -> 202 | ✓ |
| 3 | inbox chỉ có 1 dòng E42 sau valid + duplicate | 1 dòng inbox E42 | ✓ |
| 4 | inject conflict (cùng event_id, summary khác) trả 409 | conflict -> 409 | ✓ |
| 5 | receiver-api bị SIGKILL tại receiver.after_commit_before_202 khi nhận E43 | receiver-api down sau khi commit E43, trước khi trả 202 | ✓ |
| 6 | sau restart receiver, relay retry: E43 DELIVERED và inbox có đúng 1 dòng E43 | outbox E43=DELIVERED, inbox E43=1 dòng | ✓ |
