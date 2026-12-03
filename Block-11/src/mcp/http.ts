import express, { type Express } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { BookingService } from "../domain/booking-service";
import { bearerFrom, type TokenRegistry } from "./auth";
import { createMcpServer } from "./tools";

/**
 * Streamable HTTP, stateless: mỗi request một server + transport riêng, principal lấy từ header.
 * - Không có Authorization: chỉ tool công khai dùng được.
 * - Có Authorization nhưng token sai/không phải của server này: 401 (không rơi về công khai).
 */
export function createMcpHttpApp(deps: { service: BookingService; registry: TokenRegistry }): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/mcp", async (req, res) => {
    const header = req.headers.authorization;
    const principal = header ? deps.registry.resolve(bearerFrom(header)) : null;
    if (header && !principal) {
      res.status(401).set("WWW-Authenticate", 'Bearer error="invalid_token"').json({ jsonrpc: "2.0", error: { code: -32001, message: "Token không hợp lệ cho server này." }, id: null });
      return;
    }

    const server = createMcpServer({ service: deps.service, principal });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Lỗi nội bộ." }, id: null });
      }
    }
  });

  const methodNotAllowed = (_req: express.Request, res: express.Response) => {
    res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Chỉ hỗ trợ POST." }, id: null });
  };
  app.get("/mcp", methodNotAllowed);
  app.delete("/mcp", methodNotAllowed);

  return app;
}
