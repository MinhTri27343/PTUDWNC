# ShopLite Micro Frontend Lab

ShopLite là bài thực hành ghép React Map, Vue Products và Svelte Cart bằng iframe. Shell TypeScript đọc manifest URL và điều phối postMessage; Demo API Node.js cung cấp REST, WebSocket và tồn kho chung cho hai persona An/Bình.

Hồ sơ bàn giao: [báo cáo Markdown](REPORT.md), [báo cáo HTML](REPORT.html), [dữ liệu mẫu](data/README.md), [kiến trúc chi tiết](docs/KIEN_TRUC_SHOPLITE_MICRO_FRONTEND.md), [kịch bản demo](docs/HUONG_DAN_DEMO_MULTI_USER_VA_LOI.md), [kết quả kiểm tra](docs/VALIDATION.md).

## 1. Yêu cầu môi trường

- Môi trường kiểm chứng: Node.js 22.16.0, npm 11.7.0; dùng Node.js 22 và npm tương thích để tái lập.
- Trình duyệt hiện đại có iframe, postMessage và WebSocket; cần mạng khi cài dependency.
- Chạy lệnh từ thư mục gốc Block-10 có package.json; dùng PowerShell hoặc terminal có Node/npm.
- Để trống port 5173, 5174, 5175, 5176 và 5180. Không đổi riêng port remote nếu chưa đổi manifest.
- Không cần database, Java, Docker hoặc API key. Shell tải Google Fonts; khi offline trình duyệt dùng font dự phòng.

## 2. Cài đặt và chạy development

```bash
npm ci
npm run dev
```

npm ci cài dependency theo package-lock.json. Khi chủ động thay dependency mới dùng npm install và bàn giao lockfile mới. Root script chạy đồng thời năm process, dừng khi một process lỗi. Nhấn Ctrl+C để dừng toàn bộ.

| Thành phần | Workspace | URL |
|---|---|---|
| Shell | @shoplite/shell | http://localhost:5173 |
| React Map | @shoplite/map-react | http://localhost:5174 |
| Vue Products | @shoplite/products-vue | http://localhost:5175 |
| Svelte Cart | @shoplite/cart-svelte | http://localhost:5176 |
| REST + WebSocket API | @shoplite/demo-api | http://localhost:5180 |

Mở hai cửa sổ trình duyệt:

```text
http://localhost:5173/?user=an
http://localhost:5173/?user=binh
```

An thêm sản phẩm thì tồn kho của Bình thay đổi realtime, giỏ của Bình vẫn riêng. Chọn cửa hàng trên Map để lọc sản phẩm. Cùng sản phẩm mua từ hai cửa hàng được giữ thành hai dòng giỏ, mỗi dòng hiển thị mã cửa hàng. Chỉ có persona demo; không cần đăng nhập.

Để dừng riêng remote khi kiểm tra ranh giới lỗi, chạy năm lệnh sau trong năm terminal riêng thay vì dùng root npm run dev:

```bash
npm run dev -w @shoplite/demo-api
npm run dev -w @shoplite/shell
npm run dev -w @shoplite/map-react
npm run dev -w @shoplite/products-vue
npm run dev -w @shoplite/cart-svelte
```

## 3. Dữ liệu và reset

Thư mục data chứa stores.json (3 cửa hàng), products.json (6 sản phẩm) và inventory.json (15 bản ghi tồn kho). API tự nạp sản phẩm/tồn kho khi khởi động; Map import danh sách cửa hàng lúc build. Xem [schema và cách sửa seed](data/README.md).

Cart và activity khởi đầu rỗng. State thay đổi nằm trong memory, mất khi API restart. Reset bằng nút **Demo lỗi → Reset dữ liệu**, hoặc:

```bash
curl -X POST http://localhost:5180/api/demo/reset
```

Trong Windows PowerShell có thể dùng `Invoke-RestMethod -Method Post http://localhost:5180/api/demo/reset`. Reset khôi phục inventory và xóa cart/activity trên server; tải lại các cửa sổ còn hiển thị cart cũ. Sửa JSON cần restart API; sửa cửa hàng cần build lại Map nếu dùng bản build.

