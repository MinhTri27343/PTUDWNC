/**
 * Bản nháp đổi lịch — CHỈ nằm trong trang (client), không bao giờ lưu lên server.
 * Gắn với đúng một booking và đúng version mà nó dựa trên; bị huỷ khi rời booking đó.
 */
export interface Draft {
  bookingId: string;
  baseVersion: number;
  date: string;
  hour: number;
  court: number | null; // null = không chọn sân cụ thể
}

let current: Draft | null = null;
const listeners = new Set<() => void>();

export const getDraft = (): Draft | null => current;

export function setDraft(d: Draft): void {
  current = { ...d };
  listeners.forEach((l) => l());
}

export function clearDraft(): void {
  if (current === null) return;
  current = null;
  listeners.forEach((l) => l());
}

export function onDraftChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
