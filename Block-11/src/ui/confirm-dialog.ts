/**
 * Hộp xác nhận cho các tool WebMCP có ghi dữ liệu (dat_san, doi_lich).
 *
 * Bước xác nhận nằm trong CODE CỦA TRANG, không phụ thuộc agent có "tự giác" hỏi người dùng hay không:
 * tool gọi askUser() và chờ; chỉ khi người dùng bấm "Xác nhận" thì tool mới gửi request ghi.
 * - Chỉ nhận cú bấm thật (event.isTrusted): script trong trang (kể cả agent chạy JS) không bấm hộ được.
 * - Mỗi lúc chỉ một hộp; hết thời gian thì coi như không đồng ý.
 */

export interface ConfirmRequest {
  title: string;
  rows: [label: string, value: string][];
  note?: string;
  confirmText: string;
}

export type ConfirmResult = "confirmed" | "cancelled" | "timeout" | "busy";

export const CONFIRM_TIMEOUT_MS = 120_000;

let closeCurrent: ((r: ConfirmResult) => void) | null = null;

/** Đóng hộp đang mở (nếu có) như thể người dùng bấm Huỷ — gọi khi rời trang. */
export function closePendingConfirm(): void {
  closeCurrent?.("cancelled");
}

export function askUser(req: ConfirmRequest, signal?: AbortSignal, timeoutMs = CONFIRM_TIMEOUT_MS): Promise<ConfirmResult> {
  if (closeCurrent) return Promise.resolve("busy");
  if (signal?.aborted) return Promise.resolve("cancelled");

  return new Promise<ConfirmResult>((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "confirm";
    dlg.setAttribute("aria-labelledby", "confirm-title");

    const badge = document.createElement("p");
    badge.className = "confirm-badge";
    badge.textContent = "🤖 Trợ lý AI đề nghị thao tác này — chỉ bạn mới xác nhận được";
    const h = document.createElement("h2");
    h.id = "confirm-title";
    h.textContent = req.title;
    const table = document.createElement("table");
    for (const [label, value] of req.rows) {
      const tr = table.insertRow();
      tr.insertCell().textContent = label;
      const td = tr.insertCell();
      td.textContent = value; // textContent: giá trị có thể đến từ agent — không chèn HTML
      td.className = "strong";
    }
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = req.note ?? "";
    const actions = document.createElement("div");
    actions.className = "row confirm-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.textContent = "Huỷ";
    const okBtn = document.createElement("button");
    okBtn.className = "primary";
    okBtn.textContent = req.confirmText;
    actions.append(cancelBtn, okBtn);
    dlg.append(badge, h, table, note, actions);
    document.body.append(dlg);

    let done = false;
    const finish = (r: ConfirmResult) => {
      if (done) return;
      done = true;
      closeCurrent = null;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (dlg.open) dlg.close();
      dlg.remove();
      resolve(r);
    };
    const onAbort = () => finish("cancelled");
    const timer = setTimeout(() => finish("timeout"), timeoutMs);
    closeCurrent = finish;
    signal?.addEventListener("abort", onAbort);

    okBtn.addEventListener("click", (e) => {
      if (!e.isTrusted) return; // bỏ qua click giả lập bằng script
      finish("confirmed");
    });
    cancelBtn.addEventListener("click", () => finish("cancelled"));
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish("cancelled"); // phím Esc
    });

    dlg.showModal();
    cancelBtn.focus(); // mặc định focus vào Huỷ: Enter vô tình không lưu
  });
}
