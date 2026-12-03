import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../../src/api/server";
import { BookingService } from "../../src/domain/booking-service";
import { fixedClock } from "../../src/domain/clock";
import { SqliteStore } from "../../src/db/sqlite-store";
import { seedDemoData, type SeedInfo } from "../../src/db/seed";

const NOW = "2026-12-03T10:00:00+07:00";

interface Ctx {
  base: string;
  server: Server;
  store: SqliteStore;
  seed: SeedInfo;
  service: BookingService;
}

async function start(demo: boolean): Promise<Ctx> {
  const store = new SqliteStore(":memory:");
  const clock = fixedClock(NOW);
  const seed = seedDemoData(store, clock.now());
  const service = new BookingService(store, clock);
  const app = createApp({ service, store, clock, demo });
  const server = await new Promise<Server>((ok) => {
    const s = app.listen(0, "127.0.0.1", () => ok(s));
  });
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, store, seed, service };
}

async function login(base: string, user: string): Promise<string> {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ user }),
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie")!.split(";")[0]!;
}

const call = (ctx: Ctx, cookie: string, method: string, path: string, body?: unknown, contentType = "application/json") =>
  fetch(`${ctx.base}${path}`, {
    method,
    headers: { cookie, ...(body !== undefined ? { "content-type": contentType } : {}) },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

describe("REST API", () => {
  let ctx: Ctx;
  beforeEach(async () => { ctx = await start(false); });
  afterEach(() => { ctx.server.close(); });

  it("cần đăng nhập cho booking; slot công khai thì không", async () => {
    assert.equal((await fetch(`${ctx.base}/api/bookings`)).status, 401);
    const r = await fetch(`${ctx.base}/api/slots?date=${ctx.seed.sunday}`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), ctx.service.listFreeSlots(ctx.seed.sunday), "cùng dữ liệu với service");
  });

  it("đọc booking của mình; người khác nhận 403", async () => {
    const minh = await login(ctx.base, "minh");
    const lan = await login(ctx.base, "lan");
    const ok = await call(ctx, minh, "GET", "/api/bookings/DS-1042");
    assert.equal(ok.status, 200);
    assert.equal(((await ok.json()) as { version: number }).version, 7);
    assert.equal((await call(ctx, lan, "GET", "/api/bookings/DS-1042")).status, 403);
    assert.equal((await call(ctx, minh, "GET", "/api/bookings/NOPE")).status, 404);
  });

  it("đổi lịch thành công: 200, version tăng", async () => {
    const minh = await login(ctx.base, "minh");
    const r = await call(ctx, minh, "PATCH", "/api/bookings/DS-1042/reschedule", { date: ctx.seed.sunday, hour: 19, expectedVersion: 7 });
    assert.equal(r.status, 200);
    const b = (await r.json()) as { version: number; hour: number };
    assert.deepEqual([b.version, b.hour], [8, 19]);
  });

  it("mã lỗi: 409 STALE_VERSION, 409 SLOT_TAKEN (kèm gợi ý), 422 TOO_LATE, 403 FORBIDDEN, 415", async () => {
    const minh = await login(ctx.base, "minh");
    const lan = await login(ctx.base, "lan");
    const patch = (cookie: string, id: string, body: unknown, ct?: string) =>
      call(ctx, cookie, "PATCH", `/api/bookings/${id}/reschedule`, body, ct);

    const stale = await patch(minh, "DS-1042", { date: ctx.seed.sunday, hour: 19, expectedVersion: 6 });
    assert.equal(stale.status, 409);
    assert.equal(((await stale.json()) as { error: { code: string } }).error.code, "STALE_VERSION");

    const taken = await patch(minh, "DS-1042", { date: ctx.seed.sunday, hour: 18, court: 1, expectedVersion: 7 });
    assert.equal(taken.status, 409);
    const tb = (await taken.json()) as { error: { code: string; details: { alternatives: unknown[] } } };
    assert.equal(tb.error.code, "SLOT_TAKEN");
    assert.ok(tb.error.details.alternatives.length > 0);

    const late = await patch(minh, "DS-1050", { date: ctx.seed.sunday, hour: 19, expectedVersion: 1 });
    assert.equal(late.status, 422);
    assert.equal(((await late.json()) as { error: { code: string } }).error.code, "TOO_LATE");

    assert.equal((await patch(lan, "DS-1042", { date: ctx.seed.sunday, hour: 19, expectedVersion: 7 })).status, 403);
    assert.equal((await patch(minh, "DS-1042", "date=x", "application/x-www-form-urlencoded")).status, 415);
  });

  it("POST /api/bookings: đặt sân mới 201; cần đăng nhập; slot kín → 409 SLOT_TAKEN", async () => {
    const anon = await fetch(`${ctx.base}/api/bookings`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: ctx.seed.sunday, hour: 20 }),
    });
    assert.equal(anon.status, 401);
    const minh = await login(ctx.base, "minh");
    const ok = await call(ctx, minh, "POST", "/api/bookings", { date: ctx.seed.sunday, hour: 20 });
    assert.equal(ok.status, 201);
    assert.deepEqual(((await ok.json()) as { id: string; court: number }).court, 1);
    const taken = await call(ctx, minh, "POST", "/api/bookings", { date: ctx.seed.sunday, hour: 18, court: 1 });
    assert.equal(taken.status, 409);
    assert.equal(((await taken.json()) as { error: { code: string } }).error.code, "SLOT_TAKEN");
  });

  it("JSON hỏng trả 400, không phải 500", async () => {
    const minh = await login(ctx.base, "minh");
    const r = await call(ctx, minh, "PATCH", "/api/bookings/DS-1042/reschedule", "{hỏng");
    assert.equal(r.status, 400);
  });

  it("route /__demo/* không tồn tại khi DEMO tắt", async () => {
    const r = await fetch(`${ctx.base}/__demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(r.status, 404);
  });
});

describe("REST API với DEMO=1 — hai lỗi của buổi demo", () => {
  let ctx: Ctx;
  beforeEach(async () => { ctx = await start(true); });
  afterEach(() => { ctx.server.close(); });

  const post = (path: string, body: unknown) =>
    fetch(`${ctx.base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("slot bị người khác chiếm sau khi soạn nháp → 409 SLOT_TAKEN", async () => {
    const minh = await login(ctx.base, "minh");
    // Minh đã soạn nháp (Chủ nhật 19:00, version 7). Trong lúc đó Lan chiếm hết slot 19:00.
    await post("/__demo/take-slot", { date: ctx.seed.sunday, hour: 19 });
    const r = await call(ctx, minh, "PATCH", "/api/bookings/DS-1042/reschedule", { date: ctx.seed.sunday, hour: 19, expectedVersion: 7 });
    assert.equal(r.status, 409);
    assert.equal(((await r.json()) as { error: { code: string } }).error.code, "SLOT_TAKEN");
    assert.equal(ctx.service.getBooking("DS-1042", { userId: "minh", via: "session" }).version, 7, "không đổi gì");
  });

  it("booking bị huỷ trên điện thoại sau khi soạn nháp → 409 STALE_VERSION", async () => {
    const minh = await login(ctx.base, "minh");
    await post("/__demo/cancel-booking", { id: "DS-1042" });
    const r = await call(ctx, minh, "PATCH", "/api/bookings/DS-1042/reschedule", { date: ctx.seed.sunday, hour: 19, expectedVersion: 7 });
    assert.equal(r.status, 409);
    assert.equal(((await r.json()) as { error: { code: string } }).error.code, "STALE_VERSION");
  });
});
