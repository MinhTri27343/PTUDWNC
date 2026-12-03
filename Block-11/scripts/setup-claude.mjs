#!/usr/bin/env node
/**
 * Nối MCP server "san-cau-long" vào Claude.
 *
 *   npm run setup:claude                 → tạo .mcp.json (Claude Code, trong thư mục này) + in cấu hình Claude Desktop
 *   npm run setup:claude -- --desktop    → ghi thêm vào cấu hình Claude Desktop (có sao lưu), rồi khởi động lại Claude Desktop
 *   npm run setup:claude -- --remove     → gỡ server khỏi cấu hình Claude Desktop
 *
 * Dùng đường dẫn tuyệt đối tới node và tsx: ứng dụng giao diện (Claude Desktop) không có PATH của terminal,
 * nên cấu hình kiểu "npx tsx …" thường không chạy được.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "san-cau-long";
const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const token = process.env.MCP_TOKEN ?? "demo-token";

const server = {
  command: process.execPath,
  args: [join(project, "node_modules", "tsx", "dist", "cli.mjs"), join(project, "src", "mcp", "stdio.ts")],
  env: {
    MCP_TOKEN: token,
    DB_PATH: join(project, "data", "club.db"),
    NODE_OPTIONS: "--disable-warning=ExperimentalWarning",
  },
};

if (!existsSync(server.args[0])) {
  console.error("Chưa có node_modules/tsx. Chạy `npm install` trước.");
  process.exit(1);
}

function desktopConfigPath() {
  if (platform() === "darwin") return join(homedir(), "Library", "Application Support", "Claude", "claude_desktop_config.json");
  if (platform() === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
  return join(homedir(), ".config", "Claude", "claude_desktop_config.json");
}

const args = new Set(process.argv.slice(2));
const desktopPath = desktopConfigPath();

if (args.has("--remove")) {
  if (!existsSync(desktopPath)) {
    console.log("Không có cấu hình Claude Desktop, không có gì để gỡ.");
    process.exit(0);
  }
  const cfg = JSON.parse(readFileSync(desktopPath, "utf8"));
  if (cfg.mcpServers?.[NAME]) {
    copyFileSync(desktopPath, `${desktopPath}.bak-${Date.now()}`);
    delete cfg.mcpServers[NAME];
    writeFileSync(desktopPath, JSON.stringify(cfg, null, 2) + "\n");
    console.log(`Đã gỡ "${NAME}" khỏi ${desktopPath}. Khởi động lại Claude Desktop.`);
  } else {
    console.log(`"${NAME}" không có trong cấu hình Claude Desktop.`);
  }
  process.exit(0);
}

// 1) Claude Code: .mcp.json ở thư mục dự án (đã gitignore vì chứa đường dẫn máy này).
writeFileSync(join(project, ".mcp.json"), JSON.stringify({ mcpServers: { [NAME]: server } }, null, 2) + "\n");
console.log(`✔ Claude Code: đã tạo ${join(project, ".mcp.json")}`);

// 2) Claude Desktop
if (args.has("--desktop")) {
  mkdirSync(dirname(desktopPath), { recursive: true });
  let cfg = {};
  if (existsSync(desktopPath)) {
    cfg = JSON.parse(readFileSync(desktopPath, "utf8"));
    const backup = `${desktopPath}.bak-${Date.now()}`;
    copyFileSync(desktopPath, backup);
    console.log(`  Đã sao lưu cấu hình cũ: ${backup}`);
  }
  cfg.mcpServers = { ...(cfg.mcpServers ?? {}), [NAME]: server };
  writeFileSync(desktopPath, JSON.stringify(cfg, null, 2) + "\n");
  console.log(`✔ Claude Desktop: đã thêm "${NAME}" vào ${desktopPath}`);
  console.log("  → Thoát hẳn Claude Desktop (Cmd+Q) rồi mở lại.");
} else {
  console.log(`\nClaude Desktop: chạy lại với --desktop để tự ghi, hoặc thêm thủ công vào\n  ${desktopPath}\n`);
  console.log(JSON.stringify({ mcpServers: { [NAME]: server } }, null, 2));
}
console.log(`\nToken đang dùng: MCP_TOKEN=${token === "demo-token" ? "demo-token (mặc định)" : "(từ biến môi trường)"} → đăng nhập với tư cách Minh.`);
