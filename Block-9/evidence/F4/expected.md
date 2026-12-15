# F4 - Retry với backoff 1s/3s/9s

Luật: Lỗi tạm thời (500, 429, timeout) được thử lại theo backoff; trùng lặp không nhân đôi.

1. 3 attempt đầu đều RETRYABLE (500, 429, timeout/hang), attempt thứ 4 ACKNOWLEDGED
2. khoảng cách start-to-start giữa các attempt >= ~0.9s, >= ~2.9s, >= ~8.9s
3. outbox E42 DELIVERED
4. inject duplicate trả 202 và inbox vẫn đúng 1 dòng E42
