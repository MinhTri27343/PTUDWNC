import { test } from "node:test";
import assert from "node:assert/strict";
import { reactive } from "vue";
import { createMessage } from "@shoplite/contracts";
import { productRequest } from "./product-message";

test("reactive Vue product can cross the postMessage structured-clone boundary", () => {
  const product = reactive({ id: "p1", name: "Cold Brew", price: 45000, image: "☕", category: "Đồ uống", storeIds: ["q1", "q3"], available: 2 });
  // Reproduce the original bug: object spread does not unwrap nested proxies.
  assert.throws(() => structuredClone({ ...product }), { name: "DataCloneError" });
  const request = productRequest(product, "q3");
  const received = structuredClone(createMessage("products", "cart:item-requested", request));
  assert.deepEqual(received.payload, { ...request, storeIds: ["q1", "q3"] });
  assert.equal(request.storeId, "q3");
  assert.equal(request.quantity, 1);
  product.storeIds.push("bt");
  assert.deepEqual(request.storeIds, ["q1", "q3"]);
});

test("contract mismatch demo reaches the receiver instead of failing to clone", () => {
  const product = reactive({ id: "p1", name: "Cold Brew", price: 45000, image: "☕", category: "Đồ uống", storeIds: ["q1"], available: 1 });
  const message = { ...createMessage("products", "cart:item-requested", productRequest(product, "q1")), version: "2.0" };
  assert.equal(structuredClone(message).version, "2.0");
});
