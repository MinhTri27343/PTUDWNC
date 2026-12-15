# F7 - Worker chết giữa transaction

Luật: Rollback hoàn toàn; xử lý lại chỉ áp dụng đúng 1 lần.

1. worker bị SIGKILL tại worker.in_txn
2. trong lúc worker chết: inbox E42 là RECEIVED và chưa có dòng V7 (rollback)
3. sau restart worker: inbox E42 PROCESSED
4. V7 version 1, applied_count 1
5. hộp thư: 0 email khi worker chết (rollback), đúng 1 email sau khi xử lý lại
