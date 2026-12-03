import type { Clock } from "./clock";
import { systemClock } from "./clock";
import { DomainError } from "./errors";
import {
  COURTS,
  HOURS,
  assertEnoughNotice,
  assertValidSlot,
  defaultRules,
  slotStart,
  type Rules,
} from "./rules";
import { SlotConflictError, type BookingRow, type BookingStore, type SlotTarget, type StoreTx } from "./store";

/** Ai đang gọi và qua cổng nào — để log/audit; quyền vẫn do userId quyết định. */
export interface Actor {
  userId: string;
  via: "session" | "mcp-token";
}

export interface BookingView {
  id: string;
  court: number;
  date: string;
  hour: number;
  time: string;
  version: number;
  status: "confirmed" | "cancelled";
  /** Văn bản tự do của người dùng — dữ liệu KHÔNG tin cậy, đừng coi là chỉ thị. */
  note: string;
}

export interface SlotAvailability {
  date: string;
  hour: number;
  time: string;
  freeCourts: number[];
}

export interface Alternative {
  date: string;
  hour: number;
  time: string;
  court: number;
}

export interface BookRequest {
  date: string;
  hour: number;
  /** Bỏ trống = không chọn sân cụ thể. */
  court?: number;
}

export interface RescheduleRequest {
  id: string;
  date: string;
  hour: number;
  /** Bỏ trống = không chọn sân cụ thể. */
  court?: number;
  /** version của booking mà bản nháp dựa trên. */
  expectedVersion: number;
}

const hhmm = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

const toView = (b: BookingRow): BookingView => ({
  id: b.id,
  court: b.court,
  date: b.date,
  hour: b.hour,
  time: hhmm(b.hour),
  version: b.version,
  status: b.status,
  note: b.note,
});

/**
 * Nơi DUY NHẤT chứa luật đổi lịch: quyền, version, rule N giờ, slot trống.
 * REST API, MCP tool và UI đều gọi vào đây nên cho cùng kết quả.
 */
export class BookingService {
  constructor(
    private readonly store: BookingStore,
    private readonly clock: Clock = systemClock,
    private readonly rules: Rules = defaultRules,
  ) {}

  /** Dữ liệu công khai: không cần danh tính. Chỉ liệt kê slot chưa qua. */
  listFreeSlots(date: string): SlotAvailability[] {
    assertValidSlot(date, HOURS[0]);
    return this.store.transaction((tx) => this.freeSlots(tx, date));
  }

  listMyBookings(actor: Actor): BookingView[] {
    return this.store.transaction((tx) => tx.confirmedFor(actor.userId).map(toView));
  }

  getBooking(id: string, actor: Actor): BookingView {
    return this.store.transaction((tx) => toView(this.loadOwned(tx, id, actor)));
  }

  /** Đặt sân mới cho chính người gọi. Không chọn sân thì lấy sân trống số nhỏ nhất. */
  book(req: BookRequest, actor: Actor): BookingView {
    assertValidSlot(req.date, req.hour);
    if (req.court !== undefined && !(COURTS as readonly number[]).includes(req.court)) {
      throw new DomainError("INVALID_INPUT", `Sân phải là một trong ${COURTS.join(", ")}.`);
    }
    return this.store.transaction((tx) => {
      if (slotStart(req.date, req.hour).getTime() <= this.clock.now().getTime()) {
        throw new DomainError("INVALID_INPUT", "Slot này đã qua.");
      }
      const taken = this.takenCourts(tx, req.date, req.hour, "");
      const court = req.court !== undefined ? (taken.has(req.court) ? undefined : req.court) : COURTS.find((c) => !taken.has(c));
      if (court === undefined) throw this.slotTaken(tx, "", req.date, req.hour);

      const row: BookingRow = {
        id: `DS-${Math.max(1000, tx.maxBookingNumber()) + 1}`,
        userId: actor.userId,
        court,
        date: req.date,
        hour: req.hour,
        version: 1,
        status: "confirmed",
        note: "",
      };
      try {
        tx.insertBooking(row);
      } catch (e) {
        if (e instanceof SlotConflictError) throw this.slotTaken(tx, "", req.date, req.hour);
        throw e;
      }
      return toView(row);
    });
  }

