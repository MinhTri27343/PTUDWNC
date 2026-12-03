/** Cổng lưu trữ do domain định nghĩa; lớp db cài đặt. Domain không import ngược từ db/api/mcp/ui. */

export type BookingStatus = "confirmed" | "cancelled";

export interface BookingRow {
  id: string;
  userId: string;
  court: number;
  date: string; // YYYY-MM-DD
  hour: number; // giờ bắt đầu, slot dài 1 giờ
  version: number;
  status: BookingStatus;
  note: string; // văn bản tự do do người dùng nhập — KHÔNG tin cậy
}

export interface SlotTarget {
  court: number;
  date: string;
  hour: number;
}

export interface StoreTx {
  getBooking(id: string): BookingRow | undefined;
  /** Các booking đang hiệu lực (confirmed) trong ngày. */
  confirmedOn(date: string): BookingRow[];
  confirmedFor(userId: string): BookingRow[];
  /**
   * Ghi có điều kiện: chỉ thành công nếu version khớp VÀ booking còn confirmed.
   * Trả false nếu điều kiện không thỏa. Vi phạm slot trùng sẽ ném lỗi SLOT_CONFLICT.
   */
  applyReschedule(id: string, expectedVersion: number, to: SlotTarget): boolean;
  /** Thêm booking mới. Trùng slot đang hiệu lực sẽ ném SlotConflictError. */
  insertBooking(row: BookingRow): void;
  /** Số lớn nhất trong các mã dạng DS-<số>, 0 nếu chưa có. */
  maxBookingNumber(): number;
}

export class SlotConflictError extends Error {
  constructor() {
    super("SLOT_CONFLICT");
    this.name = "SlotConflictError";
  }
}

export interface BookingStore {
  /** Chạy fn trong một transaction ghi (đồng bộ, atomic). */
  transaction<T>(fn: (tx: StoreTx) => T): T;
}
