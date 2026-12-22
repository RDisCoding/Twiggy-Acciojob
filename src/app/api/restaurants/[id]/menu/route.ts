import { getMenu } from "@/core/catalog/search";
import { withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const GET = withAuth<{ id: string }>(async (ctx, req, { id }) => {
  const q = new URL(req.url).searchParams;
  return getMenu(ctx, { restaurant_id: id, include_incompatible: q.get("include_incompatible") === "true" });
});
