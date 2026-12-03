import type { Alternative, BookingView, SlotAvailability } from "../domain/booking-service";

export type { Alternative, BookingView, SlotAvailability };

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
  get alternatives(): Alternative[] {
    return (this.details.alternatives as Alternative[] | undefined) ?? [];
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = (data as { error?: { code: string; message: string; details?: Record<string, unknown> } } | null)?.error;
    throw new ApiFailure(res.status, e?.code ?? "UNKNOWN", e?.message ?? `Lỗi ${res.status}`, e?.details ?? {});
  }
  return data as T;
}

export interface User {
  id: string;
  name: string;
}

export const api = {
  config: () => request<{ demo: boolean }>("GET", "/api/config"),
  users: () => request<User[]>("GET", "/api/users"),
  me: () => request<User | null>("GET", "/api/me"),
  login: (user: string) => request<User>("POST", "/api/login", { user }),
  logout: () => request<{ ok: true }>("POST", "/api/logout", {}),
  slots: (date: string) => request<SlotAvailability[]>("GET", `/api/slots?date=${encodeURIComponent(date)}`),
  bookings: () => request<BookingView[]>("GET", "/api/bookings"),
  booking: (id: string) => request<BookingView>("GET", `/api/bookings/${encodeURIComponent(id)}`),
  book: (body: { date: string; hour: number; court?: number }) => request<BookingView>("POST", "/api/bookings", body),
  reschedule: (id: string, body: { date: string; hour: number; court?: number; expectedVersion: number }) =>
    request<BookingView>("PATCH", `/api/bookings/${encodeURIComponent(id)}/reschedule`, body),
  demo: {
    takeSlot: (body: { date: string; hour: number; court?: number }) => request<{ created: string[] }>("POST", "/__demo/take-slot", body),
    cancel: (id: string) => request<{ ok: boolean }>("POST", "/__demo/cancel-booking", { id }),
    reset: () => request<unknown>("POST", "/__demo/reset", {}),
  },
};

/** Các sân còn trống ở đúng (ngày, giờ); slot đã qua hoặc không có trong danh sách → []. */
export async function freeCourtsAt(date: string, hour: number): Promise<number[]> {
  const time = `${String(hour).padStart(2, "0")}:00`;
  return (await api.slots(date)).find((s) => s.time === time)?.freeCourts ?? [];
}
