# SCRIPT demo Block 9 (khoảng 8 phút)

## Hiểu nhanh trước khi demo (đọc 1 phút)

**Bài toán:** Khi một video được tóm tắt xong, **bên gửi (sender)** phải báo cho **bên nhận (receiver)** qua HTTP. Hai bên có database riêng, nên nếu process chết giữa chừng thì tin có thể mất hoặc bị nhận hai lần. Hệ thống này giải quyết bằng 4 ý:

| Ý                  | Nói đơn giản                                                                                                                    | Nằm ở đâu                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Outbox**         | Ghi "job xong" và "cần báo tin" **cùng một lúc** vào DB. Hoặc có cả hai, hoặc không có gì                                       | `server/sender-api.js`, hàm `completeJob`                                   |
| **Relay + retry**  | Một process riêng đọc outbox rồi gửi đi. Gửi hỏng thì thử lại sau 1s, 3s, 9s. Hết 4 lần thì đánh dấu `DEAD`                     | `server/relay.js`                                                           |
| **Inbox + chữ ký** | Receiver kiểm chữ ký, **lưu vào inbox rồi mới trả `202`**. Nhận trùng thì bỏ qua                                                | `server/receiver-api.js` (hàm `webhook`), `server/common.js` (hàm `verify`) |
| **Worker**         | Lấy từ inbox ra xử lý. Cập nhật video + đánh dấu `PROCESSED` + gửi email trong **một transaction**. Bản cũ không ghi đè bản mới | `server/worker.js`, hàm `processOne`                                        |

**Cách đọc sơ đồ (trang vận hành):** mỗi hàng là một lần giao tiếp thật. Mũi tên xanh dương là yêu cầu, xanh lá nét đứt là phản hồi, tím là ghi database, đỏ là lỗi. Dấu **✖** trên một cột nghĩa là process đó vừa bị kill thật.

## Chuẩn bị

1. Đóng bản `node start.js` cũ nếu còn, rồi chạy lại: `node start.js`.
2. Mở ba tab: **Khách hàng** `http://127.0.0.1:4000/`, **Hộp thư** `http://127.0.0.1:4000/mail`, **Vận hành** `http://127.0.0.1:4000/ops`.
3. Ở tab Vận hành bấm **Reset toàn bộ dữ liệu**. Cả 4 service phải hiện UP (xanh).
4. Mở sẵn trong editor 4 chỗ thầy có thể bảo mở: `completeJob`, `webhook` (đoạn lưu inbox rồi mới trả 202), `processOne`, `verify`.

Trong panel **Tạo lỗi** ở trang Vận hành, hai nút **Hoàn tất J42** và **Hoàn tất J43** ở đầu panel dùng để "tạo một sự kiện để thử". Giữa các cảnh, bấm **Reset toàn bộ dữ liệu** để bắt đầu lại sạch.

---

## Cảnh 0 – Mở đầu (20 giây, chỉ nói)

"Sender báo tin cho receiver qua HTTP nhưng hai bên có DB riêng, không có transaction chung. Em dùng outbox, inbox, chữ ký và retry để tin không mất và không bị xử lý hai lần."

## Cảnh 1 – Chạy bình thường (1 phút)

**Làm:** Tab Khách hàng, bấm **Tóm tắt video** ở J42. Thanh chạy 0 → 100% trong 5 giây.

**Bạn sẽ thấy:**

- Tab Vận hành: sơ đồ chạy hết một vòng: khách hàng → sender-api → ghi DB → relay gửi webhook → receiver ghi DB → `HTTP 202` → worker xử lý.
- Tab Hộp thư: có **1 email** "Video V7 đã có bản tóm tắt".

**Giải thích:** Mọi thứ trơn tru. Chú ý lần ghi DB đầu tiên của sender: job `DONE` và dòng outbox được ghi **chung một COMMIT**.

**Mở code:** `completeJob`.

## Cảnh 2 – Sender chết giữa transaction (1 phút)

**Làm:** Tab Vận hành, panel Tạo lỗi, mục **1. Giết một process đúng lúc**.

1. Bước 1 chọn **sender-api**.
2. Bước 2 chọn "Giữa transaction – sau khi cập nhật job, trước COMMIT".
3. Bước 3 chọn **J42**, bấm **Đặt bẫy và kích hoạt**.

