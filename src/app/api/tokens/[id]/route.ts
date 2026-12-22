import { revokeApiToken } from "@/core/auth/auth";
import { withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const DELETE = withAuth<{ id: string }>(async (ctx, _req, { id }) => {
  await revokeApiToken(ctx.db, ctx.userId, id);
  return { ok: true };
});
