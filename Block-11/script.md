# Script demo — Claude dùng MCP và WebMCP để tra giờ trống, đặt sân, đổi lịch

Hai kênh, cùng một luật nghiệp vụ (`BookingService`):

| | **MCP** — Claude Desktop | **WebMCP** — Claude trong Chrome |
|---|---|---|
| Tool có khi nào | Luôn có (server chạy nền, không cần mở web) | Chỉ khi trang đặt sân đang mở |
| Quyền | Token do server cấp (`MCP_TOKEN`) → Minh | Phiên đăng nhập của trang (cookie) |
| Tool | `tra_gio_trong`, `xem_don_cua_toi`, `dat_san`, `doi_lich` | Như MCP, thêm `xem_booking_dang_mo`, `soan_nhap_doi_lich` (trang chi tiết) |
| Ghi dữ liệu | Có — Claude Desktop hỏi bạn **cho phép** trước mỗi lần gọi tool ghi | Có — **trang tự mở hộp xác nhận**, chỉ lưu khi bạn bấm nút trong hộp |

---

## 1. Setup một lần

Trong thư mục `Block-11`:
```bash
npm install
npm test                              # phải thấy pass 63, fail 0
npm run setup:claude -- --desktop     # nối MCP server vào Claude Desktop (có sao lưu cấu hình cũ)
```
Sau đó:
1. **Thoát hẳn Claude Desktop (Cmd+Q) rồi mở lại.** Vào Settings → Developer (hoặc biểu tượng 🔌/công cụ ở ô chat) phải thấy server **san-cau-long** đang chạy.
2. Chrome: mở `chrome://flags/#enable-webmcp-testing` → **Enabled** → **Relaunch**.
3. Chrome: cài và đăng nhập extension **Claude in Chrome**.

> Gỡ khỏi Claude Desktop sau khi demo: `npm run setup:claude -- --remove`.

## 2. Trước mỗi buổi demo

```bash
npm run dev          # web tại http://localhost:3000, nạp lại dữ liệu mẫu
```
- Giữ terminal này mở suốt buổi. Claude Desktop và trang web dùng **chung một DB**: Claude đặt/đổi qua MCP thì trang web thấy ngay (tải lại trang).
- Muốn dữ liệu về ban đầu: `Ctrl+C` rồi `npm run dev` lại.

Dữ liệu mẫu (Minh): **DS-1042** Sân 3, thứ Bảy 12/12 18:00 · **DS-1050** chơi sau ~2 tiếng nữa. Sân 1 tối Chủ nhật 13/12 lúc 18:00 đã có người (Lan).

---

## 3. Demo MCP với Claude Desktop

Mở chat mới trong Claude Desktop, gõ lần lượt. Mỗi lần Claude gọi tool, bấm **Allow** (cho phép).

| # | Bạn gõ | Claude gọi | Kết quả mong đợi · Ý để nói |
|---|---|---|---|
| 1 | *Tối Chủ nhật này câu lạc bộ còn sân nào trống từ 18h?* | `tra_gio_trong` | 18:00 còn Sân 2, 3, 4 (Sân 1 đã có người). · *Dữ liệu công khai, không cần token.* |
| 2 | *Tôi đang có những đơn nào?* | `xem_don_cua_toi` | DS-1042 và DS-1050, kèm phiên bản. · *Cần token do server cấp.* |
| 3 | *Dời DS-1042 sang tối Chủ nhật 18h, sân nào cũng được.* | `doi_lich` | Lưu ngay, giữ Sân 3, **phiên bản 8**. Tải lại trang web → thấy lịch mới. · *Claude hỏi Allow = bước xác nhận của người dùng; server vẫn kiểm tra quyền, phiên bản, slot.* |
| 4 | *Đặt thêm cho tôi 1 sân lúc 20h tối Chủ nhật.* | `dat_san` | Tạo **DS-1051**. Trang web (Đơn của tôi) thấy ngay. |
| 5 | *Đặt Sân 1 lúc 18h tối Chủ nhật.* | `dat_san` | `SLOT_TAKEN` + gợi ý Sân khác cùng giờ. · *Luật nằm ở server, Claude chỉ giải thích lại.* |
| 6 | *Dời DS-1050 sang ngày mai 9h.* | `doi_lich` | `TOO_LATE` — còn dưới 3 giờ tới giờ chơi. |

