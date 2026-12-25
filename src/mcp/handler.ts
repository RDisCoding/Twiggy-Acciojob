import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getDb } from "@/core/db/client";
import { makeCtx } from "@/core/context";
import { resolveBearer } from "@/core/auth/auth";
import { bearerToken } from "@/lib/http";
import { withoutNulls } from "@/lib/nulls";
import { buildMcpServer } from "./server";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function jsonRpcError(status: number, message: string, extraHeaders: Record<string, string> = {}) {
  return withCors(
    new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }), {
      status,
      headers: { "Content-Type": "application/json", ...extraHeaders },
    }),
  );
}

/**
 * POST /mcp — stateless Streamable HTTP. Every request is authenticated on its own with
 * `Authorization: Bearer <token>`; the server instance is built for that user only.
 * Auth uses bearer tokens, never cookies, so browser-origin attacks (DNS rebinding/CSRF)
 * cannot act as a user; CORS is therefore open for browser-based MCP clients.
 */
export async function handleMcpPost(req: Request): Promise<Response> {
  const db = await getDb();
  const token = bearerToken(req);
  const auth = token ? await resolveBearer(db, token) : null;
  if (!auth) {
    return jsonRpcError(
      401,
      "Missing or invalid bearer token. Get a test token with POST /api/eval/token, or create one in Genie → Settings → Connect an AI assistant.",
      { "WWW-Authenticate": 'Bearer realm="twiggy", error="invalid_token"' },
    );
  }

  // Be lenient with clients: accept either of the two Accept types the spec requires, and treat
  // null tool arguments as "not given" (many models send null for every optional parameter).
  const headers = new Headers(req.headers);
  const accept = headers.get("accept") ?? "";
  if (!accept.includes("application/json") || !accept.includes("text/event-stream")) headers.set("accept", "application/json, text/event-stream");
  const request = new Request(req.url, { method: req.method, headers, body: dropNullArguments(await req.text()) });

  const server = buildMcpServer(makeCtx(db, auth.userId), { source: "mcp" });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(request, {
    authInfo: { token: token!, clientId: auth.userId, scopes: [auth.scope], extra: { userId: auth.userId } },
  });
  return withCors(res);
}

/** Removes null values from tools/call arguments in a JSON-RPC body (single message or batch). */
export function dropNullArguments(body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body; // let the transport report the parse error
  }
  let changed = false;
  const fix = (m: unknown): unknown => {
    const msg = m as { method?: unknown; params?: { arguments?: unknown } } | null;
    if (!msg || msg.method !== "tools/call" || !msg.params?.arguments || typeof msg.params.arguments !== "object") return m;
    changed = true;
    return { ...msg, params: { ...msg.params, arguments: withoutNulls(msg.params.arguments) } };
  };
  const out = Array.isArray(parsed) ? parsed.map(fix) : fix(parsed);
  return changed ? JSON.stringify(out) : body;
}

export function handleMcpOther(): Response {
  // Stateless server: no standalone SSE stream (GET) and no sessions to delete (DELETE).
  return jsonRpcError(405, "Method not allowed. Send JSON-RPC requests with POST.", { Allow: "POST, OPTIONS" });
}

export function handleMcpOptions(): Response {
  return withCors(new Response(null, { status: 204 }));
}
