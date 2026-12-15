<script lang="ts">
  import { onMount } from "svelte";
  import { createMessage, formatCurrency, isShopLiteMessage, type CartItem, type DemoFaults, type Product, type Store } from "@shoplite/contracts";

  const params = new URLSearchParams(location.search);
  const shellOrigin = params.get("shellOrigin") ?? "http://localhost:5173";
  const apiUrl = params.get("apiUrl") ?? "http://localhost:5180";
  const sessionId = params.get("user") ?? "an";
  const userName = params.get("userName") ?? sessionId;
  let items: CartItem[] = [];
  let storeId = "q1";
  let checkedOut = false;
  let promo = "";
  let discount = 0;
  let loading = true;
  let pending = false;
  let error = "";
  let faults: DemoFaults = {};
  let runtimeError = "";
  let cssActive = false;
  function applyFaults(next: DemoFaults) {
    faults = next;
    if (Boolean(next.cssConflict) !== cssActive) {
      cssActive = Boolean(next.cssConflict);
      document.querySelector("#cart-conflict-css")?.remove();
      if (cssActive) {
        const link = document.createElement("link");
        link.id = "cart-conflict-css";
        link.rel = "stylesheet";
        link.href = "/__demo/conflict.css";
        document.head.append(link);
      }
    }
    try {
      if (next.cartCrash) throw new Error("Injected Cart runtime failure");
      runtimeError = "";
    } catch (cause) {
      runtimeError = cause instanceof Error ? cause.message : "Cart runtime error";
    }
  }
  $: subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  $: shipping = subtotal > 0 ? 15000 : 0;
  $: total = subtotal + shipping - discount;
  $: totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

  function notify(type: Parameters<typeof createMessage>[1], payload: unknown = {}) {
    window.parent.postMessage(createMessage("cart", type, payload), shellOrigin);
  }
  function notifyChanged() {
    notify("cart:changed", { totalItems, totalPrice: total });
  }
  async function request(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers);
    headers.set("Content-Type", "application/json");
    if (faults.apiError) headers.set("X-Demo-Fail", "true");
    const response = await fetch(`${apiUrl}${path}`, { ...options, headers });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.message ?? "Không thể cập nhật giỏ hàng"), { code: data.code, status: response.status });
    return data as { items: CartItem[]; totalItems: number; subtotal: number };
  }
  async function loadCart() {
    loading = true;
    try {
      const data = await request(`/api/carts/${encodeURIComponent(sessionId)}`);
      items = data.items;
      setTimeout(notifyChanged);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Không thể tải giỏ hàng";
    } finally {
      loading = false;
    }
  }
  async function add(product: Product & { storeId?: string }) {
    if (runtimeError || faults.cartUnavailable) return;
    if (!product.id || product.price < 0) {
      notify("cart:item-rejected", { code: "INVALID_PAYLOAD", message: "Payload sản phẩm không hợp lệ" });
      return;
    }
    pending = true;
    error = "";
    try {
      const data = await request(`/api/carts/${encodeURIComponent(sessionId)}/items`, { method: "POST", body: JSON.stringify({ productId: product.id, storeId: product.storeId ?? storeId, userName }) });
      items = data.items;
      setTimeout(notifyChanged);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Không thể thêm sản phẩm";
      error = message;
      notify("cart:item-rejected", { code: (cause as { code?: string }).code, message });
    } finally {
      pending = false;
    }
  }
  async function change(item: CartItem, delta: number) {
    pending = true;
    error = "";
    try {
      const data = await request(`/api/carts/${encodeURIComponent(sessionId)}/items/${item.id}`, { method: "PATCH", body: JSON.stringify({ delta, storeId: item.selectedStoreId ?? storeId, userName }) });
      items = data.items;
      setTimeout(notifyChanged);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Không thể đổi số lượng";
      notify("cart:item-rejected", { message: error });
    } finally {
      pending = false;
    }
  }
  async function remove(item: CartItem) {
    pending = true;
    try {
      const query = new URLSearchParams({ storeId: item.selectedStoreId ?? storeId, userName });
      const data = await request(`/api/carts/${encodeURIComponent(sessionId)}/items/${item.id}?${query}`, { method: "DELETE" });
      items = data.items;
      setTimeout(notifyChanged);
    } finally {
      pending = false;
    }
  }
  async function clearAll() {
    for (const item of [...items]) await remove(item);
  }
  function applyPromo() { discount = promo.trim().toUpperCase() === "SHOPLITE" ? Math.min(20000, subtotal) : 0; }
  function checkout() {
    if (!items.length) return;
    checkedOut = true;
    setTimeout(() => checkedOut = false, 2200);
  }

  onMount(() => {
    const syncFaults = async () => {
      try {
        const response = await fetch("/__demo/faults", { cache: "no-store" });
        if (response.ok) applyFaults(await response.json());
      } catch { /* Server may be restarting. */ }
    };
    syncFaults();
    const timer = window.setInterval(syncFaults, 750);
    window.addEventListener("message", (event) => {
      if (event.origin !== shellOrigin || !isShopLiteMessage(event.data) || event.data.source !== "shell") return;
      if (event.data.type === "cart:add-item") add(event.data.payload as Product & { storeId?: string });
      if (event.data.type === "catalog:set-store") storeId = (event.data.payload as Store).id;
      if (event.data.type === "demo:reset") loadCart();
      if (event.data.type === "demo:set-faults") {
        const next = event.data.payload as DemoFaults;
        applyFaults(next);
      }
    });
    loadCart().finally(() => notify("remote:ready"));
    return () => window.clearInterval(timer);
  });
