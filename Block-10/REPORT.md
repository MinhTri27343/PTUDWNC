# ShopLite — Báo cáo lựa chọn kỹ thuật

Ngày hoàn thiện: 26/11/2026. Phạm vi: bài thực hành micro frontend, dữ liệu nhiều người dùng, realtime và mô phỏng lỗi.


## 1. Kết quả cuối cùng

Nhóm xây dựng ShopLite: một màn hình mua sắm được ghép tại runtime từ React Map, Vue Products và Svelte Cart. Shell TypeScript tạo layout, tải manifest URL và chuyển message giữa các remote. Demo API Node.js cung cấp REST, lưu giỏ hàng theo persona và phát WebSocket khi tồn kho thay đổi.

Người dùng An và Bình có giỏ riêng, dùng chung tồn kho theo cửa hàng. Thêm vào giỏ giữ hàng; giảm/xóa trả hàng về đúng cửa hàng. Checkout chỉ minh họa giao diện, chưa tạo đơn hoặc thanh toán. Mục tiêu là chứng minh ranh giới ứng dụng, contract, lỗi từng vùng và dữ liệu dùng chung.

```text
Trình duyệt An / Bình
  Shell TypeScript + Vite
    iframe -> React Map     -> store:selected
    iframe -> Vue Products  -> đọc tồn kho, yêu cầu thêm hàng
    iframe -> Svelte Cart   -> cập nhật giỏ qua REST
  Shell định tuyến message qua postMessage
                |
  Node.js Demo API :5180 -- REST + WebSocket
                |
  Memory: inventory theo cửa hàng + cart theo user + activity
                |
  data/products.json + data/inventory.json (seed lúc khởi động)
```

Mã nguồn được tổ chức trong `apps/` và `packages/`; dữ liệu bàn giao ở `data/`; hướng dẫn triển khai ở `README.md`; báo cáo có cả Markdown và HTML cùng nội dung.

## 2. Chọn micro frontend và ranh giới nghiệp vụ

| Phương án | Lợi ích | Bất lợi trong mục tiêu bài thực hành | Quyết định |
|---|---|---|---|
| Một SPA chia module | Ít cấu hình, một runtime, dễ tích hợp | Không minh họa rõ phát hành và lỗi của ứng dụng độc lập | Không chọn cho bài này; phù hợp cửa hàng nhỏ thực tế |
| Tách theo nghiệp vụ cửa hàng, sản phẩm, giỏ hàng | Mỗi phần sở hữu UI/state và build riêng | Tăng chi phí contract, phối hợp và kiểm thử | Chọn |
| Tách từng nút/form thành remote | Tái sử dụng UI nhỏ | Giao tiếp quá vụn, một nghiệp vụ phụ thuộc nhiều remote | Không chọn |

Quy mô ShopLite chưa tạo nhu cầu kinh doanh bắt buộc dùng micro frontend. Nhóm chọn kiến trúc này để thực hành quyền sở hữu, nhiều công nghệ UI, cô lập và triển khai độc lập. Mỗi app có build output riêng; hạ tầng CI/CD và hosting độc lập chưa được triển khai.

## 3. Stack giao diện, ngôn ngữ và tổ chức mã

| Lựa chọn | Phương án cân nhắc | Vì sao chọn | Đánh đổi |
|---|---|---|---|
| React Map, Vue Products, Svelte Cart | Cùng dùng React hoặc Vue | Minh họa khả năng ghép ba công nghệ qua contract trung lập | Phải tải ba framework và duy trì ba cách viết UI |
| Shell TypeScript thuần | Shell React/Vue | Công việc chính là quản lý iframe, manifest và message; chưa cần thêm UI runtime | DOM thủ công khó mở rộng khi Shell phức tạp |
| TypeScript | JavaScript thuần | Kiểm tra kiểu khi build và thống nhất contract | Không thay thế kiểm tra payload lúc chạy |
| Vite | Cấu hình Webpack thủ công | Cấu hình ngắn, hỗ trợ từng framework và tạo static assets riêng | Tích hợp Federation nếu cần sẽ phải cấu hình bổ sung |
| npm workspaces | Nhiều repository hoặc Nx/Turborepo | Một lần cài dependency, dễ chạy demo và dùng package contract nội bộ | Monorepo không tự tạo pipeline phát hành riêng; chưa có build cache chuyên dụng |

Việc gán React cho Map không thể hiện React tốt hơn Vue/Svelte về bản đồ. Map hiện dùng CSS và danh sách cửa hàng mẫu, chưa tích hợp nhà cung cấp bản đồ hoặc định vị thực tế.

## 4. Ghép giao diện bằng iframe

