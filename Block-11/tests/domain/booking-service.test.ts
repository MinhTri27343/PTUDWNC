import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { BookingService, type Actor } from "../../src/domain/booking-service";
import { DomainError } from "../../src/domain/errors";
import { fixedClock } from "../../src/domain/clock";
import { SqliteStore } from "../../src/db/sqlite-store";
import { seedDemoData, type SeedInfo } from "../../src/db/seed";

// Thứ Năm 03/12/2026 10:00 (giờ VN) → thứ Bảy mục tiêu là 12/12, Chủ nhật là 13/12.
const NOW = "2026-12-03T10:00:00+07:00";
const minh: Actor = { userId: "minh", via: "session" };
const lan: Actor = { userId: "lan", via: "session" };

function expectCode(fn: () => unknown, code: string): DomainError {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof DomainError, `cần DomainError, nhận ${String(e)}`);
    assert.equal(e.code, code);
    return e;
  }
  assert.fail(`cần ném ${code}`);
}

describe("BookingService.reschedule", () => {
  let store: SqliteStore;
  let svc: BookingService;
  let seed: SeedInfo;

  beforeEach(() => {
    store = new SqliteStore(":memory:");
    const clock = fixedClock(NOW);
    seed = seedDemoData(store, clock.now());
    svc = new BookingService(store, clock);
  });

  it("seed khớp bài giảng", () => {
    assert.equal(seed.saturday, "2026-12-12");
    assert.equal(seed.sunday, "2026-12-13");
    const b = svc.getBooking("DS-1042", minh);
    assert.deepEqual([b.court, b.date, b.hour, b.version], [3, "2026-12-12", 18, 7]);
  });

  it("đổi sang Chủ nhật 18:00 không chọn sân: giữ Sân 3 nếu trống, version tăng", () => {
    const out = svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 18, expectedVersion: 7 }, minh);
    assert.deepEqual([out.court, out.date, out.hour, out.version], [3, seed.sunday, 18, 8]);
  });

  it("sân cũ bị chiếm thì lấy sân trống số nhỏ nhất", () => {
    store.insertBooking({ id: "X1", userId: "lan", court: 3, date: seed.sunday, hour: 18, version: 1, status: "confirmed", note: "" });
    const out = svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 18, expectedVersion: 7 }, minh);
    assert.equal(out.court, 2); // Sân 1 (Lan) và Sân 3 (X1) đã kín
  });

  it("SLOT_TAKEN khi chọn sân cụ thể đã có người, kèm gợi ý slot khác", () => {
    const e = expectCode(
      () => svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 18, court: 1, expectedVersion: 7 }, minh),
      "SLOT_TAKEN",
    );
    const alts = e.details.alternatives as { hour: number; court: number }[];
    assert.ok(alts.length > 0 && alts.length <= 3);
    assert.deepEqual([alts[0]!.hour, alts[0]!.court], [18, 2], "cùng giờ còn Sân 2 → gợi ý đầu tiên");
    assert.equal(svc.getBooking("DS-1042", minh).version, 7, "ghi bị từ chối thì không đổi gì");
  });

  it("SLOT_TAKEN khi cả 4 sân đều kín", () => {
    for (const [i, court] of [2, 3, 4].entries()) {
      store.insertBooking({ id: `F${i}`, userId: "lan", court, date: seed.sunday, hour: 18, version: 1, status: "confirmed", note: "" });
    }
    const e = expectCode(
      () => svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 18, expectedVersion: 7 }, minh),
      "SLOT_TAKEN",
    );
    const alts = e.details.alternatives as { hour: number }[];
    assert.ok(alts.every((a) => a.hour !== 18), "giờ đã kín hoàn toàn thì không được gợi ý");
    assert.deepEqual(alts.map((a) => a.hour), [17, 19, 16], "gần giờ yêu cầu nhất, ưu tiên sớm hơn khi bằng nhau");
  });

  it("STALE_VERSION khi bản nháp dựa trên version cũ", () => {
    expectCode(() => svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 19, expectedVersion: 6 }, minh), "STALE_VERSION");
  });

  it("STALE_VERSION khi booking bị huỷ ở nơi khác sau khi soạn nháp", () => {
    assert.equal(store.cancelBooking("DS-1042"), true);
    expectCode(() => svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 19, expectedVersion: 7 }, minh), "STALE_VERSION");
  });

  it("FORBIDDEN khi đổi booking của người khác; NOT_FOUND khi không có", () => {
    expectCode(() => svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 19, expectedVersion: 7 }, lan), "FORBIDDEN");
    expectCode(() => svc.getBooking("DS-1042", lan), "FORBIDDEN");
    expectCode(() => svc.reschedule({ id: "DS-9999", date: seed.sunday, hour: 19, expectedVersion: 1 }, minh), "NOT_FOUND");
  });

  it("TOO_LATE: DS-1050 còn dưới 3 giờ", () => {
    const e = expectCode(
      () => svc.reschedule({ id: "DS-1050", date: seed.sunday, hour: 19, expectedVersion: 1 }, minh),
      "TOO_LATE",
    );
    assert.ok((e.details.minutesLeft as number) < 180);
  });

  it("INVALID_INPUT: slot đã qua, slot ngoài giờ, trùng lịch hiện tại, sân sai", () => {
    expectCode(() => svc.reschedule({ id: "DS-1042", date: "2026-12-01", hour: 18, expectedVersion: 7 }, minh), "INVALID_INPUT");
    expectCode(() => svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 23, expectedVersion: 7 }, minh), "INVALID_INPUT");
    expectCode(() => svc.reschedule({ id: "DS-1042", date: seed.saturday, hour: 18, expectedVersion: 7 }, minh), "INVALID_INPUT");
    expectCode(() => svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 19, court: 9, expectedVersion: 7 }, minh), "INVALID_INPUT");
  });
});

