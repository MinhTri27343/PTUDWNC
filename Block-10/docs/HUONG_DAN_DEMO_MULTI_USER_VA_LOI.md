# Hướng dẫn demo nhiều người dùng và các kịch bản lỗi

Tài liệu này là kịch bản trình diễn cho phiên bản ShopLite có Demo API, tồn kho realtime và Chaos Control Center.

## 1. Khởi động

```bash
npm install
npm run dev
```

Các dịch vụ:

| Thành phần | URL |
|---|---|
| Shell | <http://localhost:5173> |
| React Map | <http://localhost:5174> |
| Vue Products | <http://localhost:5175> |
| Svelte Cart | <http://localhost:5176> |
| Demo API + WebSocket | <http://localhost:5180> |

Mở hai cửa sổ trình duyệt:

```text
User An:   http://localhost:5173/?user=an
User Bình: http://localhost:5173/?user=binh
```

Mỗi cửa sổ có giỏ hàng riêng nhưng cùng nhìn thấy một nguồn tồn kho.

## 2. Control Center

Trạng thái lỗi được lưu tại Vite server của remote (`/__demo/faults`), áp dụng cho mọi tab truy cập remote đó. Cart unavailable trả HTTP 503 ngay tại `localhost:5176`; Products chậm trì hoãn tải HTML tại `localhost:5175`. Cart runtime error được tạo và bắt trong remote để hiển thị fallback nội bộ. Tắt công tắc rồi tải lại trang remote để phục hồi lỗi tải. Khởi động lại `npm run dev` sau khi cập nhật cấu hình Vite. Cơ chế fault server chỉ dùng cho development.

Nhấn **Demo lỗi** trên header để mở Control Center. Tại đây có thể:

- Mở nhanh cửa sổ của người dùng còn lại.
- Làm Products phản hồi chậm.
- Làm Cart không tải được.
- Mô phỏng Cart runtime crash.
- Gửi contract version không tương thích.
- Gửi payload sản phẩm không hợp lệ.
- Bắt Demo API trả HTTP 500.
- Ngắt WebSocket của Products.
- Đặt Cold Brew chỉ còn một sản phẩm.
- Reset toàn bộ dữ liệu demo.
- Theo dõi activity feed realtime.

Các chức năng trên chỉ phục vụ giảng dạy và không nên xuất hiện trong production.

## 3. Demo giỏ hàng riêng theo người dùng

1. Trong Control Center, chọn **Reset dữ liệu**.
2. Tại cửa sổ An, thêm Bánh mì bơ tỏi.
3. Quan sát Cart của An có một sản phẩm.
4. Quan sát Cart của Bình vẫn trống.
5. Tải lại cửa sổ An.
6. Giỏ của An vẫn được đọc lại từ Demo API.

Điểm cần giải thích:

- `sessionId=an` và `sessionId=binh` sở hữu hai cart khác nhau.
- Cart không còn chỉ tồn tại trong bộ nhớ iframe.
- Backend là nguồn dữ liệu chuẩn của giỏ hàng.

## 4. Demo cập nhật tồn kho realtime

1. Mở An và Bình tại cùng cửa hàng Nguyễn Huệ.
2. Quan sát số lượng Cold Brew ở hai cửa sổ.
3. An thêm Cold Brew.
4. Demo API giảm tồn kho.
5. WebSocket phát `inventory:updated`.
6. Tồn kho trên cửa sổ Bình tự giảm mà không tải lại.
7. Activity feed hiển thị hoạt động của An.

Luồng dữ liệu:

```mermaid
sequenceDiagram
    participant An as Products/Cart của An
    participant API as Demo API
    participant Binh as Products của Bình

    An->>API: POST /carts/an/items
    API->>API: Kiểm tra và giảm tồn kho
    API-->>An: Cart mới
    API-->>Binh: inventory:updated qua WebSocket
```

## 5. Demo race condition sản phẩm cuối cùng

1. Reset dữ liệu.
2. Tại Control Center chọn **Đặt Cold Brew còn 1**.
3. Xác nhận cả An và Bình thấy còn một sản phẩm.
4. Hai người gần như đồng thời bấm thêm Cold Brew.
5. Một người nhận sản phẩm.
6. Người còn lại nhận `409 OUT_OF_STOCK`.
7. Tồn kho dừng ở 0, không xuống số âm.

Điểm cần giải thích:

- Kiểm tra `available > 0` trên frontend chỉ giúp UX, không bảo đảm tính đúng đắn.
- Demo API kiểm tra và trừ tồn kho trong cùng một thao tác đồng bộ.
- JavaScript event loop xử lý hai request lần lượt trong demo memory store.
- Production phải dùng transaction hoặc atomic update tại database.

## 6. Demo hoàn kho

1. An thêm một sản phẩm.
2. Quan sát tồn kho của Bình giảm.
3. An giảm số lượng hoặc xóa sản phẩm khỏi Cart.
4. Demo API hoàn số lượng vào đúng cửa hàng.
5. Products của Bình nhận cập nhật qua WebSocket.

## 7. Các kịch bản lỗi

### 7.1 Products phản hồi chậm

1. Bật **Products phản hồi chậm**.
2. Shell cập nhật fault server và remount Products; middleware của Products trì hoãn HTML 5 giây.
3. Panel Products hiển thị loading trong khoảng năm giây.
4. Map và Cart vẫn hoạt động.
5. Tắt công tắc để Products được remount bình thường.

Minh họa các remote không cần khởi động đồng thời.

### 7.2 Cart không tải được

