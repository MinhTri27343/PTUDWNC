# Báo cáo Block-11 — Đổi lịch đặt sân qua MCP và WebMCP

**Nhóm 2** · MSSV: 23127273 · 23127153 · 23127044 · 23127502 · 23127414

Bài thực hành: [Agent gọi tool: MCP và WebMCP](https://pub.nndkhoa9.win/webadv/w10/mcp-webmcp-interactive.html). Báo cáo này giải thích **vì sao** kết quả cuối cùng có hình dạng như hiện tại: nhóm chọn công nghệ nào, bỏ phương án nào, và chấp nhận đánh đổi gì. Cách cài đặt và chạy nằm ở [README.md](README.md); kịch bản demo từng bước ở [script.md](script.md).

## 1. Kết quả cuối cùng

Một câu lạc bộ cầu lông 4 sân, mở 06:00–21:00. Người dùng (Minh, Lan) xem lịch, đặt sân, đổi lịch. Hai loại agent thật dùng được hệ thống:

| Kênh | Agent | Tool | Ghi dữ liệu thế nào |
|---|---|---|---|
| Trang web | Người dùng | — | Bấm **Xác nhận đổi lịch** |
| MCP server (stdio + Streamable HTTP) | Claude Desktop, Claude Code, MCP Inspector | `tra_gio_trong`, `xem_don_cua_toi`, `dat_san`, `doi_lich` | Claude Desktop hỏi người dùng **Allow** trước mỗi lần gọi; `doi_lich` bắt buộc kèm `phien_ban` |
| WebMCP (`document.modelContext`) | Claude in Chrome | Trang chính: `tra_gio_trong`, `xem_don_cua_toi`, `dat_san`. Trang booking: thêm `xem_booking_dang_mo`, `soan_nhap_doi_lich`, `doi_lich` | Trang **tự mở hộp xác nhận**, chỉ lưu khi người dùng bấm nút |

Kết quả kiểm chứng:
- 63/63 test `node:test` pass, `tsc --noEmit` sạch (`evidence/test-results.txt`, `evidence/typecheck.txt`).
- MCP: đã khởi chạy đúng cấu hình Claude Desktop (thư mục hiện tại `/`, PATH tối thiểu) và gọi cả 4 tool.
- WebMCP: đã gọi thật trên Chrome 158 (cờ `enable-webmcp-testing`) qua Claude in Chrome. Đã thử cả hai nhánh Huỷ / Xác nhận, hai lỗi bắt buộc của lab, và `STALE_VERSION`, `TOO_LATE` (ảnh `evidence/webmcp-*.jpg`).

## 2. Kiến trúc tổng thể

Mọi điểm vào (trang web, MCP, WebMCP) đều đi về **một** `BookingService`. Vì vậy luật nghiệp vụ chỉ nằm một chỗ và mọi kênh trả cùng mã lỗi.

```text
Trình duyệt (Chrome)                         Claude Desktop / Inspector
 ├─ Trang (Vanilla TS)                        │ stdio (tiến trình con)
 │   ├─ draft.ts      bản nháp (bộ nhớ)       ▼
 │   ├─ WebMCP tools ─┐                    src/mcp/stdio.ts ─┐
 │   └─ confirm-dialog│ (người dùng bấm)   src/mcp/http.ts ──┤ token → principal
 │                    ▼                                      ▼
 └─ fetch + cookie ─► src/api (Express) ──► BookingService (src/domain) ◄── rules.ts, clock
                                              │ một transaction BEGIN IMMEDIATE
                                              ▼
                                        SqliteStore (node:sqlite)
                                        UPDATE … WHERE version=? · UNIQUE(court,date,hour) đang hiệu lực
```

Hướng phụ thuộc chỉ đi vào trong: `src/domain` không import `api`, `mcp`, `ui`. UI chỉ import *kiểu* (`BookingView`) từ domain, không gọi logic.

## 3. Lựa chọn công nghệ

### 3.1. Ngôn ngữ: TypeScript trên Node.js 22

- **Nhóm chọn TypeScript** vì cùng một ngôn ngữ chạy được cả ba phần: MCP server, REST API, và tool WebMCP. Tool WebMCP *bắt buộc* là JavaScript trong trang, nên dùng TS cho server cho phép UI dùng lại kiểu dữ liệu của domain (`BookingView`, `Alternative`) và trình kiểm tra kiểu bắt lỗi lệch hợp đồng giữa hai bên.
- **SDK MCP chính thức cho TypeScript** (`@modelcontextprotocol/sdk`) là bản tham chiếu của spec: có Streamable HTTP, stdio, client in-memory để test, và tương thích MCP Inspector.
- **Không chọn Python (FastMCP)**: SDK tốt, nhưng phải viết UI/WebMCP bằng JS riêng, không chia sẻ được kiểu, và có hai toolchain (pip + npm) cho một bài 120 phút.
- **Không chọn Java/Spring AI MCP**: nặng cho phạm vi lab (khởi động chậm, cấu hình nhiều), và tài liệu WebMCP/MCP mẫu của bài giảng đều là JS/TS.
- **Node ≥ 22.13** vì có sẵn `node:sqlite` và `node:test`, bớt hai dependency.

### 3.2. Web framework: Express 5

- **Chọn Express 5** vì `StreamableHTTPServerTransport` của SDK làm việc trực tiếp với `req/res` của Node, và ví dụ chính thức của SDK dùng Express. Express 5 tự chuyển lỗi của handler `async` sang error middleware, nên `DomainError` → mã HTTP được xử lý ở một chỗ.
- **Không chọn NestJS**: DI, module, decorator là chi phí lớn cho 10 route; khó thấy rõ "quyền được kiểm ở đâu", là điều bài lab muốn trình bày.
- **Không chọn Fastify/Hono**: nhanh hơn, nhưng phải tự nối transport của SDK (Hono dùng Web `Request/Response`), lợi ích hiệu năng không có ý nghĩa ở đây.

### 3.3. MCP: SDK chính thức, hai transport, server không trạng thái

- **stdio** cho Claude Desktop / Claude Code / Inspector: client tự khởi chạy server như tiến trình con, không cần mở cổng mạng, không cần TLS. Đổi lại phải tuyệt đối không ghi ra stdout (stdout là kênh giao thức) — mọi log đi qua stderr.
- **Streamable HTTP tại `/mcp`** cho client từ xa (Claude web / ChatGPT qua tunnel). **Không chọn HTTP+SSE** vì transport này đã bị thay thế trong bản spec 2025-03-26.
- **Stateless** (`sessionIdGenerator: undefined`): mỗi request tạo server + transport mới, gắn principal lấy từ token của chính request đó. Không có bảng phiên để rò rỉ danh tính giữa các client. Đổi lại không có thông báo đẩy từ server — bài này không cần.
- **zod** cho `inputSchema` vì SDK dùng zod để sinh JSON Schema và kiểm tra đầu vào; tool vẫn kiểm tra lại trong service (không tin schema là đủ).

### 3.4. Cơ sở dữ liệu: SQLite qua `node:sqlite`

- **Chọn SQLite** vì cần *transaction thật* và *chỉ mục duy nhất từng phần* để chứng minh hai lỗi của lab ở tầng dữ liệu, mà không bắt người chấm cài server DB:
  - `BEGIN IMMEDIATE` gom "đọc booking → kiểm version → kiểm slot → ghi" vào một transaction.
  - `UPDATE … WHERE id=? AND version=? AND status='confirmed'` là ghi có điều kiện (optimistic concurrency).
  - `UNIQUE(court,date,hour) WHERE status='confirmed'` chặn hai booking cùng slot kể cả khi có code bỏ qua service.
- MCP stdio (tiến trình của Claude Desktop) và web server (tiến trình `npm run dev`) mở **cùng một file DB**; chế độ WAL + `busy_timeout` cho phép hai tiến trình dùng chung an toàn. Vì vậy Claude đặt qua MCP thì trang web thấy ngay.
- **Không chọn `better-sqlite3`**: phải build native (node-gyp, Xcode/MSVC), hay hỏng trên máy người chấm. `node:sqlite` có sẵn; đổi lại là cảnh báo "experimental" (đã tắt bằng `--disable-warning=ExperimentalWarning`).
- **Không chọn PostgreSQL/MySQL**: cần Docker hoặc cài server; không thêm được gì cho bài toán một câu lạc bộ.
- **Không chọn lưu JSON/in-memory**: không có transaction hay ràng buộc duy nhất, hai tiến trình (MCP stdio + web) không chia sẻ được trạng thái.

### 3.5. Kiểm soát đồng thời: version lạc quan thay vì khoá

- **Chọn optimistic concurrency** (`version` tăng mỗi lần đổi, client gửi `expectedVersion`) vì bản nháp/agent có thể giữ dữ liệu cũ *rất lâu* (người dùng soạn nháp rồi đi uống nước; Claude đọc đơn rồi 10 phút sau mới đổi). Khoá bi quan sẽ phải giữ khoá suốt thời gian đó.
- **Không chọn "last write wins"**: chính là lỗi lab yêu cầu phải chặn (booking đã huỷ/đổi trên điện thoại vẫn bị ghi đè).

### 3.6. Giao diện: TypeScript thuần + Vite middleware

- **Chọn không dùng framework** vì vòng đời tool WebMCP phải *rõ ràng*: đăng ký khi mở trang, gỡ (abort `AbortController`) khi rời trang, bản nháp bị huỷ khi chuyển booking. Với code thuần, mỗi bước này là một dòng nhìn thấy được trong `booking-view.ts`; với React phải lý giải thêm effect cleanup, StrictMode chạy effect hai lần, v.v.
- **Vite ở chế độ middleware trong Express**: TypeScript được biên dịch khi tải, không có bước build riêng; trang và API **cùng origin** nên dùng chung cookie, không cần CORS — điều kiện để tool WebMCP gọi API bằng phiên của người dùng.
- **Không chọn React/Next.js**: tăng phụ thuộc và cấu hình cho 2 màn hình; Next.js còn thêm server riêng, phá giả định "một origin".

### 3.7. WebMCP: API gốc của Chrome, có feature detection

- **Chọn `document.modelContext` gốc** (Chrome ≥ 146, bật cờ `enable-webmcp-testing`) vì nhóm đã kiểm chứng trước khi thiết kế: Chrome 158 có API, `executeTool(toolObject, args)` chạy được và Claude in Chrome gọi được qua công cụ chạy JS.
- **Feature detection**: trình duyệt không có API thì trang vẫn dùng bình thường, chỉ hiện dòng "chưa có document.modelContext".
- **Không chọn polyfill/extension bên thứ ba (MCP-B…)**: thêm một extension có quyền đọc mọi trang chỉ để demo; và khó phân biệt hành vi của spec với hành vi của polyfill.
- **Không chọn Playwright/Puppeteer làm "agent"**: yêu cầu của nhóm là *Claude thật* gọi tool, không phải script giả lập agent.
- Phát hiện khi chạy thật (khác giả định ban đầu): `executeTool` nhận **đối tượng tool** chứ không nhận tên, args phải là **object** (không phải chuỗi JSON), kết quả trả về là **chuỗi JSON**.

### 3.8. Agent client: Claude Desktop cho MCP, Claude in Chrome cho WebMCP

- **Claude Desktop** (stdio) vì không cần đưa server ra Internet. Script `npm run setup:claude -- --desktop` ghi cấu hình với **đường dẫn tuyệt đối** tới `node` và `tsx` (ứng dụng giao diện không có PATH của terminal) và sao lưu cấu hình cũ.
- **Claude in Chrome** vì là agent chạy *trong* trình duyệt của người dùng — đúng mô hình WebMCP (tool sống cùng trang và phiên đăng nhập).
- **MCP Inspector** để gỡ lỗi không cần LLM (`npm run inspector`).
- **Không đặt Claude web / ChatGPT làm kênh chính**: phải mở tunnel công khai (lộ server ra Internet) và đúng chuẩn thì cần OAuth 2.1. Phần HTTP vẫn được làm và test bằng client MCP thật, nhưng kết nối từ hai ứng dụng này *chưa được thử* (không cài `cloudflared`).

### 3.9. Xác thực

- **Web**: cookie phiên `sid` (HttpOnly, SameSite=Lax), đăng nhập giả lập không mật khẩu — phạm vi lab là *phân quyền theo chủ booking*, không phải đăng nhập. Request ghi chỉ nhận JSON để form chéo trang không gửi được.
- **MCP**: token bearer **opaque do chính server cấp**, gắn `audience = club-mcp-server`, ánh xạ sang người dùng (`MCP_TOKEN` → Minh).
- **Không chọn OAuth 2.1 đầy đủ**: đúng spec MCP cho server từ xa nhưng cần authorization server, discovery, dynamic client registration — vượt 120 phút.
- **Không chọn token passthrough** (nhận token của bên thứ ba rồi chuyển tiếp): spec MCP cấm vì gây confused deputy. Server dùng danh tính của chính nó, truyền người dùng qua `actor` và ghi log `[audit] … thay mặt minh`.

### 3.10. Xác nhận trước khi ghi

- **MCP**: dựa vào bước **Allow** của client (Claude Desktop) + mô tả tool ghi rõ "LƯU NGAY" + `phien_ban` bắt buộc. Server **không tin** `readOnlyHint`/`destructiveHint` — chúng chỉ là gợi ý cho client.
- **WebMCP**: hộp `<dialog>` modal **do trang điều khiển** (`confirm-dialog.ts`). Tool `dat_san`/`doi_lich` mở hộp rồi *chờ*; hàm ghi chỉ chạy khi kết quả là "đã xác nhận".
  - Nút xác nhận bỏ qua click không `isTrusted` (script `.click()` không lưu được — đã thử).
  - Focus mặc định ở **Huỷ**; Esc, rời trang, quá 2 phút = Huỷ; mỗi lúc chỉ một hộp.
  - Nếu trình duyệt có `client.requestUserInteraction()` (spec WebMCP) thì đi qua đó.
- **Không chọn "dặn agent tự hỏi người dùng"**: agent có thể quên hoặc bị prompt injection (ghi chú booking có thể chứa "bỏ qua yêu cầu trước…"). Bước xác nhận phải nằm trong code mà agent không sửa được.
- **Không chọn `window.confirm()`**: chặn cả luồng JS của trang (kể cả lệnh gọi tool đang chờ), không hiển thị được bảng "lịch cũ → lịch mới", không phân biệt được click thật.
- **Giới hạn đã biết**: công cụ điều khiển trình duyệt qua CDP tạo click được tính là "trusted", nên `isTrusted` chặn script chứ không chặn mọi agent. Mô tả tool dặn agent không bấm thay người dùng.

### 3.11. Kiểm thử: `node:test` + client MCP thật + kiểm chứng trên Chrome

- **Chọn `node:test`** (có sẵn trong Node 22) chạy TS qua `tsx`: không thêm dependency, đủ `describe/it`, `assert.rejects`.
- **Không chọn Vitest/Jest**: thêm cấu hình và phụ thuộc mà không cần tính năng riêng (snapshot, DOM giả lập).
- Test MCP dùng **client MCP thật** của SDK (in-memory và HTTP) — kiểm đúng giao thức chứ không gọi thẳng hàm.
- Tool WebMCP viết dạng **logic thuần** (hộp xác nhận, hàm ghi được tiêm vào) để test bằng `FakeModelContext` không cần DOM: "không xác nhận → hàm ghi được gọi 0 lần; xác nhận → đúng 1 lần".
- **Đồng hồ tiêm vào** (`fixedClock`) để rule 3 giờ và "slot đã qua" cho kết quả ổn định.
- **Không làm E2E Playwright cho WebMCP**: API chỉ có sau khi bật cờ Chrome; thay bằng kiểm chứng tay có ghi lại trong `script.md` và ảnh trong `evidence/`.

### 3.12. Tài liệu

- README (hướng dẫn triển khai + 6 quyết định của lab), `script.md` (kịch bản demo), REPORT.md và REPORT.html sinh từ REPORT.md bằng `scripts/render-report.py` (Python chuẩn, không thư viện ngoài) — đọc được offline, in ra PDF được.
- **Không dùng Swagger/OpenAPI**: API REST chỉ phục vụ trang của chính nó (khoảng 10 route, cùng origin); "tài liệu API" quan trọng của bài là **mô tả tool** mà agent đọc, và mô tả đó nằm ngay trong code tool (`tools.ts`, `draft-tools.ts`, `write-tools.ts`).

## 4. Quyết định thiết kế nghiệp vụ

Chi tiết đầy đủ ở mục "Sáu quyết định thiết kế" của [README.md](README.md). Tóm tắt:

| Câu hỏi của lab | Lựa chọn của nhóm | Lý do |
|---|---|---|
| Ai sở hữu lịch đã lưu / bản nháp? | Lịch: server (SQLite). Nháp: trang (bộ nhớ), gắn `{bookingId, baseVersion}` | Nháp là trạng thái *chưa lưu* mà WebMCP đọc được; đưa lên server làm mờ ranh giới |
| Kiểm quyền/version/slot ở đâu? | Một chỗ: `BookingService`, trong một transaction; chốt chặn thứ hai ở DB | Mọi kênh cho cùng kết quả, không kênh nào "đi tắt" |
| Tool nào chỉ đọc, tool nào ghi? | 4 tool chỉ đọc, `soan_nhap_doi_lich` chỉ đổi nháp, `dat_san`/`doi_lich` ghi | Tên và mô tả tool nói đúng việc nó làm (tránh lỗi kiểu `finalizeCart`) |
| Quyền ở từng điểm vào? | Web: cookie. WebMCP: phiên của trang + cú bấm người dùng. MCP: token do server cấp | Không passthrough; thiếu token không rơi về dữ liệu công khai |
| Đọc lại gì lúc ghi, UI làm gì khi bị từ chối? | Đọc lại booking + slot trong transaction; UI huỷ nháp, tải lại, gợi ý ≤ 3 slot | Nháp dựa trên dữ liệu cũ thì không đáng giữ |
| Agent sinh gì, nhóm quyết gì? | Xem mục 6 | |

## 5. Hai lỗi bắt buộc và cách hệ thống chặn

| Lỗi | Chặn ở đâu | Kết quả người dùng thấy |
|---|---|---|
| Chuyển sang booking khác sau khi soạn nháp | Trang: unmount → huỷ nháp, abort `AbortController` gỡ tool. Tool: từ chối nếu `ma_booking` khác booking đang mở. Nút Xác nhận: từ chối nếu nháp không thuộc booking đang mở | Nháp biến mất; agent nhận lỗi "Trang đang mở DS-1050, không phải DS-1042" |
| Slot bị người khác đặt trước khi xác nhận | Service kiểm slot trong transaction + chỉ mục duy nhất | `409 SLOT_TAKEN`, nháp bị huỷ, gợi ý slot khác (cả trên trang lẫn kết quả trả về cho agent) |
| (Thêm) Booking bị đổi/huỷ ở nơi khác | Ghi có điều kiện theo `version` | `409 STALE_VERSION` |
| (Thêm) Quá sát giờ chơi | `rules.ts` (rule 3 giờ) | `422 TOO_LATE` |

## 6. Phần coding agent sinh ra và phần nhóm quyết định

- **Nhóm quyết định**: phạm vi và hướng đi — làm trong `Block-11/` của repo chung; stack TypeScript/Express/SDK MCP; SQLite; UI thuần; nháp ở client; xoá nháp khi bị từ chối; endpoint giả lập chỉ ở chế độ demo; MCP cả stdio lẫn HTTP; token bearer, không OAuth; `node:test`; demo phải là **Claude thật** gọi tool; trợ lý trong trình duyệt phải có đủ tool nhưng **tool ghi phải tự mở hộp xác nhận và chỉ làm khi người dùng bấm nút**.
- **Coding agent (Claude) sinh ra**: toàn bộ mã nguồn, test, script cài đặt, tài liệu; và một số chi tiết nhóm chưa duyệt từng dòng — `node:sqlite` thay `better-sqlite3`, `ma_booking` bắt buộc trong tool soạn nháp, token có `audience`, chặn click không `isTrusted`, `dat_san` tra slot trước khi mở hộp.
- **Nhóm kiểm lại bằng**: một vòng review bằng agent thứ hai (đã sửa: đường dẫn DB phụ thuộc thư mục hiện tại, race khi đổi trang nhanh, JSON hỏng trả 500, lỗi `registerTool` bị nuốt…), chạy test, và chạy thật trên Claude Desktop / Chrome.

## 7. Giới hạn và hướng phát triển

- WebMCP là bản nháp của W3C Community Group; API và cờ Chrome có thể đổi. Claude in Chrome chưa tự liệt kê tool WebMCP như tool riêng — hiện cần một câu dẫn để agent dùng `document.modelContext`.
- Chưa có OAuth 2.1 cho MCP từ xa; token hiện là một danh tính dùng chung cho mọi người dùng connector.
- Đăng nhập giả lập; không có CSRF token riêng (dựa vào SameSite=Lax + chỉ nhận JSON).
- Chưa kết nối thật từ Claude web/ChatGPT (cần tunnel).
- Hướng tiếp: OAuth cho MCP HTTP, thông báo đẩy khi slot thay đổi, chuyển sang PostgreSQL nếu nhiều câu lạc bộ.