## 4. Kiểm tra và build

```bash
npm run typecheck
npm test
npm run build
```

Test API chạy tiến trình riêng trên port ngẫu nhiên và tự dừng sau kiểm tra, không reset API demo đang mở. Test kiểm tra cart riêng, hoàn kho đúng cửa hàng, validation, tranh sản phẩm cuối và reset; hai test DTO kiểm tra Vue Proxy/structured clone. Chưa có automated browser E2E.

Build độc lập khi chỉ thay một workspace:

```bash
npm run build -w @shoplite/map-react
npm run build -w @shoplite/products-vue
npm run build -w @shoplite/cart-svelte
npm run build -w @shoplite/shell
npm run build -w @shoplite/demo-api
```

Bốn frontend tạo dist gồm HTML/CSS/JS. API tạo apps/demo-api/dist/server.js. Giữ nguyên data ở gốc khi chạy API đã build.

## 5. Chạy bản build trên máy local

Dừng phiên development để giải phóng port, sau đó:

```bash
npm run build
npm run preview
```

Mở http://localhost:5173. Lệnh preview chạy API đã biên dịch và bốn Vite preview server trên cùng các port ở trên. Có thể chạy API riêng bằng `npm run start -w @shoplite/demo-api`. Biến PORT đổi port API; nếu đổi cần cập nhật trường api trong manifest.

Vite preview chỉ dùng để kiểm tra bản build tại local. Các fault endpoint /__demo/faults và stylesheet demo chỉ được cung cấp bởi development middleware, nên **Chaos Control Center cần npm run dev**. Preview kiểm tra chọn cửa hàng, thêm/xóa giỏ và realtime; không dùng để trình diễn toàn bộ công tắc lỗi.

## 6. Triển khai lên máy chủ lab

Repository chưa có pipeline hoặc hosting cấu hình sẵn. Quy trình dưới đây là hướng dẫn triển khai thủ công trong môi trường lab có kiểm soát.

1. Cài dependency bằng npm ci trên máy build. Đổi apps/shell/public/remotes.json thành URL thực tế của bốn dịch vụ: map, products, cart, api. Build lại bằng npm run build.
2. Phục vụ apps/shell/dist, apps/map-react/dist, apps/products-vue/dist và apps/cart-svelte/dist bằng bốn static host hoặc virtual host riêng, mỗi ứng dụng tại gốc URL của host. Không mở trực tiếp index.html bằng file://.
3. Đưa apps/demo-api/dist, thư mục data và dependency ws lên máy API, giữ cấu trúc thư mục dự án. Cách đơn giản là giữ repository, chạy npm ci rồi npm run build trên máy chủ và npm run start -w @shoplite/demo-api dưới process manager của máy chủ.
4. API nghe port 5180 mặc định. Reverse proxy tới port này phải chuyển cả HTTP REST và WebSocket /realtime, bao gồm header Upgrade/Connection. Nếu public URL là HTTPS, cấu hình chứng chỉ và proxy để kết nối realtime dùng WSS.
5. Manifest trên host Shell phải đọc được tại /remotes.json. Cho iframe nhúng remote qua chính sách CSP/frame-ancestors hoặc X-Frame-Options phù hợp. Với HTTPS, tất cả remote và API phải dùng HTTPS để tránh mixed content.
6. Kiểm tra API /health, mở trực tiếp từng remote rồi mở Shell với An/Bình. Xác nhận đúng URL, chọn cửa hàng, cart riêng và realtime trước khi bàn giao.

Cấu hình hiện tại dùng asset path từ gốc host; muốn triển khai dưới đường dẫn con có version cần cấu hình Vite base và đường dẫn manifest tương ứng. Hướng dẫn này dùng mỗi ứng dụng ở gốc host để tránh ngầm giả định hỗ trợ subpath.

## 7. Rollback

Giữ bản dist ổn định của remote trước khi phát hành bản mới. Kiểm tra contract tương thích, sau đó thay URL trong remotes.json và tải lại Shell. Nếu manifest được đóng cùng Shell, cần phát hành lại gói Shell hoặc cập nhật file manifest trên host; kiểm soát cache để trình duyệt đọc bản mới.

