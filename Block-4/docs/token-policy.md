# Policy lưu token và logout

Access JWT được kiểm offline, nên vẫn hợp lệ tới `exp` (120 giây) sau logout. Refresh token là chuỗi ngẫu nhiên, chỉ hash SHA-256 được lưu trong `data/refresh_tokens.json` với các cột logic `hash`, `family_id`, `expires_at`, `revoked_at`, `replaced_by`; production nên thay bằng DB có transaction/unique index để chống race condition đa instance.
Access JWT chỉ lưu trong bộ nhớ UI, không localStorage. Refresh cookie HttpOnly, SameSite=Strict, path `/`, thời hạn mặc định 24 giờ; không thể đọc bằng JavaScript. DB lab chỉ lưu hash SHA-256, user ID và các trường family/expiry/revocation/replacement. Mỗi refresh tạo token mới, thu hồi token cũ; token cũ xuất hiện lại thì thu hồi cả family. Logout thu hồi family và xoá cookie. Token ngẫu nhiên entropy cao nên dùng SHA-256 để tra cứu, không dùng bcrypt như mật khẩu.

Access JWT kiểm offline vẫn dùng được tới `exp` sau logout; UI chủ động xoá bản đang giữ. Case `unexpired_access_after_logout_still_accepted` cố tình giữ Access D ở client test, gọi Order sau logout nhận 201 trước `exp`. Case `expired_issued_access_token` nhận 401 và log `jwt expired` sau `exp`. Không có denylist access token trong bản lab.
