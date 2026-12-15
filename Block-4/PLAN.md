# Kế hoạch — Block 4: xác thực server-to-server và JWT

## Phạm vi và lựa chọn đã chốt

- Giao thức: REST/HTTP cục bộ, gồm `Order API` (cổng 3000) và `Inventory Service` (cổng 3001).
- Chữ ký service-to-service bắt buộc: HMAC-SHA256 với secret chỉ nhận từ biến môi trường `INTERNAL_HMAC_SECRET`.
- Chuỗi chuẩn hoá (năm dòng UTF-8, ngăn bởi LF, không LF cuối): `METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256_HEX(BODY_RAW)`.
  Ví dụ với body `{\"sku\":\"SKU-RED-CHAIR\",\"quantity\":1}`:
  `POST\n/reservations\n1735689600000\nexample-nonce\n<SHA256_HEX(body)>`.
- Header nội bộ: `x-service-timestamp`, `x-service-nonce`, `x-service-signature`. Timestamp là milliseconds Unix; chỉ nhận trong ±60 giây; nonce được giữ 120 giây trong bộ nhớ của Inventory.
- Inventory trả HTTP 401 chung cho mọi lỗi xác thực nội bộ; nguyên nhân chỉ ghi log. So sánh chữ ký bằng `timingSafeEqual`.
- JWT: HS256 dùng secret môi trường riêng `JWT_SECRET`; access token 120 giây; payload gồm `sub`, `iss`, `aud`, `exp`. Chỉ xác minh `HS256`, issuer và audience trước khi dùng claim.
- User mẫu nằm trong seed lúc khởi động; password băm qua bcrypt. Login sai user/sai mật khẩu cùng nhận 401.
- Refresh token là chuỗi ngẫu nhiên; chỉ lưu SHA-256 hash trong `data/refresh_tokens.json`, với `family_id`, `expires_at`, `revoked_at`, `replaced_by`. Token được gửi cookie HttpOnly; refresh xoay token, phát hiện reuse thì thu hồi cả family; logout thu hồi family. Access JWT đã phát vẫn hợp lệ tới `exp` (kiểm offline).

## Trình tự thực hiện và kiểm chứng

1. Dựng baseline Order/Inventory và script gọi thẳng Inventory, ghi đếm reservation trước/sau.
2. Thêm ký HMAC vào Order và middleware xác thực/replay-protection ở Inventory.
3. Viết test scripts cho thiếu chữ ký, body bị sửa, replay, timestamp cũ; xác nhận valid request chỉ tạo đúng một reservation.
4. Thêm login, JWT middleware và tests: thiếu token, sai chữ ký, `alg=none`, hết hạn.
5. Thêm refresh rotation/logout và test reuse/refresh sau logout.
6. Chạy test tích hợp, lưu kết quả có thể tái tạo; README ghi lệnh chạy, kiến trúc, policy, trade-off và các giới hạn.

## Ranh giới an toàn

Ghi nhận: plan ban đầu được agent tạo trước code. Nhóm đã rà soát và xác nhận các quyết định kỹ thuật, phạm vi và trình tự thực hiện trong plan này.

- Không commit `.env`, HMAC/JWT secret, private key hay token thực tế.
- `env.example` chỉ chứa tên biến và giá trị placeholder.
- Mẫu dữ liệu là giả; logs không in token hoặc secret.

## Bổ sung sau đợt rà soát (2026-10-15)

Mục này ghi nhận công việc bổ sung sau implementation, không phải kế hoạch được viết trước:

- Sinh secret lab ngẫu nhiên bằng script, không ghi đè `.env` đã có.
- Ví dụ chuẩn hoá/HMAC tái tạo được bằng public test vector, không dùng credential runtime.
- Test evidence riêng: request đã che dữ liệu nhạy cảm, status, log server, reservation trước/sau, `exp` và UTC.
- Kiểm thử thiếu hàng, key HMAC sai, issuer/audience sai, refresh reuse và access JWT còn hạn sau logout.
- Token hết hạn được cấp thật bằng TTL hook 2 giây rồi chờ qua `exp`.
- Các tiến trình test dùng refresh store tạm, không ghi dữ liệu người dùng đang demo.
- Phạm vi vẫn là HMAC và refresh rotation; chưa hiện thực Ed25519/ES256 hoặc `kid` rotation.

