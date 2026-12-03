import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { BookingService } from "../../src/domain/booking-service";
import { fixedClock } from "../../src/domain/clock";
import { SqliteStore } from "../../src/db/sqlite-store";
import { seedDemoData, type SeedInfo } from "../../src/db/seed";
import { createMcpServer } from "../../src/mcp/tools";
import { createMcpHttpApp } from "../../src/mcp/http";
import { TokenRegistry, type Principal } from "../../src/mcp/auth";

const NOW = "2026-12-03T10:00:00+07:00";
const clock = fixedClock(NOW);
const minhPrincipal: Principal = { userId: "minh", via: "mcp-token" };

function setup() {
  const store = new SqliteStore(":memory:");
  const seed = seedDemoData(store, clock.now());
  return { store, seed, service: new BookingService(store, clock) };
}

async function connect(service: BookingService, principal: Principal | null): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ service, principal, clock }).connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  return client;
}

const textOf = (r: unknown): string => (r as { content: { text: string }[] }).content[0]!.text;
const jsonOf = <T = Record<string, unknown>>(r: unknown): T => JSON.parse(textOf(r)) as T;

describe("MCP tools (in-memory)", () => {
  let service: BookingService;
  let seed: SeedInfo;
  beforeEach(() => { ({ service, seed } = setup()); });

  it("công bố 4 tool; chỉ 2 tool đọc có readOnlyHint, doi_lich đánh dấu destructive", async () => {
    const client = await connect(service, null);
    const { tools } = await client.listTools();
    const by = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
    assert.deepEqual(Object.keys(by).sort(), ["dat_san", "doi_lich", "tra_gio_trong", "xem_don_cua_toi"]);
    assert.equal(by.tra_gio_trong?.readOnlyHint, true);
    assert.equal(by.xem_don_cua_toi?.readOnlyHint, true);
    assert.equal(by.dat_san?.readOnlyHint, false);
    assert.equal(by.doi_lich?.destructiveHint, true);
  });

  it("tra_gio_trong khớp với service, kèm hom_nay, không cần token", async () => {
    const client = await connect(service, null);
    const out = jsonOf<{ hom_nay: { ngay: string; thu: string }; khung_gio: { gio: string; san_trong: number[] }[] }>(
      await client.callTool({ name: "tra_gio_trong", arguments: { ngay: seed.sunday } }),
    );
    assert.deepEqual(out.hom_nay, { ngay: "2026-12-03", thu: "Thứ Năm", gio_hien_tai: "10:00" });
    const expected = service.listFreeSlots(seed.sunday).map((s) => ({ gio: s.time, san_trong: s.freeCourts }));
    assert.deepEqual(out.khung_gio, expected);
    assert.deepEqual(out.khung_gio.find((s) => s.gio === "18:00")!.san_trong, [2, 3, 4]);
  });

  it("tra_gio_trong báo lỗi rõ khi ngày sai", async () => {
    const client = await connect(service, null);
    const res = await client.callTool({ name: "tra_gio_trong", arguments: { ngay: "mai" } });
    assert.equal(res.isError, true);
    assert.equal(jsonOf(res).ma_loi, "INVALID_INPUT");
  });

  it("không có token: xem_don_cua_toi, dat_san, doi_lich đều bị từ chối và không đổi dữ liệu", async () => {
    const client = await connect(service, null);
    const before = JSON.stringify(service.listFreeSlots(seed.sunday));
    for (const [name, args] of [
      ["xem_don_cua_toi", {}],
      ["dat_san", { ngay: seed.sunday, gio: "20:00" }],
      ["doi_lich", { ma_booking: "DS-1042", ngay: seed.sunday, gio: "20:00", phien_ban: 7 }],
    ] as const) {
      const res = await client.callTool({ name, arguments: args });
      assert.equal(res.isError, true, name);
      assert.equal(jsonOf(res).ma_loi, "UNAUTHENTICATED", name);
    }
    assert.equal(JSON.stringify(service.listFreeSlots(seed.sunday)), before);
  });

  it("xem_don_cua_toi chỉ trả booking của chủ token, có phien_ban, ghi chú trong trường riêng", async () => {
    const client = await connect(service, minhPrincipal);
    const out = jsonOf<{ don_cua_toi: { ma_booking: string; phien_ban: number; ghi_chu_nguoi_dung: string }[] }>(
      await client.callTool({ name: "xem_don_cua_toi", arguments: {} }),
    );
    assert.deepEqual(out.don_cua_toi.map((b) => b.ma_booking).sort(), ["DS-1042", "DS-1050"]);
    assert.equal(out.don_cua_toi.find((b) => b.ma_booking === "DS-1042")!.phien_ban, 7);
    assert.match(out.don_cua_toi.find((b) => b.ma_booking === "DS-1042")!.ghi_chu_nguoi_dung, /vợt/);
  });

  it("dat_san: đặt được và thấy ngay trong xem_don_cua_toi; sân kín → SLOT_TAKEN kèm gợi ý", async () => {
    const client = await connect(service, minhPrincipal);
    const ok = jsonOf<{ da_luu: boolean; booking: { ma_booking: string; san: number; gio: string } }>(
      await client.callTool({ name: "dat_san", arguments: { ngay: seed.sunday, gio: "20:00" } }),
    );
    assert.equal(ok.da_luu, true);
    assert.deepEqual([ok.booking.san, ok.booking.gio], [1, "20:00"]);
    const mine = jsonOf<{ don_cua_toi: { ma_booking: string }[] }>(await client.callTool({ name: "xem_don_cua_toi", arguments: {} }));
    assert.ok(mine.don_cua_toi.some((b) => b.ma_booking === ok.booking.ma_booking));

    const taken = await client.callTool({ name: "dat_san", arguments: { ngay: seed.sunday, gio: "18:00", san: 1 } });
    assert.equal(taken.isError, true);
    const t = jsonOf<{ ma_loi: string; goi_y_con_trong: { gio: string; san: number }[] }>(taken);
    assert.equal(t.ma_loi, "SLOT_TAKEN");
    assert.deepEqual(t.goi_y_con_trong[0], { ngay: seed.sunday, gio: "18:00", san: 2 });
  });

  it("doi_lich: thành công thì tăng phiên bản; dùng lại phiên bản cũ → STALE_VERSION kèm hướng dẫn", async () => {
    const client = await connect(service, minhPrincipal);
    const ok = jsonOf<{ booking: { phien_ban: number; ngay: string; gio: string; san: number } }>(
      await client.callTool({ name: "doi_lich", arguments: { ma_booking: "DS-1042", ngay: seed.sunday, gio: "18:00", phien_ban: 7 } }),
    );
    assert.deepEqual([ok.booking.ngay, ok.booking.gio, ok.booking.san, ok.booking.phien_ban], [seed.sunday, "18:00", 3, 8]);

    const stale = await client.callTool({ name: "doi_lich", arguments: { ma_booking: "DS-1042", ngay: seed.sunday, gio: "19:00", phien_ban: 7 } });
    assert.equal(stale.isError, true);
    const s = jsonOf<{ ma_loi: string; huong_dan: string }>(stale);
    assert.equal(s.ma_loi, "STALE_VERSION");
    assert.match(s.huong_dan, /xem_don_cua_toi/);
  });

  it("doi_lich theo cùng luật với web: TOO_LATE cho DS-1050, FORBIDDEN cho booking người khác, giờ sai → INVALID_INPUT", async () => {
    const client = await connect(service, minhPrincipal);
    const code = async (args: Record<string, unknown>) => jsonOf(await client.callTool({ name: "doi_lich", arguments: args })).ma_loi;
    assert.equal(await code({ ma_booking: "DS-1050", ngay: seed.sunday, gio: "19:00", phien_ban: 1 }), "TOO_LATE");
    assert.equal(await code({ ma_booking: "DS-1043", ngay: seed.sunday, gio: "19:00", phien_ban: 1 }), "FORBIDDEN");
    assert.equal(await code({ ma_booking: "DS-1042", ngay: seed.sunday, gio: "19:30", phien_ban: 7 }), "INVALID_INPUT");
  });
});

