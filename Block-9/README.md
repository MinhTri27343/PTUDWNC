# Block 9 – Giao sự kiện tin cậy (outbox / inbox / webhook)

Demo gồm 4 process Node độc lập, 2 database SQLite riêng, 1 web khách hàng và 1 web vận hành (theo dõi + tạo lỗi).

```
Khách hàng ──► Sender API ──► sender.db (jobs + outbox, 1 transaction)
                                   │
                              Relay (quét outbox)
                                   │  POST webhook + HMAC
                                   ▼
                            Receiver API ──► receiver.db (inbox) ──► Receiver worker ──► video_summaries
```

## Yêu cầu

- **Node.js ≥ 22.13** (dùng `node:sqlite` có sẵn). Kiểm tra: `node -v`.
- Không cần `npm install`, không cần Docker, không có thư viện ngoài.

## Chạy app

```powershell
cd Block-9
node start.js
```

Một lệnh này bật cả 4 service và web. Sau đó mở:

| Trang          | Địa chỉ                   | Dùng để                                                                                       |
| -------------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| Web khách hàng | http://127.0.0.1:4000/    | Bấm "Tóm tắt video" (thanh tiến trình 5 giây), xem bản tóm tắt video V7 |
| Hộp thư | http://127.0.0.1:4000/mail | Xem email báo cáo do receiver gửi khi tóm tắt xong |
| Web vận hành   | http://127.0.0.1:4000/ops | Xem trạng thái 4 service, bảng 2 DB, log trực tiếp; kill/start service; tạo lỗi; chạy ca kiểm |

Dừng toàn bộ: `Ctrl+C` trong cửa sổ đã chạy `node start.js`.

Hết video để thử: bấm **＋ Thêm video** ở trang khách hàng (tạo job mới J44, J45, … cho video V8, V9, …), hoặc **Đặt lại dữ liệu demo** (trang khách hàng) / **Reset toàn bộ dữ liệu** (trang vận hành) để về J42, J43 ban đầu.

Nếu muốn đưa hệ thống về trạng thái ban đầu (J42, J43 đều `READY`): bấm **Reset toàn bộ dữ liệu** ở trang vận hành.

## Chạy các ca kiểm tự động (H0, F1–F10)

Có hai cách, đều cần `node start.js` đang chạy:

```powershell
npm run cases              # chạy tất cả
node cases/run.js F1 F7    # chạy một vài ca
```

Hoặc bấm nút trong mục **Ca kiểm** của trang vận hành. Mỗi ca ghi bằng chứng vào `evidence/<ca>/`:
`expected.md`, `observed.md`, `db-sender.json`, `db-receiver.json`, `kill-log.txt`.

## Cấu trúc

```
start.js                 bật control server + 4 service
server/
  sender-api.js          :4100  POST /jobs/:id/complete, GET /events/:id, POST /events/:id/replay
  relay.js               quét outbox, gửi webhook, retry 1s/3s/9s, DEAD
  receiver-api.js        :4200  POST /webhooks/summaries, GET /inbox/:id, GET /videos/:id/summary
  worker.js              xử lý inbox -> video_summaries
  common.js              cấu hình, chữ ký HMAC, marker kill-point
  db.js                  schema SQLite + reset fixture
  control.js             :4000  web, quản lý process, API cho giao diện
public/index.html        web khách hàng
public/ops.html          web vận hành
public/mail.html         hộp thư giả lập (email báo cáo)
cases/                   H0, F1..F10
data/                    sender.db, receiver.db (tự tạo)
evidence/                bằng chứng sinh ra khi chạy ca
```

## Ghi chú

- Cần chạy thêm một bản độc lập (ví dụ để thử khi bản chính đang mở)? Đặt `PORT_CONTROL`, `PORT_SENDER`, `PORT_RECEIVER` và `DATA_DIR` trước khi `node start.js` (PowerShell: `$env:PORT_CONTROL=5000; $env:PORT_SENDER=5100; $env:PORT_RECEIVER=5200; $env:DATA_DIR="$PWD/data2"; node start.js`).
- Mọi service chỉ lắng nghe `127.0.0.1` (route quản trị như `/admin/fault` chỉ mở trên loopback).
- Secret webhook mặc định `dev-secret-block9`, đổi bằng biến môi trường `WEBHOOK_SECRET` (chỉ dùng cho demo, không phải secret thật).
- Kill-point: service in `MARKER <tên>`; khi "armed" thì treo tại đó cho tới khi bị `SIGKILL` thật.
- Chi tiết hợp đồng giữa các thành phần: `CONTRACT.md`. Kịch bản demo: `SCRIPT.md`.
