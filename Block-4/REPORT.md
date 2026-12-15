# Báo cáo lựa chọn bảo mật — Block 4

Báo cáo giải thích các cơ chế bảo mật nhóm đã chọn cho kết quả cuối cùng của bài Order API / Inventory Service. Phạm vi là xác thực Browser → Order, xác thực Order → Inventory, quản lý token và credential; lý do lựa chọn được trình bày trong bối cảnh lab hai service.

Các phương án thay thế là đánh giá thiết kế theo phạm vi bài, chưa được nhóm triển khai hoặc benchmark đối đầu. Kết quả thực nghiệm được dẫn từ evidence đã lưu, không phải một lần chạy test mới khi viết báo cáo.

## Luồng bảo mật cuối cùng

```text
Browser — Bearer access JWT → Order API — HMAC(method, path, timestamp, nonce, hash body) → Inventory
```

JWT đại diện người dùng; HMAC đại diện service và ràng buộc request. Hai secret độc lập. Refresh token là credential ngẫu nhiên có trạng thái phía server, không phải access JWT thứ hai.

## Kết quả đã ghi nhận

Evidence lưu tại thời điểm **2026-10-15T05:41:03.183Z**: **27/27 case PASS**. Con số này chỉ phản ánh các case đã viết trong lab, không chứng minh hệ thống đã sẵn sàng production.

| Phạm vi | Kết quả |
| --- | --- |
| Baseline chưa xác thực | Gọi thẳng Inventory không ký nhận 201; reservation 0 → 1. |
| Sau khi ký request | Request hợp lệ nhận 201 và tăng reservation đúng một; thiếu/sai chữ ký, sửa body, timestamp cũ, replay nhận 401. |
| Xác thực người dùng | Login đúng nhận 200; thiếu/sai JWT, alg=none, sai issuer/audience và JWT hết hạn nhận 401. |
| Vòng đời refresh | Rotation nhận 200; reuse, token kế tiếp trong family bị thu hồi và refresh sau logout nhận 401. |
| Policy logout | Access JWT còn hạn vẫn tạo order được (201) sau logout; hết hạn nhận 401. Đây là hành vi đã chọn khi verify offline. |

## 1. Tách xác thực người dùng và xác thực service

**Lựa chọn của nhóm.** Nhóm dùng access JWT cho Browser → Order API và chữ ký request HMAC cho Order API → Inventory. Order kiểm tra người dùng trước, sau đó tự ký lời gọi nội bộ bằng credential của service.

**Vì sao chọn.** Hai chặng có chủ thể khác nhau: JWT đại diện người dùng; chữ ký nội bộ chứng minh bên gọi giữ secret của service và bảo vệ nội dung request. Tách credential giúp Inventory không phải nhận access token của browser để thực hiện nhiệm vụ giữ hàng.

**Phương án khác và lý do chưa chọn.** Nếu chỉ dùng JWT ở Order mà không bảo vệ Inventory, bên gọi vẫn có thể bỏ qua Order để tạo reservation. Nếu chuyển nguyên JWT người dùng sang Inventory, Inventory phải hiểu thêm issuer, audience và quyền của người dùng; một JWT hợp lệ cũng không tự ràng buộc chữ ký với method, path và body của từng request.

**Ảnh hưởng đến kết quả và đánh đổi.** Baseline gọi trực tiếp không ký nhận 201. Khi bật xác thực, cùng loại lời gọi không ký nhận 401; order hợp lệ đi qua cả hai chặng vẫn tạo reservation.

Đối chiếu: [src/order/app.js](src/order/app.js), [src/inventory/app.js](src/inventory/app.js).

## 2. HMAC-SHA256 cho request nội bộ

**Lựa chọn của nhóm.** Nhóm chọn HMAC-SHA256 với shared secret riêng INTERNAL_HMAC_SECRET; dùng crypto.createHmac và so sánh chữ ký bằng timingSafeEqual khi hai giá trị có cùng độ dài.

**Vì sao chọn.** Phù hợp phạm vi hai service của lab, không cần quản lý cặp private/public key. Inventory tự tính chữ ký từ request nhận được để phát hiện sửa dữ liệu. Nhóm dùng primitive sẵn có thay vì tự viết thuật toán mật mã.

**Phương án khác và lý do chưa chọn.** API key tĩnh chỉ kiểm tra người gọi biết key, không tự bảo vệ toàn vẹn từng body hay chống replay. Ed25519/ES256 tách quyền ký và xác minh tốt hơn: Inventory chỉ giữ public key; đổi lại cần quản lý keypair, kid và phân phối public key. Nhóm chưa triển khai phương án bất đối xứng trong bản cuối.

