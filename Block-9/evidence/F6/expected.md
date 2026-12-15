# F6 - Idempotency và xung đột payload

Luật: Trùng event_id + cùng payload là idempotent; khác payload là 409; chết trước 202 thì retry không nhân đôi.

1. inject valid trả 202
2. inject duplicate trả 202
3. inbox chỉ có 1 dòng E42 sau valid + duplicate
4. inject conflict (cùng event_id, summary khác) trả 409
5. receiver-api bị SIGKILL tại receiver.after_commit_before_202 khi nhận E43
6. sau restart receiver, relay retry: E43 DELIVERED và inbox có đúng 1 dòng E43
