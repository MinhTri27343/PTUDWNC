# Kiến trúc hệ thống ShopLite Micro Frontend

> Phiên bản tài liệu: 3.0  
> Contract frontend hiện tại: 1.0  
> Phạm vi: micro frontend, multi-user, realtime và failure scenarios

Tài liệu này mô tả đúng phiên bản ShopLite hiện tại. Kịch bản thao tác từng bước nằm tại [HUONG_DAN_DEMO_MULTI_USER_VA_LOI.md](HUONG_DAN_DEMO_MULTI_USER_VA_LOI.md).

Trình tự trình bày theo outline môn học:

1. Khi nào tách.
2. Năm cách ghép.
3. Contract giữa Shell và remote.
4. Shared dependency.
5. Ranh giới lỗi.
6. Deploy và rollback.
7. Ghép ShopLite.


## 1. Khi nào tách

ShopLite minh họa một màn hình bán hàng được ghép từ ba ứng dụng frontend độc lập:

- **React Map:** chọn cửa hàng.
- **Vue Products:** đọc tồn kho chung, tìm kiếm và chọn sản phẩm.
- **Svelte Cart:** quản lý giỏ hàng riêng của từng người dùng.
- **TypeScript Shell:** tạo layout, tải remote và định tuyến message.
- **Node.js Demo API:** giữ state nhiều người dùng và phát sự kiện realtime.

Ba framework được dùng để làm rõ tính độc lập công nghệ. Bản chất của micro frontend vẫn là ranh giới nghiệp vụ, quyền sở hữu, contract, khả năng deploy và rollback độc lập.

### So sánh quyết định tách

| Phương án | Lợi ích | Đánh đổi | Lựa chọn cho ShopLite |
|---|---|---|---|
| Một SPA chia module | Dễ phát triển, ít cấu hình và một pipeline | Thay một module vẫn phát hành chung ứng dụng | Phù hợp nếu chỉ cần làm cửa hàng nhỏ thực tế |
| Micro frontend theo nghiệp vụ | Từng nhóm sở hữu và phát hành phần của mình | Tăng chi phí contract, tích hợp, kiểm thử và vận hành | Được chọn để thực hành yêu cầu môn học |
| Tách theo loại UI như mọi nút/mọi form | Có thể tập trung quản lý UI | Một nghiệp vụ phải phối hợp nhiều remote; giao tiếp quá vụn | Không chọn |

ShopLite tách theo **cửa hàng – sản phẩm – giỏ hàng**, vì mỗi phần có nghiệp vụ và state tương đối rõ. Quy mô demo hiện tại chưa tự tạo nhu cầu kinh doanh phải dùng micro frontend; đây là lựa chọn phục vụ học tập. Khi triển khai thực tế, chỉ nên tách nếu lợi ích sở hữu và phát hành độc lập bù được chi phí phối hợp.

## 2. Năm cách ghép

### So sánh năm cách ghép

| Cách ghép | Cách hoạt động | Đặc trưng và ưu điểm | Hạn chế chính | Khi phù hợp |
|---|---|---|---|---|
| **Server-side composition** | Server hoặc edge ghép các HTML fragment trước khi trả trang | Có thể tách nguồn fragment; thuận lợi cho SSR, SEO và nội dung ban đầu | Phải xử lý timeout/cache ở server; CSS và JavaScript vẫn cần phối hợp khi ghép vào cùng trang | Website nội dung, thương mại điện tử cần SSR |
| **Build-time packages** | Các phần được phát hành thành package rồi import khi build Shell | Tích hợp đơn giản; kiểm tra kiểu và dependency ngay lúc build | Cập nhật package cần build/deploy lại Shell; không độc lập ở runtime | Nhóm nhỏ, module ổn định, ưu tiên đơn giản |
| **Module Federation** | Host tải module JavaScript do remote expose tại runtime | Build/deploy riêng; có thể chia sẻ dependency và render trong cùng trang | Cần quản lý version, CSS, lifecycle và lỗi trong môi trường JS chung | Nhiều nhóm cần UI liền mạch và tái sử dụng module |
| **Web Components** | Ghép qua custom element, nhận dữ liệu bằng property/attribute và phát DOM event | Contract trung lập framework; Shadow DOM có thể cô lập DOM/CSS | Không tự cung cấp remote loader hay deploy độc lập; cần xử lý lifecycle và dependency | Ghép component từ nhiều framework hoặc tái sử dụng trên nhiều website |
| **iframe** | Shell nhúng một trang web riêng vào mỗi vùng màn hình | Document và global JS riêng; CSS tách biệt; remote có thể deploy riêng | Giao tiếp qua message; khó phối hợp chiều cao, routing, focus và trải nghiệm liền mạch | Remote khác công nghệ, cần cô lập mạnh; ShopLite hiện tại |

**Lưu ý:** deploy độc lập còn phụ thuộc cách phân phối và version hóa remote. Web Components là chuẩn đóng gói component, còn Module Federation là cơ chế tải/chia sẻ module; hai cách này có thể kết hợp. Ghép chung DOM không tự tạo ranh giới lỗi như iframe.

### Cách ghép được chọn: iframe runtime composition

Hệ thống ghép các remote ở runtime bằng `iframe`.

