import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./api/server";
import { SqliteStore } from "./db/sqlite-store";
import { seedDemoData } from "./db/seed";
import { BookingService } from "./domain/booking-service";
import { systemClock } from "./domain/clock";
import { createMcpHttpApp } from "./mcp/http";
import { registryFromEnv } from "./mcp/auth";

const here = dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH ?? resolve(here, "../data/club.db");
const demo = process.argv.includes("--demo") || process.env.DEMO === "1";
const port = Number(process.env.PORT ?? 3000);
const mcpPort = Number(process.env.MCP_PORT ?? 3001);

mkdirSync(dirname(dbPath), { recursive: true });
const store = new SqliteStore(dbPath);
if (demo || store.listUsers().length === 0) seedDemoData(store, systemClock.now());

const service = new BookingService(store, systemClock);

// Cổng 1: web + REST API (nội bộ, KHÔNG đưa ra tunnel).
const app = createApp({ service, store, clock: systemClock, demo });
const { createServer } = await import("vite");
const vite = await createServer({
  configFile: false,
  root: resolve(here, "ui"),
  appType: "spa",
  server: { middlewareMode: true, hmr: false },
});
app.use(vite.middlewares);
app.listen(port, "127.0.0.1", () => {
  console.log(`Web + API : http://localhost:${port}${demo ? "  (DEMO=1: bật /__demo/*)" : ""}`);
});

// Cổng 2: MCP Streamable HTTP — đây mới là cổng đưa ra tunnel cho Claude web / ChatGPT.
const { registry, token, generated } = registryFromEnv();
createMcpHttpApp({ service, registry }).listen(mcpPort, "127.0.0.1", () => {
  console.log(`MCP HTTP  : http://localhost:${mcpPort}/mcp`);
  console.log(`MCP token : ${generated ? token + "  (sinh ngẫu nhiên; đặt MCP_TOKEN để cố định)" : "(lấy từ MCP_TOKEN)"}`);
});