| Cách ghép | Điểm phù hợp | Bất lợi so với mục tiêu ShopLite |
|---|---|---|
| iframe | Mỗi remote có document, CSS và global JS riêng; ghép URL lúc chạy | Khó đồng bộ chiều cao, focus, routing và trải nghiệm một trang |
| Module Federation | Tải module runtime, có thể chia sẻ dependency | Các remote chạy chung môi trường trang; cần adapter lifecycle cho ba framework và kiểm soát CSS |
| Web Components | Giao diện custom element trung lập, có thể dùng Shadow DOM | Cần bổ sung loader, lifecycle và cách phân phối remote |
| Build-time package | Tích hợp và kiểm tra kiểu đơn giản | Đổi package cần build lại Shell |
| Server-side composition | Thuận lợi HTML ban đầu, SSR/SEO | Cần server/edge ghép fragment, xử lý timeout/cache và hydration |

Nhóm chọn iframe để quan sát rõ ranh giới DOM/CSS/JavaScript và lỗi từng vùng. Nhược điểm được chấp nhận trong phạm vi lab. Chuyển sang Federation chỉ có lợi khi cần layout một document hoặc chia sẻ thư viện giữa nhiều remote cùng framework; chưa có số đo để kết luận cách nào nhanh hơn.

Shell đọc `apps/shell/public/remotes.json`. Mỗi remote nhận `shellOrigin`, `apiUrl`, `user` và `userName` qua query string. Manifest cho phép đổi địa chỉ remote mà không sửa logic định tuyến.

## 5. Giao tiếp, contract và dependency

| Quyết định | Phương án thay thế | Lý do chọn | Giới hạn |
|---|---|---|---|
| postMessage qua Shell | Gọi trực tiếp remote hoặc dùng global store | Hoạt động giữa các iframe khác origin, Shell kiểm soát tuyến message | Cần kiểm tra nguồn và dữ liệu; receiver chưa sẵn sàng có thể bỏ lỡ message |
| Envelope có version, source, type, traceId, timestamp | Object tự do | Nhận diện sự kiện và từ chối contract không tương thích | Version contract không phải version release; traceId chưa đi xuyên REST/WebSocket |
| DTO thuần trước khi gửi | Truyền Vue reactive object | Tránh DataCloneError vì Proxy không qua được structured clone | Cần chuyển đổi và kiểm thử DTO |
| Package contracts lúc build | Shared runtime singleton | Thống nhất kiểu/helper mà không chia sẻ state giữa iframe | Sửa package cần build lại app bị ảnh hưởng |
| Framework riêng từng iframe | Shared dependency runtime | Giữ độc lập công nghệ và nâng cấp | Tăng tổng dung lượng tải |

Shell kiểm tra contract version `1.0`, `event.origin` và `event.source` tương ứng iframe. Remote dùng targetOrigin cụ thể và kiểm tra origin/version/source trong envelope của Shell. Runtime validation hiện còn cơ bản; chưa triển khai Zod/JSON Schema. Không coi TypeScript là cơ chế xác thực dữ liệu bên ngoài.

## 6. Backend và dữ liệu

| Lựa chọn | Phương án cân nhắc | Lý do chọn | Đánh đổi |
|---|---|---|---|
| Node.js HTTP + TypeScript + ws | Spring Boot, NestJS hoặc Express | API nhỏ, dùng chung ngôn ngữ với frontend, ít cấu hình cho lab | Router, validation và xử lý lỗi viết thủ công; framework đầy đủ sẽ thuận lợi khi nghiệp vụ lớn |
| Memory store và JSON seed | PostgreSQL/MySQL | Không cần dựng DB, dễ reset và tái lập demo | Restart mất state; không hỗ trợ nhiều API instance |
| Backend sở hữu cart/inventory | localStorage hoặc state frontend | Hai trình duyệt dùng chung tồn kho, backend quyết định thao tác thành công | Phụ thuộc API; phải xử lý lỗi mạng |
| Khóa item theo sản phẩm và cửa hàng | Chỉ khóa theo productId | Cùng sản phẩm mua ở hai nơi vẫn hoàn đúng kho | API sửa/xóa cần chỉ rõ storeId |

Spring Boot không bị loại vì chất lượng; các lớp cấu hình, JVM và hệ sinh thái Java chưa cần thiết cho API demo này. Nếu chuyển thành hệ thống thật, nhóm cần đánh giá lại database, transaction, authentication và framework backend theo năng lực vận hành.

Dữ liệu nộp gồm 3 cửa hàng, 6 sản phẩm và 15 bản ghi tồn kho. Cart và activity ban đầu rỗng. Dữ liệu do nhóm tạo cho demo; ảnh dùng emoji, khoảng cách là minh họa. API đọc JSON khi khởi động; reset nạp lại snapshot seed đã đọc. Không cần import SQL. Chi tiết schema và cách reset nằm ở `data/README.md`.

