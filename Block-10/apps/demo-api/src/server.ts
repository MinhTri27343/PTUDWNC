import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { WebSocketServer, WebSocket } from "ws";
import type { Activity, CartItem, Product } from "@shoplite/contracts";

const PORT = Number(process.env.PORT ?? 5180);
const baseProducts: Product[] = JSON.parse(readFileSync(new URL("../../../data/products.json", import.meta.url), "utf8"));
const initialInventory: { storeId: string; productId: string; available: number }[] =
  JSON.parse(readFileSync(new URL("../../../data/inventory.json", import.meta.url), "utf8"));

const inventories = new Map<string, number>();
const carts = new Map<string, CartItem[]>();
let activities: Activity[] = [];

function resetState() {
  inventories.clear();
  carts.clear();
  activities = [];
  for (const item of initialInventory) inventories.set(`${item.storeId}:${item.productId}`, item.available);
}
resetState();

const server = createServer(async (req, res) => {
  setCors(res);
  if (req.method === "OPTIONS") return send(res, 204, null);

  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  try {
    if (req.headers["x-demo-fail"] === "true") return send(res, 500, { code: "DEMO_API_ERROR", message: "Lỗi 500 được kích hoạt từ Demo Control Center" });

    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { status: "ok" });

    if (req.method === "GET" && url.pathname === "/api/products") {
      const storeId = url.searchParams.get("storeId") ?? "q1";
      const products = baseProducts.filter((product) => product.storeIds.includes(storeId)).map((product) => ({ ...product, available: inventories.get(`${storeId}:${product.id}`) ?? 0 }));
      return send(res, 200, { products, storeId });
    }

    const cartMatch = url.pathname.match(/^\/api\/carts\/([^/]+)$/);
    if (req.method === "GET" && cartMatch) return send(res, 200, cartResponse(decodeURIComponent(cartMatch[1])));

    const cartItemsMatch = url.pathname.match(/^\/api\/carts\/([^/]+)\/items$/);
    if (req.method === "POST" && cartItemsMatch) {
      const sessionId = decodeURIComponent(cartItemsMatch[1]);
      const body = await readBody(req) as { productId?: string; storeId?: string; userName?: string };
      const product = baseProducts.find((item) => item.id === body.productId);
      if (!product || !body.storeId || !product.storeIds.includes(body.storeId)) return send(res, 400, { code: "INVALID_PRODUCT" });
      const key = `${body.storeId}:${product.id}`;
      const available = inventories.get(key) ?? 0;
      if (available < 1) return send(res, 409, { code: "OUT_OF_STOCK", message: `${product.name} vừa hết hàng` });

      inventories.set(key, available - 1);
      const cart = carts.get(sessionId) ?? [];
      const current = cart.find((item) => item.id === product.id && item.selectedStoreId === body.storeId);
      if (current) current.quantity += 1;
      else cart.push({ ...product, quantity: 1, selectedStoreId: body.storeId });
      carts.set(sessionId, cart);
      const activity = addActivity(sessionId, body.userName ?? sessionId, `đã thêm ${product.name}`);
      broadcast({ type: "inventory:updated", payload: { storeId: body.storeId, productId: product.id, available: available - 1 } });
      broadcast({ type: "activity:created", payload: activity });
      return send(res, 200, cartResponse(sessionId));
    }

    const itemMatch = url.pathname.match(/^\/api\/carts\/([^/]+)\/items\/([^/]+)$/);
    if ((req.method === "PATCH" || req.method === "DELETE") && itemMatch) {
      const sessionId = decodeURIComponent(itemMatch[1]);
      const productId = itemMatch[2];
      const body = req.method === "PATCH" ? await readBody(req) as { delta?: number; storeId?: string; userName?: string } : { delta: -999, storeId: url.searchParams.get("storeId") ?? "q1", userName: url.searchParams.get("userName") ?? sessionId };
      const cart = carts.get(sessionId) ?? [];
      const delta = Number(body.delta);
      if (req.method === "PATCH" && delta !== 1 && delta !== -1) return send(res, 400, { code: "INVALID_DELTA" });
      if (!body.storeId) return send(res, 400, { code: "STORE_REQUIRED" });
      const item = cart.find((entry) => entry.id === productId && entry.selectedStoreId === body.storeId);
      const itemStoreId = item?.selectedStoreId ?? body.storeId;
      if (!item || !itemStoreId) return send(res, 404, { code: "ITEM_NOT_FOUND" });
      if (delta > 0) {
        const key = `${itemStoreId}:${productId}`;
        const available = inventories.get(key) ?? 0;
        if (available < 1) return send(res, 409, { code: "OUT_OF_STOCK" });
        inventories.set(key, available - 1);
        item.quantity += 1;
        broadcast({ type: "inventory:updated", payload: { storeId: itemStoreId, productId, available: available - 1 } });
      } else {
        const returned = req.method === "DELETE" ? item.quantity : 1;
        const key = `${itemStoreId}:${productId}`;
        inventories.set(key, (inventories.get(key) ?? 0) + returned);
        item.quantity -= returned;
        if (item.quantity <= 0) cart.splice(cart.indexOf(item), 1);
        broadcast({ type: "inventory:updated", payload: { storeId: itemStoreId, productId, available: inventories.get(key) } });
      }
      const activity = addActivity(sessionId, body.userName ?? sessionId, `${delta > 0 ? "đã tăng" : "đã giảm"} ${item.name}`);
      broadcast({ type: "activity:created", payload: activity });
      return send(res, 200, cartResponse(sessionId));
    }

    if (req.method === "GET" && url.pathname === "/api/demo/activity") return send(res, 200, { activities });

    if (req.method === "POST" && url.pathname === "/api/demo/reset") {
      resetState();
      broadcast({ type: "demo:reset", payload: {} });
      return send(res, 200, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/api/demo/last-item") {
      const body = await readBody(req) as { storeId?: string; productId?: string };
      const storeId = body.storeId ?? "q1"; const productId = body.productId ?? "p1";
      inventories.set(`${storeId}:${productId}`, 1);
      broadcast({ type: "inventory:updated", payload: { storeId, productId, available: 1 } });
      return send(res, 200, { ok: true, storeId, productId, available: 1 });
    }

    send(res, 404, { code: "NOT_FOUND" });
  } catch (error) {
    console.error(error);
    send(res, 500, { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Unknown error" });
  }
});

const wss = new WebSocketServer({ server, path: "/realtime" });
wss.on("error", (error) => {
  console.error("WebSocket server error:", error.message);
});
function broadcast(data: unknown) {
  const message = JSON.stringify(data);
  for (const client of wss.clients) if (client.readyState === WebSocket.OPEN) client.send(message);
}
function addActivity(sessionId: string, userId: string, detail: string): Activity {
  const activity = { id: randomUUID(), userId, action: "cart", detail, timestamp: Date.now() };
  activities = [activity, ...activities].slice(0, 30);
  return activity;
}
function cartResponse(sessionId: string) {
  const items = carts.get(sessionId) ?? [];
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return { items, totalItems: items.reduce((sum, item) => sum + item.quantity, 0), subtotal };
}
function setCors(res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Demo-Fail");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
}
function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  if (body === null) return res.end();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}
async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") console.error(`Port ${PORT} đang được sử dụng. Hãy dừng phiên ShopLite cũ trước khi chạy lại.`);
  else console.error("Demo API error:", error);
  process.exit(1);
});
server.listen(PORT, () => {
  const address = server.address();
  console.log(`ShopLite Demo API http://localhost:${typeof address === "object" && address ? address.port : PORT}`);
});