URL release phải phục vụ được assets của đúng bản. Không xóa assets cũ khi còn tab đang sử dụng. Rollback frontend không hoàn tác dữ liệu backend; hiện chưa có rollback tự động hoặc database migration.

## 8. Kịch bản demo và xử lý sự cố

- Port đang bận: dừng đúng phiên ShopLite cũ bằng Ctrl+C rồi chạy lại; các frontend dùng strictPort nên không tự đổi port.
- Remote không ready sau 8 giây: kiểm tra terminal remote, URL trong manifest, HTTP status và console trình duyệt; khởi động lại rồi bấm Thử lại.
- API không chạy: kiểm tra http://localhost:5180/health, data/ và terminal API.
- WebSocket mất kết nối: kiểm tra port/proxy và WSS; Products tự reconnect rồi đọc REST snapshot khi không bật lỗi offline.
- Build xong nhưng giao diện cũ: kiểm tra dist được phục vụ, URL manifest và cache trình duyệt.
- Thêm sản phẩm cuối bị 409: đây là conflict tồn kho mong đợi; reset để demo lại.

Kịch bản thao tác từng công tắc và CSS isolation: [HUONG_DAN_DEMO_MULTI_USER_VA_LOI.md](docs/HUONG_DAN_DEMO_MULTI_USER_VA_LOI.md).

## 9. API và contract

| Method | Endpoint | Kết quả chính |
|---|---|---|
| GET | /health | status: ok |
| GET | /api/products?storeId=q1 | products và tồn kho |
| GET | /api/carts/an | items, totalItems, subtotal |
| POST | /api/carts/an/items | thêm sản phẩm; 200 hoặc 409 hết hàng |
| PATCH | /api/carts/an/items/p1 | delta +1/-1 theo storeId |
| DELETE | /api/carts/an/items/p1?storeId=q1 | xóa item và hoàn kho |
| GET | /api/demo/activity | hoạt động trong memory |
| POST | /api/demo/last-item | đặt tồn kho demo còn 1 |
| POST | /api/demo/reset | khôi phục seed |
| WebSocket | /realtime | inventory:updated, activity:created, demo:reset |

Request thêm: `{"productId":"p1","storeId":"q1","userName":"An"}`. Request PATCH: `{"delta":-1,"storeId":"q1","userName":"An"}`. PATCH sai delta hoặc thiếu storeId trả 400. Item không tồn tại trả 404. API dùng giá từ seed, không dùng giá do client gửi.

Envelope frontend và helper nằm tại packages/contracts/src/index.ts. Shell chỉ chấp nhận version 1.0, origin và iframe nguồn hợp lệ. Event chính: remote:ready, store:selected, catalog:set-store, cart:item-requested, cart:add-item, cart:changed, cart:item-rejected. Xem đầy đủ trong tài liệu kiến trúc.

## 10. Báo cáo và bàn giao

Sửa REPORT.md rồi chạy:

```bash
npm run report:html
```

REPORT.html được tạo từ cùng nguồn, có mục lục, bảng và định dạng in; mở được offline. Báo cáo phân tích lựa chọn thực tế và phương án thay thế, gồm iframe, stack, data, REST/WebSocket, documentation, logging và triển khai.

Khi tự đóng gói, giữ apps/, packages/, data/, docs/, scripts/, tests/, README.md, REPORT.md, REPORT.html, package.json, package-lock.json và .gitignore. Loại node_modules/, dist/, .git/ và ZIP cũ. Đặt tên theo `<STTNhom>-<Block01>-MSSV...zip`, dùng thông tin nhóm và mã Block được giảng viên xác nhận. Nhóm tự tạo ZIP khi nội dung đã hoàn thiện.

## 11. Giới hạn

Đây là bản lab: query persona không có authentication, CORS API đang rộng, WebSocket và chaos endpoints chưa có authorization; memory store không hỗ trợ nhiều instance. Không có database, đơn hàng/thanh toán thật, audit log bền vững, ELK hoặc Swagger. Cần bổ sung các cơ chế phù hợp trước khi mở công khai. Bản đồ và khoảng cách chỉ minh họa; benchmark và browser E2E chưa được thực hiện.