**So sánh lựa chọn:** build-time package đơn giản nhưng cần build lại Shell; Federation cho phép tải code vào cùng trang; Web Components đưa ra giao diện custom element; server-side composition ghép HTML ở server. ShopLite chọn iframe vì dễ quan sát ranh giới DOM/CSS/JavaScript giữa ba framework. Đổi lại, chiều cao, focus, routing và giao tiếp phải được phối hợp riêng. Bảng năm cách ghép và phân tích Federation trong mục 2 trình bày chi tiết.

Shell đọc `apps/shell/public/remotes.json`:

```json
{
  "map": "http://localhost:5174",
  "products": "http://localhost:5175",
  "cart": "http://localhost:5176",
  "api": "http://localhost:5180"
}
```

Shell truyền context cần thiết cho mỗi iframe qua query string:

```text
?shellOrigin=http://localhost:5173
&apiUrl=http://localhost:5180
&user=an
&userName=An
```

Các giá trị này chỉ phục vụ demo. `user=an` không phải cơ chế authentication production.

#### Quá trình khởi động

```mermaid
sequenceDiagram
    actor User as Người dùng
    participant Shell
    participant Manifest as remotes.json
    participant Map
    participant Products
    participant Cart
    participant API

    User->>Shell: Mở /?user=an
    Shell->>Manifest: Đọc URL runtime
    par Tạo ba iframe
        Shell->>Map: shellOrigin + user
        Shell->>Products: shellOrigin + user + apiUrl
        Shell->>Cart: shellOrigin + user + apiUrl
    end
    Products->>API: GET products
    Products->>API: Mở WebSocket
    Cart->>API: GET cart/an
    Map-->>Shell: remote:ready
    Products-->>Shell: remote:ready
    Cart-->>Shell: remote:ready
```

Nếu một remote không gửi `remote:ready` trong 8 giây, Shell hiển thị fallback riêng cho panel đó.

### So sánh sâu với Module Federation

#### Khác biệt cốt lõi

