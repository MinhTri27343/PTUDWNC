/**
 * Tạo lại DB mẫu: xoá DB cũ (kể cả -wal/-shm) rồi seed dữ liệu demo theo ngày hiện tại.
 * Dùng: npm run db:reset            → data/club.db
 *       DB_PATH=/x/y.db npm run db:reset
 * Tắt `npm run dev`/`npm start` trước khi chạy để không ghi đè DB đang mở.
 */
import { mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SqliteStore } from "../src/db/sqlite-store";
import { seedDemoData } from "../src/db/seed";

const here = dirname(fileURLToPath(import.meta.url));
const dbPath = resolve(process.env.DB_PATH ?? resolve(here, "../data/club.db"));
mkdirSync(dirname(dbPath), { recursive: true });
for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(dbPath + suffix, { force: true });

const store = new SqliteStore(dbPath);
const info = seedDemoData(store, new Date());
const users = store.listUsers();
store.close();
console.log(`Đã tạo ${dbPath}`);
console.log(`Người dùng: ${users.map((u) => `${u.id} (${u.name})`).join(", ")}`);
console.log(`DS-1042 (Minh) thứ Bảy ${info.saturday} 18:00 · DS-1043 (Lan) Chủ nhật ${info.sunday} 18:00 · DS-1050 (Minh) ${info.todayPlay.date} ${String(info.todayPlay.hour).padStart(2, "0")}:00`);