## 7. REST, realtime và tính đúng đắn tồn kho

| Quyết định | Phương án khác | Vì sao chọn | Đánh đổi |
|---|---|---|---|
| REST cho command, WebSocket cho notification | Polling, SSE hoặc mọi command qua WebSocket | HTTP phản hồi kết quả 200/409/500 rõ ràng; socket phát thay đổi đến user khác | Hai kênh cần được quản lý; SSE cũng phù hợp cho một chiều nhưng chưa triển khai |
| Snapshot REST sau reconnect | Chỉ chờ event mới | Bù trạng thái bị bỏ lỡ khi mất kết nối | Thêm request |
| Giữ hàng ngay khi thêm cart | Trừ kho tại checkout | Dễ quan sát tranh sản phẩm cuối và hoàn kho | Chưa có TTL; giỏ bị bỏ quên vẫn giữ hàng |
| Cập nhật cart sau API xác nhận | Optimistic UI | Dễ giữ trạng thái đúng khi hết hàng hoặc API 500 | Người dùng phải chờ request |

Trong một tiến trình Node.js, kiểm tra và trừ kho chạy đồng bộ sau khi đọc request body, không có await giữa hai bước. Hai request tranh đơn vị cuối được xử lý lần lượt: một thành công, một nhận 409, tồn kho bằng 0. Đây không phải transaction database; nhiều process cần atomic update/transaction ở DB.

PATCH chỉ chấp nhận delta bằng 1 hoặc -1. Item trong cart được nhận diện bằng cặp storeId/productId, UI dùng cùng cặp làm key. Xóa hoặc giảm trả tồn kho về cửa hàng đã giữ hàng, kể cả khi user đã chuyển sang cửa hàng khác.

## 8. Documentation và logging

| Hạng mục | Lựa chọn hiện tại | Phương án khác và lý do chưa chọn | Giới hạn |
|---|---|---|---|
| Hướng dẫn vận hành | README và kịch bản demo Markdown | Wiki riêng tăng nơi phải cập nhật và không nằm trọn trong ZIP | Cần cập nhật cùng code |
| Báo cáo | REPORT.md và HTML sinh từ cùng nguồn | Viết hai bản thủ công dễ lệch nội dung | Renderer chỉ hỗ trợ cú pháp dùng trong báo cáo |
| API documentation | Bảng endpoint, request mẫu và mô tả response | Swagger/OpenAPI hữu ích cho schema và thử request, nhưng chưa tích hợp cho API demo nhỏ | Chưa có spec kiểm tra tự động; có thể bổ sung khi mở rộng |
| Logging kỹ thuật | console ở API và trạng thái lỗi trong UI | ELK hoặc Loki/Grafana cần thêm dịch vụ thu thập, lưu trữ và vận hành | Chưa có log tập trung, retention hoặc truy vết xuyên hệ thống |
| Activity feed | Danh sách hoạt động trong memory, phát WebSocket | Audit log bền vững cần storage và quyền truy cập | Chỉ là hoạt động demo, không thay thế audit log hoặc logging kỹ thuật |

Nhóm không tuyên bố đã dùng Swagger hay ELK. Trong phạm vi lab, ưu tiên khả năng giải nén và chạy trên máy người chấm. Khi vận hành thật cần structured log, correlation ID xuyên API, thu thập tập trung và chính sách lưu log.

## 9. Ranh giới lỗi và phục hồi

| Kịch bản | Cơ chế thực tế | Kết quả |
|---|---|---|
| Products chậm | Middleware dev trì hoãn HTML 5 giây | Shell giữ loading khi remote chưa ready |
| Cart unavailable | Server dev Cart trả HTTP 503 ngay tại port 5176 | Shell không nhận ready, hiển thị fallback sau 8 giây |
| Cart runtime crash | Throw/catch có chủ đích trong Cart, render lỗi nội bộ | Phần Cart hiện lỗi; Map/Products vẫn hoạt động |
| Contract 2.0 | Products gửi message sai version | Shell từ chối và báo toast |
| Payload sai | Thiếu ID, giá âm | Cart từ chối trước khi gọi API |
| API 500 | Header X-Demo-Fail | Cart giữ state đã xác nhận; thêm/đổi số lượng hiển thị lỗi |
| Mất WebSocket | Products đóng socket, đánh dấu stale | Khi kết nối lại, đọc REST snapshot |
| CSS global | Stylesheet thật trong Cart; tùy chọn nạp cùng stylesheet vào Shell | CSS bị giới hạn theo document; nạp vào Shell minh họa rủi ro cùng DOM |

