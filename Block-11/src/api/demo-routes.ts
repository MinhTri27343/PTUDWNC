import type { Express } from "express";
import type { Clock } from "../domain/clock";
import { COURTS, HOURS, isValidDate } from "../domain/rules";
import { seedDemoData } from "../db/seed";
import type { SqliteStore } from "../db/sqlite-store";

/**
 * Chỉ mount khi DEMO=1. Mô phỏng "chuyện xảy ra ở nơi khác" để demo hai lỗi:
 * người khác chiếm slot, và huỷ booking trên điện thoại trước khi bạn bấm Xác nhận.
 * Các route này ghi thẳng vào store, bỏ qua service — đúng như một thiết bị khác sẽ làm.
 */
export function mountDemoRoutes(app: Express, store: SqliteStore, clock: Clock): void {
  let counter = 0;

  app.post("/__demo/take-slot", (req, res) => {
    const { date, hour, court } = req.body ?? {};
    const courtOk = court === undefined || court === null || (COURTS as readonly number[]).includes(court);
    if (!isValidDate(date) || !HOURS.includes(hour) || !courtOk) {
      res.status(400).json({ error: { code: "INVALID_INPUT", message: "Cần date (YYYY-MM-DD), hour (6–21), court (1–4, tuỳ chọn)." } });
      return;
    }
    const taken = new Set(store.confirmedAt(date, hour));
    // Có chỉ định sân: chiếm sân đó. Không chỉ định: chiếm mọi sân còn trống (slot kín hoàn toàn).
    const targets = Number.isInteger(court) ? [court as number] : COURTS.filter((c) => !taken.has(c));
    const created: string[] = [];
    for (const c of targets) {
      if (taken.has(c)) continue;
      const id = `DS-D${Date.now() % 100000}${++counter}`;
      store.insertBooking({ id, userId: "lan", court: c, date, hour: hour as number, version: 1, status: "confirmed", note: "" });
      created.push(id);
    }
    res.json({ ok: true, created });
  });

  app.post("/__demo/cancel-booking", (req, res) => {
    const ok = store.cancelBooking(String(req.body?.id ?? ""));
    res.json({ ok });
  });

  app.post("/__demo/reset", (_req, res) => {
    res.json({ ok: true, seed: seedDemoData(store, clock.now()) });
  });
}