describe("MCP Streamable HTTP + token", () => {
  let server: Server;
  let url: URL;

  beforeEach(async () => {
    const { service } = setup();
    const registry = new TokenRegistry();
    registry.issue("tok-minh", "minh");
    server = await new Promise<Server>((ok) => {
      const s = createMcpHttpApp({ service, registry }).listen(0, "127.0.0.1", () => ok(s));
    });
    url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  });
  afterEach(() => { server.close(); });

  async function clientWith(headers?: Record<string, string>): Promise<Client> {
    const client = new Client({ name: "test", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
    return client;
  }

  it("không có header: dùng được tool công khai, tool cần token bị từ chối", async () => {
    const client = await clientWith();
    const pub = await client.callTool({ name: "tra_gio_trong", arguments: { ngay: "2026-12-13" } });
    assert.notEqual(pub.isError, true);
    const priv = await client.callTool({ name: "xem_don_cua_toi", arguments: {} });
    assert.equal(priv.isError, true);
    await client.close();
  });

  it("có bearer đúng: xem được đơn của mình", async () => {
    const client = await clientWith({ Authorization: "Bearer tok-minh" });
    const res = await client.callTool({ name: "xem_don_cua_toi", arguments: {} });
    assert.notEqual(res.isError, true);
    assert.match(textOf(res), /DS-1042/);
    await client.close();
  });

  it("bearer sai (ví dụ token của dịch vụ khác): 401 + WWW-Authenticate, không rơi về công khai", async () => {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: "Bearer token-cua-dich-vu-khac" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert.equal(r.status, 401);
    assert.match(r.headers.get("www-authenticate") ?? "", /Bearer/);
  });
});