**Demo "dữ liệu cũ" (STALE_VERSION):**
1. Hỏi Claude: *Tôi có những đơn nào?* (Claude nhớ phiên bản của DS-1042).
2. Trên trang web, vào DS-1042 → đổi giờ → **Xác nhận** (phiên bản tăng).
3. Quay lại Claude: *Dời DS-1042 sang 21h Chủ nhật, dùng đúng phiên bản bạn vừa đọc.* → bị từ chối `STALE_VERSION`, Claude đọc lại đơn rồi hỏi bạn.
   (Nếu không nói "dùng phiên bản vừa đọc", Claude có thể tự đọc lại trước khi đổi — khi đó sẽ thành công, cũng là hành vi đúng.)
   · *Ý để nói: server kiểm tra dữ liệu hiện hành lúc ghi, không tin thông tin agent đọc từ trước.*

---

## 4. Demo WebMCP với Claude in Chrome

1. (Nên) `Ctrl+C` rồi `npm run dev` lại để dữ liệu về ban đầu sau phần MCP.
   Chrome: mở http://localhost:3000 → chọn **Minh**.
   Dòng cuối trang chính: *"WebMCP: trang này có tool tra_gio_trong, xem_don_cua_toi, dat_san"*.
2. Mở khung chat **Claude in Chrome**, dán câu này (lần đầu trong phiên):
   > Trang này đăng ký công cụ WebMCP qua `document.modelContext`. Dùng `await document.modelContext.getTools()` để xem công cụ, và `document.modelContext.executeTool(tool, args)` để gọi (truyền **đối tượng tool** và **object** args, không phải tên hay chuỗi). Chỉ dùng các công cụ đó. Tool đặt/đổi lịch sẽ mở hộp xác nhận và chờ tôi bấm — đừng tự bấm thay tôi, và gọi nó không `await` nếu công cụ JS của bạn có giới hạn thời gian, rồi hỏi lại kết quả sau khi tôi bấm.

**Trang chính**

| # | Bạn gõ | Claude gọi | Kết quả mong đợi · Ý để nói |
|---|---|---|---|
| 1 | *Trang này có công cụ gì?* | `getTools()` | 3 tool. · *Tool do trang đăng ký, chỉ có khi trang mở.* |
| 2 | *Tối Chủ nhật 13/12 lúc 20h còn sân không?* | `tra_gio_trong` | Bảng Giờ trống trên trang nhảy sang 13/12. |
| 3 | *Tôi đang có những đơn nào?* | `xem_don_cua_toi` | DS-1042, DS-1050 kèm phiên bản. |
| 4 | *Đặt cho tôi 1 sân 20h Chủ nhật 13/12.* | `dat_san` | **Hộp xác nhận hiện ra** trên trang. Bấm **Huỷ** → Claude báo "người dùng đã huỷ, chưa lưu". · *Agent không tự lưu được.* |
| 5 | *Đặt lại đi, lần này tôi đồng ý.* | `dat_san` | Hộp hiện lại → bấm **Đặt sân** → bảng Đơn của tôi có **DS-1051**. |
| 6 | *Đặt Sân 1 lúc 18h Chủ nhật 13/12.* | `dat_san` | Báo `SLOT_TAKEN` ngay, **không** mở hộp (slot đã kín). |

**Trang chi tiết DS-1042** (bấm DS-1042 — tool đổi theo trang, Claude cần gọi `getTools()` lại)

| # | Bạn gõ | Claude gọi | Kết quả mong đợi · Ý để nói |
|---|---|---|---|
| 7 | *Soạn nháp dời booking này sang 19h Chủ nhật 13/12, chưa lưu.* | `soan_nhap_doi_lich` | Form tự điền, khung **Bản nháp (chưa lưu)**, vẫn **phiên bản 7**. |
| 8 | *Đổi luôn booking này sang 19h Chủ nhật 13/12.* | `doi_lich` | Nháp được điền + **hộp "Đổi lịch DS-1042?"** (lịch cũ → mới). Bấm **Đổi lịch** → phiên bản 8. |

