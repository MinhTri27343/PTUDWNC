# F2 - Sender chết sau commit

Luật: Commit xong là sự kiện bền; relay giao sau khi sender hồi phục.

1. sender-api bị SIGKILL sau commit (marker sender.after_commit)
2. sau restart sender: job J42 DONE và outbox E42 PENDING (relay đang tắt)
3. bật relay: outbox E42 chuyển DELIVERED
4. có đúng 1 attempt ACKNOWLEDGED
