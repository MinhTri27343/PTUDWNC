import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import assert from "node:assert/strict";

test("API: seed, cart theo cửa hàng, hoàn kho, validation và tranh sản phẩm cuối", async (t) => {
  const child = spawn(process.execPath, ["apps/demo-api/dist/server.js"], {
    cwd: new URL("../", import.meta.url), env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill();
      await stopped;
    }
  });
  const base = await new Promise((resolve, reject) => {
    let output = "";
    let errors = "";
    const timer = setTimeout(() => reject(new Error(`API startup timeout: ${errors}`)), 10000);
    child.stderr.on("data", chunk => { errors += chunk; });
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); reject(new Error(`API exited ${code}: ${errors}`)); });
    child.stdout.on("data", chunk => {
      output += chunk;
      const match = output.match(/http:\/\/localhost:\d+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
  });
  const request = async (path, method = "GET", body) => {
    const response = await fetch(base + path, {
      method, headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  };
  const stock = async store => (await request(`/api/products?storeId=${store}`)).data.products.find(p => p.id === "p1").available;
  const add = (session, storeId) => request(`/api/carts/${session}/items`, "POST", { productId: "p1", storeId });

  await t.test("seed và cart riêng theo user", async () => {
    assert.equal((await request("/health")).status, 200);
    assert.equal(await stock("q1"), 4);
    assert.equal((await add("an", "q1")).status, 200);
    assert.equal((await request("/api/carts/binh")).data.totalItems, 0);
  });
  await t.test("cùng sản phẩm ở hai cửa hàng không gộp sai; xóa/giảm hoàn đúng kho", async () => {
    const cart = (await add("an", "q3")).data;
    assert.equal(cart.items.length, 2);
    assert.deepEqual(cart.items.map(i => i.selectedStoreId).sort(), ["q1", "q3"]);
    assert.equal(await stock("q1"), 3);
    assert.equal(await stock("q3"), 3);
    assert.equal((await request("/api/carts/an/items/p1?storeId=q3", "DELETE")).status, 200);
    assert.equal(await stock("q1"), 3);
    assert.equal(await stock("q3"), 4);
    await request("/api/carts/an/items/p1", "PATCH", { storeId: "q1", delta: -1 });
    assert.equal(await stock("q1"), 4);
    assert.equal((await request("/api/carts/an")).data.totalItems, 0);
  });
  await t.test("từ chối delta sai và cửa hàng không bán sản phẩm", async () => {
    await add("an", "q1");
    for (const delta of [0, 2, -2, "invalid"]) {
      assert.equal((await request("/api/carts/an/items/p1", "PATCH", { storeId: "q1", delta })).status, 400);
    }
    assert.equal(await stock("q1"), 3);
    assert.equal((await add("an", "bt")).status, 400);
  });
  await t.test("hai request đồng thời: một 200, một 409; reset khôi phục seed", async () => {
    await request("/api/demo/reset", "POST");
    await request("/api/demo/last-item", "POST", { productId: "p1", storeId: "q1" });
    const responses = await Promise.all([add("an", "q1"), add("binh", "q1")]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
    assert.equal(await stock("q1"), 0);
    await request("/api/demo/reset", "POST");
    assert.equal(await stock("q1"), 4);
    assert.equal((await request("/api/carts/an")).data.totalItems, 0);
    assert.equal((await request("/api/demo/activity")).data.activities.length, 0);
  });
});
