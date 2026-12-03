import { api, freeCourtsAt, type BookingView, type SlotAvailability, type User } from "./api";
import { createSlotTool } from "./draft-tools";
import { createBookTool, createMyBookingsTool } from "./write-tools";
import { askUser, closePendingConfirm } from "./confirm-dialog";
import { registerPageTools, showWebMcpStatus } from "./webmcp";
import { esc, fmtDate, fmtSlot, todayVN } from "./format";

export function header(me: User | null): string {
  return `<header class="top">
    <h1><a href="#/">🏸 Đặt sân cầu lông</a></h1>
    <div>${me ? `Xin chào <strong>${esc(me.name)}</strong> <button id="logout">Đăng xuất</button>` : ""}</div>
  </header>`;
}

export function renderLogin(root: HTMLElement): () => void {
  root.innerHTML = `${header(null)}
    <div class="card"><h2>Đăng nhập (giả lập, không mật khẩu)</h2><div class="row" id="users">Đang tải…</div></div>`;
  void api.users().then((users) => {
    const box = root.querySelector("#users")!;
    box.innerHTML = users.map((u) => `<button data-u="${esc(u.id)}">${esc(u.name)}</button>`).join("");
    box.querySelectorAll<HTMLButtonElement>("button").forEach((b) =>
      b.addEventListener("click", async () => {
        await api.login(b.dataset.u!);
        location.hash = "#/";
        location.reload();
      }),
    );
  });
  return () => {};
}

export async function renderHome(root: HTMLElement, me: User): Promise<() => void> {
  const bookingRows = (list: BookingView[]) =>
    list.length
      ? list
          .map(
            (b) => `<tr><td><a class="link" href="#/booking/${esc(b.id)}">${esc(b.id)}</a></td>
              <td>Sân ${b.court}</td><td>${esc(fmtSlot(b.date, b.hour))}</td><td class="muted">v${b.version}</td></tr>`,
          )
          .join("")
      : `<tr><td class="muted">Chưa có đơn nào.</td></tr>`;
  const bookings = await api.bookings();
  root.innerHTML = `${header(me)}
    <div id="banner"></div>
    <div class="card"><h2>Đơn của tôi</h2><table id="mine">${bookingRows(bookings)}</table></div>
    <div class="card"><h2>Giờ trống</h2>
      <label>Ngày <input type="date" id="day" value="${todayVN()}" /></label>
      <div id="free" class="muted">Đang tải…</div>
    </div>
    <p class="muted" id="webmcp"></p>`;

  const day = root.querySelector<HTMLInputElement>("#day")!;
  const free = root.querySelector("#free")!;
  const load = async (): Promise<SlotAvailability[]> => {
    if (!day.value) return [];
    const slots = await api.slots(day.value);
    free.innerHTML = slots.length
      ? `<p>${esc(fmtDate(day.value))}</p><table>${slots
          .map((s) => `<tr><td class="free">${s.time}</td><td>${s.freeCourts.length ? "Trống: " + s.freeCourts.map((c) => `Sân ${c}`).join(", ") : "<span class='muted'>Kín</span>"}</td></tr>`)
          .join("")}</table>`
      : `<p class="muted">Không còn khung giờ nào trong ngày này.</p>`;
    return slots;
  };
  day.addEventListener("change", () => void load());
  root.querySelector("#logout")!.addEventListener("click", async () => {
    await api.logout();
    location.hash = "#/";
    location.reload();
  });
  await load();

  // WebMCP: trợ lý trong trình duyệt tra giờ trống / xem đơn / đặt sân. Bảng trên trang cập nhật để người dùng thấy.
  let disposed = false;
  const handle = registerPageTools([
    createSlotTool(async (date) => {
      day.value = date;
      return load();
    }),
    createMyBookingsTool(api.bookings),
    createBookTool({
      ask: askUser,
      book: api.book,
      freeCourts: freeCourtsAt,
      async onBooked(b) {
        if (disposed) return;
        root.querySelector("#mine")!.innerHTML = bookingRows(await api.bookings());
        root.querySelector("#banner")!.innerHTML =
          `<div class="banner ok">Đã đặt ${esc(b.id)}: ${esc(fmtSlot(b.date, b.hour))} · Sân ${b.court}.</div>`;
        day.value = b.date;
        void load();
      },
    }),
  ]);
  showWebMcpStatus(root.querySelector("#webmcp")!, handle, () => disposed);
  return () => {
    disposed = true;
    handle.dispose();
    closePendingConfirm();
  };
}
