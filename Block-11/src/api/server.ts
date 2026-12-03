import express, { type ErrorRequestHandler, type Express, type NextFunction, type Request, type Response } from "express";
import { BookingService, type Actor } from "../domain/booking-service";
import type { Clock } from "../domain/clock";
import { DomainError, HTTP_STATUS } from "../domain/errors";
import type { SqliteStore } from "../db/sqlite-store";
import { mountDemoRoutes } from "./demo-routes";
import { SID_COOKIE, Sessions, readCookie } from "./session";

export interface AppDeps {
  service: BookingService;
  store: SqliteStore;
  clock: Clock;
  sessions?: Sessions;
  demo?: boolean;
}

type AuthedRequest = Request & { actor: Actor };

export function createApp(deps: AppDeps): Express {
  const { service, store, clock, demo = false } = deps;
  const sessions = deps.sessions ?? new Sessions();
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  // Quyền ở cửa vào "trang": cookie phiên. Server vẫn kiểm tra lại ở service cho từng booking.
  const requireUser = (req: Request, res: Response, next: NextFunction) => {
    const userId = sessions.userOf(readCookie(req, SID_COOKIE));
    if (!userId) {
      res.status(401).json({ error: { code: "UNAUTHENTICATED", message: "Bạn chưa đăng nhập." } });
      return;
    }
    (req as AuthedRequest).actor = { userId, via: "session" };
    next();
  };

  app.get("/api/config", (_req, res) => {
    res.json({ demo });
  });

  app.get("/api/users", (_req, res) => {
    res.json(store.listUsers());
  });

  app.post("/api/login", (req, res) => {
    const user = store.getUser(String(req.body?.user ?? ""));
    if (!user) {
      res.status(400).json({ error: { code: "INVALID_INPUT", message: "Người dùng không tồn tại." } });
      return;
    }
    const sid = sessions.create(user.id);
    res.setHeader("Set-Cookie", `${SID_COOKIE}=${sid}; HttpOnly; SameSite=Lax; Path=/`);
    res.json(user);
  });

  app.post("/api/logout", (req, res) => {
    sessions.destroy(readCookie(req, SID_COOKIE));
    res.setHeader("Set-Cookie", `${SID_COOKIE}=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/`);
    res.json({ ok: true });
  });

  app.get("/api/me", (req, res) => {
    const userId = sessions.userOf(readCookie(req, SID_COOKIE));
    const user = userId ? store.getUser(userId) : undefined;
    res.json(user ?? null);
  });

  // Dữ liệu công khai: không cần đăng nhập.
  app.get("/api/slots", (req, res) => {
    res.json(service.listFreeSlots(String(req.query.date ?? "")));
  });

  app.get("/api/bookings", requireUser, (req, res) => {
    res.json(service.listMyBookings((req as AuthedRequest).actor));
  });

  app.get("/api/bookings/:id", requireUser, (req, res) => {
    res.json(service.getBooking(String(req.params.id), (req as AuthedRequest).actor));
  });

  app.post("/api/bookings", requireUser, (req, res) => {
    if (!req.is("application/json")) {
      res.status(415).json({ error: { code: "INVALID_INPUT", message: "Cần Content-Type: application/json." } });
      return;
    }
    const { date, hour, court } = req.body ?? {};
    const out = service.book(
      { date, hour, court: court === null || court === undefined || court === "" ? undefined : court },
      (req as AuthedRequest).actor,
    );
    res.status(201).json(out);
  });

  app.patch("/api/bookings/:id/reschedule", requireUser, (req, res) => {
    // Ghi chỉ nhận JSON: cùng SameSite=Lax, form chéo trang không gửi được request này.
    if (!req.is("application/json")) {
      res.status(415).json({ error: { code: "INVALID_INPUT", message: "Cần Content-Type: application/json." } });
      return;
    }
    const { date, hour, court, expectedVersion } = req.body ?? {};
    const out = service.reschedule(
      {
        id: String(req.params.id),
        date,
        hour,
        court: court === null || court === undefined || court === "" ? undefined : court,
        expectedVersion,
      },
      (req as AuthedRequest).actor,
    );
    res.json(out);
  });

  if (demo) mountDemoRoutes(app, store, clock);

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof DomainError) {
      res.status(HTTP_STATUS[err.code]).json({ error: { code: err.code, message: err.message, details: err.details } });
      return;
    }
    // Lỗi phía client do body-parser ném (JSON hỏng, body quá lớn…): trả đúng mã 4xx, không phải 500.
    const status = (err as { status?: number }).status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({ error: { code: "INVALID_INPUT", message: "Dữ liệu gửi lên không hợp lệ." } });
      return;
    }
    console.error(err);
    res.status(500).json({ error: { code: "INTERNAL", message: "Lỗi máy chủ." } });
  };
  app.use(onError);
  return app;
}