</script>

<div class="cart-app">
  {#if runtimeError}
    <div class="cart-error" role="alert"><h2>Cart remote runtime error</h2><p>{runtimeError}. Tắt lỗi trong Demo Control Center để khôi phục.</p></div>
  {:else}
  <div class="cart-meta"><span>Giỏ riêng của <strong>{userName}</strong> · {totalItems} sản phẩm</span><button on:click={clearAll} disabled={!items.length || pending}>Xóa tất cả</button></div>
  {#if error}<div class="cart-error"><span>!</span><p>{error}</p><button on:click={loadCart}>Thử lại</button></div>{/if}
  {#if loading}
    <div class="empty-cart"><strong>Đang đồng bộ giỏ hàng…</strong></div>
  {:else if items.length === 0}
    <div class="empty-cart"><div class="bag">⌑<span>+</span></div><strong>Giỏ của {userName} đang trống</strong><p>Giỏ được lưu theo session và độc lập với người dùng khác.</p></div>
  {:else}
    <div class="items">
      {#each items as item (`${item.selectedStoreId}:${item.id}`)}
        <article><div class="thumb">{item.image}</div><div class="item-info"><strong>{item.name} · {item.selectedStoreId}</strong><small>{formatCurrency(item.price)}</small><div class="quantity"><button on:click={() => change(item, -1)} disabled={pending}>−</button><b>{item.quantity}</b><button on:click={() => change(item, 1)} disabled={pending}>+</button></div></div><button class="remove" on:click={() => remove(item)} disabled={pending}>×</button></article>
      {/each}
    </div>
  {/if}
  <div class="promo"><input bind:value={promo} placeholder="Mã ưu đãi: SHOPLITE" /><button on:click={applyPromo}>Áp dụng</button></div>
  <div class="receipt">
    <div><span>Tạm tính</span><strong>{formatCurrency(subtotal)}</strong></div><div><span>Phí giao hàng</span><strong>{formatCurrency(shipping)}</strong></div>
    {#if discount}<div class="discount"><span>Ưu đãi</span><strong>−{formatCurrency(discount)}</strong></div>{/if}
    <div class="total"><span>Tổng cộng</span><strong>{formatCurrency(total)}</strong></div>
  </div>
  <button class="checkout" on:click={checkout} disabled={!items.length || pending}>{pending ? "Đang đồng bộ…" : checkedOut ? "Đã tạo đơn ✓" : "Tiến hành thanh toán"}<span>→</span></button>
  <p class="secure">⌾ Giỏ hàng được đồng bộ với Demo API</p>
  {/if}
</div>
