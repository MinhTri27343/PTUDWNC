# F9 - Sự kiện cũ đến sau

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | complete J43: inbox E43 PROCESSED, V7 version 2, applied_count 1 | version=2, applied_count=1 | ✓ |
| 2 | complete J42 (v1) sau đó: outbox E42 DELIVERED và inbox E42 PROCESSED | outbox=DELIVERED, inbox=PROCESSED | ✓ |
| 3 | V7 vẫn version 2 và applied_count vẫn 1 | version=2, applied_count=1 | ✓ |
| 4 | hộp thư chỉ có 1 email (E43); sự kiện version cũ E42 không gửi thêm email | 1 email: E43 | ✓ |
