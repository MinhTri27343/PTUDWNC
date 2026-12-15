<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { productRequest } from "./product-message";
import { createMessage, formatCurrency, isShopLiteMessage, type DemoFaults, type Product, type Store } from "@shoplite/contracts";

const queryParams = new URLSearchParams(location.search);
const shellOrigin = queryParams.get("shellOrigin") ?? "http://localhost:5173";
const apiUrl = queryParams.get("apiUrl") ?? "http://localhost:5180";
const readyDelay = Number(queryParams.get("readyDelay") ?? 0);
const query = ref("");
const category = ref("Tất cả");
const store = ref<Store>({ id: "q1", name: "ShopLite Nguyễn Huệ", address: "48 Nguyễn Huệ, Quận 1", distance: "0.8 km" });
const products = ref<Product[]>([]);
const loading = ref(true);
const online = ref(false);
const stale = ref(false);
const justAdded = ref("");
const faults = ref<DemoFaults>({});
let socket: WebSocket | undefined;
let reconnectTimer: number | undefined;

const categories = ["Tất cả", "Đồ uống", "Bánh", "Đồ tươi"];
const visible = computed(() => products.value.filter((product) => (category.value === "Tất cả" || product.category === category.value) && product.name.toLowerCase().includes(query.value.toLowerCase())));

function notify(type: Parameters<typeof createMessage>[1], payload: unknown = {}) {
  window.parent.postMessage(createMessage("products", type, payload), shellOrigin);
}

async function fetchProducts() {
  loading.value = true;
  try {
    const response = await fetch(`${apiUrl}/api/products?storeId=${encodeURIComponent(store.value.id)}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    products.value = ((await response.json()) as { products: Product[] }).products;
    stale.value = false;
  } catch {
    stale.value = true;
  } finally {
    loading.value = false;
  }
}

function connectRealtime() {
  window.clearTimeout(reconnectTimer);
  socket?.close();
  if (faults.value.websocketOffline) {
    online.value = false;
    stale.value = true;
    notify("connection:changed", { online: false });
    return;
  }
  socket = new WebSocket(apiUrl.replace(/^http/, "ws") + "/realtime");
  socket.onopen = () => {
    online.value = true;
    notify("connection:changed", { online: true });
    fetchProducts();
  };
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "inventory:updated" && message.payload.storeId === store.value.id) {
      products.value = products.value.map((product) => product.id === message.payload.productId ? { ...product, available: message.payload.available } : product);
    }
    if (message.type === "demo:reset") fetchProducts();
  };
  socket.onclose = () => {
    online.value = false;
    stale.value = true;
    notify("connection:changed", { online: false });
    if (!faults.value.websocketOffline) reconnectTimer = window.setTimeout(connectRealtime, 1500);
  };
}

function add(product: Product) {
  if (!product.available) return;
  const request = productRequest(product, store.value.id);
  if (faults.value.contractMismatch) {
    window.parent.postMessage({ ...createMessage("products", "cart:item-requested", request), version: "2.0" }, shellOrigin);
    return;
  }
  const payload = faults.value.invalidPayload ? { name: product.name, price: -1, storeId: store.value.id } : request;
  notify("cart:item-requested", payload);
  justAdded.value = product.id;
  window.setTimeout(() => { justAdded.value = ""; }, 900);
}

onMounted(() => {
  const syncFaults = async () => {
    try {
      const response = await fetch("/__demo/faults", { cache: "no-store" });
      if (!response.ok) return;
      const next = await response.json() as DemoFaults;
      const changed = Boolean(next.websocketOffline) !== Boolean(faults.value.websocketOffline);
      faults.value = next;
      if (changed) connectRealtime();
    } catch { /* Server may be restarting. */ }
  };
  syncFaults();
  const timer = window.setInterval(syncFaults, 750);
  window.addEventListener("pagehide", () => window.clearInterval(timer), { once: true });
  window.addEventListener("message", (event) => {
    if (event.origin !== shellOrigin || !isShopLiteMessage(event.data) || event.data.source !== "shell") return;
    if (event.data.type === "catalog:set-store") {
      store.value = event.data.payload as Store;
      fetchProducts();
    }
    if (event.data.type === "catalog:refresh") fetchProducts();
    if (event.data.type === "demo:set-faults") {
      const previousOffline = faults.value.websocketOffline;
      faults.value = event.data.payload as DemoFaults;
      if (previousOffline !== faults.value.websocketOffline) connectRealtime();
    }
  });
  fetchProducts();
  connectRealtime();
  window.setTimeout(() => notify("remote:ready"), readyDelay);
});
</script>

<template>
  <div class="catalog-app">
    <div v-if="stale" class="stale-banner"><span>!</span> Mất realtime — dữ liệu có thể đã cũ <button @click="fetchProducts">Đồng bộ</button></div>
    <div class="catalog-top"><div class="search"><span>⌕</span><input v-model="query" placeholder="Tìm sản phẩm..." /></div><button class="filter">≡</button></div>
    <div class="store-context"><span :class="['pulse', { offline: !online }]"></span><span>Có sẵn tại <strong>{{ store.name.replace('ShopLite ', '') }}</strong></span><em>{{ online ? 'Realtime' : 'Offline' }}</em></div>
    <div class="categories"><button v-for="item in categories" :key="item" :class="{ active: category === item }" @click="category = item">{{ item }}</button></div>
    <div class="result-line"><strong>Sản phẩm nổi bật</strong><span>{{ visible.length }} sản phẩm</span></div>
    <div v-if="loading" class="empty">Đang tải tồn kho chung…</div>
    <div v-else class="grid">
      <article v-for="product in visible" :key="product.id" :class="['product-card', { soldout: !product.available }]">
        <div class="image"><span>{{ product.image }}</span><b v-if="product.id === 'p1' && product.available">Bán chạy</b><b v-if="!product.available" class="out">Hết hàng</b></div>
        <div class="product-body"><small>{{ product.category }} · còn {{ product.available ?? 0 }}</small><h3>{{ product.name }}</h3><div><strong>{{ formatCurrency(product.price) }}</strong><button @click="add(product)" :disabled="!product.available" :class="{ added: justAdded === product.id }">{{ justAdded === product.id ? '✓' : '+' }}</button></div></div>
      </article>
    </div>
    <div v-if="!loading && !visible.length" class="empty">Không tìm thấy sản phẩm phù hợp.</div>
  </div>
</template>
