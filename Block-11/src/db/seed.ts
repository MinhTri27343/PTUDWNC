import type { SqliteStore } from "./sqlite-store";

const VN_OFFSET_MS = 7 * 3_600_000;

/** Ngày/giờ theo giờ Việt Nam (UTC+7). */
function vnParts(d: Date): { date: string; hour: number; weekday: number } {
  const s = new Date(d.getTime() + VN_OFFSET_MS);
  return { date: s.toISOString().slice(0, 10), hour: s.getUTCHours(), weekday: s.getUTCDay() };
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface SeedInfo {
  saturday: string;
  sunday: string;
  todayPlay: { date: string; hour: number };
}

/**
 * Dữ liệu của bài giảng, tính theo giờ hiện tại để demo không bị "hết hạn":
 * - DS-1042 (Minh): Sân 3, thứ Bảy đầu tiên cách hôm nay ≥ 7 ngày, 18:00, version 7.
 * - DS-1043 (Lan): Sân 1, Chủ nhật hôm sau, 18:00 — người khác đã giữ slot.
 * - DS-1050 (Minh): chơi sau ~2 giờ 30 phút nữa → bị rule 3 giờ chặn.
 */
export function seedDemoData(store: SqliteStore, now: Date): SeedInfo {
  store.clearBookings();
  store.upsertUser("minh", "Minh");
  store.upsertUser("lan", "Lan");

  const today = vnParts(now);
  let saturday = addDays(today.date, 7);
  while (new Date(`${saturday}T00:00:00Z`).getUTCDay() !== 6) saturday = addDays(saturday, 1);
  const sunday = addDays(saturday, 1);

  store.insertBooking({
    id: "DS-1042", userId: "minh", court: 3, date: saturday, hour: 18, version: 7,
    status: "confirmed", note: "Mang vợt dự phòng cho bạn.",
  });
  store.insertBooking({
    id: "DS-1043", userId: "lan", court: 1, date: sunday, hour: 18, version: 1,
    status: "confirmed", note: "",
  });

  const soon = vnParts(new Date(now.getTime() + 150 * 60_000)); // +2 giờ 30 phút, làm tròn xuống giờ
  store.insertBooking({
    id: "DS-1050", userId: "minh", court: 2, date: soon.date, hour: soon.hour, version: 1,
    status: "confirmed", note: "",
  });

  return { saturday, sunday, todayPlay: { date: soon.date, hour: soon.hour } };
}
