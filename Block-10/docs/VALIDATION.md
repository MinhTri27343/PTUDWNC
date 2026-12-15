# Kết quả kiểm tra bàn giao

Ngày chạy: 26/11/2026. Môi trường: Windows, Node.js v22.16.0, npm 11.7.0. Dependency đã có sẵn theo lockfile; chưa thử cài lại trên một máy sạch.

| Kiểm tra | Lệnh | Kết quả |
|---|---|---|
| Kiểu dữ liệu toàn workspace | npm run typecheck | Exit 0; Svelte 0 errors, 0 warnings. Sandbox có cảnh báo không tải config Vite; build ngoài sandbox bên dưới đã tải config và kiểm tra lại thành công |
| Hồi quy API và DTO | npm test | Exit 0; 4 kịch bản API trong 1 test cha và 2 test DTO đều thành công |
| Build toàn dự án | npm run build | Exit 0; cả Cart, API, Map, Products và Shell thành công |
| Xuất báo cáo HTML | npm run report:html | Exit 0; sinh HTML từ REPORT.md, 14 heading gồm tiêu đề và 13 mục |
| Tính nhất quán dữ liệu | Đối chiếu JSON seed bằng Python | 3 cửa hàng, 6 sản phẩm, 15 bản ghi; ID/cặp khóa duy nhất, tham chiếu hợp lệ, số lượng không âm |
| Tài liệu bàn giao | Phân tích HTML và liên kết Markdown bằng Python | HTML có 13 mục, 10 bảng, anchor hợp lệ và không tải asset ngoài; tất cả liên kết file nội bộ tồn tại |

Build chạy ngoài sandbox vì esbuild cần tạo tiến trình; sandbox của môi trường kiểm tra chặn thao tác này. Không thay dependency để xử lý giới hạn môi trường.

## Nội dung kiểm thử API

File: tests/api.test.mjs. Test build API rồi khởi chạy node dist/server.js với PORT=0 để hệ điều hành cấp port riêng; tiến trình được dừng sau test. Không tác động API demo đang chạy ở port 5180.

1. Health check thành công; q1/p1 có tồn kho seed bằng 4; thêm vào cart An không thay đổi cart Bình.
2. Cùng p1 được thêm ở q1 và q3 tạo hai dòng. Xóa dòng q3 chỉ hoàn kho q3; giảm dòng q1 hoàn kho q1 và xóa dòng khi quantity về 0.
3. PATCH delta 0, 2, -2 hoặc chuỗi không hợp lệ trả 400 và không đổi tồn kho. Thêm p1 tại bt, nơi không bán p1, trả 400.
4. Hai request đồng thời tranh một p1/q1 nhận một HTTP 200 và một HTTP 409; tồn kho bằng 0. Reset khôi phục seed, xóa cart và activity.

Node test runner báo 5 test API thành công vì đếm cả test cha; có 4 kịch bản nghiệp vụ bên trong, không phải 5 kịch bản độc lập.

## Nội dung kiểm thử DTO

File: apps/products-vue/src/product-message.test.ts.

1. Vue reactive Proxy tái hiện DataCloneError khi copy nông; DTO chuyển đổi có thể structuredClone, giữ đúng storeId/quantity và không giữ tham chiếu mảng reactive.
2. Message contract 2.0 qua được structured clone để bộ nhận có thể xử lý version mismatch. Test này không thay thế kiểm thử hành vi toast trong trình duyệt.

## Phạm vi chưa kiểm chứng

- Chưa chạy automated browser E2E hoặc ghi nhận thao tác bằng trình duyệt sau các thay đổi này.
- Chưa triển khai hosting/proxy HTTPS, CI/CD hoặc thử rollback một release thật.
- Chưa đo hiệu năng, tải nhiều người dùng hoặc xác nhận vận hành nhiều API instance.

Kịch bản trình diễn thủ công nằm trong HUONG_DAN_DEMO_MULTI_USER_VA_LOI.md. Báo cáo phân biệt phần đã triển khai, phần đã kiểm thử và phương án đề xuất.
