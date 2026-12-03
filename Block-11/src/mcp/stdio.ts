import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { BookingService } from "../domain/booking-service";
import { systemClock } from "../domain/clock";
import { SqliteStore } from "../db/sqlite-store";
import { seedDemoData } from "../db/seed";
import { registryFromEnv } from "./auth";
import { createMcpServer } from "./tools";

// stdout là của giao thức MCP: chỉ log ra stderr.
// Đường dẫn DB tính theo vị trí file, không theo thư mục hiện tại (Claude Desktop khởi chạy với cwd = "/").
const here = dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH ?? resolve(here, "../../data/club.db");
mkdirSync(dirname(dbPath), { recursive: true });
const store = new SqliteStore(dbPath);
if (store.listUsers().length === 0) seedDemoData(store, systemClock.now());

const { registry } = registryFromEnv();
// Với stdio, ranh giới tin cậy là tiến trình khởi chạy server: ai đặt được MCP_TOKEN là chủ cấu hình.
const principal = registry.resolve(process.env.MCP_CLIENT_TOKEN ?? process.env.MCP_TOKEN);

const server = createMcpServer({ service: new BookingService(store, systemClock), principal });
await server.connect(new StdioServerTransport());
console.error(`[mcp] stdio sẵn sàng (db=${dbPath}, token=${principal ? "có" : "không"})`);
