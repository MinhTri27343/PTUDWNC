# Chuỗi chuẩn hoá và ví dụ HMAC

Chuỗi gồm **5 dòng UTF-8**, phân cách bằng LF (`0x0a`), không thêm LF cuối. Method viết hoa, path đúng `/reservations` (endpoint lab không dùng query), timestamp là số nguyên milliseconds Unix dạng chuỗi, nonce phân biệt hoa/thường, SHA-256 là hex chữ thường. Body được hash từ bytes JSON thực gửi; không parse rồi serialize lại trước khi verify. Client không được sửa khoảng trắng/body sau khi ký.

```text
POST
/reservations
1735689600000
example-nonce
e5c3c8b637f8c3bd886956bd22ecead5b2f29928227c8b9b7f64080e0754d3b2
```

Body ví dụ: `{"sku":"SKU-RED-CHAIR","quantity":1}`. Chạy:

```powershell
npm run example:hmac
```

Script dùng **test vector công khai**: 32 byte đều bằng `0x0b` để ai cũng tái tính được, tuyệt đối không dùng key này cấu hình service. Kết quả HMAC-SHA256 Base64URL: `oPXpgO2sErOeTtfxCixL9dXS3etUJFNWTuhtsQwkikc`. Chi tiết: [hmac-example.json](../reports/hmac-example.json). Ví dụ này chỉ minh hoạ phép tính; timestamp cố định cũ nên không dùng gửi vào verifier hiện tại.
