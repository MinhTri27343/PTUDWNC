import { DomainError } from "./errors";

/** Sân và khung giờ của câu lạc bộ (giả định của lab). */
export const COURTS = [1, 2, 3, 4] as const;
export const FIRST_HOUR = 6;
export const LAST_HOUR = 21; // slot 21:00–22:00 là slot cuối
export const HOURS: number[] = Array.from(
  { length: LAST_HOUR - FIRST_HOUR + 1 },
  (_, i) => FIRST_HOUR + i,
);

/** Rule nghiệp vụ: không đổi lịch trong vòng N giờ trước giờ chơi. Đổi ở đúng một chỗ này. */
export const DEFAULT_MIN_NOTICE_HOURS = 3;

export interface Rules {
  minNoticeHours: number;
}
export const defaultRules: Rules = { minNoticeHours: DEFAULT_MIN_NOTICE_HOURS };

/** Giờ Việt Nam cố định UTC+7 (không có giờ mùa hè). */
export function slotStart(date: string, hour: number): Date {
  return new Date(`${date}T${String(hour).padStart(2, "0")}:00:00+07:00`);
}

export function isValidDate(date: unknown): date is string {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(slotStart(date, 0).getTime());
}

export function assertValidSlot(date: unknown, hour: unknown): asserts date is string {
  if (!isValidDate(date)) {
    throw new DomainError("INVALID_INPUT", "Ngày không hợp lệ (cần dạng YYYY-MM-DD).");
  }
  if (!Number.isInteger(hour) || (hour as number) < FIRST_HOUR || (hour as number) > LAST_HOUR) {
    throw new DomainError("INVALID_INPUT", `Giờ bắt đầu phải từ ${FIRST_HOUR}:00 đến ${LAST_HOUR}:00.`);
  }
}

/** Nhận "18:00", "18" hoặc 18 → 18. Trả null nếu không phải giờ tròn hợp lệ. */
export function parseHour(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) ? v : null;
  const m = /^\s*(\d{1,2})(?::00)?\s*$/.exec(String(v ?? ""));
  return m ? Number(m[1]) : null;
}

const WEEKDAYS_VN = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

/** Ngày hôm nay theo giờ Việt Nam, để agent hiểu "tối Chủ nhật", "ngày mai"… */
export function todayInVietnam(now: Date): { ngay: string; thu: string; gio_hien_tai: string } {
  const s = new Date(now.getTime() + 7 * 3_600_000);
  return {
    ngay: s.toISOString().slice(0, 10),
    thu: WEEKDAYS_VN[s.getUTCDay()]!,
    gio_hien_tai: s.toISOString().slice(11, 16),
  };
}

/** Ném TOO_LATE nếu còn ít hơn minNoticeHours đến giờ chơi hiện tại. Đúng bằng ngưỡng thì vẫn được đổi. */
export function assertEnoughNotice(playsAt: Date, now: Date, rules: Rules): void {
  const msLeft = playsAt.getTime() - now.getTime();
  if (msLeft < rules.minNoticeHours * 3_600_000) {
    const min = Math.max(0, Math.floor(msLeft / 60_000));
    throw new DomainError(
      "TOO_LATE",
      `Không thể đổi lịch trong vòng ${rules.minNoticeHours} giờ trước giờ chơi (còn ${Math.floor(min / 60)} giờ ${min % 60} phút).`,
      { minutesLeft: min, minNoticeHours: rules.minNoticeHours },
    );
  }
}
