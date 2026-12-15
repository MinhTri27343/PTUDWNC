# Block 4 — Hướng dẫn chạy lại

Hai REST service: Order API và Inventory Service. Chạy các lệnh dưới đây tại thư mục chứa `package.json`.

## Chạy

Môi trường đã chạy kiểm chứng: Node.js **22.16.0**, npm 11.7.0. Từ thư mục chứa `package.json`:

```powershell
npm ci
npm run keys:generate
npm start
```

`keys:generate` sinh hai secret 256-bit bằng `crypto.randomBytes`, ghi `.env` cục bộ, không in giá trị và không ghi đè file đã có. Nếu đã có `.env`, giữ file hiện có và thay mọi placeholder bằng secret lab của bạn. `dotenv` tự nạp `.env` từ thư mục đang chạy; biến đã có trong môi trường được ưu tiên. `.env` đã bị Git bỏ qua. Không gửi secret vào prompt hoặc bài nộp.

Cũng có thể nạp trực tiếp qua PowerShell (hai lệnh sinh độc lập):

```powershell
$env:INTERNAL_HMAC_SECRET = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"
$env:JWT_SECRET = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"
npm start
```

`npm start` chạy Inventory ở cổng 3001 và Order ở cổng 3000. Mở **http://localhost:3000**. User lab là `demo` / `demo-password` (chỉ dùng cho dữ liệu giả). Dừng bằng Ctrl+C.

Để dùng nút baseline và các nút thử tấn công trong UI, đặt `DEMO_CONTROLS=true` trong `.env`, rồi khởi động lại hai service. Các route điều khiển chỉ nhận kết nối loopback. Sau khi demo, bật lại bảo vệ và đặt `DEMO_CONTROLS=false`; giá trị mặc định khi sinh file là false. Đây là công cụ lab, không triển khai công khai.

## Test/evidence

```powershell
npm run test:integration
```

Script sinh secret ngẫu nhiên riêng cho hai tiến trình test; không dùng secret thật từ `.env`. Test dùng cổng 3300/3301 và refresh store trong thư mục tạm của hệ điều hành, không đụng dữ liệu phiên UI. Cần để hai cổng này trống. `DEMO_CONTROLS` luôn tắt trong bộ test này. Exit code khác 0 khi sai status, request từ chối làm tăng reservation, thiếu rejection log hoặc service lỗi.

Evidence sinh lại sau mỗi lần chạy (kể cả FAIL):

- [Bảng kết quả](reports/test-evidence.md): status, log thực, reservation trước/sau, JWT `exp`.
- [Request/response đầy đủ đã che token](reports/test-evidence.json): kèm thời điểm UTC và phiên bản thư viện.
- JWT hết hạn dùng cấu hình `ACCESS_TTL_SECONDS=2`, login lấy token thật rồi đợi qua `exp`; không đổi giờ hệ thống. Cấu hình app bình thường vẫn là 120 giây.

Để tạo evidence baseline riêng theo đúng đề bài, chạy `npm run demo:baseline`. Script ghi `reports/baseline-evidence.json`: số reservation trước/sau khi gọi thẳng Inventory lúc chưa xác thực, và các thành phần của một lời gọi Order → Inventory hợp lệ đã được ký.

Script baseline dùng `.env`/biến môi trường đã chuẩn bị, cổng riêng 3200/3201, refresh store tạm; in số reservation trước/sau trong console và kiểm tra sau khi bật chữ ký: valid tăng đúng một, unsigned 401 không tăng. Không chạy đồng thời nhiều bản của cùng script.

## Chạy ví dụ chữ ký

```powershell
npm run example:hmac
```

Lệnh dùng test vector công khai, ghi kết quả vào `reports/hmac-example.json`; không dùng secret trong `.env`.

## Tài liệu bài nộp

Các phần giải thích, policy, trade-off và danh sách sản phẩm nộp nằm tại [docs/submission-checklist.md](docs/submission-checklist.md).
