import {
  createMessage,
  isShopLiteMessage,
  type Activity,
  type DemoFaults,
  type RemoteName,
  type ShopLiteMessage,
  type Store,
} from "@shoplite/contracts";
import "./style.css";

type RemoteManifest = Record<RemoteName, string> & { api: string };
type RemoteState = { url: string; origin: string; frame?: HTMLIFrameElement };

const params = new URLSearchParams(location.search);
const userId = params.get("user") ?? "an";
const userNames: Record<string, string> = { an: "An", binh: "Bình" };
const userName = userNames[userId] ?? userId;
const app = document.querySelector<HTMLDivElement>("#app")!;
let apiUrl = "http://localhost:5180";
let activitySocket: WebSocket | undefined;
const faults: DemoFaults = {};

app.innerHTML = `
  <header class="topbar">
    <a class="brand" href="#" aria-label="ShopLite home"><span class="brand-mark">S</span><span>shop<span>lite</span></span></a>
    <div class="delivery-summary"><span class="eyebrow">Cửa hàng đang mua</span><strong id="active-store">Chọn cửa hàng gần bạn</strong></div>
    <div class="header-actions">
      <span class="live-pill" id="realtime-status"><i></i> Realtime</span>
      <span class="user-chip">${userName.slice(0, 1).toUpperCase()}<b>${userName}</b></span>
      <button class="demo-button" id="open-demo" type="button">Demo lỗi</button>
      <button class="cart-summary" type="button"><span>Giỏ hàng</span><b id="cart-count">0</b></button>
    </div>
  </header>
  <section class="hero">
    <div><span class="kicker">MULTI-USER · REALTIME · FAILURE SCENARIOS</span><h1>Mua sắm quanh bạn,<br><em>cùng nhau, tức thời.</em></h1></div>
    <p>Hai người dùng, ba remote độc lập và một nguồn tồn kho dùng chung.</p>
  </section>
  <main class="workspace" aria-label="ShopLite micro frontend workspace">
    <section class="remote-panel map-panel" data-remote="map"><div class="panel-heading"><div><span class="step">01</span><h2>Chọn cửa hàng</h2></div><span class="tech react">React</span></div><div class="frame-host"></div></section>
    <section class="remote-panel products-panel" data-remote="products"><div class="panel-heading"><div><span class="step">02</span><h2>Khám phá sản phẩm</h2></div><span class="tech vue">Vue</span></div><div class="frame-host"></div></section>
    <section class="remote-panel cart-panel" data-remote="cart"><div class="panel-heading"><div><span class="step">03</span><h2>Giỏ của ${userName}</h2></div><span class="tech svelte">Svelte</span></div><div class="frame-host"></div></section>
  </main>
  <footer><span>ShopLite MFE Lab · User ${userName}</span><span>REST + WebSocket · Contract v1.0 · Independent failure boundaries</span></footer>
  <div class="toast" id="toast" role="status"></div>
  <aside class="demo-drawer" id="demo-drawer" aria-hidden="true">
    <div class="drawer-head"><div><small>CHAOS ENGINEERING</small><h2>Demo Control Center</h2></div><button id="close-demo" aria-label="Đóng">×</button></div>
    <div class="persona-card"><span class="avatar">${userName[0].toUpperCase()}</span><div><small>Phiên hiện tại</small><strong>${userName}</strong></div><a href="?user=${userId === "an" ? "binh" : "an"}" target="_blank">Mở User ${userId === "an" ? "Bình" : "An"} ↗</a></div>
    <section><h3>Remote failure</h3>
      <label><span><b>Products phản hồi chậm</b><small>Trì hoãn ready trong 5 giây</small></span><input type="checkbox" data-fault="slowProducts"></label>
      <label><span><b>Cart không tải được</b><small>Giả lập deployment URL lỗi</small></span><input type="checkbox" data-fault="cartUnavailable"></label>
      <label><span><b>Cart runtime crash</b><small>Lỗi sau khi remote đã tải</small></span><input type="checkbox" data-fault="cartCrash"></label>
    </section>
    <section><h3>Contract & network</h3>
      <label><span><b>Contract version 2.0</b><small>Shell từ chối message không tương thích</small></span><input type="checkbox" data-fault="contractMismatch"></label>
      <label><span><b>Payload không hợp lệ</b><small>Gửi product thiếu id</small></span><input type="checkbox" data-fault="invalidPayload"></label>
      <label><span><b>Backend trả lỗi 500</b><small>Cart giữ state cũ và cho retry</small></span><input type="checkbox" data-fault="apiError"></label>
      <label><span><b>Ngắt WebSocket</b><small>Products đánh dấu dữ liệu stale</small></span><input type="checkbox" data-fault="websocketOffline"></label>
    </section>
    <section><h3>Xung đột CSS</h3>
      <label><span><b>CSS global không scope trong Cart</b><small>Button/input Cart bị đổi kiểu; iframe khác vẫn an toàn</small></span><input type="checkbox" data-fault="cssConflict"></label>
      <label><span><b>Nạp CSS Cart vào document Shell</b><small>So sánh ghép chung DOM: CSS remote làm hỏng nút, tiêu đề Shell. Các iframe vẫn cô lập.</small></span><input type="checkbox" data-fault="cssSharedDom"></label>
      <p style="font-size:10px;line-height:1.5">CSS không tự xuyên qua iframe. Chế độ thứ hai chủ động nạp stylesheet remote vào Shell để minh họa rủi ro CSS global khi ghép chung document.</p>
    </section>
    <section><h3>Multi-user race condition</h3><div class="scenario-actions"><button id="last-item">Đặt Cold Brew còn 1</button><button id="reset-demo">Reset dữ liệu</button></div></section>
    <section class="activity-section"><h3>Hoạt động realtime</h3><div id="activity-feed" class="activity-feed"><p>Chưa có hoạt động.</p></div></section>
  </aside>
  <div class="drawer-backdrop" id="drawer-backdrop"></div>
`;