1. Bật **Cart không tải được**.
2. Server dev Cart trả HTTP 503 ngay tại port 5176; Shell remount cùng URL Cart.
3. Sau timeout, panel Cart hiển thị fallback.
4. Map và Products không bị ảnh hưởng.
5. Tắt công tắc; server Cart phục vụ bình thường và Shell remount Cart.

Minh họa lỗi deployment và partial availability.

### 7.3 Cart runtime crash

1. Bật **Cart runtime crash**.
2. Cart tạo và bắt lỗi có chủ đích sau khi đã tải thành công.
3. Cart hiển thị fallback nội bộ; Map và Products vẫn hoạt động. Công tắc này không gửi `remote:error` tới Shell.
4. Tắt công tắc; Shell remount Cart và đọc lại giỏ từ API.

Minh họa sự khác nhau giữa load failure và runtime failure.

### 7.4 Contract version không tương thích

1. Bật **Contract version 2.0**.
2. Bấm thêm một sản phẩm trong Products.
3. Products gửi message version `2.0` trong khi Shell chỉ nhận `1.0`.
4. Shell từ chối message và hiển thị toast.
5. Cart không thay đổi.

Minh họa independent deployment vẫn phải tôn trọng contract.

### 7.5 Payload không hợp lệ

1. Bật **Payload không hợp lệ**.
2. Products gửi dữ liệu thiếu `id` và có giá âm.
3. Cart từ chối payload trước khi gọi API.
4. Shell hiển thị thông báo lỗi.
5. Tồn kho và giỏ không thay đổi.

Minh họa validation phải có tại ranh giới nhận dữ liệu.

### 7.6 Backend trả HTTP 500

1. Bật **Backend trả lỗi 500**.
2. Thêm hoặc thay đổi số lượng sản phẩm.
3. Cart gửi header demo để API trả HTTP 500.
4. Cart giữ state đã xác nhận trước đó và hiển thị lỗi.
5. Tắt công tắc rồi chọn **Thử lại**.

Minh họa frontend không được giả định thao tác đã thành công trước khi backend xác nhận.

### 7.7 Mất WebSocket

1. Bật **Ngắt WebSocket**.
2. Products đóng kết nối realtime.
3. Header và Products hiển thị mất kết nối/dữ liệu có thể cũ.
4. Trong cửa sổ người dùng khác, thay đổi tồn kho.
5. Cửa sổ bị ngắt không nhận event.
6. Tắt công tắc; Products reconnect và gọi REST để đồng bộ toàn bộ state.

Minh họa reconnect phải đi kèm resynchronization vì event có thể bị mất.

## 8. Reset giữa các lần trình diễn

### Demo xung đột CSS và ranh giới iframe

1. Khởi động lại `npm run dev` nếu vừa cập nhật cấu hình Vite.
2. Trong **Demo lỗi → Xung đột CSS**, bật **CSS global không scope trong Cart**.
3. Cart nạp stylesheet thật với selector rộng `body`, `button`, `input`, `h2`, `strong` và `!important`. Nút thành màu tím, viền nét đứt vàng; input và chữ thay đổi. Mở trực tiếp `localhost:5176` cũng thấy thay đổi sau khi remote đồng bộ trạng thái.
4. Quan sát Products, Map và Shell vẫn giữ kiểu cũ: đây là bằng chứng CSS được cô lập bởi iframe.
5. Bật **Nạp CSS Cart vào document Shell**. Shell tải cùng stylesheet từ server Cart vào document của mình; các nút, tiêu đề và input trong Shell bị ghi đè. Các iframe vẫn độc lập.
6. Tắt hai công tắc để gỡ stylesheet và khôi phục giao diện.

Chế độ thứ hai mô phỏng việc ghép CSS remote vào cùng document (như một thiết kế không scope khi dùng Module Federation). Nó không phải CSS tự xuyên iframe. Lỗi được tạo bằng stylesheet thực; cách khắc phục khi ghép chung DOM là namespace/CSS Modules hoặc Shadow DOM, hạn chế selector global và `!important`.

Nhấn **Reset dữ liệu** để:

- Khôi phục tồn kho ban đầu.
- Xóa cart của An và Bình.
- Xóa activity feed phía server.
- Phát event `demo:reset` cho các Products client.
- Yêu cầu Cart hiện tại đọc lại state.

Nếu một cửa sổ không cập nhật vì đang mất WebSocket, tắt lỗi và tải lại cửa sổ đó.

## 9. API dùng trong demo

| Method | Endpoint | Công dụng |
|---|---|---|
| `GET` | `/health` | Health check |
| `GET` | `/api/products?storeId=q1` | Đọc tồn kho theo cửa hàng |
| `GET` | `/api/carts/:sessionId` | Đọc cart riêng |
| `POST` | `/api/carts/:sessionId/items` | Thêm và trừ tồn kho |
| `PATCH` | `/api/carts/:sessionId/items/:id` | Tăng/giảm số lượng |
| `DELETE` | `/api/carts/:sessionId/items/:id` | Xóa và hoàn kho |
| `GET` | `/api/demo/activity` | Đọc activity feed |
| `POST` | `/api/demo/last-item` | Đặt một sản phẩm còn 1 |
| `POST` | `/api/demo/reset` | Reset demo |
| WebSocket | `/realtime` | Inventory, activity và reset event |

## 10. Giới hạn của mô hình demo

- State backend nằm trong memory và mất khi server restart.
- Session trong query string chỉ là persona demo, không phải authentication.
- Không có database transaction thật.
- WebSocket chưa có authorization hoặc room theo tenant.
- Chaos endpoint chưa được bảo vệ và tuyệt đối không nên deploy công khai.
- Checkout chỉ là UI minh họa, không tạo đơn hàng hoặc thanh toán thật.
