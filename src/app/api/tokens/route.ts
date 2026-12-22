import { createApiToken, listApiTokens } from "@/core/auth/auth";
import { readJson, withAuth } from "@/lib/http";

export const runtime = "nodejs";

/** Personal MCP tokens for Claude Desktop, Cursor, MCP Inspector… The secret is shown once. */
export const GET = withAuth(async (ctx) => ({ tokens: await listApiTokens(ctx.db, ctx.userId) }));

export const POST = withAuth(async (ctx, req) => {
  const body = await readJson(req);
  const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : "MCP client";
  const { token, id } = await createApiToken(ctx.db, ctx.userId, { scope: "mcp", label });
  return { id, token, label };
});
