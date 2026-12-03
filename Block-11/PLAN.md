# Block-11 — Đổi lịch đặt sân qua MCP và WebMCP

Nguồn: https://pub.nndkhoa9.win/webadv/w10/mcp-webmcp-interactive.html (lab 120 phút).
Nộp: repo + README giải thích 6 quyết định thiết kế. Demo 2 lỗi trước khi xác nhận.

## Bảng quyết định (đã duyệt)

| # | Quyết định |
|---|---|
| Q1 | Code trong `Block-11/`, không tạo repo mới, không commit khi chưa được yêu cầu |
| Q2 | TypeScript + Node 22 + Express 5 + `@modelcontextprotocol/sdk` |
| Q3 | Cả `tra_gio_trong` (công khai) và `xem_don_cua_toi` (cần token) |
| Q4/Q13 | Một module tool, hai vỏ: stdio (Inspector, Claude Desktop) và Streamable HTTP `/mcp` (Claude web, ChatGPT web qua tunnel) |
| Q5/Q16 | WebMCP thật (`document.modelContext.registerTool`) + polyfill. Bước 0 xác minh Claude in Chrome gọi được tool; nếu không, demo bằng Model Context Tool Inspector / DevTools for agents |
| Q6 | README, UI, thông báo lỗi tiếng Việt; code và mã lỗi tiếng Anh; tên tool giữ nguyên |
| Q7 | SQLite; ghi có điều kiện `UPDATE ... WHERE version = ?` trong transaction |
| Q8 | UI HTML + TypeScript thuần (Vite): lịch, chi tiết booking |
| Q9 | Hai user giả lập (Minh, Lan), `/login` chọn user, cookie `sid`, không mật khẩu |
| Q10 | Bản nháp ở client, gắn `{bookingId, baseVersion}`, huỷ khi rời trang/chuyển booking |
| Q11 | Ghi bị từ chối: hiện lý do VN, tải lại dữ liệu, xoá nháp, gợi ý slot gần đó nếu `SLOT_TAKEN` |
| Q12 | `/__demo/take-slot`, `/__demo/cancel-booking` chỉ khi `DEMO=1` |
| Q14 | `tra_gio_trong` công khai; `xem_don_cua_toi` cần bearer token, chỉ demo trên Claude web; không OAuth |
| Q15 | cloudflared quick tunnel, ngrok dự phòng, thử thật |
| Q17 | 4 sân, slot 1 giờ 06:00–22:00; `court` tuỳ chọn: giữ sân cũ nếu trống, không thì sân trống số nhỏ nhất |
| Q18 | Clock tiêm vào service; seed `DS-1050` còn 2h30; test dùng clock cố định, gồm biên 3h00 |
| Q19 | Token opaque `MCP_TOKEN` → Minh; server dùng danh tính dịch vụ riêng, truyền `actor`, log "thay mặt Minh"; thiếu/sai token → từ chối |
| Q20 | Một package: `src/{domain,db,api,mcp,ui}`, `tests/`; `domain` không import các lớp khác |
| Q21/Q23 | `node:test` (qua `tsx`), 4 nhóm: service, API, MCP, WebMCP (polyfill). Không E2E trình duyệt |
| Q22 | PLAN.md trước, rồi bước 0 |

## Kết quả bước 0 (đã xác minh, Chrome 158 + cờ enable-webmcp-testing)
- `document.modelContext` có: `registerTool`, `getTools`, `executeTool`, `ontoolchange`, `ontoolactivated`, `ontoolcancel`.
- `registerTool({name, description, inputSchema, annotations, execute})` chạy; annotations mặc định gồm `consequentialHint`, `debugging`, `readOnlyHint`, `untrustedContentHint`.
- `getTools()` trả danh sách tool; `executeTool(tool, args)` nhận **đối tượng tool** (không nhận tên) và trả **chuỗi JSON**.
- Gọi `ping` thành công qua `javascript_tool` của Claude in Chrome (script trong trang). Đây chưa phải cơ chế tiêu thụ gốc của extension; built-in browser của Claude Desktop (Chromium 156) không có API này.

## Giới hạn / chưa biết
- Claude in Chrome tự nhận tool WebMCP như tool riêng hay không: chưa rõ; hiện gọi được qua `getTools`/`executeTool` bằng script trong trang.
- Claude web / ChatGPT web chỉ qua MCP; không có tài liệu nói chúng đọc WebMCP.
- ChatGPT: không tìm thấy hỗ trợ bearer → `xem_don_cua_toi` chỉ demo trên Claude web.
- Transport Claude web hỗ trợ không nêu rõ trong tài liệu; dùng Streamable HTTP, thử thật.
- Cú pháp `registerTool` cần đối chiếu spec khi viết.

## Các bước
0. Khởi tạo dự án + trang thử `ping` WebMCP; bật cờ `chrome://flags/#enable-webmcp-testing`, thử qua Claude in Chrome.
1. `src/domain`: booking-service (quyền, rule 3 giờ, version, slot, gán sân), clock, lỗi có mã.
2. `src/db`: schema SQLite + seed (DS-1042 Sân 3 T7 12/12 18:00 v7; DS-1050 còn 2h30).
3. `tests/domain` bằng `node:test` (viết cùng bước 1).
4. `src/api` + UI: `/slots`, `/bookings/:id`, `PATCH /bookings/:id/reschedule`; nháp ở client.
5. `src/mcp`: `tra_gio_trong`, `xem_don_cua_toi`; stdio + HTTP; test bằng Inspector.
6. `src/ui/webmcp.ts`: `soan_nhap_doi_lich` chỉ điền nháp, không lưu; huỷ qua AbortSignal.
7. Demo 2 lỗi (đổi booking; slot bị chiếm / version lệch) + endpoint demo.
8. README: 6 mục thiết kế + cách chạy, cấu hình Claude Desktop, tunnel.

## README 6 mục bắt buộc
1. Ai sở hữu lịch đã lưu vs bản nháp; nháp gắn booking nào; khi nào huỷ.
2. Chỗ kiểm tra quyền/version/slot (service chung).
3. Tool nào chỉ đọc, tool nào đổi trạng thái; vì sao WebMCP không tự lưu.
4. Quyền ở từng điểm vào: session trang, token MCP, công khai.
5. Dữ liệu đọc lại lúc ghi; UI khi bị từ chối; số phận bản nháp.
6. Phần agent sinh vs nhóm quyết định; chỗ sửa vì lệch thiết kế (ghi trong lúc làm).
