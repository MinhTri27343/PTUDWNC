# F1 - Sender chết trong transaction

Luật: Transaction chưa commit thì không để lại gì; gọi lại complete được.

1. sender-api bị SIGKILL (down) khi đang ở marker sender.in_txn
2. sau khi khởi động lại: job J42 vẫn READY và outbox có 0 dòng
3. gọi lại complete J42 trả 200, job J42 DONE và outbox có event E42
4. E42 cuối cùng được giao (DELIVERED)