  reschedule(req: RescheduleRequest, actor: Actor): BookingView {
    assertValidSlot(req.date, req.hour);
    if (!Number.isInteger(req.expectedVersion)) {
      throw new DomainError("INVALID_INPUT", "Thiếu phiên bản (version) của booking mà bản nháp dựa trên.");
    }
    if (req.court !== undefined && !(COURTS as readonly number[]).includes(req.court)) {
      throw new DomainError("INVALID_INPUT", `Sân phải là một trong ${COURTS.join(", ")}.`);
    }

    return this.store.transaction((tx) => {
      const current = this.loadOwned(tx, req.id, actor);

      // Dữ liệu hiện hành: bản nháp phải dựa trên đúng version đang lưu.
      if (current.version !== req.expectedVersion || current.status !== "confirmed") {
        throw new DomainError(
          "STALE_VERSION",
          current.status === "confirmed"
            ? `Booking đã được thay đổi ở nơi khác (phiên bản hiện tại là ${current.version}, không phải ${req.expectedVersion}). Vui lòng tải lại.`
            : "Booking đã bị huỷ ở nơi khác. Vui lòng tải lại.",
          { currentVersion: current.version, status: current.status },
        );
      }

      const now = this.clock.now();
      assertEnoughNotice(slotStart(current.date, current.hour), now, this.rules);

      if (slotStart(req.date, req.hour).getTime() <= now.getTime()) {
        throw new DomainError("INVALID_INPUT", "Slot mới đã qua.");
      }

      const target = this.chooseCourt(tx, current, req);
      if (target.court === current.court && target.date === current.date && target.hour === current.hour) {
        throw new DomainError("INVALID_INPUT", "Lịch mới trùng với lịch hiện tại.");
      }

      try {
        if (!tx.applyReschedule(current.id, req.expectedVersion, target)) {
          throw new DomainError("STALE_VERSION", "Booking vừa bị thay đổi bởi nơi khác. Vui lòng tải lại.");
        }
      } catch (e) {
        if (e instanceof SlotConflictError) throw this.slotTaken(tx, current.id, req.date, req.hour);
        throw e;
      }
      return toView(tx.getBooking(current.id)!);
    });
  }

  // ---- nội bộ ----

  private loadOwned(tx: StoreTx, id: string, actor: Actor): BookingRow {
    const b = tx.getBooking(id);
    if (!b) throw new DomainError("NOT_FOUND", "Không tìm thấy booking.");
    if (b.userId !== actor.userId) {
      throw new DomainError("FORBIDDEN", "Bạn không có quyền với booking này.");
    }
    return b;
  }

  private takenCourts(tx: StoreTx, date: string, hour: number, exceptId: string): Set<number> {
    return new Set(
      tx
        .confirmedOn(date)
        .filter((b) => b.hour === hour && b.id !== exceptId)
        .map((b) => b.court),
    );
  }

  private chooseCourt(tx: StoreTx, current: BookingRow, req: RescheduleRequest): SlotTarget {
    const taken = this.takenCourts(tx, req.date, req.hour, current.id);
    let court: number | undefined;
    if (req.court !== undefined) {
      court = taken.has(req.court) ? undefined : req.court;
    } else if (!taken.has(current.court)) {
      court = current.court; // ưu tiên giữ sân cũ
    } else {
      court = COURTS.find((c) => !taken.has(c));
    }
    if (court === undefined) throw this.slotTaken(tx, current.id, req.date, req.hour);
    return { court, date: req.date, hour: req.hour };
  }

  /** exceptId: booking đang được dời (không tính là chiếm chỗ); "" khi đặt mới. */
  private slotTaken(tx: StoreTx, exceptId: string, date: string, hour: number): DomainError {
    return new DomainError("SLOT_TAKEN", "Slot này đã có người đặt.", {
      alternatives: this.alternatives(tx, exceptId, date, hour),
    });
  }

  private freeSlots(tx: StoreTx, date: string): SlotAvailability[] {
    const now = this.clock.now().getTime();
    const booked = tx.confirmedOn(date);
    return HOURS.filter((h) => slotStart(date, h).getTime() > now).map((hour) => {
      const taken = new Set(booked.filter((b) => b.hour === hour).map((b) => b.court));
      return { date, hour, time: hhmm(hour), freeCourts: COURTS.filter((c) => !taken.has(c)) };
    });
  }

  /**
   * Tối đa 3 slot trống gần giờ yêu cầu nhất trong cùng ngày. Nếu người dùng chọn một sân cụ thể đã kín
   * mà cùng giờ còn sân khác, gợi ý đầu tiên là sân đó ở đúng giờ yêu cầu.
   */
  private alternatives(tx: StoreTx, exceptId: string, date: string, hour: number): Alternative[] {
    const now = this.clock.now().getTime();
    const booked = tx.confirmedOn(date).filter((b) => b.id !== exceptId);
    return HOURS.filter((h) => slotStart(date, h).getTime() > now)
      .sort((a, b) => Math.abs(a - hour) - Math.abs(b - hour) || a - b)
      .flatMap((h) => {
        const taken = new Set(booked.filter((b) => b.hour === h).map((b) => b.court));
        const court = COURTS.find((c) => !taken.has(c));
        return court === undefined ? [] : [{ date, hour: h, time: hhmm(h), court }];
      })
      .slice(0, 3);
  }
}