describe("BookingService.book (đặt sân mới)", () => {
  let store: SqliteStore;
  let svc: BookingService;
  let seed: SeedInfo;
  beforeEach(() => {
    store = new SqliteStore(":memory:");
    const clock = fixedClock(NOW);
    seed = seedDemoData(store, clock.now());
    svc = new BookingService(store, clock);
  });

  it("không chọn sân: lấy sân trống số nhỏ nhất, mã mới tiếp nối, thuộc người đặt", () => {
    const b = svc.book({ date: seed.sunday, hour: 18 }, minh);
    assert.deepEqual([b.id, b.court, b.version, b.status], ["DS-1051", 2, 1, "confirmed"]);
    assert.ok(svc.listMyBookings(minh).some((x) => x.id === "DS-1051"));
    assert.ok(!svc.listMyBookings(lan).some((x) => x.id === "DS-1051"));
    assert.equal(svc.book({ date: seed.sunday, hour: 19 }, lan).id, "DS-1052");
  });

  it("chọn sân đã có người → SLOT_TAKEN kèm gợi ý; giờ kín hết → SLOT_TAKEN", () => {
    const e = expectCode(() => svc.book({ date: seed.sunday, hour: 18, court: 1 }, minh), "SLOT_TAKEN");
    assert.deepEqual((e.details.alternatives as { hour: number; court: number }[])[0], {
      date: seed.sunday, hour: 18, time: "18:00", court: 2,
    });
    for (const c of [2, 3, 4]) svc.book({ date: seed.sunday, hour: 18, court: c }, lan);
    expectCode(() => svc.book({ date: seed.sunday, hour: 18 }, minh), "SLOT_TAKEN");
  });

  it("slot đã qua hoặc ngoài giờ mở cửa → INVALID_INPUT", () => {
    expectCode(() => svc.book({ date: "2026-12-03", hour: 9 }, minh), "INVALID_INPUT");
    expectCode(() => svc.book({ date: seed.sunday, hour: 22 }, minh), "INVALID_INPUT");
    expectCode(() => svc.book({ date: seed.sunday, hour: 18, court: 7 }, minh), "INVALID_INPUT");
  });
});

describe("rule N giờ — ca biên", () => {
  function setup(nowIso: string) {
    const store = new SqliteStore(":memory:");
    store.upsertUser("minh", "Minh");
    store.insertBooking({ id: "B", userId: "minh", court: 1, date: "2026-12-10", hour: 18, version: 1, status: "confirmed", note: "" });
    return new BookingService(store, fixedClock(nowIso));
  }
  const req = { id: "B", date: "2026-12-11", hour: 10, expectedVersion: 1 };

  it("đúng 3 giờ 00 phút trước giờ chơi: vẫn được đổi", () => {
    const out = setup("2026-12-10T15:00:00+07:00").reschedule(req, minh);
    assert.equal(out.version, 2);
  });

  it("còn 2 giờ 59 phút: bị chặn", () => {
    expectCode(() => setup("2026-12-10T15:01:00+07:00").reschedule(req, minh), "TOO_LATE");
  });
});

describe("ghi có điều kiện ở tầng lưu trữ", () => {
  it("ghi với version cũ trả false và không đổi gì (tránh ghi đè mù)", () => {
    const store = new SqliteStore(":memory:");
    const clock = fixedClock(NOW);
    const seed = seedDemoData(store, clock.now());
    const svc = new BookingService(store, clock);
    svc.reschedule({ id: "DS-1042", date: seed.sunday, hour: 19, expectedVersion: 7 }, minh);

    const applied = store.transaction((tx) => tx.applyReschedule("DS-1042", 7, { court: 4, date: seed.sunday, hour: 20 }));
    assert.equal(applied, false);
    const b = svc.getBooking("DS-1042", minh);
    assert.deepEqual([b.hour, b.court, b.version], [19, 3, 8]);
  });

  it("chỉ mục duy nhất chặn hai booking hiệu lực trùng slot, kể cả khi bỏ qua service", () => {
    const store = new SqliteStore(":memory:");
    seedDemoData(store, fixedClock(NOW).now());
    assert.throws(() =>
      store.insertBooking({ id: "DUP", userId: "lan", court: 3, date: "2026-12-12", hour: 18, version: 1, status: "confirmed", note: "" }),
    );
  });

  it("slot của booking đã huỷ được giải phóng", () => {
    const store = new SqliteStore(":memory:");
    const clock = fixedClock(NOW);
    const seed = seedDemoData(store, clock.now());
    store.cancelBooking("DS-1043"); // Lan huỷ Sân 1 Chủ nhật 18:00
    const svc = new BookingService(store, clock);
    const slot = svc.listFreeSlots(seed.sunday).find((s) => s.hour === 18)!;
    assert.deepEqual(slot.freeCourts, [1, 2, 3, 4]);
  });
});

describe("BookingService.listFreeSlots", () => {
  it("loại slot đã qua và sân đã có người", () => {
    const store = new SqliteStore(":memory:");
    const clock = fixedClock(NOW);
    const seed = seedDemoData(store, clock.now());
    const svc = new BookingService(store, clock);

    const today = svc.listFreeSlots("2026-12-03");
    assert.ok(today.every((s) => s.hour >= 11), "10:00 đã bắt đầu → không còn slot ≤ 10:00");

    const sunday18 = svc.listFreeSlots(seed.sunday).find((s) => s.hour === 18)!;
    assert.deepEqual(sunday18.freeCourts, [2, 3, 4]);
  });
});
