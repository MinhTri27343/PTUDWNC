# Đối chiếu bài nộp

Báo cáo giải thích các lựa chọn bảo mật của nhóm: [REPORT.md](../REPORT.md) · [REPORT.html](../REPORT.html).

Plan ban đầu: [PLAN.md](../PLAN.md), tạo trước implementation. Nhóm đã rà soát và xác nhận các quyết định kỹ thuật, phạm vi và trình tự thực hiện do agent đề xuất trong plan. Evidence chạy thật, kể cả lần FAIL nếu có, nằm trong `reports/`. Phần đủ/thiếu hàng được minh chứng bằng `order_enough_stock` (201) và `order_insufficient_stock` (409, không tăng reservation).

| Sản phẩm nộp | Vị trí |
| --- | --- |
| Hướng dẫn chạy lại, sinh/nạp khóa và test | [README](../README.md) |
| Plan và các quyết định của nhóm | [PLAN](../PLAN.md) |
| Mã nguồn và phiên bản thư viện | `src/`, `scripts/`, `test/`, [thư viện và cấu trúc](dependencies.md), `package.json`, `package-lock.json` |
| Chuỗi chuẩn hóa và ví dụ tính | [Chuỗi chuẩn hóa](canonical-signing.md), [kết quả HMAC](../reports/hmac-example.json) |
| So sánh ký đối xứng/bất đối xứng | [Bảng so sánh](signing-comparison.md) |
| Request, status, log và JWT exp | [Evidence JSON](../reports/test-evidence.json), [bảng kết quả](../reports/test-evidence.md) |
| Reservation trước/sau baseline và sau khi ký | [Baseline evidence](../reports/baseline-evidence.json), [bảng kết quả](../reports/test-evidence.md) |
| Policy lưu token và logout | [Token policy](token-policy.md) |
| Trade-off và giới hạn | [Trade-off](trade-offs.md) |

Tham chiếu API: [api.md](api.md). Không đưa `.env`, secret, private key hay token nguyên giá trị vào gói nộp.
