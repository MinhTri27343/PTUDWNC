# Block 6: Authorization và Access Control

## Mục tiêu

Sau block này, sinh viên có thể:

1. Phân biệt authentication, OAuth2 scope và quyền truy cập tài nguyên trong ứng dụng.
2. Giải thích ACL, RBAC, ABAC, ReBAC và chọn mô hình phù hợp với một yêu cầu cụ thể.
3. Phát hiện và sửa lỗi IDOR/BOLA trong API có xác thực.
4. Thiết kế chính sách truy cập dựa trên principal, action, resource và context.
5. Đặt kiểm tra quyền tại server hoặc business layer, bảo vệ các đường truy cập API và service.
6. Viết automated tests chứng minh cả trường hợp được phép và bị từ chối.

## Phạm vi kiến thức

### 1. Authentication và authorization

- Authentication xác định người gọi.
- OAuth2 scope giới hạn quyền được cấp cho client/token; không mặc nhiên cho phép truy cập mọi object tương ứng.
- Application authorization kiểm tra principal có quyền thực hiện action trên resource cụ thể hay không.
- Ý nghĩa của 401, 403 và 404 trong API.
- Nguyên tắc deny by default và least privilege.

### 2. Các mô hình Access Control

| Mô hình | Cách xác định quyền | Ví dụ |
| --- | --- | --- |
| ACL | Danh sách principal và quyền trên từng resource | Chia sẻ một tài liệu cho Alice đọc, Bob sửa |
| RBAC | Permission gắn với role | Viewer, Member, Project Owner |
| ABAC | Thuộc tính của principal, resource và context | Member được sửa task được giao khi task chưa đóng |
| ReBAC | Quan hệ giữa principal và resource | User là member của project chứa task |

- Resource ownership là một quan hệ hoặc điều kiện trong chính sách.
- Mô hình có thể kết hợp; role không thay thế điều kiện sở hữu hay tenant boundary.
- Không xây dựng policy engine tổng quát trong block này.

### 3. Broken Access Control

- IDOR/BOLA: đổi object ID để truy cập dữ liệu không được phép.
- Broken Function Level Authorization: gọi chức năng vượt quyền.
- Horizontal privilege escalation và vertical privilege escalation.
- Giới hạn của kiểm tra quyền ở giao diện.
- Regression test phải tái hiện lỗi trước khi sửa và chứng minh hành vi sau khi sửa.

### 4. Authorization Architecture và Trust Boundaries

- Quyết định truy cập: `allow(subject, action, resource, context)`.
- Policy Enforcement Point (PEP): nơi chặn thao tác.
- Policy Decision Point (PDP): nơi đánh giá chính sách.
- Enforcement tại API, service và business capability; tránh chính sách mâu thuẫn giữa các entry point.
- Không tin `userId`, `role`, `tenantId` do client tự khai.
- Khi số lượng resource và quan hệ chia sẻ tăng: tính nhất quán của policy, hiệu năng truy vấn, cache và thu hồi quyền.
- OPA, Casbin và OpenFGA chỉ là hướng tìm hiểu thêm, không yêu cầu cài đặt.

## Bài thực hành: Task Management API

### Bối cảnh

Ứng dụng có sẵn đăng nhập và xác thực request. Sinh viên không xây lại JWT hoặc OAuth2. Dữ liệu mẫu gồm:

- Project Alpha: Alice là Owner, Bob là Member; có task A1, A2.
- Project Beta: Charlie là Owner; có task B1, B2.
- Starter có API `GET /tasks/:id` chỉ kiểm tra token, không kiểm tra quyền trên task.
- Có thể mở rộng API với `PATCH /tasks/:id`, `DELETE /projects/:id` và quản lý thành viên.

### Các phiên bản nâng cấp

**V1. Sửa IDOR/BOLA**

- Dùng token của Alice đọc task B1, ghi nhận response có dữ liệu không được phép.
- Viết automated test tái hiện lỗi.
- Bổ sung object-level authorization tại server.
- Chứng minh Alice vẫn đọc được A1 nhưng không đọc được B1.

