import { api } from "./api";
import { renderBooking } from "./booking-view";
import { renderHome, renderLogin } from "./home-view";

let unmount: (() => void) | null = null;

/** Một lần render: gỡ view cũ (tool WebMCP, bản nháp) rồi dựng view theo hash hiện tại. */
async function render(): Promise<void> {
  unmount?.();
  unmount = null;

  const root = document.getElementById("app")!;
  const me = await api.me();
  const match = /^#\/booking\/([\w-]+)$/.exec(location.hash);
  unmount = !me ? renderLogin(root) : match ? await renderBooking(root, match[1]!, me) : await renderHome(root, me);
}

/**
 * Các lần render chạy tuần tự: lần sau chỉ bắt đầu khi lần trước đã dựng xong và đã có hàm gỡ.
 * Tránh race khi người dùng đổi trang nhanh (view cũ đè view mới, hoặc gỡ nhầm nháp của view mới).
 */
let queue: Promise<void> = Promise.resolve();
const schedule = () => {
  queue = queue.then(render).catch((e) => {
    console.error(e);
    document.getElementById("app")!.innerHTML =
      `<div class="banner err">Không tải được trang. Kiểm tra máy chủ rồi tải lại.</div>`;
  });
};

window.addEventListener("hashchange", schedule);
schedule();