Hiện tại Shell tải **một trang web hoàn chỉnh** cho mỗi remote bằng iframe. Nếu dùng Module Federation, host sẽ tải **module JavaScript được remote expose** ở runtime rồi chạy module đó trong trang của host. Webpack mô tả cơ chế expose/consume module giữa các build độc lập và tải remote bất đồng bộ trong [tài liệu Module Federation](https://webpack.js.org/concepts/module-federation/).

Các phần bên dưới phân tích phương án áp dụng vào ShopLite; đây là thiết kế đề xuất, chưa được triển khai trong repository.

```mermaid
flowchart TB
    subgraph Current[ShopLite hiện tại: iframe]
        S1[Shell document] --> F1[iframe document: React Map]
        S1 --> F2[iframe document: Vue Products]
        S1 --> F3[iframe document: Svelte Cart]
    end
    subgraph Proposed[Phương án Module Federation]
        S2[Shell document] --> Loader[Runtime loader]
        Loader --> M1[Map module mount vào div]
        Loader --> M2[Products module mount vào div]
        Loader --> M3[Cart module mount vào div]
    end
```

#### Bảng so sánh trong ShopLite

| Tiêu chí | iframe hiện tại | Phương án Module Federation |
|---|---|---|
| Đơn vị tải | HTML document của remote | Module JavaScript do remote expose |
| DOM | Mỗi iframe có document riêng | Các remote mount vào vùng DOM trong trang host |
| CSS | Tự tách theo document | Cần CSS Modules, prefix hoặc Shadow DOM để hạn chế xung đột |
| JavaScript | Mỗi iframe có global environment riêng | Code remote chạy cùng môi trường trang host |
| Contract | Message envelope qua `postMessage` | Có thể dùng `mount/unmount`, callback hoặc event bus có version |
| Dữ liệu Vue reactive | Phải chuyển thành plain data để qua structured clone | Có thể truyền reference, nhưng nên giữ DTO thuần để giảm coupling |
| Shared dependency | Mỗi remote tải framework của mình | Có thể cấu hình thư viện chung; cần quản lý phiên bản tương thích |
| Nhiều framework | Tách biệt tự nhiên qua iframe | Cần adapter mount cho React, Vue và Svelte |
| Error boundary | Fallback theo iframe, timeout ready | Catch lỗi tải module và boundary theo framework/lifecycle |
| Mức cô lập | Tốt cho DOM/CSS/global JS; vẫn dùng tài nguyên của trình duyệt | Không có ranh giới document riêng; global side effect có thể ảnh hưởng host |
| Responsive | Phải xử lý kích thước iframe | Layout chung dễ co giãn theo nội dung |
| Routing và focus | Phải phối hợp giữa các document | Dễ thống nhất hơn, nhưng cần quy định quyền sở hữu route |
| Deploy | Deploy HTML/assets riêng, cập nhật URL manifest | Deploy remote entry/chunks riêng, cập nhật cấu hình runtime |
| Rollback | Đổi URL về trang remote phiên bản trước | Đổi remote version và kiểm soát cache entry/chunks/shared runtime |
| Build hiện tại | Vite cho từng frontend | Phải bổ sung Federation integration tương thích với build tool |

Module Federation cung cấp các tùy chọn chia sẻ dependency như `shared`, `singleton` và `requiredVersion`; cách cấu hình được mô tả trong [ModuleFederationPlugin](https://webpack.js.org/plugins/module-federation-plugin/). Cơ chế này không tự hợp nhất React, Vue và Svelte thành một framework.

#### Contract nếu chuyển sang Module Federation

Vì ShopLite dùng ba framework, Shell nên nhận một interface trung lập thay vì import Vue/Svelte component như React component. Ví dụ contract đề xuất:

```ts
interface RemoteContext {
  userId: string;
  apiUrl: string;
  emit(type: string, payload: unknown): void;
}

interface MountedRemote {
  update(context: Partial<RemoteContext>): void;
  unmount(): void;
}

interface RemoteModule {
  contractVersion: "1.0";
  mount(element: HTMLElement, context: RemoteContext): MountedRemote;
}
```

Shell tải module, kiểm tra `contractVersion` rồi gọi `mount`. Remote tự dùng React/Vue/Svelte để render. Khi remount hoặc rời trang, Shell gọi `unmount` để remote dọn listener, socket và component tree.

Luồng thêm hàng có thể giữ nguyên tên sự kiện, nhưng callback/event bus thay cho `postMessage`:

```text
Products emit cart:item-requested
→ Shell route tới Cart
→ Cart gọi REST
→ Demo API xác nhận và cập nhật inventory
→ WebSocket thông báo cho các user khác
```

Demo API, cart theo session và xử lý tranh chấp tồn kho vẫn cần giữ nguyên. Module Federation giải quyết việc ghép code UI; state nhiều người dùng vẫn cần backend làm nguồn dữ liệu chuẩn.

#### Shared dependency và hiệu năng

Trong ShopLite, mỗi framework chỉ phục vụ một remote nên chuyển sang Federation chưa chắc giảm đáng kể dung lượng: vẫn cần React, Vue và Svelte. Cơ hội giảm trùng lặp rõ hơn khi nhiều remote cùng dùng React hoặc cùng một thư viện lớn.

Đề xuất chỉ chia sẻ dependency ổn định thực sự dùng chung. Contract có thể tiếp tục là package build-time như hiện tại. Cần đo bundle, thời gian tải và chi phí runtime trước khi kết luận phương án nào nhanh hơn.

#### Lỗi và rollback khác nhau thế nào?

Với iframe, lỗi CSS/global của Cart thường được giữ trong document Cart. Với Federation, Cart chạy trong trang Shell nên phải kiểm soát global CSS, global event và cleanup. React error boundary cũng không tự bắt mọi lỗi bất đồng bộ hoặc lỗi của Vue/Svelte; mỗi adapter phải báo lỗi qua contract riêng.

Với cả hai phương án, deploy độc lập vẫn phụ thuộc contract tương thích. Đối với Federation, cần giữ remote entry và chunk của cùng phiên bản, tránh xóa assets cũ khi tab đang mở còn dùng chúng. Đổi manifest chỉ bảo đảm phiên tải tiếp theo dùng bản mới/cũ; module hoặc shared dependency đã chạy trong trang không tự bị thay thế an toàn. Demo rollback nên tải lại trang sau khi đổi version.

#### Khi nào nên chọn từng phương án?

Giữ iframe khi mục tiêu là quan sát rõ ranh giới ứng dụng, công nghệ khác nhau, contract message và lỗi từng vùng như bài học hiện tại.

Cân nhắc Federation khi ShopLite cần layout một document, navigation/focus liền mạch, tái sử dụng module hoặc chia sẻ dependency giữa nhiều remote cùng framework. Trước khi chuyển cần chuẩn hóa lifecycle adapter, CSS isolation, contract test và remote versioning.

Lộ trình thử nghiệm phù hợp là chuyển một remote trước, giữ Demo API và nghiệp vụ nguyên vẹn, so sánh hành vi load/error/rollback, sau đó mới quyết định chuyển các remote còn lại.

## 3. Contract giữa Shell và remote

### Các kênh giao tiếp và dữ liệu

Hệ thống không dùng một global store chung. Dữ liệu đi qua ba kênh có vai trò khác nhau.

#### `postMessage`: giao tiếp Shell và remote

`window.postMessage` được dùng cho dữ liệu điều phối giao diện:

```mermaid
flowchart LR
    Map -->|store:selected| Shell
    Shell -->|catalog:set-store| Products
    Shell -->|catalog:set-store| Cart
    Products -->|cart:item-requested| Shell
    Shell -->|cart:add-item| Cart
    Cart -->|cart:changed| Shell
```

Các remote không import component, không truy cập DOM và không gọi hàm của nhau.

Message envelope:

```ts
type ShopLiteMessage = {
  version: "1.0";
  source: "shell" | "map" | "products" | "cart";
  type: string;
  payload: unknown;
  traceId: string;
  timestamp: number;
};
```

Shell chỉ chấp nhận message khi:

- Contract version là `1.0`.
- `event.origin` khớp origin remote trong manifest.
- `event.source` đúng `iframe.contentWindow`.
- `source` trong message đúng remote gửi.

#### REST: command và state có xác nhận

REST được dùng khi thao tác cần backend xác nhận:

| Method | Endpoint | Chức năng |
|---|---|---|
| `GET` | `/api/products?storeId=q1` | Đọc sản phẩm và tồn kho |
| `GET` | `/api/carts/:sessionId` | Đọc cart riêng |
| `POST` | `/api/carts/:sessionId/items` | Thêm sản phẩm và trừ tồn kho |
| `PATCH` | `/api/carts/:sessionId/items/:id` | Tăng hoặc giảm quantity |
| `DELETE` | `/api/carts/:sessionId/items/:id` | Xóa item và hoàn tồn kho |
| `GET` | `/api/demo/activity` | Đọc activity feed |
| `POST` | `/api/demo/last-item` | Đặt một sản phẩm còn 1 |
| `POST` | `/api/demo/reset` | Reset dữ liệu demo |

Cart chỉ cập nhật state được xác nhận sau khi API trả thành công. Nếu API trả lỗi, Cart giữ state cũ.

#### WebSocket: cập nhật realtime

Products và Shell kết nối tới:

```text
ws://localhost:5180/realtime
```

Các event hiện tại:

| Event | Người nhận | Mục đích |
|---|---|---|
| `inventory:updated` | Products của mọi user | Đồng bộ tồn kho |
| `activity:created` | Shell của mọi user | Cập nhật activity feed |
| `demo:reset` | Products của mọi user | Đọc lại state sau reset |

Khi WebSocket kết nối lại, Products gọi REST để lấy snapshot mới. Cách này tránh phụ thuộc vào các event có thể đã mất trong lúc offline.

### Contract và danh sách sự kiện

#### So sánh cách giao tiếp và quản lý contract

| Quyết định | Phương án khác | Vì sao ShopLite chọn | Đánh đổi/giới hạn |
|---|---|---|---|
| `postMessage` qua Shell | Remote gọi trực tiếp remote hoặc cùng global store | Phù hợp iframe khác origin, Shell kiểm soát tuyến message | Cần kiểm tra nguồn, dữ liệu và readiness; message có thể mất nếu receiver chưa sẵn sàng |
| Message envelope có version | Gửi object tùy ý | Có tên sự kiện, nguồn gửi, version, thời điểm và trace ID nhất quán | Cần duy trì tương thích khi remote phát hành riêng |
| DTO thuần | Truyền object reactive của framework | Dữ liệu qua được structured clone và không phụ thuộc Vue/React/Svelte | Phải chuyển đổi dữ liệu trước khi gửi; từng gặp `DataCloneError` với Vue Proxy |
| TypeScript + kiểm tra runtime cơ bản | Schema runtime đầy đủ | Dễ triển khai trong demo | TypeScript không bảo vệ dữ liệu runtime; Zod/JSON Schema chưa được triển khai |

`version: "1.0"` là version **contract**, không phải version bản deploy. Sửa màu nút không cần tăng version contract. Thay tên event hoặc cấu trúc bắt buộc có thể làm remote cũ không tương thích, cần kế hoạch migration. `traceId` hiện tạo cho từng message; chưa có distributed tracing xuyên toàn bộ REST/WebSocket.

#### Danh sách sự kiện hiện tại

| Event | Nguồn | Đích | Mục đích |
|---|---|---|---|
| `remote:ready` | Remote | Shell | Remote đã sẵn sàng |
| `remote:error` | Remote | Shell | Báo runtime error |
| `store:selected` | Map | Shell | Chọn cửa hàng |
| `catalog:set-store` | Shell | Products, Cart | Đồng bộ store context |
| `catalog:refresh` | Shell | Products | Đọc lại tồn kho |
| `cart:item-requested` | Products | Shell | Yêu cầu chuyển sản phẩm tới Cart |
| `cart:add-item` | Shell | Cart | Cart bắt đầu command REST |
| `cart:changed` | Cart | Shell | Cập nhật badge |
| `cart:item-rejected` | Cart | Shell | Conflict, payload hoặc API error |
| `connection:changed` | Products | Shell | Trạng thái WebSocket |
| `demo:set-faults` | Shell | Products, Cart | Điều khiển failure scenario |
| `demo:reset` | Shell | Cart | Đọc lại cart sau reset |

`@shoplite/contracts` được chia sẻ ở thời điểm phát triển/build. React, Vue và Svelte không chia sẻ UI runtime.

### Quyền sở hữu state

| State | Chủ sở hữu chuẩn | Phạm vi |
|---|---|---|
| Cửa hàng đang chọn | Map của từng browser | Riêng từng người dùng |
| Tìm kiếm và category filter | Products của từng browser | Riêng từng người dùng |
| Danh sách sản phẩm seed | Demo API | Dùng chung |
| Tồn kho theo cửa hàng | Demo API | Dùng chung |
| Cart của An | Demo API, key `an` | Riêng session An |
| Cart của Bình | Demo API, key `binh` | Riêng session Bình |
| Tổng tiền hiển thị | Cart tính từ state API trả về | Riêng từng user |
| Remote ready/error | Shell | Riêng từng browser |
| Activity feed | Demo API | Dùng chung |

Frontend có thể giữ bản sao để render nhưng Demo API là nguồn dữ liệu chuẩn cho cart và inventory.

### Bảo mật giao tiếp

#### Hiện đã áp dụng

- `postMessage` dùng `targetOrigin` cụ thể.
- Shell kiểm tra `event.origin` và `event.source`.
- Kiểm tra message envelope và contract version.
- Iframe dùng sandbox `allow-scripts allow-same-origin`.
- Cart kiểm tra payload cơ bản trước khi gọi API.

#### Chỉ phù hợp cho demo

- API dùng CORS `*`.
- Persona lấy từ query string và không được xác thực.
- WebSocket không có authorization.
- Chaos endpoints không có quyền truy cập.
- State lưu trong memory.

#### Production cần bổ sung

- Authentication và authorization thực.
- Cookie an toàn hoặc token ngắn hạn với scope tối thiểu.
- CORS allowlist, HTTPS và Content Security Policy.
- Schema validation đầy đủ bằng Zod/JSON Schema.
- Database transaction cho inventory.
- Rate limit, audit log và bảo vệ chaos endpoints.
- WebSocket authorization và phân vùng tenant/user.

## 4. Shared dependency

### Các phương án chia sẻ dependency

| Phương án | Lợi ích | Hạn chế | Quyết định |
|---|---|---|---|
| Mỗi remote đóng gói framework riêng | Tự chọn/nâng cấp phiên bản và cô lập runtime | Tăng tổng dung lượng tải | Chọn cho React/Vue/Svelte trong iframe |
| Shared dependency tại runtime | Có thể giảm trùng thư viện khi nhiều remote dùng chung | Cần thỏa thuận version và xử lý singleton; không tự chia sẻ qua các iframe | Chưa dùng; có thể đánh giá nếu chuyển Federation |
| Shared package tại build-time | Thống nhất kiểu, tên event và helper | Cập nhật package không tự cập nhật remote đã deploy | Chọn cho `@shoplite/contracts` |
| Shared global store | Đọc/ghi state thuận tiện trong cùng JS context | Coupling cao và không giải quyết state nhiều người dùng | Không chọn |

Chỉ đưa kiểu và helper ổn định vào package chung. Giỏ hàng và inventory không được đưa vào package như một store dùng chung; Demo API sở hữu chúng để hai trình duyệt có thể thấy cùng nguồn dữ liệu.

### Nguyên tắc áp dụng trong ShopLite

Package `@shoplite/contracts` được dùng khi phát triển/build để thống nhất kiểu và helper. Mỗi remote đóng gói UI framework riêng; không chia sẻ runtime xuyên iframe. Cập nhật package chung cần kiểm tra và build lại các bên bị ảnh hưởng, không bắt buộc phát hành lại mọi remote nếu contract vẫn tương thích.

## 5. Ranh giới lỗi

### Chiến lược cô lập và phục hồi

#### So sánh chiến lược xử lý lỗi

| Phương án | Lợi ích | Đánh đổi | ShopLite áp dụng |
|---|---|---|---|
| Lỗi một phần thì chặn toàn trang | Dễ bảo đảm người dùng chỉ thấy trạng thái đầy đủ | Một remote lỗi làm mất mọi chức năng | Không chọn làm chiến lược chính |
| Fallback riêng mỗi panel | Map/Products vẫn dùng được khi Cart lỗi | Luồng mua hàng có thể không hoàn thành | Chọn với iframe, ready timeout và retry |
| Tự retry mọi thao tác ghi | Giảm thao tác thử lại | Có thể thêm trùng nếu server đã ghi nhưng response bị mất | Chưa tự retry command; production cần idempotency key |
| Reconnect và đọc lại snapshot | Khôi phục dữ liệu sau khi bỏ lỡ event | Thêm REST request | Chọn cho Products WebSocket |

Timeout 8 giây là ngưỡng demo, không phải giá trị tối ưu cho mọi hệ thống. Công tắc Cart crash tạo và bắt lỗi trong Cart rồi render fallback nội bộ, không gửi `remote:error`. Shell có handler cho sự kiện này nhưng chưa có cơ chế tự phát hiện mọi exception. Một lỗi bất đồng bộ không được báo về Shell vẫn cần logging/boundary bổ sung.

#### Phạm vi ảnh hưởng và phục hồi

| Lỗi | Ranh giới | Cách phục hồi |
|---|---|---|
| Remote load failure | iframe/panel | Timeout, fallback, remount |
| Remote runtime error | iframe/panel | Cart demo dùng fallback nội bộ; Shell có handler `remote:error` cho remote chủ động báo lỗi |
| CSS lỗi | iframe | Không rò sang Shell/remote khác |
| Contract mismatch | Shell router | Bỏ message, thông báo lỗi |
| Invalid payload | Cart boundary | Không gọi backend |
| API 500 | Cart operation | Giữ state đã xác nhận, retry |
| WebSocket disconnect | Products realtime | Stale warning, reconnect, REST snapshot |
| Inventory conflict | Demo API | HTTP 409, refresh catalog |
| Manifest failure | Shell bootstrap | Ba panel báo lỗi cấu hình |

Iframe cô lập lỗi kỹ thuật tốt nhưng không loại bỏ phụ thuộc nghiệp vụ. Khi Cart lỗi, Map và Products vẫn hoạt động nhưng người dùng không thể hoàn thành mua hàng.

### Demo Control Center

Control Center nằm trong Shell và cung cấp các kịch bản:

| Kịch bản | Cách tạo lỗi | Kết quả mong đợi |
|---|---|---|
| Products chậm | Middleware dev trì hoãn HTML 5 giây và Shell remount | Products loading; Map/Cart vẫn chạy |
| Cart không tải | Vite server Cart trả HTTP 503 tại port 5176 | Panel Cart timeout và fallback |
| Cart runtime crash | Gửi `demo:set-faults`, Cart throw/catch lỗi | Cart render fallback nội bộ |
| Contract 2.0 | Products gửi version sai | Shell từ chối và hiển thị toast |
| Payload sai | Product thiếu `id`, giá âm | Cart từ chối trước khi gọi API |
| API 500 | Header `X-Demo-Fail: true` | Cart giữ state cũ và hiển thị lỗi |
| Mất WebSocket | Products chủ động đóng socket | Hiển thị stale; reconnect rồi resync REST |
| Last item | Đặt Cold Brew còn 1 | Demo race condition An/Bình |
| Reset | Gọi `/api/demo/reset` | Xóa carts, phục hồi inventory |

Chaos functionality chỉ dùng để học tập. Không được để các endpoint hoặc header mô phỏng lỗi này trong production công khai.

## 6. Deploy và rollback

### Hiện đã có gì và chưa có gì?

Code có script build riêng, output `dist` riêng và `remotes.json` chọn URL. Chưa có CI/CD, hosting production, kho release cũ, tự tăng release version hoặc thao tác rollback tự động. `npm run dev` và HMR chỉ phục vụ phát triển; lưu code không tạo deployment mới.

Phần dưới mô tả phương án triển khai đề xuất, chưa phải hạ tầng đã vận hành.

### So sánh cách phát hành

| Phương án | Lợi ích | Đánh đổi | Phù hợp ShopLite |
|---|---|---|---|
| Phát hành cả Shell và mọi remote cùng lúc | Ít tổ hợp version cần kiểm tra | Không thể hiện lợi ích deploy độc lập | Dễ cho lần dựng demo đầu |
| Phát hành riêng từng remote | Đổi Cart không phải phát hành Map/Products | Phải kiểm tra contract giữa nhiều version | Hướng thiết kế hiện tại |
| URL riêng từng release + manifest | Chuyển bản rõ ràng, giữ assets cũ dễ | Cần quản lý manifest và cache | Ví dụ minh họa trong tài liệu |
| URL cố định + lịch sử deployment của hosting | Người dùng không thấy version trong URL | Khả năng rollback phụ thuộc hosting/cache | Cũng phù hợp, chưa cấu hình |

Không bắt buộc có `/v1.0/` trong URL. Điều cần quản lý là release nào đang chạy và bản ổn định nào có thể phục hồi. `version` trong message chỉ kiểm tra contract.

Manifest hiện nằm trong `public` của Shell. Nếu hosting yêu cầu phát hành nguyên gói, đổi manifest vẫn cần phát hành gói Shell; muốn cấu hình độc lập phải phục vụ manifest riêng.

### Quy trình deploy và rollback đề xuất

Ví dụ URL production có version bất biến:

```text
https://shop.example.com/
https://map.shop.example.com/v1.2.0/
https://products.shop.example.com/v2.1.0/
https://cart.shop.example.com/v1.5.0/
https://api.shop.example.com/v1/
```

Quy trình remote deployment:

1. Build remote thay đổi.
2. Kiểm tra contract compatibility.
3. Deploy lên URL version mới.
4. Smoke test trực tiếp.
5. Đổi manifest sang URL mới.
6. Theo dõi `remote:ready`, error rate và timeout.

Rollback Cart:

```diff
- "cart": "https://cart.shop.example.com/v1.5.0/"
+ "cart": "https://cart.shop.example.com/v1.4.3/"
```

Rollback frontend không tự rollback dữ liệu backend. Khi thay đổi API hoặc schema, cần backward compatibility hoặc migration strategy riêng.

## 7. Ghép ShopLite

### Kiến trúc tổng thể

```mermaid
flowchart LR
    subgraph A[Trình duyệt User An]
        ShellA[Shell]
        MapA[React Map]
        ProductsA[Vue Products]
        CartA[Svelte Cart]
        ShellA -->|iframe| MapA
        ShellA -->|iframe| ProductsA
        ShellA -->|iframe| CartA
    end

    subgraph B[Trình duyệt User Bình]
        ShellB[Shell]
        MapB[React Map]
        ProductsB[Vue Products]
        CartB[Svelte Cart]
        ShellB -->|iframe| MapB
        ShellB -->|iframe| ProductsB
        ShellB -->|iframe| CartB
    end

    API[Demo API<br/>REST + WebSocket]
    State[(Memory State<br/>Inventory + Carts + Activity)]

    ProductsA <-->|REST + WebSocket| API
    CartA <-->|REST| API
    ShellA <-->|WebSocket| API
    ProductsB <-->|REST + WebSocket| API
    CartB <-->|REST| API
    ShellB <-->|WebSocket| API
    API <--> State
```

Mỗi trình duyệt tải một Shell và ba iframe. Các trình duyệt không giao tiếp trực tiếp với nhau; Demo API là điểm gặp nhau của dữ liệu dùng chung.

### Thành phần, công nghệ và cấu trúc mã

| Thành phần | Công nghệ | Port | Trách nhiệm chính |
|---|---|---:|---|
| Shell | TypeScript + Vite | 5173 | Layout, runtime composition, kiểm tra origin/version, route message, Control Center, activity feed |
| Map remote | React | 5174 | Bản đồ mô phỏng và cửa hàng đang chọn |
| Products remote | Vue | 5175 | Đọc sản phẩm, tồn kho, tìm kiếm, lọc, WebSocket inventory |
| Cart remote | Svelte | 5176 | Cart theo session, gọi API, tính tiền và xử lý conflict |
| Demo API | Node.js + TypeScript + `ws` | 5180 | Inventory chung, cart riêng, atomic update demo, REST và WebSocket |
| Contracts | TypeScript package | Không có server | Kiểu dữ liệu, contract version, event name và helper |

#### Ghép ShopLite: lựa chọn framework và tổ chức mã

| Quyết định | Phương án khác | Lý do chọn hiện tại | Đánh đổi |
|---|---|---|---|
| React Map, Vue Products, Svelte Cart | Cả ba cùng dùng một framework | Minh họa ba công nghệ UI theo yêu cầu bài tập | Tải ba runtime, cần kiến thức bảo trì khác nhau |
| Shell TypeScript thuần | Shell dùng React/Vue | Shell chủ yếu quản lý iframe và message, chưa cần UI framework | Khi Shell phức tạp, thao tác DOM thủ công khó quản lý hơn |
| npm workspaces trong một repo | Mỗi remote một repo | Cài đặt, chạy demo và sửa contract thuận tiện | Một repo không tự bảo đảm deploy độc lập; pipeline vẫn phải tách theo app |
| Node.js API + memory store | Database và backend đầy đủ | Demo concurrency, reset và realtime với ít hạ tầng | Mất state khi restart, không hỗ trợ nhiều API instance |

React không làm bản đồ tốt hơn Vue/Svelte một cách mặc định; việc gán framework cho từng phần chủ yếu phục vụ minh họa. Monorepo cũng không có nghĩa phải phát hành tất cả app cùng lúc.

#### Cấu trúc repository

```text
shoplite-micro-frontends/
├── apps/
│   ├── shell/
│   ├── map-react/
│   ├── products-vue/
│   ├── cart-svelte/
│   └── demo-api/
├── packages/
│   └── contracts/
├── docs/
│   ├── KIEN_TRUC_SHOPLITE_MICRO_FRONTEND.md
│   ├── HUONG_DAN_DEMO_MULTI_USER_VA_LOI.md
│   └── VALIDATION.md
├── data/ (stores.json, products.json, inventory.json, README.md)
├── scripts/ (sinh REPORT.html)
├── tests/ (hồi quy API)
├── REPORT.md
├── REPORT.html
├── package.json
└── README.md
```

### Luồng nghiệp vụ và lựa chọn dữ liệu

#### Chọn cửa hàng

```mermaid
sequenceDiagram
    participant Map
    participant Shell
    participant Products
    participant Cart
    participant API

    Map->>Shell: store:selected(Store)
    Shell->>Products: catalog:set-store(Store)
    Shell->>Cart: catalog:set-store(Store)
    Products->>API: GET products?storeId=...
    API-->>Products: Products + available
```

#### Thêm sản phẩm

```mermaid
sequenceDiagram
    actor User
    participant Products
    participant Shell
    participant Cart
    participant API
    participant Other as Products của user khác

    User->>Products: Bấm +
    Products->>Shell: cart:item-requested
    Shell->>Cart: cart:add-item
    Cart->>API: POST cart items
    API->>API: Kiểm tra và trừ inventory
    API-->>Cart: Cart đã xác nhận
    API-->>Other: inventory:updated
    Cart->>Shell: cart:changed
```

#### Hai người tranh sản phẩm cuối cùng

```mermaid
sequenceDiagram
    participant An
    participant API
    participant Binh as Bình

    par Gần như đồng thời
        An->>API: POST Cold Brew
        Binh->>API: POST Cold Brew
    end
    API-->>An: 200 OK
    API-->>Binh: 409 OUT_OF_STOCK
    API-->>An: inventory:updated = 0
    API-->>Binh: inventory:updated = 0
```

Demo API không cho tồn kho xuống dưới 0. Trong ứng dụng production, kiểm tra này phải được bảo vệ bằng transaction hoặc atomic database update.

#### Xóa hoặc giảm số lượng

Cart gọi `PATCH` hoặc `DELETE`. Demo API hoàn số lượng về đúng cửa hàng được lưu trong `selectedStoreId`, sau đó broadcast `inventory:updated`.

#### Ghép nghiệp vụ: so sánh lựa chọn dữ liệu

| Quyết định | Phương án khác | Lý do chọn | Đánh đổi |
|---|---|---|---|
| Backend sở hữu cart/inventory | Chỉ lưu state ở frontend hoặc localStorage | Hai user cùng kiểm tra được một tồn kho | Cần API hoạt động và xử lý lỗi mạng |
| REST cho command, WebSocket cho notification | Polling hoặc đưa mọi command lên WebSocket | REST trả kết quả 200/409/500 rõ ràng; socket báo thay đổi cho user khác | Cần quản lý hai kênh và resync khi reconnect |
| Giữ hàng khi thêm cart | Chỉ trừ kho lúc checkout | Dễ trình diễn tranh chấp và hoàn kho ngay | Hàng bị giữ nếu user bỏ giỏ; demo chưa có thời hạn giữ hàng |
| UI cập nhật sau xác nhận API | Optimistic UI rồi rollback khi thất bại | Dễ giữ state đúng khi hết hàng/lỗi 500 | Người dùng thấy thời gian chờ request |

Kiểm tra và giảm tồn kho đồng bộ trong một Node.js process đủ cho demo. Khi có nhiều process/server, phải chuyển bảo đảm này xuống transaction hoặc atomic update ở database.

### Chạy và vận hành demo

#### Local development

```bash
npm install
npm run dev
```

Root script chạy năm process: Demo API, Shell, Map, Products và Cart.

Hai persona demo:

```text
http://localhost:5173/?user=an
http://localhost:5173/?user=binh
```

#### Normal multi-user

- Mỗi user có cart riêng.
- Inventory được chia sẻ.
- REST xác nhận command.
- WebSocket đồng bộ inventory và activity.

#### Degraded mode

- Một remote lỗi: chỉ panel đó fallback.
- WebSocket lỗi: Products đánh dấu dữ liệu stale và cho đồng bộ lại.
- API lỗi: Cart giữ state cũ và cho retry.
- Contract sai: Shell từ chối message.
- Out of stock: Cart báo conflict và Shell yêu cầu Products refresh.

#### Independent deployment

Mỗi workspace có thể build riêng:

```bash
npm run build -w @shoplite/products-vue
npm run build -w @shoplite/cart-svelte
npm run build -w @shoplite/demo-api
```

Frontend remote có thể deploy và rollback bằng cách thay URL trong manifest. Demo API có vòng đời deployment riêng nhưng phải giữ tương thích với REST/WebSocket contract đang được frontend sử dụng.

### Các quyết định kiến trúc đã ghi nhận

#### ADR-001: iframe runtime composition

**Trạng thái:** Accepted cho demo học tập.

| Lợi ích | Trade-off |
|---|---|
| Cô lập DOM, CSS và JavaScript mạnh | Mỗi iframe có document/runtime riêng |
| Dễ quan sát independent deployment | Tổng bundle chứa ba framework |
| Contract giữa ứng dụng rõ ràng | Routing, auth và responsive khó hơn |
| Remote lỗi không trực tiếp làm sập phần khác | UX khó liền mạch bằng một DOM |

Xem xét Module Federation hoặc Web Components khi cần một DOM liền mạch, chia sẻ routing sâu hoặc giảm chi phí iframe.

#### ADR-002: REST cho command, WebSocket cho notification

**Trạng thái:** Accepted.

- REST cho phép Cart nhận kết quả thành công, conflict hoặc lỗi rõ ràng.
- WebSocket phân phối thay đổi inventory cho nhiều user.
- Sau reconnect phải dùng REST snapshot vì WebSocket event có thể bị mất.

#### ADR-003: memory store cho Demo API

**Trạng thái:** Accepted cho môi trường học tập, không dành cho production.

Memory store giúp demo đơn giản và reset nhanh. Đổi lại, state mất khi server restart và không hỗ trợ nhiều API instance.

### Giới hạn hiện tại

- Map là mô phỏng, chưa dùng dịch vụ bản đồ thật.
- Demo API không có database; restart làm mất state.
- Query-string persona không phải đăng nhập.
- Checkout không tạo đơn hàng hoặc thanh toán thật.
- Payload validation mới ở mức cơ bản.
- Chưa có automated browser E2E test cho toàn bộ iframe flow.
- Chưa hỗ trợ horizontal scaling hoặc shared cache.

### Kiểm tra và trình diễn

#### Build

```bash
npm run build
```

#### Multi-user

1. Mở An và Bình.
2. Xác nhận cart riêng.
3. Thêm sản phẩm ở An.
4. Xác nhận inventory ở Bình giảm realtime.

#### Race condition

1. Reset dữ liệu.
2. Đặt Cold Brew còn 1.
3. An và Bình cùng thêm.
4. Xác nhận một request 200, một request 409 và inventory bằng 0.

#### Failure scenarios

Thực hiện từng công tắc trong Control Center và xác nhận kết quả theo bảng Control Center tại mục 5.

### Tổng kết kiến trúc

```text
Một màn hình ShopLite
    = Shell ghép và điều phối
    + React Map sở hữu store selection
    + Vue Products hiển thị shared inventory
    + Svelte Cart quản lý cart theo session
    + Demo API là nguồn dữ liệu chuẩn
    + REST xác nhận command
    + WebSocket đồng bộ nhiều người dùng
    + Control Center tạo failure scenarios
```

Kiến trúc hiện tại minh họa cả hai khía cạnh: các micro frontend độc lập về UI/deployment và nhiều người dùng cùng tương tác với state nghiệp vụ dùng chung.
