import { registerTools, type ModelContextLike, type ToolDescriptor } from "./draft-tools";

export interface WebMcpHandle {
  /** Hoàn tất khi đăng ký xong: true nếu mọi tool đã đăng ký, false nếu không hỗ trợ hoặc lỗi. */
  ready: Promise<boolean>;
  toolNames: string[];
  dispose(): void;
}

/**
 * Đăng ký các tool của một view; gỡ khi rời view (abort signal).
 * Feature-detect: trình duyệt chưa bật WebMCP thì giao diện vẫn dùng bình thường.
 */
export function registerPageTools(tools: ToolDescriptor[]): WebMcpHandle {
  const mc = (document as unknown as { modelContext?: ModelContextLike }).modelContext;
  if (!mc) return { ready: Promise.resolve(false), toolNames: [], dispose() {} };

  const ac = new AbortController();
  const ready = registerTools(mc, tools, ac.signal).then(
    () => true,
    (e: unknown) => {
      console.warn("[webmcp] đăng ký thất bại:", e);
      ac.abort(); // gỡ những tool đã kịp đăng ký
      return false;
    },
  );
  return { ready, toolNames: tools.map((t) => t.name), dispose: () => ac.abort() };
}

/** Dòng trạng thái WebMCP ở cuối trang. */
export function showWebMcpStatus(el: Element, handle: WebMcpHandle, isDisposed: () => boolean): void {
  el.textContent = "WebMCP: đang đăng ký…";
  void handle.ready.then((ok) => {
    if (isDisposed()) return;
    el.textContent = ok
      ? `WebMCP: trang này có tool ${handle.toolNames.join(", ")} (gỡ khi rời trang).`
      : "WebMCP: trình duyệt này chưa có document.modelContext (hoặc đăng ký lỗi) — giao diện vẫn dùng bình thường.";
  });
}
