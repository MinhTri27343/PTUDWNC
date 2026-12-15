import type { Plugin } from "vite";

// Local development only. Faults belong to the remote server, across all tabs.
export function demoFaultServer(remote: "cart" | "products"): Plugin {
  let faults: Record<string, boolean> = {};
  return {
    name: "shoplite-remote-faults",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split("?")[0] === "/__demo/conflict.css") {
          res.setHeader("Content-Type", "text/css; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(`
            /* Deliberately unsafe remote CSS: no namespace or component scope. */
            body { background: #fce7f3 !important; color: #86198f !important; font-family: monospace !important; }
            button { background: #a21caf !important; color: #fff !important; border: 4px dashed #facc15 !important; border-radius: 0 !important; padding: 12px !important; }
            h2, strong { color: #a21caf !important; letter-spacing: 2px !important; }
            input { background: #fef08a !important; color: #86198f !important; }
          `);
          return;
        }
        if (req.url?.split("?")[0] === "/__demo/faults") {
          res.setHeader("Access-Control-Allow-Origin", "http://localhost:5173");
          res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
          if (req.method === "OPTIONS") { res.end(); return; }
          if (req.method === "POST") {
            let body = "";
            for await (const chunk of req) body += chunk;
            try { faults = JSON.parse(body); }
            catch { res.statusCode = 400; res.end("Invalid JSON"); return; }
          }
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(faults));
          return;
        }
        if (remote === "cart" && faults.cartUnavailable) {
          res.statusCode = 503;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end('<html lang="vi"><h1>Cart remote: 503 Service Unavailable</h1><p>Lỗi đang bật trên chính server Cart. Tắt lỗi trong Demo Control Center rồi tải lại.</p></html>');
          return;
        }
        if (remote === "products" && faults.slowProducts && req.headers.accept?.includes("text/html")) {
          await new Promise(resolve => setTimeout(resolve, 5000));
        }
        next();
      });
    },
  };
}
