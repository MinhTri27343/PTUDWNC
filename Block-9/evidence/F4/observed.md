# F4 - Retry với backoff 1s/3s/9s

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | 3 attempt đầu đều RETRYABLE (500, 429, timeout/hang), attempt thứ 4 ACKNOWLEDGED | 4 attempt: RETRYABLE(500), RETRYABLE(429), RETRYABLE, ACKNOWLEDGED(202) | ✓ |
| 2 | khoảng cách start-to-start giữa các attempt >= ~0.9s, >= ~2.9s, >= ~8.9s | gaps(ms)=1245, 3117, 11056 | ✓ |
| 3 | outbox E42 DELIVERED | outbox=DELIVERED | ✓ |
| 4 | inject duplicate trả 202 và inbox vẫn đúng 1 dòng E42 | inject duplicate -> HTTP 202, inbox=1 dòng | ✓ |
