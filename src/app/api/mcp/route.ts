import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { DomainError } from "@/core/permissions";
import { authenticateToken } from "@/core/tokens";
import { buildMcpServer } from "@/mcp/server";

export const dynamic = "force-dynamic";

/**
 * Endpoint MCP (Streamable HTTP, sin estado). Autenticación: `Authorization: Bearer kbn_…`.
 * Mismo endpoint en local y en producción.
 */

const RATE_PER_MIN = Number(process.env.MCP_RATE_PER_MIN ?? 120);
const buckets = new Map<string, { tokens: number; at: number }>();

/** Cubo de fichas por token: RATE_PER_MIN peticiones/minuto con ráfagas. */
function allow(key: string) {
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: RATE_PER_MIN, at: now };
  b.tokens = Math.min(RATE_PER_MIN, b.tokens + ((now - b.at) / 60_000) * RATE_PER_MIN);
  b.at = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    return false;
  }
  b.tokens -= 1;
  buckets.set(key, b);
  return true;
}

const jsonError = (status: number, error: string, message: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: `${error}: ${message}` }, id: null }), {
    status,
    headers: { "Content-Type": "application/json", ...extra },
  });

async function handle(req: Request) {
  const auth = req.headers.get("authorization");
  const raw = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;
  let ctx;
  try {
    ctx = await authenticateToken(raw);
  } catch (e) {
    const msg = e instanceof DomainError ? e.message : "No autorizado";
    return jsonError(401, "UNAUTHORIZED", msg, { "WWW-Authenticate": 'Bearer realm="calibre-kanban"' });
  }
  if (!allow(ctx.tokenId)) return jsonError(429, "RATE_LIMITED", `Máximo ${RATE_PER_MIN} peticiones por minuto`, { "Retry-After": "5" });

  const server = buildMcpServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // Sin estado: se cierra al terminar (la respuesta JSON ya está construida).
    void transport.close().catch(() => {});
    void server.close().catch(() => {});
  }
}

export const POST = handle;
export const GET = () => jsonError(405, "METHOD_NOT_ALLOWED", "Este servidor MCP no usa streams GET (modo sin estado)", { Allow: "POST" });
export const DELETE = GET;
