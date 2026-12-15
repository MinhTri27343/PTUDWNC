# API

- `POST /login` body `{ "username": "demo", "password": "demo-password" }` trả access JWT và refresh-token cookie HttpOnly.
- `POST /orders` yêu cầu `Authorization: Bearer <access JWT>`, body `{ "sku": "SKU-RED-CHAIR", "quantity": 1 }`.
- `POST /refresh` xoay refresh-token cookie; `POST /logout` thu hồi family hiện tại.

Inventory chỉ nhận `POST /reservations` khi có các header `x-service-timestamp`, `x-service-nonce`, `x-service-signature`. Chuỗi ký là `METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256_HEX(BODY_RAW)`; chữ ký là HMAC-SHA256 Base64URL. Timestamp ±60 giây, nonce giữ 120 giây và signature được so sánh constant-time.
