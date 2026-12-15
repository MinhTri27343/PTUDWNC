# F8 - DEAD, lịch bền qua restart, replay

Luật: Hết 4 lần thì DEAD; lịch retry bền; replay giữ nguyên event_id và raw_body.

1. sau attempt RETRYABLE đầu, kill relay: outbox PENDING với attempts_in_round trong [1,3]
2. sau khi bật lại relay: outbox E42 thành DEAD với đúng 4 attempt, không cái nào ACKNOWLEDGED
3. attempt thứ 2 bắt đầu >= ~0.9s sau attempt 1 (lịch backoff còn hiệu lực sau restart)
4. replay trả 200 với event_id E42, replay_round 1, status PENDING
5. replay giữ nguyên raw_body (giống hệt trước replay)
6. sau replay: outbox E42 DELIVERED, replay_round 1, inbox có đúng 1 dòng E42
