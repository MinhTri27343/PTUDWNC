# F10 - Worker tắt: ACK tách khỏi xử lý

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | với worker tắt: outbox E42 DELIVERED và inbox E42 RECEIVED | outbox=DELIVERED, inbox=RECEIVED | ✓ |
| 2 | GET /videos/V7/summary trả 404 (chưa xử lý) | HTTP 404 | ✓ |
| 3 | bật worker: inbox E42 PROCESSED | inbox=PROCESSED | ✓ |
| 4 | GET /videos/V7/summary trả 200 với version 1 | HTTP 200, version=1 | ✓ |
