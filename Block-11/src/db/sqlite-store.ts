import { DatabaseSync } from "node:sqlite";
import {
  SlotConflictError,
  type BookingRow,
  type BookingStore,
  type SlotTarget,
  type StoreTx,
} from "../domain/store";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id      TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  court   INTEGER NOT NULL,
  date    TEXT NOT NULL,
  hour    INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  status  TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  note    TEXT NOT NULL DEFAULT ''
);
-- Chốt chặn cuối cùng: hai booking đang hiệu lực không bao giờ trùng sân + ngày + giờ.
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_slot
  ON bookings(court, date, hour) WHERE status = 'confirmed';
`;

type Row = Record<string, unknown>;
const toBooking = (r: Row): BookingRow => ({
  id: r.id as string,
  userId: r.user_id as string,
  court: r.court as number,
  date: r.date as string,
  hour: r.hour as number,
  version: r.version as number,
  status: r.status as BookingRow["status"],
  note: r.note as string,
});

export class SqliteStore implements BookingStore {
  readonly db: DatabaseSync;

  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout = 5000;");
    if (path !== ":memory:") this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(SCHEMA);
  }

  transaction<T>(fn: (tx: StoreTx) => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn(this.tx());
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private tx(): StoreTx {
    const db = this.db;
    return {
      getBooking: (id) => {
        const r = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as Row | undefined;
        return r ? toBooking(r) : undefined;
      },
      confirmedOn: (date) =>
        (db.prepare("SELECT * FROM bookings WHERE date = ? AND status = 'confirmed'").all(date) as Row[]).map(toBooking),
      confirmedFor: (userId) =>
        (
          db
            .prepare("SELECT * FROM bookings WHERE user_id = ? AND status = 'confirmed' ORDER BY date, hour")
            .all(userId) as Row[]
        ).map(toBooking),
      applyReschedule: (id: string, expectedVersion: number, to: SlotTarget) => {
        try {
          const res = db
            .prepare(
              `UPDATE bookings SET court = ?, date = ?, hour = ?, version = version + 1
               WHERE id = ? AND version = ? AND status = 'confirmed'`,
            )
            .run(to.court, to.date, to.hour, id, expectedVersion);
          return Number(res.changes) === 1;
        } catch (e) {
          if (e instanceof Error && /UNIQUE constraint failed/i.test(e.message)) throw new SlotConflictError();
          throw e;
        }
      },
      insertBooking: (row: BookingRow) => {
        try {
          this.insertBooking(row);
        } catch (e) {
          if (e instanceof Error && /UNIQUE constraint failed: bookings\.court/i.test(e.message)) throw new SlotConflictError();
          throw e;
        }
      },
      maxBookingNumber: () => {
        const r = db
          .prepare("SELECT MAX(CAST(SUBSTR(id, 4) AS INTEGER)) AS n FROM bookings WHERE id GLOB 'DS-[0-9]*'")
          .get() as { n: number | null };
        return Number(r.n ?? 0);
      },
    };
  }

  // ---- không thuộc cổng domain: dùng cho seed, demo, người dùng ----

  upsertUser(id: string, name: string): void {
    this.db.prepare("INSERT OR REPLACE INTO users (id, name) VALUES (?, ?)").run(id, name);
  }

  getUser(id: string): { id: string; name: string } | undefined {
    return this.db.prepare("SELECT id, name FROM users WHERE id = ?").get(id) as { id: string; name: string } | undefined;
  }

  listUsers(): { id: string; name: string }[] {
    return this.db.prepare("SELECT id, name FROM users ORDER BY id").all() as { id: string; name: string }[];
  }

  insertBooking(b: BookingRow): void {
    this.db
      .prepare(
        `INSERT INTO bookings (id, user_id, court, date, hour, version, status, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(b.id, b.userId, b.court, b.date, b.hour, b.version, b.status, b.note);
  }

  /** Huỷ ở nơi khác (ví dụ trên điện thoại): đổi trạng thái và tăng version. */
  cancelBooking(id: string): boolean {
    const res = this.db
      .prepare("UPDATE bookings SET status = 'cancelled', version = version + 1 WHERE id = ? AND status = 'confirmed'")
      .run(id);
    return Number(res.changes) === 1;
  }

  /** Các sân đang có booking hiệu lực tại slot (dùng cho demo). */
  confirmedAt(date: string, hour: number): number[] {
    const rows = this.db
      .prepare("SELECT court FROM bookings WHERE date = ? AND hour = ? AND status = 'confirmed'")
      .all(date, hour) as { court: number }[];
    return rows.map((r) => r.court);
  }

  clearBookings(): void {
    this.db.exec("DELETE FROM bookings");
  }

  close(): void {
    this.db.close();
  }
}
