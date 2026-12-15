# F5 - Chữ ký / timestamp không hợp lệ

Kết quả: **PASS**

| # | Expected | Observed | |
|---|---|---|---|
| 1 | bad_signature trả 401 | bad_signature -> 401 | ✓ |
| 2 | tampered trả 401 | tampered -> 401 | ✓ |
| 3 | stale (ts -400s) trả 401 | stale -> 401 | ✓ |
| 4 | future (ts +400s) trả 401 | future -> 401 | ✓ |
| 5 | inbox có 0 dòng sau 4 request bị từ chối | inbox 0 dòng | ✓ |
| 6 | valid trả 202 | valid -> 202 | ✓ |
