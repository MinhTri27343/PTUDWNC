# Block-11 — Đổi lịch đặt sân qua MCP và WebMCP

**Nhóm 2** · MSSV: 23127273 · 23127153 · 23127044 · 23127502 · 23127414

Lab 120 phút của bài [Agent gọi tool: MCP và WebMCP](https://pub.nndkhoa9.win/webadv/w10/mcp-webmcp-interactive.html).

| Tài liệu | Nội dung |
|---|---|
| **README.md** (file này) | Hướng dẫn triển khai, cấu hình Claude, sáu quyết định thiết kế của lab |
| [REPORT.md](REPORT.md) · [REPORT.html](REPORT.html) | Giải thích các lựa chọn công nghệ/thiết kế của nhóm và phương án đã loại |
| [script.md](script.md) | Kịch bản demo từng bước với Claude Desktop và Claude in Chrome |
| [data/](data/README.md) | DB SQLite mẫu (`club.db`) và cách tạo lại |
| `evidence/` | Kết quả test, typecheck, ảnh hộp xác nhận WebMCP |
Kịch bản: Minh muốn dời booking **DS-1042** (Sân 3, Thứ Bảy 12/12, 18:00, phiên bản 7) sang tối Chủ nhật 13/12 từ 18:00, không chọn sân cụ thể.

Ba thứ được dựng:

| Thứ | Ở đâu | Làm gì |
|---|---|---|
| Trang đặt sân | `src/ui` + `src/api` | Xem lịch, đổi lịch, bấm **Xác nhận** để lưu |
| MCP server | `src/mcp` | Đọc: `tra_gio_trong` (công khai), `xem_don_cua_toi` (cần token). Ghi: `dat_san`, `doi_lich` (cần token) |
| Tool WebMCP | `src/ui/draft-tools.ts`, `src/ui/write-tools.ts` | `soan_nhap_doi_lich` chỉ **điền bản nháp**, không lưu; `dat_san`, `doi_lich` **mở hộp xác nhận trên trang**, chỉ lưu khi người dùng bấm nút; `xem_booking_dang_mo`, `xem_don_cua_toi`, `tra_gio_trong` chỉ đọc |

Tất cả cùng gọi **một** `BookingService` (`src/domain`), nên giao diện và các tool cho cùng kết quả.
Claude dùng được cả hai kênh: **Claude Desktop** gọi MCP server, **Claude in Chrome** gọi tool WebMCP trên trang đang mở. Kịch bản demo từng bước: [script.md](script.md).

## Triển khai

**Yêu cầu:** Node.js ≥ 22.13 (dùng `node:sqlite` có sẵn, không cần build native), npm. Tuỳ chọn: Claude Desktop, Chrome ≥ 146 + extension Claude in Chrome, Python 3 (chỉ để sinh lại REPORT.html). Các script chạy được trên macOS, Linux và Windows.

```bash
cd Block-11
npm install
npm test             # 63 test bằng node:test → pass 63, fail 0
npm run typecheck
npm run dev          # web + API tại http://localhost:3000, MCP HTTP tại :3001/mcp, chế độ demo
```

| Lệnh | Việc |
|---|---|
| `npm run dev` | Chế độ demo: seed lại dữ liệu mỗi lần chạy, bật nút giả lập và `/__demo/*` |
| `npm start` | Chế độ thường: giữ dữ liệu trong `data/club.db` (seed nếu DB trống) |
| `npm run db:reset` | Xoá và tạo lại `data/club.db` với dữ liệu mẫu (tắt server trước) |
| `npm run mcp:stdio` | Chạy MCP server qua stdio (thường do Claude Desktop tự gọi) |
| `npm run setup:claude -- --desktop` | Nối MCP server vào Claude Desktop |
| `npm run inspector` | Mở MCP Inspector để gọi thử tool không cần LLM |
| `npm run report` | Sinh lại `REPORT.html` từ `REPORT.md` |

Biến môi trường: `PORT` (mặc định 3000), `MCP_PORT` (3001), `DB_PATH` (`data/club.db`), `MCP_TOKEN` (token MCP; không đặt thì sinh ngẫu nhiên), `MCP_TOKEN_USER` (mặc định `minh`), `DEMO=1` (giống `--demo`).

- Mở http://localhost:3000, chọn Minh hoặc Lan (đăng nhập giả lập, không mật khẩu), vào **DS-1042**.
- `npm run dev` bật chế độ demo (`--demo`, hoặc biến môi trường `DEMO=1`): dữ liệu được nạp lại mỗi lần khởi động và có thêm các nút giả lập + `/__demo/*`. `npm start` chạy không có demo và giữ dữ liệu.
- DB nằm ở `data/club.db` (tính theo vị trí mã nguồn, không theo thư mục hiện tại); đổi bằng `DB_PATH`.
- Dữ liệu seed tính theo ngày hiện tại: DS-1042 rơi vào thứ Bảy đầu tiên cách hôm nay ≥ 7 ngày; DS-1050 (Minh) luôn còn dưới 3 giờ nữa là tới giờ chơi.

### MCP Inspector (stdio)
Giao diện web của Inspector (chạy trong thư mục `Block-11/`; lệnh dùng đường dẫn tương đối):
```bash
npm run inspector              # có token
npm run inspector:no-token     # không token → xem_don_cua_toi bị từ chối
```
Mở URL mà lệnh in ra → bật công tắc **Connected** của server `npx` → tab **Tools** ở trên cùng → chọn tool → **Execute Tool**.
Hoặc chế độ dòng lệnh (đã chạy thật): `npm run inspect -- --method tools/list`, hoặc
`npm run inspect -- --method tools/call --tool-name tra_gio_trong --tool-arg ngay=2026-12-13`.

Inspector **không** chuyển biến môi trường của shell cho server con, nên token phải truyền bằng `-e MCP_TOKEN=…`. Bỏ `-e MCP_TOKEN` để thấy `xem_don_cua_toi` trả `UNAUTHENTICATED`; có token thì trả DS-1042 và DS-1050 của Minh. **Không `console.log` trong server stdio**: stdout là của giao thức, log đi qua stderr.

### Claude Desktop / Claude Code (stdio)
```bash
npm run setup:claude -- --desktop    # ghi vào cấu hình Claude Desktop (sao lưu bản cũ), rồi Cmd+Q và mở lại
npm run setup:claude                 # chỉ tạo .mcp.json cho Claude Code + in cấu hình để tự dán
npm run setup:claude -- --remove     # gỡ khỏi Claude Desktop
```
Script dùng **đường dẫn tuyệt đối** tới `node` và `tsx`: ứng dụng giao diện không có PATH của terminal, nên cấu hình kiểu `npx tsx …` thường không chạy. Token mặc định `demo-token` (đặt `MCP_TOKEN` trước khi chạy script để đổi). Đã kiểm chứng bằng cách khởi chạy đúng lệnh trong cấu hình với thư mục hiện tại `/` và PATH tối thiểu, rồi gọi cả 4 tool.

### Claude web / ChatGPT web (Streamable HTTP qua tunnel)
Hai ứng dụng này gọi từ đám mây nên cần URL công khai HTTPS. **Chỉ đưa cổng 3001 ra ngoài**; cổng 3000 (web + API) giữ nội bộ.
```bash
MCP_TOKEN=demo-token npm run dev                   # Windows PowerShell: $env:MCP_TOKEN="demo-token"; npm run dev
cloudflared tunnel --url http://localhost:3001     # hoặc: ngrok http 3001
```
Không đặt `MCP_TOKEN` thì server sinh token ngẫu nhiên và in ra lúc khởi động.
- **Claude web**: Settings → Connectors → Add custom connector → URL `https://<tunnel>/mcp`; chọn "No sign in" và thêm header `Authorization: Bearer demo-token` nếu muốn dùng `xem_don_cua_toi`.
- **ChatGPT**: thêm custom MCP server với URL `https://<tunnel>/mcp`. Chỉ dùng tool công khai (xem giới hạn).
- URL tunnel đổi mỗi lần chạy, nên không ghi cố định ở đây.

> **Chưa kiểm chứng:** việc kết nối thật từ Claude web / ChatGPT chưa được thử, vì máy chưa cài `cloudflared`/`ngrok`. Phần HTTP và token đã được test bằng client MCP thật (`tests/mcp`) và `curl`, không phải bằng hai ứng dụng đó.

### WebMCP
- Bật `chrome://flags/#enable-webmcp-testing` (Chrome ≥ 146), khởi động lại Chrome.
- Dòng cuối mỗi trang cho biết đã đăng ký tool nào. Không bật cờ thì giao diện vẫn dùng bình thường.
  - Trang chính: `tra_gio_trong`, `xem_don_cua_toi`, `dat_san`.
  - Trang chi tiết booking: thêm `xem_booking_dang_mo`, `soan_nhap_doi_lich`, `doi_lich`.
- `dat_san` và `doi_lich` mở hộp xác nhận (`src/ui/confirm-dialog.ts`) và **chờ**; tool chỉ trả kết quả sau khi người dùng bấm. Huỷ / Esc / rời trang / hết 2 phút → `da_luu: false`.
- Gọi thử trong Console (lưu ý `executeTool` nhận **đối tượng tool**, trả **chuỗi JSON**):
```js
const tools = await document.modelContext.getTools();
const soan = tools.find(t => t.name === 'soan_nhap_doi_lich');
await document.modelContext.executeTool(soan, { ma_booking: 'DS-1042', ngay: '2026-12-13', gio: '18:00' });
```
- Đã xác minh: Claude in Chrome gọi được các tool này qua công cụ chạy JavaScript trong trang. Chưa xác minh Claude in Chrome tự nhận chúng như một tool riêng (nên `script.md` có một câu dẫn). Claude Desktop, Claude web và ChatGPT web không đọc WebMCP.

## Demo hai lỗi trước khi xác nhận

Trên trang DS-1042 (với `npm run dev`):

1. **Chuyển sang booking khác.** Soạn nháp cho DS-1042 (tay hoặc bằng tool), rồi đổi ô "Chuyển booking" sang DS-1050. Bản nháp bị huỷ, tool cũ bị gỡ (`NotFoundError`), booking mới bắt đầu sạch. Tool còn từ chối nếu `ma_booking` không khớp booking đang mở.
2. **Slot bị người khác chiếm / booking đổi ở nơi khác.** Soạn nháp, bấm *"Người khác đặt mất slot…"* rồi **Xác nhận** → `409 SLOT_TAKEN`, nháp bị huỷ, dữ liệu được đọc lại, kèm gợi ý slot gần. Hoặc bấm *"Huỷ booking này trên điện thoại"* rồi Xác nhận → `409 STALE_VERSION`.

Cả hai đã được chạy thật trong Chrome (Chrome 158 + cờ WebMCP) và được test tự động (`tests/api`, `tests/webmcp`). Ngoài ra DS-1050 cho `422 TOO_LATE` (rule 3 giờ).

## Sáu quyết định thiết kế

### 1. Ai sở hữu lịch đã lưu và bản nháp?
- **Lịch đã lưu** thuộc về server: bảng `bookings` trong SQLite, qua `BookingService`.
- **Bản nháp** thuộc về trang (`src/ui/draft.ts`, biến trong bộ nhớ). Không lưu lên server, không lưu localStorage. Lý do: bài giảng nhấn mạnh WebMCP đọc được trạng thái *chưa lưu* trên trang; đưa nháp lên server sẽ làm mờ ranh giới nháp/đã lưu.
- Nháp gắn với `{bookingId, baseVersion}`. Nó bị **huỷ** khi: rời booking đó (unmount), chuyển booking, ghi bị từ chối, ghi thành công, hoặc form quay về đúng lịch hiện tại. Nút Xác nhận từ chối gửi nếu `draft.bookingId` khác booking đang mở.

### 2. Kiểm tra quyền, version, slot nằm ở đâu?
Một chỗ: `BookingService.reschedule` và `BookingService.book` (`src/domain/booking-service.ts`), chạy **trọn trong một transaction** (`BEGIN IMMEDIATE`). Nút Xác nhận trên web và tool MCP `doi_lich` gọi cùng một hàm, nên cho cùng mã lỗi (test `tests/mcp` kiểm `TOO_LATE`, `FORBIDDEN`, `STALE_VERSION`, `SLOT_TAKEN` qua MCP). Thứ tự: dữ liệu vào hợp lệ → booking tồn tại → thuộc người gọi → `version` khớp và còn `confirmed` → rule 3 giờ (`rules.ts`) → slot mới chưa qua → chọn sân → ghi.
- REST API và MCP chỉ gọi vào service; UI không tự kiểm tra thay server. Cấu trúc import chứng minh điều đó: `src/domain` không import `api`, `mcp`, `ui`; có thể kiểm bằng `grep -r "from \"\.\./\(api\|mcp\|ui\)" src/domain`.
- Chốt chặn cuối ở tầng lưu trữ: `UPDATE … WHERE id=? AND version=? AND status='confirmed'` (ghi có điều kiện) và chỉ mục duy nhất từng phần `uq_active_slot(court,date,hour) WHERE status='confirmed'`. Test kiểm tra cả hai, kể cả khi bỏ qua service.
- Đổi rule 3 giờ thành 2 giờ: sửa `DEFAULT_MIN_NOTICE_HOURS` ở một chỗ.

### 3. Tool nào chỉ đọc, tool nào đổi trạng thái?
| Tool | Kênh | Đổi gì? |
|---|---|---|
| `tra_gio_trong` | MCP + WebMCP | Không (chỉ đọc) |
| `xem_don_cua_toi` | MCP | Không (chỉ đọc) |
| `xem_booking_dang_mo` | WebMCP | Không (chỉ đọc) |
| `xem_don_cua_toi` | WebMCP | Không (chỉ đọc, `untrustedContentHint` vì có ghi chú người dùng) |
| `soan_nhap_doi_lich` | WebMCP | **Chỉ bản nháp trong trang**, không đụng dữ liệu đã lưu |
| `dat_san` | MCP | **Lưu ngay** một booking mới |
| `doi_lich` | MCP | **Lưu ngay** lịch mới, bắt buộc kèm `phien_ban` (ghi có điều kiện) |
| `dat_san` | WebMCP | Lưu booking mới **sau khi người dùng bấm "Đặt sân" trong hộp xác nhận** |
| `doi_lich` | WebMCP | Điền nháp → hộp xác nhận → lưu **sau khi người dùng bấm "Đổi lịch"**, qua đúng đường của nút Xác nhận |

`soan_nhap_doi_lich` **không tự lưu** vì "ý định" phải do người dùng xác nhận trên giao diện, và vì tên + mô tả tool phải nói đúng việc nó làm (rủi ro `finalizeCart` trong bài giảng). Cách thực thi: `DraftToolDeps` (`draft-tools.ts`) **không có hàm lưu nào**, và test kiểm tra tool không gọi `fetch`. Mô tả tool ghi rõ "KHÔNG lưu"; kết quả trả `da_luu: false`.

**Tool ghi của WebMCP và bước xác nhận.** Hai tool `dat_san`, `doi_lich` trên trang có ghi, nhưng bước xác nhận nằm **trong code của trang**, không dựa vào việc agent "tự nhớ" hỏi người dùng:
- Tool gọi `askUser()` (`confirm-dialog.ts`): mở `<dialog>` modal ghi rõ thao tác (lịch cũ → lịch mới, sân, phiên bản) kèm nhãn "Trợ lý AI đề nghị — chỉ bạn mới xác nhận được", rồi **chờ**.
- Hàm ghi (`book`, `submitDraft`) chỉ được gọi khi kết quả là `confirmed`. Mọi trường hợp khác trả `{da_luu:false, ma_loi:"NGUOI_DUNG_HUY" | "HET_THOI_GIAN" | "DANG_CHO_XAC_NHAN_KHAC"}`. Test `tests/webmcp/write-tools.test.ts` kiểm: không xác nhận thì hàm ghi được gọi 0 lần; xác nhận thì đúng 1 lần.
- Nút xác nhận bỏ qua click không `isTrusted`: script trong trang (kể cả agent chạy JS như Claude in Chrome) gọi `.click()` không lưu được. Đã thử thật trên Chrome. **Giới hạn:** click chuột thật do công cụ điều khiển trình duyệt sinh ra (CDP) vẫn tính là "trusted", nên đây là rào cản với script chứ không phải chống mọi agent; mô tả tool dặn agent không tự bấm thay.
- Mặc định focus vào nút **Huỷ**; Esc = Huỷ; rời trang thì hộp đóng và tính là Huỷ.
- Nếu trình duyệt cung cấp `client.requestUserInteraction()` (spec WebMCP), hộp được mở qua đó.
- `dat_san` tra giờ trống trước; slot đã kín thì báo ngay, không mở hộp vô ích. Server vẫn kiểm tra lại lúc ghi.
- `doi_lich` gửi qua **cùng hàm** `submitDraft` với nút "Xác nhận đổi lịch" (cùng `expectedVersion`, cùng xử lý khi bị từ chối), và kiểm bản nháp còn khớp đúng lịch người dùng vừa xác nhận.
- `soan_nhap_doi_lich` vẫn giữ: cho agent đưa đề xuất lên form mà không xin lưu.

**Tool ghi của MCP.** MCP phục vụ phiên **không có trang mở** (ví dụ Claude Desktop), nên không có hộp xác nhận nào trên trang để dựa vào. Bước xác nhận chuyển sang client: Claude Desktop hỏi người dùng cho phép trước mỗi lần gọi tool, và tên/mô tả tool nói rõ "LƯU NGAY". Server vẫn tự kiểm tra quyền, phiên bản, slot và rule 3 giờ, và không tin `destructiveHint` hay `readOnlyHint`. `doi_lich` bắt agent truyền `phien_ban` đọc được từ `xem_don_cua_toi`, nên nếu booking đã đổi ở nơi khác thì lệnh ghi bị từ chối (`STALE_VERSION`) thay vì ghi đè mù.
Annotation (`readOnlyHint`, `untrustedContentHint`) chỉ là gợi ý. Server không dựa vào chúng để cho phép gì.

### 4. Quyền ở từng điểm vào
| Điểm vào | Quyền đến từ | Ghi chú |
|---|---|---|
| Trang + REST API | Cookie `sid` (phiên giả lập, HttpOnly, SameSite=Lax) | Mọi route booking cần phiên; `PATCH` chỉ nhận JSON (chống form chéo trang); service vẫn kiểm tra chủ booking |
| WebMCP | Phiên của trang (cùng origin, `tools` Permissions Policy mặc định `self`) + **cú bấm của người dùng** trong hộp xác nhận cho tool ghi | Tool ghi gửi request bằng cookie của trang sau khi người dùng bấm; server kiểm tra lại như mọi request khác |
| MCP `tra_gio_trong` | Không có (dữ liệu công khai) | Không cần token |
| MCP `xem_don_cua_toi`, `dat_san`, `doi_lich` | Token **do server này cấp** (`TokenRegistry`, opaque, gắn audience) | Thiếu token: tool trả lỗi `UNAUTHENTICATED`, không rơi về dữ liệu công khai. Có header nhưng token sai: HTTP 401 |

- Server **không nhận và không chuyển tiếp** token của bên thứ ba (tránh token passthrough). Khi gọi service, nó dùng danh tính dịch vụ của chính nó, truyền người dùng qua `actor` và ghi log `[audit] … thay mặt minh`.
- **Giới hạn đã biết:** không cài OAuth 2.1 đầy đủ (vượt phạm vi 120 phút). Token qua header của connector Claude web là *một danh tính dùng chung* cho mọi người dùng connector đó. ChatGPT: không tìm thấy hỗ trợ bearer trong tài liệu, nên `xem_don_cua_toi` chỉ được kỳ vọng chạy trên Claude web.

### 5. Dữ liệu nào được đọc lại lúc ghi? UI làm gì khi bị từ chối?
- Lúc ghi, trong cùng transaction, service đọc lại: booking (version, trạng thái), các sân đang bận ở slot mới. Không tin lại giờ trống đã xem trước đó.
- Khi bị từ chối (`STALE_VERSION`, `SLOT_TAKEN` → 409; `TOO_LATE` → 422; `FORBIDDEN` → 403): UI hiện lý do bằng tiếng Việt, **huỷ bản nháp** (nó dựa trên dữ liệu cũ), tải lại booking và bảng giờ trống, và với `SLOT_TAKEN` gợi ý tối đa 3 slot trống gần nhất (nếu cùng giờ còn sân khác thì gợi ý đó đứng đầu) để chọn lại bằng một cú bấm (tạo bản nháp mới, dựa trên phiên bản vừa đọc lại).
- Ghi bị từ chối không đổi gì trong DB (test kiểm tra `version` giữ nguyên).
- Tool WebMCP `doi_lich`/`dat_san` bị từ chối sau khi người dùng đã bấm xác nhận (ví dụ slot bị chiếm trong lúc hộp đang mở): trang xử lý y như nút Xác nhận (banner, huỷ nháp, gợi ý), và agent nhận `{ma_loi, thong_bao, goi_y_con_trong}` để giải thích lại cho người dùng. Đã chạy thật trên Chrome.

### 6. Phần coding agent sinh ra và phần nhóm quyết định
Toàn bộ mã trong repo này do coding agent (Claude) viết; **quyết định thiết kế do nhóm duyệt** qua một buổi hỏi–đáp (Q1–Q23). Cụ thể:

- **Nhóm quyết định:** code trong `Block-11/` không tạo repo riêng; stack TypeScript/Express/MCP SDK; làm cả hai tool MCP; SQLite; UI thuần không framework; nháp ở client; xoá nháp khi bị từ chối; endpoint demo `DEMO=1`; MCP có cả stdio và HTTP; token bearer, không OAuth; `node:test` thay vì vitest; hướng "web chat phải gọi được MCP" và việc kiểm chứng WebMCP trước khi thiết kế phần demo.
- **Đổi hướng sau khi chạy thử (nhóm quyết định):** demo phải là Claude thật gọi tool (tra giờ trống, đặt sân, đổi lịch), không chỉ chứng minh kết nối. Vì vậy thêm hai tool ghi `dat_san`, `doi_lich` vào MCP; thêm `tra_gio_trong` vào WebMCP; thêm script `setup:claude` để nối vào Claude Desktop. WebMCP lúc đó chỉ soạn nháp.
- **Đổi hướng lần hai (nhóm quyết định):** trợ lý trong trình duyệt cũng phải dùng được *đủ* tool (xem đơn, đặt sân, đổi lịch), với điều kiện tool ghi **tự mở hộp xác nhận và chỉ làm khi người dùng bấm nút**. Agent chọn cách cài: hộp `<dialog>` do trang điều khiển, chặn click không `isTrusted`, tách `submitDraft` dùng chung với nút Xác nhận, thêm `POST /api/bookings` cho trang.
- **Agent quyết định thêm (nhóm chưa duyệt từng chi tiết):** dùng `node:sqlite` có sẵn trong Node thay vì `better-sqlite3` (tránh build native; đổi lại phải chịu cảnh báo "experimental"); tham số `ma_booking` **bắt buộc** trong `soan_nhap_doi_lich`; token opaque có `audience`; tool WebMCP thứ hai `xem_booking_dang_mo`; gợi ý "tối đa 3 slot gần nhất".
- **Chỗ lệch thiết kế và đã sửa trước khi viết xong:** bản kế hoạch đầu để `BookingStore.tryReschedule` kiểm tra version/slot, còn service chọn sân *ngoài* transaction — có khe hở đọc-rồi-ghi. Đã đổi sang `store.transaction(tx => …)` để toàn bộ logic quyết định chạy trong một transaction, và giữ ghi có điều kiện + chỉ mục duy nhất làm chốt chặn thứ hai.
- **Sự kiện khi chạy thật khác với giả định ban đầu:** `executeTool` của WebMCP nhận *đối tượng tool* chứ không nhận tên, và trả *chuỗi JSON*; cờ Chrome cần bật mới có `document.modelContext`; extension Claude in Chrome mất kết nối sau khi khởi động lại Chrome.
- **Vòng review thứ hai** (agent khác review code của agent đầu) đã sửa: đường dẫn DB của server stdio phụ thuộc thư mục hiện tại (hỏng khi Claude Desktop khởi chạy); router UI có race khi đổi trang nhanh; JSON hỏng trả 500 thay vì 400; lỗi `registerTool` (Promise) bị nuốt; booking ngoài khung giờ làm ô chọn giờ bị trống; script dùng cú pháp biến môi trường chỉ chạy trên macOS/Linux.
- **Chưa kết nối Claude web/ChatGPT thật** (xem mục tunnel). Các tuyên bố "đã chạy" ở trên là những gì thực sự được chạy trong phiên làm việc.

## Cấu trúc

```text
src/domain/   BookingService, rules (3 giờ, sân, giờ), clock, lỗi, cổng lưu trữ — không import lớp khác
src/db/       SqliteStore (node:sqlite), seed theo ngày hiện tại
src/api/      Express: session cookie, REST (GET/POST bookings, PATCH reschedule), /__demo/* (chỉ ở chế độ demo)
src/mcp/      tools.ts (4 tool), auth.ts (token), stdio.ts, http.ts (Streamable HTTP)
src/ui/       trang (Vite middleware), draft.ts, draft-tools.ts + write-tools.ts (WebMCP thuần), confirm-dialog.ts, webmcp.ts (đăng ký)
tests/        domain, api, mcp, webmcp — node:test, không E2E trình duyệt
scripts/      setup-claude.mjs, reset-db.ts, render-report.py
data/         club.db (không commit; có trong file zip nộp)
evidence/     kết quả test/typecheck, ảnh hộp xác nhận
```

## Giới hạn
- WebMCP vẫn là bản draft của W3C Community Group, chưa phải chuẩn; API và cờ Chrome có thể đổi.
- Chưa có OAuth cho MCP; phiên đăng nhập là giả lập; không có CSRF token riêng (dựa vào SameSite=Lax + chỉ nhận JSON).
- `npm run dev` dùng Vite middleware, không có bản build production.
- Kết nối tunnel với Claude web/ChatGPT chưa được thử.