const remoteStates = new Map<RemoteName, RemoteState>();

function showToast(text: string, kind: "info" | "error" = "info") {
  const toast = document.querySelector<HTMLElement>("#toast")!;
  toast.textContent = text;
  toast.className = `toast visible ${kind}`;
  window.setTimeout(() => { toast.className = "toast"; }, 2800);
}

function setPanelState(name: RemoteName, state: "loading" | "ready" | "error", detail = "") {
  const panel = document.querySelector<HTMLElement>(`[data-remote="${name}"]`)!;
  panel.dataset.state = state;
  panel.querySelector(".frame-status")?.remove();
  if (state !== "ready") {
    const status = document.createElement("div");
    status.className = `frame-status ${state}`;
    status.innerHTML = state === "loading" ? `<span class="loader"></span><strong>Đang kết nối remote…</strong>` : `<strong>Không thể sử dụng ${name}</strong><small>${detail}</small><button type="button">Thử lại</button>`;
    status.querySelector("button")?.addEventListener("click", () => mountRemote(name));
    panel.querySelector(".frame-host")!.append(status);
  }
}

function mountRemote(name: RemoteName) {
  const state = remoteStates.get(name);
  if (!state) return;
  const host = document.querySelector<HTMLElement>(`[data-remote="${name}"] .frame-host`)!;
  host.innerHTML = "";
  setPanelState(name, "loading");
  const frame = document.createElement("iframe");
  const target = state.url;
  const url = new URL(target);
  url.searchParams.set("shellOrigin", location.origin);
  url.searchParams.set("apiUrl", apiUrl);
  url.searchParams.set("user", userId);
  url.searchParams.set("userName", userName);
  frame.src = url.toString();
  frame.title = `ShopLite ${name} remote`;
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.addEventListener("error", () => setPanelState(name, "error", "Lỗi tải iframe"));
  host.prepend(frame);
  state.frame = frame;
  window.setTimeout(() => { if (panelState(name) !== "ready") setPanelState(name, "error", "Remote không phản hồi trong 8 giây"); }, 8000);
}

function panelState(name: RemoteName) {
  return document.querySelector(`[data-remote="${name}"]`)?.getAttribute("data-state");
}
function postTo(name: RemoteName, message: ShopLiteMessage) {
  const state = remoteStates.get(name);
  state?.frame?.contentWindow?.postMessage(message, state.origin);
}
function sendFaults() {
  postTo("products", createMessage("shell", "demo:set-faults", faults));
  postTo("cart", createMessage("shell", "demo:set-faults", faults));
}

function handleRemoteMessage(event: MessageEvent) {
  const knownSender = ([...remoteStates.entries()] as [RemoteName, RemoteState][]).find(([, state]) => state.origin === event.origin && state.frame?.contentWindow === event.source)?.[0];
  if (!isShopLiteMessage(event.data)) {
    if (knownSender && typeof event.data === "object" && event.data && "version" in event.data) showToast(`Đã từ chối contract ${(event.data as { version: string }).version} từ ${knownSender}`, "error");
    return;
  }
  if (event.data.source === "shell") return;
  const message = event.data;
  const source = message.source as RemoteName;
  const state = remoteStates.get(source);
  if (!state || event.origin !== state.origin || event.source !== state.frame?.contentWindow) return;
  switch (message.type) {
    case "remote:ready":
      setPanelState(source, "ready");
      window.setTimeout(sendFaults);
      break;
    case "store:selected": {
      const store = message.payload as Store;
      if (!store?.id || !store?.name) return;
      document.querySelector("#active-store")!.textContent = store.name;
      postTo("products", createMessage("shell", "catalog:set-store", store));
      postTo("cart", createMessage("shell", "catalog:set-store", store));
      break;
    }
    case "cart:item-requested":
      postTo("cart", createMessage("shell", "cart:add-item", message.payload));
      break;
    case "cart:changed": {
      const payload = message.payload as { totalItems?: number };
      document.querySelector("#cart-count")!.textContent = String(payload.totalItems ?? 0);
      break;
    }
    case "cart:item-rejected":
      showToast((message.payload as { message?: string }).message ?? "Không thể thêm sản phẩm", "error");
      postTo("products", createMessage("shell", "catalog:refresh"));
      break;
    case "connection:changed": {
      const online = Boolean((message.payload as { online?: boolean }).online);
      const status = document.querySelector<HTMLElement>("#realtime-status")!;
      status.classList.toggle("offline", !online);
      status.lastChild!.textContent = online ? " Realtime" : " Mất kết nối";
      break;
    }
    case "remote:error":
      setPanelState(source, "error", String((message.payload as { message?: string }).message ?? "Runtime error"));
      break;
  }
}

