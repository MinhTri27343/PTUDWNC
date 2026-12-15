# So sánh ký đối xứng và bất đối xứng

| Cách ký | Ai ký / xác minh | Nếu verifier lộ khoá | Rotation |
| --- | --- | --- | --- |
| HMAC-SHA256 (bản này) | Order và Inventory cùng secret, nên cả hai đều có thể ký và xác minh | Kẻ có secret có thể ký giả Order | Bản hiện tại chỉ nhận một secret, nên phải phối hợp đổi cấu hình và restart hai service; có thể gián đoạn. HMAC vẫn có thể xoay theo giai đoạn nếu bổ sung nhiều khóa và `kid` |
| Ed25519/ES256 (mở rộng) | Order giữ private key, Inventory giữ public key theo `kid` | Public key không ký giả được | Thêm public key mới, đổi signer sang `kid` mới, rồi mới bỏ key cũ |

Bản HMAC hoàn thành phần bắt buộc. Phần Ed25519/ES256 với `kid` chưa được bật, nên không tuyên bố có evidence cho test `kid` lạ hoặc key rotation.
