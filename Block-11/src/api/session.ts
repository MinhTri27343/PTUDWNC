import { randomBytes } from "node:crypto";
import type { Request } from "express";

/** Phiên đăng nhập giả lập: chọn user, nhận cookie sid. Không mật khẩu (chỉ dành cho lab). */
export class Sessions {
  private readonly map = new Map<string, string>();

  create(userId: string): string {
    const sid = randomBytes(24).toString("hex");
    this.map.set(sid, userId);
    return sid;
  }

  userOf(sid: string | undefined): string | undefined {
    return sid ? this.map.get(sid) : undefined;
  }

  destroy(sid: string | undefined): void {
    if (sid) this.map.delete(sid);
  }
}

export const SID_COOKIE = "sid";

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}
