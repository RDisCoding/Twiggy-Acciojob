import { previewOrder } from "@/core/orders/orders";
import { readJson, withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const POST = withAuth(async (ctx, req) => {
  const b = await readJson(req);
  return previewOrder(ctx, { approved_total: b.approved_total === undefined ? undefined : Number(b.approved_total) });
});
