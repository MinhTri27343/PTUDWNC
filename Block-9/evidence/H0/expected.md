# H0 - Happy path

Luật: Giao thành công đầu-cuối: complete -> outbox -> webhook -> inbox -> worker.

1. POST /jobs/J42/complete trả 200 với event_id E42
2. outbox E42 ở trạng thái DELIVERED
3. đúng 1 delivery attempt, outcome ACKNOWLEDGED
4. inbox E42 ở trạng thái PROCESSED
5. video V7 có version 1 và applied_count 1
6. hộp thư có đúng 1 email báo cáo cho E42
