# F7 - Worker chết giữa transaction

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | worker bị SIGKILL tại worker.in_txn | worker down tại marker | ✓ |
| 2 | trong lúc worker chết: inbox E42 là RECEIVED và chưa có dòng V7 (rollback) | inbox=RECEIVED, V7=chưa có, email=0 | ✓ |
| 3 | sau restart worker: inbox E42 PROCESSED | inbox=PROCESSED | ✓ |
| 4 | V7 version 1, applied_count 1 | version=1, applied_count=1 | ✓ |
| 5 | hộp thư: 0 email khi worker chết (rollback), đúng 1 email sau khi xử lý lại | 1 email: E42 | ✓ |