**Bạn sẽ thấy:** thanh tiến trình chạy đến "Process đã bị kill". Sơ đồ hiện **✖** ở sender-api và **không có** mũi tên COMMIT. Bảng DB: job J42 vẫn `READY`, outbox rỗng.

**Giải thích:** Process chết trước khi COMMIT nên DB tự rollback cả hai thay đổi. Không có chuyện "job xong mà không ai báo tin".

**Làm tiếp:** Bấm **Khởi động lại sender-api** ở bước ④, rồi **Hoàn tất J42** → chạy bình thường.

## Cảnh 3 – Relay chết giữa lúc gửi (1,5 phút)

**Làm:** Reset. Mục 1: chọn **relay**, thời điểm "Sau khi ghi attempt STARTED, trước khi gọi HTTP", job J42, bấm **Đặt bẫy và kích hoạt**. Sau đó khởi động lại relay.

**Bạn sẽ thấy:** relay ✖ trước khi có mũi tên gửi. Khi bật lại, sơ đồ hiện "STARTED → UNKNOWN", rồi gửi lại **cùng event E42** và nhận `202`.

**Giải thích:** Relay ghi "tôi sắp gửi" trước khi gửi. Chết rồi bật lại thì không biết lần trước tới đâu, nên đánh dấu `UNKNOWN` và gửi lại. Có thể giao trùng, nhưng receiver sẽ chống trùng.

## Cảnh 4 – Receiver lỗi, relay tự thử lại (1,5 phút)

**Làm:** Reset. Mục **2. Receiver trả lỗi**: bấm **＋ Receiver trả lỗi 500**, rồi **＋ Receiver trả lỗi 429**, rồi **＋ Receiver treo (timeout)**. Sau đó bấm **Hoàn tất J42** ở đầu panel.

**Bạn sẽ thấy:** sơ đồ có 3 phản hồi đỏ (500, 429, timeout), rồi `HTTP 202`. Bảng `delivery_attempts`: `RETRYABLE` ×3 rồi `ACKNOWLEDGED`. Khoảng cách giữa các lần tăng dần (khoảng 1s, 3s, 9s).

**Giải thích:** Lỗi tạm thời thì relay chờ rồi thử lại, không bỏ cuộc ngay và không dồn dập. Lịch chờ nằm trong DB nên restart không làm mất.

## Cảnh 5 – Gửi webhook giả (1 phút)

**Làm:** Mục **3. Gửi webhook giả** (cần đã có E42, bấm **Hoàn tất J42** trước). Lần lượt bấm **Sai chữ ký**, **Bị sửa body**, **Timestamp cũ**, **Timestamp tương lai**, rồi **Gửi trùng** và **Cùng ID, khác nội dung**.

**Bạn sẽ thấy:** bên cạnh mỗi nút có mã mong đợi và mã thật (xanh nếu khớp): 4 lỗi chữ ký trả `401`, gửi trùng trả `202`, cùng ID khác nội dung trả `409`. Inbox không có thêm dòng.

**Giải thích:** Chữ ký sai, bị sửa, quá cũ hoặc ở tương lai đều bị từ chối **trước khi** lưu. Gửi trùng thì không tạo thêm dòng.

**Mở code:** `verify` và đoạn lưu inbox trong `webhook`.

## Cảnh 6 – Receiver chết sau khi lưu, trước khi trả 202 (1 phút)

**Làm:** Reset. Mục 1: chọn **receiver-api**, thời điểm "Đã COMMIT inbox nhưng chưa trả 202", job J42, **Đặt bẫy và kích hoạt**. Sau đó khởi động lại receiver-api.

**Bạn sẽ thấy:** có COMMIT inbox rồi ✖. Relay không nhận được phản hồi nên gửi lại. Inbox vẫn **1 dòng**.

**Giải thích:** Vì receiver chỉ trả `202` **sau khi** đã lưu, relay mà không thấy `202` thì cứ gửi lại an toàn. Lưu trùng cũng không nhân đôi.

## Cảnh 7 – Worker chết giữa transaction (1 phút)

**Làm:** Reset. Mục 1: chọn **worker**, thời điểm "Giữa transaction – đã cập nhật video, chưa COMMIT", job J42. Sau đó khởi động lại worker.

