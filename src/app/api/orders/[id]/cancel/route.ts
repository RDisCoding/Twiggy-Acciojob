import { cancelOrder } from "@/core/orders/orders";
import { readJson, withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const POST = withAuth<{ id: string }>(async (ctx, req, { id }) => {
  const b = await readJson(req);
  return cancelOrder(ctx, { order_id: id, reason: typeof b.reason === "string" ? b.reason : undefined });
});