**Ảnh hưởng đến kết quả và đánh đổi.** Request sai chữ ký hoặc sửa body sau khi ký nhận 401. Đánh đổi của HMAC: Inventory cũng có khả năng ký; lộ shared secret cho phép giả danh Order. Bản này chỉ hỗ trợ một secret, đổi khóa cần phối hợp cấu hình và restart; rotation nhiều khóa với kid chưa có.

Đối chiếu: [src/shared/signing.js](src/shared/signing.js), [So sánh cách ký](docs/signing-comparison.md).

## 3. Ký method, path và hash body thực gửi

**Lựa chọn của nhóm.** Chuỗi chuẩn hóa gồm 5 dòng UTF-8, phân cách LF, không LF cuối: METHOD, PATH, TIMESTAMP, NONCE, SHA256_HEX(BODY_RAW). HMAC bao phủ toàn bộ chuỗi này.

**Vì sao chọn.** Method và path ràng buộc chữ ký với thao tác/endpoint; hash body ràng buộc với dữ liệu đặt hàng; timestamp và nonce hỗ trợ xác định độ mới và phát hiện phát lại. Hai bên có cùng định nghĩa để tái tính chữ ký.

**Phương án khác và lý do chưa chọn.** Chỉ ký body sẽ không ràng buộc chữ ký với method/path. Parse rồi serialize lại JSON có thể làm khác thứ tự thuộc tính hoặc khoảng trắng; chuẩn hóa JSON là một phương án khác nhưng cần thêm quy tắc thống nhất. Nhóm chọn hash bytes JSON thực gửi để giảm quy tắc phải duy trì.

**Ảnh hưởng đến kết quả và đánh đổi.** Test sửa quantity sau khi ký bị từ chối. Hai JSON cùng ý nghĩa nhưng khác biểu diễn sẽ có chữ ký khác. Endpoint lab không dùng query và chữ ký hiện chưa bao phủ query; đây không phải đặc tả ký tổng quát cho mọi API.

Đối chiếu: [Định nghĩa và ví dụ tính](docs/canonical-signing.md), [Ví dụ HMAC công khai](reports/hmac-example.json).

## 4. Timestamp ±60 giây kết hợp nonce 120 giây

**Lựa chọn của nhóm.** Inventory chỉ nhận timestamp trong ±60 giây quanh đồng hồ verifier; lưu nonce đã xác minh trong RAM ít nhất 120 giây theo cấu hình lab mặc định.

**Vì sao chọn.** Timestamp giới hạn tuổi request, đồng thời cho phép lệch đồng hồ nhỏ. Nonce chặn request đã được nhận bị gửi lại khi timestamp vẫn nằm trong cửa sổ hợp lệ. TTL 120 giây bao phủ khoảng còn hiệu lực tối đa của một request có timestamp phía tương lai trong cửa sổ ±60 giây.

**Phương án khác và lý do chưa chọn.** Chỉ timestamp vẫn cho replay trong cửa sổ. Chỉ nonce mà không giới hạn tuổi request cần chính sách lưu lịch sử dài hơn để xử lý request cũ. Redis/DB chia sẻ nonce phù hợp nhiều instance nhưng thêm thành phần vận hành; nhóm dùng RAM cho một Inventory instance của lab.

**Ảnh hưởng đến kết quả và đánh đổi.** Request hợp lệ tạo một reservation; replay đúng request đó nhận 401 và không tăng reservation; timestamp ngoài cửa sổ nhận 401. Restart làm mất nonce, nhiều instance không chia sẻ lịch sử; cần đồng bộ giờ và thao tác ghi nonce nguyên tử nếu mở rộng.

Đối chiếu: [src/inventory/app.js](src/inventory/app.js), [Kết quả test](reports/test-evidence.md).

## 5. Bcrypt cho mật khẩu, không lưu mật khẩu rõ

**Lựa chọn của nhóm.** User lab có password hash tạo bằng bcrypt qua library, cost 12; lúc đăng nhập dùng bcrypt.compare.

**Vì sao chọn.** Mật khẩu do con người chọn cần hàm băm mật khẩu có chi phí tính toán và salt để làm việc dò mật khẩu từ hash tốn công hơn. Cost 12 là cấu hình đã chọn trong lab, chưa phải kết quả tối ưu bằng benchmark.