Shell có handler remote:error nhưng công tắc Cart crash hiện không phát sự kiện này. Fallback nội bộ không chứng minh có cơ chế bắt mọi exception. Middleware mô phỏng lỗi chỉ tồn tại ở Vite dev server; preview bản build dùng để kiểm tra luồng mua hàng cơ bản, không dùng cho Chaos Control Center.

Nhóm chọn fallback từng panel thay vì chặn toàn trang. Tự động retry mọi thao tác ghi chưa được dùng vì response mất sau khi backend đã ghi có thể gây thêm trùng; production cần idempotency key.

## 10. Build, triển khai và rollback

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run preview
```

Preview khởi chạy API đã biên dịch và bốn frontend dist tại port 5173–5176; API ở 5180. Đây là bước kiểm tra bản build trên máy local, không phải production server.

Triển khai lab lên máy chủ cần phục vụ riêng bốn thư mục dist, giữ API cùng data và dependencies, rồi cấu hình remotes.json theo các URL thực tế. HTTPS phải đi cùng WSS; reverse proxy API phải hỗ trợ WebSocket upgrade. Hướng dẫn chi tiết và giới hạn an toàn nằm trong README.

| Cách phát hành | Vì sao cân nhắc | Quyết định |
|---|---|---|
| Phát hành toàn bộ cùng lúc | Ít tổ hợp version | Thuận tiện cho lần dựng demo đầu |
| Phát hành riêng remote bằng URL bất biến | Đổi Cart không cần phát hành Map/Products | Hướng thiết kế, chưa có pipeline thực tế |
| Đổi manifest về release cũ | Khôi phục frontend nhanh | Cần giữ assets cũ, kiểm soát cache và tải lại trang |

Manifest hiện nằm trong public của Shell; hosting phát hành nguyên gói có thể yêu cầu phát hành lại Shell khi đổi manifest. Rollback frontend không rollback dữ liệu backend. Chưa có CI/CD, release registry, đo SLO hoặc rollback tự động.

## 11. Kiểm chứng và giới hạn kết quả

Các lệnh kiểm tra và kết quả thực thi được ghi trong `docs/VALIDATION.md`. Bộ kiểm thử API khởi tạo tiến trình riêng ở port ngẫu nhiên, dùng seed thật, kiểm tra cart riêng, hoàn kho hai cửa hàng, delta sai, cửa hàng không bán sản phẩm, tranh đơn vị cuối và reset. Hai test hiện có ở Products kiểm tra DTO từ Vue Proxy qua structured clone và message sai version.

Build/typecheck xác nhận mã biên dịch được; các test API/DTO không thay thế kiểm thử trình duyệt toàn bộ iframe flow. Kịch bản multi-user, mất mạng và CSS có hướng dẫn thao tác trong docs; chưa có automated browser E2E hoặc benchmark tải thực tế.

Giới hạn: persona query string không phải authentication; API CORS rộng; WebSocket/chaos endpoints chưa được phân quyền; state không bền vững; map và checkout là minh họa; validation còn cơ bản. Bản hiện tại phù hợp lab, chưa được công nhận đủ điều kiện vận hành công khai.

## 12. Hồ sơ bàn giao và tên gói

| Thành phần | Vị trí |
|---|---|
| Mã nguồn và cấu hình tái lập dependency | apps/, packages/, package.json, package-lock.json |
| Dữ liệu và hướng dẫn khởi tạo | data/ |
| Hướng dẫn triển khai | README.md |
| Giải thích lựa chọn cuối cùng | REPORT.md và REPORT.html |
| Kiến trúc, kịch bản và bằng chứng kiểm tra | docs/ |
| Script sinh HTML từ Markdown | scripts/ |
| Kiểm thử hồi quy API | tests/ |

Quy ước đề bài: `<STTNhom>-<Block01>-MSSV...zip`. Nhóm tự đóng gói sau khi hoàn thiện nội dung và thay STT, mã Block, từng MSSV bằng thông tin chính thức. Khi đóng gói nên loại node_modules, dist, .git và các ZIP cũ. Người nhận cài dependency từ lockfile và build lại theo README.

## 13. Tài liệu tham chiếu

- [Tài liệu Vite](https://vite.dev/guide/): build và phục vụ ứng dụng frontend.
- [Module Federation của Webpack](https://webpack.js.org/concepts/module-federation/): phương án ghép module runtime được so sánh.
- [window.postMessage trên MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage): giao tiếp giữa các document và kiểm tra origin.
- [Node.js HTTP](https://nodejs.org/api/http.html): nền tảng Demo API.
- [Thư viện ws](https://github.com/websockets/ws): triển khai WebSocket trong API.

Các liên kết hỗ trợ người đọc tra cứu; lựa chọn và giới hạn trong báo cáo được đối chiếu trực tiếp với mã nguồn bàn giao.