**Bạn sẽ thấy:** worker ✖ và không có COMMIT. Inbox vẫn `RECEIVED`, hộp thư chưa có email. Bật lại worker thì xử lý xong, có đúng **1 email**.

**Giải thích:** Cập nhật video, đánh dấu `PROCESSED` và gửi email nằm chung một transaction nên chết giữa chừng thì rollback hết, chạy lại không bị áp dụng hai lần.

**Mở code:** `processOne`.

## Cảnh 8 – Hết lượt thì DEAD, rồi replay (1,5 phút)

**Làm:** Reset. Mục 2: bấm **＋ Receiver trả lỗi 500** bốn lần, rồi **Hoàn tất J42**. Chờ outbox chuyển `DEAD`. Bấm **Xóa lỗi**, sang mục **4. Replay event DEAD**, giữ `E42`, bấm **Replay**.

**Bạn sẽ thấy:** 4 lần gửi đều lỗi, outbox `DEAD`. Sau replay: cùng event E42, `replay_round = 1`, `DELIVERED`.

**Giải thích:** Lỗi kéo dài thì dừng lại ở `DEAD` chứ không gửi mãi. Replay gửi lại **đúng event cũ** (cùng ID, cùng nội dung), không tạo event mới.

## Cảnh 9 – Sai thứ tự phiên bản (45 giây)

**Làm:** Reset. Bấm **Hoàn tất J43** (phiên bản 2), chờ xong. Rồi bấm **Hoàn tất J42** (phiên bản 1).

**Bạn sẽ thấy:** V7 **vẫn là phiên bản 2**. Số lần áp dụng không tăng. Hộp thư chỉ có email của bản 2.

**Giải thích:** Tin cũ đến muộn thì không được ghi đè bản mới.

## Cảnh 10 – "Đã nhận" không phải "đã xử lý" (45 giây)

**Làm:** Reset. Ở thẻ **worker** bấm **Dừng**, rồi **Hoàn tất J42**.

**Bạn sẽ thấy:** outbox `DELIVERED` nhưng inbox vẫn `RECEIVED`, tab Khách hàng vẫn "Chưa có bản tóm tắt". Bấm **Khởi động** worker thì bản tóm tắt xuất hiện.

**Giải thích:** `DELIVERED` chỉ nghĩa là receiver đã **nhận và lưu**, chưa phải đã xử lý xong.

## Kết luận (30 giây)

Kéo xuống mục **Ca kiểm** bấm **Chạy tất cả** (hoặc `npm run cases`). Kết quả lưu trong `evidence/`.

**Nói rõ giới hạn:**

- Chỉ một relay, retry hữu hạn (4 lần), chống lặp chỉ dựa vào DB.
- Giao **ít nhất một lần**, không phải đúng một lần từ đầu đến cuối.
- Phần tóm tắt AI và email là giả lập (thanh 5 giây, email ghi vào bảng), nhưng cơ chế outbox, inbox, chữ ký, retry, kill process là thật.
- Đề không mô tả chi tiết từng ca F; kịch bản F1, F2 trong tài liệu là **diễn giải của nhóm**.

## Gặp sự cố khi demo

| Hiện tượng                           | Cách xử lý                                                         |
| ------------------------------------ | ------------------------------------------------------------------ |
| Sơ đồ trống, có cảnh báo đỏ "BẢN CŨ" | Đóng `node start.js` cũ, chạy lại                                  |
| Thẻ service đỏ (DOWN) sau khi kill   | Bấm **Khởi động** trên thẻ, hoặc **Khôi phục tất cả** ở mục 0      |
| Đang có bẫy mà không muốn nữa        | Bấm **Gỡ** ở mục 0, hoặc **Reset toàn bộ dữ liệu**                 |
| Bấm "Hoàn tất" mà không có gì xảy ra | Kiểm tra service đang tắt, bấm **Khôi phục tất cả**                |
| Hết video để thử                     | Trang Khách hàng bấm **＋ Thêm video**, hoặc Reset toàn bộ dữ liệu |
| Cổng 4000/4100/4200 bị chiếm         | Đóng cửa sổ chạy `node start.js` cũ rồi chạy lại                   |
