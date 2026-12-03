# data/

- `club.db` — SQLite (node:sqlite) chứa dữ liệu mẫu: người dùng **Minh**, **Lan**; booking DS-1042, DS-1043, DS-1050.
- File `.db` **không** được commit (sinh ra khi chạy). Bản trong file zip nộp bài được tạo bằng `npm run db:reset`.
- Dữ liệu mẫu tính **theo ngày hiện tại** (DS-1042 rơi vào thứ Bảy cách hôm nay ≥ 7 ngày; DS-1050 luôn còn dưới 3 giờ nữa là tới giờ chơi), nên nếu mở `club.db` cũ vào ngày khác thì ngày giờ sẽ lệch. Tạo lại:

```bash
npm run db:reset     # xoá data/club.db rồi seed lại
npm run dev          # chế độ demo: cũng seed lại mỗi lần khởi động
```

Lược đồ (`src/db/sqlite-store.ts`):

| Bảng | Cột | Ghi chú |
|---|---|---|
| `users` | `id`, `name` | |
| `bookings` | `id`, `user_id`, `court`, `date`, `hour`, `version`, `status`, `note` | `status` ∈ `confirmed`/`cancelled`; `version` tăng mỗi lần đổi |
| chỉ mục `uq_active_slot` | `(court, date, hour) WHERE status='confirmed'` | Không thể có hai booking đang hiệu lực cùng một sân, cùng giờ |
