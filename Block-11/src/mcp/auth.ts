import { randomBytes } from "node:crypto";

/** Định danh của chính MCP server này. Token chỉ có giá trị khi được cấp cho audience này. */
export const SERVER_AUDIENCE = "club-mcp-server";

export interface Principal {
  userId: string;
  via: "mcp-token";
}

interface IssuedToken {
  userId: string;
  audience: string;
}

/**
 * Kho token do SERVER này cấp (opaque, không JWT). Chỉ chấp nhận token có trong kho và đúng audience;
 * không nhận hay chuyển tiếp token của bên thứ ba (tránh "token passthrough").
 */
export class TokenRegistry {
  private readonly issued = new Map<string, IssuedToken>();

  issue(token: string, userId: string, audience = SERVER_AUDIENCE): void {
    this.issued.set(token, { userId, audience });
  }

  resolve(token: string | undefined): Principal | null {
    if (!token) return null;
    const t = this.issued.get(token);
    if (!t || t.audience !== SERVER_AUDIENCE) return null;
    return { userId: t.userId, via: "mcp-token" };
  }
}

export function bearerFrom(header: string | undefined): string | undefined {
  const m = /^Bearer\s+(.+)$/i.exec(header ?? "");
  return m?.[1];
}

/** Đọc MCP_TOKEN (và MCP_TOKEN_USER, mặc định "minh"); nếu thiếu thì sinh token ngẫu nhiên. */
export function registryFromEnv(env: NodeJS.ProcessEnv = process.env): { registry: TokenRegistry; token: string; generated: boolean } {
  const registry = new TokenRegistry();
  const generated = !env.MCP_TOKEN;
  const token = env.MCP_TOKEN ?? randomBytes(24).toString("hex");
  registry.issue(token, env.MCP_TOKEN_USER ?? "minh");
  return { registry, token, generated };
}