**Phương án khác và lý do chưa chọn.** Lưu plaintext làm lộ ngay mật khẩu khi store bị đọc. SHA-256 thuần tính quá nhanh cho bài toán băm mật khẩu. Argon2id cũng được đề cho phép; nhóm chọn bcrypt để hoàn thành cùng luồng seed/verify hiện có, chưa triển khai hoặc đo so sánh Argon2id.

**Ảnh hưởng đến kết quả và đánh đổi.** Sai mật khẩu và user không tồn tại cùng nhận 401 với response invalid credentials, giảm khác biệt thông tin trả ra. Chưa có rate limiting login và chưa kiểm chứng cân bằng thời gian phản hồi giữa hai trường hợp; không khẳng định đã chống toàn bộ user enumeration hay brute force.

Đối chiếu: [src/order/auth-store.js](src/order/auth-store.js), [src/order/app.js](src/order/app.js).

## 6. JWT HS256, whitelist thuật toán và kiểm tra claims

**Lựa chọn của nhóm.** Nhóm dùng jsonwebtoken để cấp/xác minh access JWT bằng HS256 với JWT_SECRET riêng; token có sub, iss, aud, exp. Middleware chỉ cho HS256 và kiểm issuer, audience, expiry trước khi dùng sub.

**Vì sao chọn.** Order vừa cấp vừa xác minh token trong phạm vi lab, nên secret đối xứng riêng đáp ứng luồng này. Dùng library tránh tự viết định dạng và phép ký JWT. Whitelist thuật toán và kiểm claims giới hạn token được chấp nhận theo đúng nguồn phát và bên nhận.

**Phương án khác và lý do chưa chọn.** Chỉ decode JWT không xác minh được tính xác thực của claims. Chỉ kiểm chữ ký nhưng bỏ issuer/audience có thể nhận token ngoài ngữ cảnh dự kiến. JWT bất đối xứng hữu ích khi nhiều service cần verify mà không được cấp quyền ký, nhưng yêu cầu quản lý và phân phối khóa. Session ID phía server hỗ trợ quản lý thu hồi tập trung nhưng cần tra store theo request.

**Ảnh hưởng đến kết quả và đánh đổi.** Các case thiếu token, sai chữ ký, alg=none, sai issuer, sai audience và hết hạn đều ghi nhận 401. JWT_SECRET tách khỏi HMAC secret nội bộ để không dùng chung credential cho hai mục đích; bảo mật vẫn phụ thuộc việc giữ kín từng secret.

Đối chiếu: [src/order/app.js](src/order/app.js), [src/shared/config.js](src/shared/config.js).

## 7. Access token 120 giây và xác minh offline

**Lựa chọn của nhóm.** Access JWT mặc định sống 120 giây; API xác minh offline. Logout thu hồi refresh family nhưng không lập denylist cho access JWT đã cấp.

**Vì sao chọn.** Token ngắn hạn giới hạn khoảng còn dùng được của access token bị đánh cắp; xác minh offline không cần tra session store cho mỗi order. Đây là đánh đổi giữa khả năng thu hồi ngay và lượng trạng thái/truy vấn phải duy trì.

**Phương án khác và lý do chưa chọn.** Access token dài hạn giảm nhu cầu refresh nhưng kéo dài thời gian token bị đánh cắp còn hiệu lực. Denylist, introspection hoặc kiểm session có thể thu hồi sớm hơn nhưng cần store dùng chung và xử lý phụ thuộc đó. Chưa có phương án này trong bản lab.

**Ảnh hưởng đến kết quả và đánh đổi.** Access JWT còn hạn sau logout vẫn tạo order được; sau exp nhận 401. Test expiry cấp token thật bằng hook TTL 2 giây rồi chờ hết hạn, không đổi giờ hệ thống. TTL ngắn tăng nhu cầu refresh; UI hiện refresh qua nút thao tác, chưa tự điều phối refresh.

Đối chiếu: [Policy logout](docs/token-policy.md), [test/evidence-suite.js](test/evidence-suite.js).

## 8. Refresh token ngẫu nhiên và chỉ lưu SHA-256 hash

**Lựa chọn của nhóm.** Refresh token là chuỗi ngẫu nhiên từ crypto.randomBytes(32), mã hóa Base64URL; store chỉ lưu SHA-256 hash với family_id, expires_at, revoked_at và replaced_by.