**V2. Thêm RBAC theo project**

- Định nghĩa Viewer, Member, Project Owner.
- Viết permission matrix cho read, edit, delete và quản lý thành viên.
- Enforce role trong phạm vi project; không sử dụng role do request body tự khai.
- Kiểm tra mỗi quyền bằng cả positive và negative tests.

**V3. Kết hợp ReBAC và ABAC**

- Task có assignee và trạng thái Open hoặc Closed.
- Member chỉ sửa task được assign khi task chưa đóng.
- Quyết định truy cập phải kiểm tra quan hệ member của project, assignee và trạng thái task.
- Viết tests cho task thuộc project khác, task chưa được assign và task đã đóng.

**V4. Tenant boundary (mở rộng)**

- Thêm hai tenant với project và user tương ứng.
- Admin của tenant Alpha không có quyền truy cập dữ liệu tenant Beta.
- Kiểm tra đường gọi API trực tiếp và thử giả mạo `tenantId` hoặc `role`.

### Yêu cầu kiểm chứng

| Tình huống | Kết quả mong đợi |
| --- | --- |
| Anonymous đọc task | 401 |
| Alice đọc A1 | 200 |
| Alice đọc B1 | 403 hoặc 404, không lộ nội dung |
| Charlie đọc B1 | 200 |
| Member sửa task không được assign | Từ chối |
| Member sửa task đã đóng | Từ chối |
| Caller tự gửi `role=Admin` | Không tăng quyền |
| Admin tenant Alpha truy cập tenant Beta | Từ chối |

Cần kiểm tra cả request hợp lệ và không hợp lệ. Không coi việc mọi request đều bị từ chối là một bản sửa đúng.

## Tổ chức 120 phút

| Thời gian | Nội dung | Hoạt động của sinh viên |
| --- | --- | --- |
| 0-10 phút | Authentication, OAuth2 scope và application authorization; 401/403/404 | Phân tích tình huống token hợp lệ nhưng truy cập trái phép |
| 10-25 phút | IDOR/BOLA, ACL và RBAC | Thử request đổi ID, dự đoán và kiểm tra kết quả |
| 25-40 phút | ABAC, ReBAC, trust boundaries, PEP/PDP | So sánh các policy trên cùng Task API |
| 40-45 phút | Giao bài thực hành | Viết policy matrix và test oracle |
| 45-60 phút | V1 | Reproduce IDOR, tạo failing test, sửa và kiểm tra |
| 60-75 phút | V2 | Thêm project roles và permission tests |
| 75-90 phút | V3 | Thêm điều kiện assignee, membership, task status |
| 90-100 phút | V4 nếu còn thời gian | Kiểm tra tenant isolation |
| 100-115 phút | Demo và phản biện | Trình bày test trước/sau, cho nhóm khác thử gọi API |
| 115-120 phút | Tổng kết | Giải thích vị trí enforcement và trade-off chính sách |

Trong 55 phút thực hành, V1-V3 là ưu tiên. V4 là nội dung mở rộng.

## Bài nộp

- Bảng chính sách quyền của các vai trò và tài nguyên.
- Automated tests cho request được phép và bị từ chối.
- Evidence IDOR trước khi sửa, kết quả test sau khi sửa.
- Code diff thể hiện nơi áp dụng authorization.
- Giải thích lựa chọn ACL, RBAC, ABAC hoặc ReBAC; các trường hợp chưa được kiểm tra.

## Câu hỏi kết thúc

1. Token có scope `tasks:read` có đủ để Alice đọc task B1 không? Vì sao?
2. Khi dùng role Member, hệ thống còn cần kiểm tra dữ liệu nào trước khi cho sửa task?
3. Vì sao ẩn nút Delete trên giao diện không ngăn được request trực tiếp?
4. Với hàng triệu tài liệu chia sẻ qua nhiều nhóm, policy nên được tổ chức như thế nào để tránh khác biệt giữa các API?
