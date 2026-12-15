# F1 - Sender chết trong transaction

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | sender-api bị SIGKILL (down) khi đang ở marker sender.in_txn | sender-api down sau khi gọi complete | ✓ |
| 2 | sau khi khởi động lại: job J42 vẫn READY và outbox có 0 dòng | job J42 status=READY, outbox=0 dòng | ✓ |
| 3 | gọi lại complete J42 trả 200, job J42 DONE và outbox có event E42 | HTTP 200, job=DONE, outbox=E42 | ✓ |
| 4 | E42 cuối cùng được giao (DELIVERED) | outbox E42 DELIVERED | ✓ |