**Hai lỗi bắt buộc của lab** (đều xảy ra *trước* khi lưu):
- **Lỗi 1 — Chuyển booking:** nhờ Claude soạn nháp cho DS-1042 → ở ô **Chuyển booking** chọn **DS-1050** → nháp biến mất, tool cũ bị gỡ. Nhờ Claude: *"Đổi DS-1042 sang 20h Chủ nhật"* → bị từ chối vì trang đang mở DS-1050 (không mở hộp, không nháp).
- **Lỗi 2 — Slot bị chiếm:** quay lại DS-1042, nhờ Claude *"Soạn nháp booking này sang 20h Chủ nhật"* → bấm nút vàng **"Người khác đặt mất slot của bản nháp"** → bấm **Xác nhận đổi lịch** → `SLOT_TAKEN`, nháp bị huỷ, có gợi ý slot khác.
  (Hộp xác nhận là modal nên khi nó đang mở bạn không bấm được nút vàng; vì vậy demo lỗi này bằng bản nháp.)
  (Biến thể: nút **"Huỷ booking này trên điện thoại"** → Xác nhận → `STALE_VERSION`.)
  Khi bị từ chối qua tool `doi_lich`, Claude nhận `ma_loi` + `goi_y_con_trong` và đọc lại gợi ý cho bạn.

> Đã kiểm chứng trên Chrome 158: cả 6 tool; Huỷ → không lưu; Đặt sân/Đổi lịch → lưu; script gọi `.click()` lên nút xác nhận → bị bỏ qua; rời trang khi hộp đang mở → tính là Huỷ; slot bị chiếm trong lúc hộp mở → `SLOT_TAKEN` về cả UI lẫn agent. Chưa kiểm chứng Claude in Chrome tự liệt kê WebMCP như công cụ riêng — vì vậy cần câu mở đầu ở bước 2.

---

## 5. Phương án dự phòng

- **Claude Desktop không thấy server:** chạy lại `npm run setup:claude -- --desktop`, Cmd+Q rồi mở lại. Xem log: `~/Library/Logs/Claude/mcp-server-san-cau-long.log`.
- **Không có Claude Desktop:** mở Claude Code trong thư mục `Block-11` (đã có `.mcp.json` do `npm run setup:claude` tạo), chấp nhận server `san-cau-long`, rồi gõ các câu ở mục 3.
- **Không có Claude in Chrome:** dán trực tiếp vào DevTools Console:
  ```js
  const tools = await document.modelContext.getTools();
  const doi = tools.find(t => t.name === 'doi_lich');   // trên trang DS-1042
  await document.modelContext.executeTool(doi, { ma_booking: 'DS-1042', ngay: '2026-12-13', gio: '19:00' });
  // → hộp xác nhận hiện ra; bấm Huỷ hoặc Đổi lịch, lệnh trên mới trả kết quả
  ```
- **Kiểm tra MCP không cần Claude:** `npm run inspector` → tab **Tools** → **Execute Tool**.

| Hiện tượng | Cách xử lý |
|---|---|
| Trang báo "chưa có document.modelContext" | Chưa bật cờ WebMCP hoặc chưa Relaunch Chrome |
| Claude Desktop báo `UNAUTHENTICATED` | Cấu hình thiếu `MCP_TOKEN`: chạy lại `npm run setup:claude -- --desktop` |
| `npm run dev` báo cổng 3000 đang dùng | Tắt lần chạy cũ |
| Tool báo `DANG_CHO_XAC_NHAN_KHAC` | Đang có một hộp xác nhận mở: bấm Huỷ hoặc xác nhận nó trước |
| Trang báo `POST /api/bookings` 404 | Server cũ chưa có route mới: `Ctrl+C` rồi `npm run dev` lại |
| Inspector báo `Cannot find module …/src/mcp/stdio.ts` | Chạy lệnh trong thư mục `Block-11` |