**Vì sao chọn.** Refresh token được xử lý như credential có trạng thái phía server, không cần nhúng claims. Lưu hash tránh giữ nguyên token có thể dùng trực tiếp trong file dữ liệu. Token có entropy cao do máy sinh nên dùng SHA-256 để tra cứu; khác với mật khẩu do người dùng chọn.

**Phương án khác và lý do chưa chọn.** Lưu refresh token rõ khiến việc đọc store có thể cung cấp credential dùng ngay. Dùng refresh JWT vẫn cần trạng thái server nếu muốn rotation, phát hiện reuse và thu hồi family, nên không loại bỏ nhu cầu store trong thiết kế này. Bcrypt làm việc tra cứu token phức tạp hơn mà nhóm không cần cho token ngẫu nhiên 256-bit.

**Ảnh hưởng đến kết quả và đánh đổi.** Store không giữ refresh token nguyên giá trị. Hash trong store không thay thế được token gốc khi gọi refresh; nhưng lộ token ở client hoặc trên đường truyền vẫn có thể dẫn tới chiếm phiên. Hash-only không mã hóa toàn bộ metadata của store.

Đối chiếu: [src/order/auth-store.js](src/order/auth-store.js), [src/shared/signing.js](src/shared/signing.js).

## 9. Refresh rotation, reuse detection và thu hồi family

**Lựa chọn của nhóm.** Mỗi lần refresh thành công cấp access token và refresh token mới, đánh dấu token cũ đã dùng. Dùng lại token bị thu hồi làm thu hồi cả family; logout thu hồi family hiện tại.

**Vì sao chọn.** Nếu token cũ tiếp tục xuất hiện sau rotation, nhóm coi đó là dấu hiệu reuse và vô hiệu hóa cả chuỗi thay thế để chặn việc tiếp tục dùng phiên bằng token mới trong family đó.

**Phương án khác và lý do chưa chọn.** Refresh token tái sử dụng nhiều lần đơn giản hơn nhưng token bị đánh cắp có thể tiếp tục làm mới phiên tới khi hết hạn/thu hồi. Chỉ từ chối token cũ mà vẫn giữ token kế tiếp không chặn được bên đã giữ token kế tiếp. Grace period có thể giảm lỗi refresh đồng thời nhưng cần quy tắc phân biệt retry hợp lệ và reuse rõ ràng; chưa triển khai.

**Ảnh hưởng đến kết quả và đánh đổi.** Evidence có refresh rotation 200, reuse token A 401 và token B cùng family bị từ chối; refresh sau logout cũng 401. Hai refresh đồng thời có thể thu hồi cả phiên hợp lệ. Store JSON chưa bảo đảm transaction/crash-safety; cần cập nhật nguyên tử và phối hợp refresh phía client khi mở rộng.

Đối chiếu: [src/order/auth-store.js](src/order/auth-store.js), [Kết quả test refresh](reports/test-evidence.md).

## 10. Access token trong memory và refresh cookie HttpOnly

**Lựa chọn của nhóm.** UI giữ access token trong biến JavaScript; refresh token nằm trong cookie HttpOnly, SameSite=Strict, path /. Secure bật khi NODE_ENV=production; logout xóa cookie và access token của UI.

**Vì sao chọn.** Memory tránh lưu access token bền vững trong localStorage. HttpOnly ngăn JavaScript đọc trực tiếp refresh cookie; SameSite=Strict hạn chế browser gửi cookie trong ngữ cảnh khác site.

**Phương án khác và lý do chưa chọn.** LocalStorage tiện khi tải lại trang nhưng JavaScript trong origin đọc được, kể cả mã XSS. Cookie do browser tự gửi cần chú ý CSRF và thiết kế cùng site/khác site. Lưu token hoàn toàn phía server là phương án khác nhưng cần session và quản lý trạng thái tương ứng.

**Ảnh hưởng đến kết quả và đánh đổi.** Reload làm mất access token trong memory; UI chưa tự khôi phục bằng refresh. HttpOnly không ngăn XSS thực hiện request thay người dùng. Lab dùng HTTP local nên cookie không luôn có Secure; triển khai thực cần HTTPS và đánh giá CSRF/XSS theo môi trường, không coi các cờ cookie là bảo vệ toàn diện.

Đối chiếu: [public/index.html](public/index.html), [src/order/app.js](src/order/app.js).

## 11. Secret qua môi trường và giới hạn của HTTP local

