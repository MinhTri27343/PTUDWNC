# F5 - Chữ ký / timestamp không hợp lệ

Luật: Webhook sai chữ ký, bị sửa, quá cũ, quá mới đều bị 401 và không ghi inbox.

1. bad_signature trả 401
2. tampered trả 401
3. stale (ts -400s) trả 401
4. future (ts +400s) trả 401
5. inbox có 0 dòng sau 4 request bị từ chối
6. valid trả 202
