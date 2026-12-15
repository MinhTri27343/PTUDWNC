import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { createMessage, type Store } from "@shoplite/contracts";
import "./style.css";
import storeSeed from "../../../data/stores.json";

const stores: Store[] = storeSeed;

const shellOrigin = new URLSearchParams(location.search).get("shellOrigin") ?? "http://localhost:5173";
const notifyShell = (type: "remote:ready" | "store:selected", payload: unknown = {}) =>
  window.parent.postMessage(createMessage("map", type, payload), shellOrigin);

function App() {
  const [selectedId, setSelectedId] = useState("q1");
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => stores.filter((store) => `${store.name} ${store.address}`.toLowerCase().includes(query.toLowerCase())), [query]);

  useEffect(() => { notifyShell("remote:ready"); }, []);

  function selectStore(store: Store) {
    setSelectedId(store.id);
    notifyShell("store:selected", store);
  }

  return <div className="map-app">
    <div className="search-wrap">
      <span>⌕</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm theo khu vực..." aria-label="Tìm cửa hàng" />
    </div>
    <div className="map-canvas" aria-label="Bản đồ cửa hàng mô phỏng">
      <div className="road road-one"></div><div className="road road-two"></div><div className="river"></div>
      <span className="district d1">QUẬN 1</span><span className="district d3">QUẬN 3</span><span className="district db">BÌNH THẠNH</span>
      {stores.map((store, index) => <button key={store.id} onClick={() => selectStore(store)} className={`pin pin-${index + 1} ${selectedId === store.id ? "active" : ""}`} aria-label={`Chọn ${store.name}`}><span>S</span></button>)}
      <div className="map-controls"><button aria-label="Phóng to">+</button><button aria-label="Thu nhỏ">−</button></div>
    </div>
    <div className="store-list">
      <div className="list-title"><strong>Gần vị trí của bạn</strong><span>{filtered.length} cửa hàng</span></div>
      {filtered.map((store) => <button className={`store-card ${selectedId === store.id ? "selected" : ""}`} key={store.id} onClick={() => selectStore(store)}>
        <span className="store-icon">⌂</span><span className="store-info"><strong>{store.name}</strong><small>{store.address}</small><em>{store.distance}</em></span>{selectedId === store.id && <span className="check">✓</span>}
      </button>)}
    </div>
  </div>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
