# Thư viện đã chạy và cấu trúc

| Thành phần | Phiên bản đã kiểm chứng | Công dụng |
|---|---|---|
| Node.js | 22.16.0 | Runtime, crypto, fetch |
| Express | 4.22.3 | HTTP API và static UI |
| bcrypt | 5.1.1 | Băm mật khẩu, cost 12 |
| jsonwebtoken | 9.0.3 | Ký/xác minh JWT |
| cookie-parser | 1.4.7 | Đọc refresh cookie |
| dotenv | 18.0.8 | Nạp `.env` |

`package-lock.json` chốt phiên bản; dùng `npm ci` để tái lập. Nguồn: `src/order/`, `src/inventory/`, `src/shared/`; UI: `public/index.html`; test hiện hành: `test/evidence-suite.js`; lệnh test vào qua `test/bootstrap.js`. `test/run-integration.js` là script cũ, không còn được `npm test` sử dụng.
