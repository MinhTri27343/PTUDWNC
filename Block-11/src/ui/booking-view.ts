import { ApiFailure, api, freeCourtsAt, type Alternative, type BookingView, type SlotAvailability, type User } from "./api";
import { clearDraft, getDraft, onDraftChange, setDraft } from "./draft";
import { esc, fmtSlot } from "./format";
import { header } from "./home-view";
import { createDraftTools, createSlotTool } from "./draft-tools";
import { createBookTool, createMyBookingsTool, createRescheduleTool, type SubmitOutcome } from "./write-tools";
import { askUser, closePendingConfirm } from "./confirm-dialog";
import { registerPageTools, showWebMcpStatus } from "./webmcp";
import { COURTS, HOURS } from "../domain/rules";

interface Banner {
  kind: "ok" | "err" | "info";
  text: string;
  alternatives?: Alternative[];
}

const hhmm = (h: number) => `${String(h).padStart(2, "0")}:00`;

export async function renderBooking(root: HTMLElement, id: string, me: User): Promise<() => void> {
  const cfg = await api.config();
  let booking: BookingView;
  try {
    booking = await api.booking(id);
  } catch (e) {
    const msg = e instanceof ApiFailure ? e.message : "Không tải được booking.";
    root.innerHTML = `${header(me)}<div class="banner err">${esc(msg)}</div><a class="link" href="#/">← Về trang chính</a>`;
    root.querySelector("#logout")?.addEventListener("click", logout);
    return () => {};
  }

  let banner: Banner | null = null;
  let disposed = false;
  let busy = false;

  // Bản nháp luôn bắt đầu sạch: không mang nháp của booking khác sang.
  clearDraft();

  root.innerHTML = `${header(me)}
    <p><a class="link" href="#/">← Đơn của tôi</a>
      <span class="muted"> · Chuyển booking: </span><select id="switch"></select></p>
    <div id="banner"></div>
    <div class="card" id="info"></div>
    <div class="card">
      <h2>Đổi lịch</h2>
      <div class="row">
        <label>Ngày <input type="date" id="f-date" /></label>
        <label>Giờ bắt đầu <select id="f-hour">${HOURS.map((h) => `<option value="${h}">${hhmm(h)}</option>`).join("")}</select></label>
        <label>Sân <select id="f-court"><option value="">Không chọn sân cụ thể</option>${COURTS.map((c) => `<option value="${c}">Sân ${c}</option>`).join("")}</select></label>
      </div>
      <div id="draft"></div>
      <button class="primary" id="confirm" disabled>Xác nhận đổi lịch</button>
      <span id="busy" class="muted"></span>
      <h2 style="margin-top:1rem">Giờ trống ngày đã chọn</h2>
      <div id="slots" class="muted">…</div>
    </div>
    <div class="card" id="demo" hidden>
      <h2>🧪 Giả lập chuyện xảy ra ở nơi khác (DEMO=1)</h2>
      <p class="muted">Soạn bản nháp trước, bấm một nút giả lập, rồi mới bấm <em>Xác nhận</em> để xem server từ chối.</p>
      <button class="demo" id="demo-take">Người khác đặt mất slot của bản nháp</button>
      <button class="demo" id="demo-cancel">Huỷ booking này trên điện thoại</button>
    </div>
    <p class="muted" id="webmcp"></p>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const fDate = $<HTMLInputElement>("#f-date");
  const fHour = $<HTMLSelectElement>("#f-hour");
  const fCourt = $<HTMLSelectElement>("#f-court");
  const confirmBtn = $<HTMLButtonElement>("#confirm");

  root.querySelector("#logout")?.addEventListener("click", logout);
  async function logout() {
    await api.logout();
    location.hash = "#/";
    location.reload();
  }

  // ---- hiển thị ----
  function paintBanner() {
    const el = $("#banner");
    if (!banner) { el.innerHTML = ""; return; }
    const alts = banner.alternatives?.length
      ? `<div class="alts">Gợi ý còn trống: ${banner.alternatives
          .map((a, i) => `<button data-alt="${i}">${esc(fmtSlot(a.date, a.hour))} · Sân ${a.court}</button>`)
          .join("")}</div>`
      : "";
    el.innerHTML = `<div class="banner ${banner.kind}">${esc(banner.text)}${alts}</div>`;
    el.querySelectorAll<HTMLButtonElement>("[data-alt]").forEach((b) =>
      b.addEventListener("click", () => {
        const a = banner!.alternatives![Number(b.dataset.alt)]!;
        fillForm(a.date, a.hour, a.court);
        banner = null;
        paintBanner();
        syncDraft();
      }),
    );
  }

  function paintInfo() {
    const cancelled = booking.status === "cancelled";
    $("#info").innerHTML = `<h2>${esc(booking.id)} ${cancelled ? `<span class="pill bad">Đã huỷ</span>` : `<span class="pill ok">Đã xác nhận</span>`}</h2>
      <p><strong>${esc(fmtSlot(booking.date, booking.hour))}</strong> · Sân ${booking.court} · <span class="muted">phiên bản ${booking.version}</span></p>
      ${booking.note ? `<p class="muted">Ghi chú: <span id="note"></span></p>` : ""}`;
    if (booking.note) $("#note").textContent = booking.note; // textContent: ghi chú là dữ liệu người dùng nhập
    for (const el of [fDate, fHour, fCourt]) el.disabled = cancelled;
  }

  function paintDraft() {
    const d = getDraft();
    const el = $("#draft");
    if (d && d.bookingId === booking.id) {
      el.className = "draft";
      el.innerHTML = `<strong>Bản nháp (chưa lưu):</strong> ${esc(fmtSlot(d.date, d.hour))} · ${d.court ? `Sân ${d.court}` : "không chọn sân cụ thể"}
        <div class="muted">Dựa trên phiên bản ${d.baseVersion} của ${esc(d.bookingId)}. Bị huỷ nếu bạn rời trang.</div>`;
    } else {
      el.className = "draft empty";
      el.textContent = "Chưa có bản nháp. Chỉnh form phía trên, hoặc nhờ trợ lý soạn nháp.";
    }
    confirmBtn.disabled = busy || booking.status !== "confirmed" || !(d && d.bookingId === booking.id);
  }

  async function paintSlots() {
    if (!fDate.value) return;
    const date = fDate.value;
    let slots: SlotAvailability[];
    try { slots = await api.slots(date); } catch { return; }
    if (disposed || fDate.value !== date) return;
    $("#slots").innerHTML = slots.length
      ? `<table>${slots
          .map((s) => `<tr><td class="free">${s.time}</td><td>${s.freeCourts.length ? "Trống: " + s.freeCourts.map((c) => `Sân ${c}`).join(", ") : "<span class='muted'>Kín</span>"}</td></tr>`)
          .join("")}</table>`
      : `<span class="muted">Không còn khung giờ nào.</span>`;
  }

  // ---- form ↔ bản nháp ----
  function fillForm(date: string, hour: number, court: number | null) {
    // Booking cũ có thể nằm ngoài khung 06–21 (ví dụ seed DS-1050 khi demo buổi tối):
    // thêm option tạm để select không bị trống và bản nháp không nhận giờ sai.
    if (![...fHour.options].some((o) => o.value === String(hour))) {
      fHour.add(new Option(`${hhmm(hour)} (lịch hiện tại)`, String(hour)));
    }
    fDate.value = date;
    fHour.value = String(hour);
    fCourt.value = court === null ? "" : String(court);
  }

  function resetForm() {
    fillForm(booking.date, booking.hour, null);
  }

  /** Form khác lịch hiện tại → có bản nháp (gắn id + version hiện tại). Giống lịch hiện tại → không có nháp. */
  function syncDraft() {
    const date = fDate.value;
    const hour = Number(fHour.value);
    const court = fCourt.value === "" ? null : Number(fCourt.value);
    const unchanged = date === booking.date && hour === booking.hour && (court === null || court === booking.court);
    if (!date || unchanged) clearDraft();
    else setDraft({ bookingId: booking.id, baseVersion: booking.version, date, hour, court });
    paintDraft();
    void paintSlots();
  }

  for (const el of [fDate, fHour, fCourt]) el.addEventListener("input", syncDraft);
  const offDraft = onDraftChange(paintDraft);

  // ---- xác nhận: bước DUY NHẤT gửi thay đổi lên server ----
  async function reload() {
    try { booking = await api.booking(booking.id); } catch { /* giữ bản cũ */ }
    resetForm();
    paintInfo();
  }

  /**
   * Gửi bản nháp đang hiển thị. Nút "Xác nhận đổi lịch" và tool WebMCP doi_lich (sau khi người dùng
   * bấm trong hộp xác nhận) đều đi qua đúng hàm này: cùng expectedVersion, cùng xử lý khi bị từ chối.
   */
  async function submitDraft(expected?: { bookingId: string; date: string; hour: number; court: number | null }): Promise<SubmitOutcome> {
    const d = getDraft();
    const matches = d && d.bookingId === booking.id &&
      (!expected || (expected.bookingId === d.bookingId && expected.date === d.date && expected.hour === d.hour && expected.court === d.court));
    if (!d || !matches) {
      const message = "Bản nháp không còn khớp booking/lịch đang mở. Không gửi.";
      banner = { kind: "err", text: message };
      clearDraft(); paintBanner();
      return { ok: false, code: "DRAFT_MISMATCH", message };
    }
    if (busy) return { ok: false, code: "BUSY", message: "Đang gửi một yêu cầu khác." };
    busy = true; paintDraft(); $("#busy").textContent = " Đang gửi…";
    try {
      booking = await api.reschedule(booking.id, {
        date: d.date, hour: d.hour, court: d.court ?? undefined, expectedVersion: d.baseVersion,
      });
      clearDraft();
      resetForm();
      paintInfo();
      banner = { kind: "ok", text: `Đã đổi lịch: ${fmtSlot(booking.date, booking.hour)} · Sân ${booking.court}.` };
      return { ok: true, booking };
    } catch (e) {
      const f = e instanceof ApiFailure ? e : null;
      // Bị từ chối: bản nháp dựa trên dữ liệu cũ nên bỏ đi, đọc lại dữ liệu hiện hành.
      clearDraft();
      await reload();
      banner = {
        kind: "err",
        text: f ? `Không đổi được (${f.code}): ${f.message} Bản nháp đã bị huỷ.` : "Không kết nối được máy chủ.",
        alternatives: f?.code === "SLOT_TAKEN" ? f.alternatives : undefined,
      };
      return f
        ? { ok: false, code: f.code, message: f.message, details: { alternatives: f.alternatives } }
        : { ok: false, code: "NETWORK", message: "Không kết nối được máy chủ." };
    } finally {
      busy = false; $("#busy").textContent = "";
      paintBanner(); paintDraft(); void paintSlots();
    }
  }

  confirmBtn.addEventListener("click", () => void submitDraft());

  // ---- giả lập (chỉ khi DEMO=1) ----
  if (cfg.demo) {
    $("#demo").hidden = false;
    $("#demo-take").addEventListener("click", async () => {
      const d = getDraft();
      if (!d) { banner = { kind: "info", text: "Hãy soạn bản nháp trước." }; paintBanner(); return; }
      await api.demo.takeSlot({ date: d.date, hour: d.hour, court: d.court ?? undefined });
      banner = { kind: "info", text: "Đã giả lập: người khác vừa đặt slot của bản nháp. Trang chưa hay biết — hãy bấm Xác nhận." };
      paintBanner(); void paintSlots();
    });
    $("#demo-cancel").addEventListener("click", async () => {
      await api.demo.cancel(booking.id);
      banner = { kind: "info", text: "Đã giả lập: booking bị huỷ trên điện thoại. Trang chưa hay biết — hãy bấm Xác nhận." };
      paintBanner();
    });
  }

  // ---- chuyển sang booking khác: nháp bị huỷ vì unmount ----
  const sw = $<HTMLSelectElement>("#switch");
  async function refreshSwitch() {
    const list = await api.bookings();
    if (disposed) return;
    sw.innerHTML = list.map((b) => `<option value="${esc(b.id)}" ${b.id === booking.id ? "selected" : ""}>${esc(b.id)} · ${esc(fmtSlot(b.date, b.hour))}</option>`).join("");
  }
  void refreshSwitch();
  sw.addEventListener("change", () => { location.hash = `#/booking/${sw.value}`; });

  // ---- WebMCP: tool sống đúng bằng thời gian trang chi tiết này được mở ----
  const draftDeps = {
    getOpenBooking: () => (disposed ? null : booking),
    applyDraft({ date, hour, court }: { date: string; hour: number; court: number | null }) {
      if (date === booking.date && hour === booking.hour && (court === null || court === booking.court)) {
        throw new Error("Lịch này trùng với lịch hiện tại của booking, không có gì để đổi.");
      }
      fillForm(date, hour, court);
      syncDraft();
    },
  };
  const handle = registerPageTools([
    ...createDraftTools(draftDeps),
    createRescheduleTool({ ...draftDeps, ask: askUser, submitDraft }),
    createSlotTool(api.slots),
    createMyBookingsTool(api.bookings),
    createBookTool({ ask: askUser, book: api.book, freeCourts: freeCourtsAt, onBooked: () => void refreshSwitch() }),
  ]);
  showWebMcpStatus($("#webmcp"), handle, () => disposed);

  paintInfo();
  resetForm();
  paintDraft();
  void paintSlots();

  return () => {
    disposed = true;
    handle.dispose(); // gỡ tool: abort signal
    closePendingConfirm(); // hộp xác nhận đang chờ → coi như Huỷ, không ghi gì
    offDraft();
    clearDraft(); // rời booking → bỏ nháp
  };
}
