# F2 - Sender chết sau commit

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | sender-api bị SIGKILL sau commit (marker sender.after_commit) | sender-api down sau commit | ✓ |
| 2 | sau restart sender: job J42 DONE và outbox E42 PENDING (relay đang tắt) | job=DONE, outbox=PENDING | ✓ |
| 3 | bật relay: outbox E42 chuyển DELIVERED | outbox=DELIVERED | ✓ |
| 4 | có đúng 1 attempt ACKNOWLEDGED | 1 attempt: ACKNOWLEDGED(202) | ✓ |