function addActivity(activity: Activity) {
  const feed = document.querySelector<HTMLElement>("#activity-feed")!;
  if (feed.querySelector("p")) feed.innerHTML = "";
  const item = document.createElement("div");
  item.className = "activity-item";
  item.innerHTML = `<span>${new Date(activity.timestamp).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span><p><b>${activity.userId}</b> ${activity.detail}</p>`;
  feed.prepend(item);
  while (feed.children.length > 8) feed.lastElementChild?.remove();
}

function connectActivity() {
  activitySocket?.close();
  activitySocket = new WebSocket(apiUrl.replace(/^http/, "ws") + "/realtime");
  activitySocket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.type === "activity:created") addActivity(data.payload as Activity);
  };
}

function bindDemoControls() {
  const drawer = document.querySelector<HTMLElement>("#demo-drawer")!;
  const backdrop = document.querySelector<HTMLElement>("#drawer-backdrop")!;
  const toggleDrawer = (open: boolean) => {
    drawer.classList.toggle("open", open);
    backdrop.classList.toggle("open", open);
    drawer.setAttribute("aria-hidden", String(!open));
  };
  document.querySelector("#open-demo")!.addEventListener("click", () => toggleDrawer(true));
  document.querySelector("#close-demo")!.addEventListener("click", () => toggleDrawer(false));
  backdrop.addEventListener("click", () => toggleDrawer(false));
  document.querySelectorAll<HTMLInputElement>("[data-fault]").forEach((input) => input.addEventListener("change", async () => {
    const key = input.dataset.fault as keyof DemoFaults;
    faults[key] = input.checked;
    if (key === "cssSharedDom") {
      document.querySelector("#remote-conflict-css")?.remove();
      if (input.checked) {
        const link = document.createElement("link");
        link.id = "remote-conflict-css";
        link.rel = "stylesheet";
        link.href = `${remoteStates.get("cart")!.origin}/__demo/conflict.css`;
        document.head.append(link);
      }
    }
    try {
      await Promise.all((["cart", "products"] as RemoteName[]).map(async name => {
        const state = remoteStates.get(name);
        if (!state) return;
        const response = await fetch(`${state.origin}/__demo/faults`, { method: "POST", body: JSON.stringify(faults) });
        if (!response.ok) throw new Error("Remote fault control unavailable");
      }));
    } catch {
      showToast("Không cập nhật được lỗi trên remote. Khởi động lại npm run dev.", "error");
      return;
    }
    if (key === "cartUnavailable" || (key === "cartCrash" && !input.checked)) mountRemote("cart");
    else if (key === "slowProducts") mountRemote("products");
    else sendFaults();
  }));
  document.querySelector("#last-item")!.addEventListener("click", async () => {
    await fetch(`${apiUrl}/api/demo/last-item`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storeId: "q1", productId: "p1" }) });
    showToast("Cold Brew tại Nguyễn Huệ giờ chỉ còn 1");
  });
  document.querySelector("#reset-demo")!.addEventListener("click", async () => {
    await fetch(`${apiUrl}/api/demo/reset`, { method: "POST" });
    postTo("products", createMessage("shell", "catalog:refresh"));
    postTo("cart", createMessage("shell", "demo:reset"));
    showToast("Đã khôi phục dữ liệu demo");
  });
}

async function bootstrap() {
  bindDemoControls();
  window.addEventListener("message", handleRemoteMessage);
  try {
    const response = await fetch("/remotes.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`Manifest HTTP ${response.status}`);
    const manifest = await response.json() as RemoteManifest;
    apiUrl = manifest.api;
    (["map", "products", "cart"] as RemoteName[]).forEach((name) => {
      const url = manifest[name];
      remoteStates.set(name, { url, origin: new URL(url).origin });
      mountRemote(name);
    });
    connectActivity();
    const activityResponse = await fetch(`${apiUrl}/api/demo/activity`);
    if (activityResponse.ok) ((await activityResponse.json()) as { activities: Activity[] }).activities.reverse().forEach(addActivity);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Lỗi manifest";
    (["map", "products", "cart"] as RemoteName[]).forEach((name) => setPanelState(name, "error", detail));
  }
}
bootstrap();
