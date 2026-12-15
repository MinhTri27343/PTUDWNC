# Dữ liệu mẫu ShopLite

Dữ liệu do nhóm xây dựng cho bài thực hành, không phải dữ liệu khách hàng hoặc giao dịch thực tế.

| File | Nội dung | Cách sử dụng |
|---|---|---|
| `stores.json` | 3 cửa hàng; ID, tên, địa chỉ, khoảng cách minh họa | React Map import khi build |
| `products.json` | 6 sản phẩm; ID, tên, giá VND, emoji, danh mục, cửa hàng bán | Demo API đọc lúc khởi động |
| `inventory.json` | 15 cặp cửa hàng–sản phẩm và số lượng ban đầu | Demo API nạp vào memory lúc khởi động/reset |

`storeId` tham chiếu `stores.json`; `productId` tham chiếu `products.json`. Mỗi cặp trong inventory là duy nhất, `available` là số nguyên không âm. Giá là số nguyên VND. Emoji thay cho ảnh nên không cần tải tài nguyên ảnh ngoài.

Cart và activity bắt đầu rỗng, được tạo khi thao tác; không cần nhập SQL hoặc tài khoản database. Các persona `an` và `binh` được chọn từ URL, không phải tài khoản đăng nhập.

Khởi tạo tự động bằng `npm run dev` hoặc `npm run start -w @shoplite/demo-api` sau khi build. Reset bằng nút **Reset dữ liệu** trong Shell hoặc:

```bash
curl -X POST http://localhost:5180/api/demo/reset
```

Reset khôi phục inventory từ seed đã đọc vào lúc API khởi động, xóa toàn bộ cart/activity. Sau khi sửa file JSON, khởi động lại API; sửa cửa hàng cần build lại React Map nếu dùng bản build. API tìm file theo vị trí mã nguồn/bản build, không phụ thuộc thư mục terminal. Khi triển khai phải giữ thư mục `data/` tại gốc dự án.

State thay đổi chỉ nằm trong bộ nhớ, không ghi ngược ra JSON; restart API làm mất cart và lịch sử. Không có dữ liệu đơn hàng/thanh toán thật.