**Lựa chọn của nhóm.** Sinh hai secret độc lập bằng crypto.randomBytes, nạp qua biến môi trường hoặc .env bằng dotenv; không hardcode secret runtime trong mã nguồn. Script không in secret và không ghi đè .env có sẵn.

**Vì sao chọn.** Tách cấu hình nhạy cảm khỏi code và cho phép mỗi môi trường dùng credential riêng. Hai secret độc lập tránh dùng cùng khóa cho xác thực service và JWT. Public fixture trong ví dụ HMAC chỉ phục vụ tính lại phép ký.

**Phương án khác và lý do chưa chọn.** Hardcode hoặc đưa secret vào repo làm credential đi cùng bản sao mã nguồn. Secret manager hỗ trợ quản lý tập trung và vòng đời credential nhưng thêm hạ tầng; chưa dùng trong lab. HTTPS/mTLS có thể bổ sung bảo vệ đường truyền; HMAC trên HTTP không thay thế chức năng mã hóa của TLS.

**Ảnh hưởng đến kết quả và đánh đổi.** .env được gitignore, .env.example chỉ có placeholder; khi đóng gói thủ công vẫn phải loại .env. Secret đọc lúc startup nên đổi secret cần restart. HTTP local chưa bảo vệ bí mật token trước nghe lén; báo cáo không khẳng định đã triển khai TLS, mTLS, secret manager hay rotation không gián đoạn.

Đối chiếu: [scripts/generate-env.js](scripts/generate-env.js), [src/shared/config.js](src/shared/config.js), [Hướng dẫn nạp khóa](README.md).

## 12. Lỗi chung cho client, lý do chi tiết trong log và evidence đã che token

**Lựa chọn của nhóm.** Inventory trả 401 unauthenticated chung cho lỗi xác thực nội bộ; Order trả lỗi JWT chung. Server ghi nguyên nhân cụ thể; script test thu log và che credential trước khi ghi evidence.

**Vì sao chọn.** Client nhận mã lỗi đủ để biết yêu cầu không được chấp nhận; nhóm vẫn có log để giải thích lỗi timestamp, nonce, chữ ký và JWT. Evidence giữ request, status, thời gian và exp phục vụ kiểm chứng mà không cần nộp token nguyên giá trị.

**Phương án khác và lý do chưa chọn.** Trả toàn bộ nguyên nhân xác thực cho client giúp debug nhanh nhưng tăng thông tin lộ ra ngoài. Không ghi log thì khó phân biệt nguyên nhân từ chối. Log tập trung hỗ trợ tra cứu giữa nhiều instance nhưng cần hạ tầng thu thập/lưu trữ; nhóm dùng console của hai tiến trình và evidence file cho lab.

**Ảnh hưởng đến kết quả và đánh đổi.** Bộ test đọc stdout/stderr của tiến trình thật và yêu cầu case từ chối có log, reservation không tăng. Evidence che authorization, cookie, password và access token. Đây là log phục vụ lab, chưa có audit log tập trung hay kiểm thử chống mọi kiểu lộ dữ liệu nhạy cảm.

Đối chiếu: [test/evidence-suite.js](test/evidence-suite.js), [Evidence đã che credential](reports/test-evidence.json).

## Ranh giới của kết quả cuối cùng

Bản nộp đã chọn HMAC và thực hiện thêm refresh rotation/logout. Chưa triển khai Ed25519/ES256, kid/key rotation, TLS/mTLS, nonce dùng chung giữa nhiều instance, denylist access token, rate limiting login hoặc store refresh có transaction. Nonce chống phát lại cùng request đã ký; chưa có idempotency key để bảo đảm một thao tác đặt hàng chỉ thực hiện một lần khi client retry bằng request mới.

Các hướng cải thiện trong báo cáo là đề xuất cho giai đoạn tiếp theo, không được tính vào chức năng đã hoàn thành. Demo baseline chỉ dùng local với DEMO_CONTROLS=true; sau demo phải bật lại xác thực và tắt điều khiển demo.

## Tài liệu và minh chứng

- [Kế hoạch của nhóm](PLAN.md)
- [Bảng trade-off chi tiết](docs/trade-offs.md)
- [Định nghĩa chuỗi ký](docs/canonical-signing.md)
- [Policy token/logout](docs/token-policy.md)
- [Bảng kết quả test](reports/test-evidence.md)
- [Request/response và log đã che credential](reports/test-evidence.json)
- [Evidence baseline](reports/baseline-evidence.json)
- [Hướng dẫn chạy lại](README.md)
