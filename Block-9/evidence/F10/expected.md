# F10 - Worker tắt: ACK tách khỏi xử lý

Luật: 202 nghĩa là đã lưu bền, không phải đã xử lý xong.

1. với worker tắt: outbox E42 DELIVERED và inbox E42 RECEIVED
2. GET /videos/V7/summary trả 404 (chưa xử lý)
3. bật worker: inbox E42 PROCESSED
4. GET /videos/V7/summary trả 200 với version 1
