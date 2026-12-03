const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function fmtDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const [y, m, day] = date.split("-");
  return `${WEEKDAYS[d.getUTCDay()]} ${day}/${m}/${y}`;
}

export const fmtSlot = (date: string, hour: number): string => `${fmtDate(date)} ${String(hour).padStart(2, "0")}:00`;

export const todayVN = (): string => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
