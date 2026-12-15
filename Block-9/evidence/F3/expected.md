# F3 - Relay chết sau khi ghi STARTED

Luật: Attempt STARTED mồ côi -> UNKNOWN; gửi lại cùng event_id, receiver khử trùng.

1. relay bị SIGKILL ở marker relay.after_started_commit; có 1 attempt STARTED, outbox PENDING
2. sau restart relay: attempt đầu chuyển STARTED -> UNKNOWN
3. outbox E42 cuối cùng DELIVERED với attempt cuối ACKNOWLEDGED
4. inbox có đúng 1 dòng E42 (cùng event_id)
