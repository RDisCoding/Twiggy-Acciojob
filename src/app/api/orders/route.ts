import { listOrders, placeOrder } from "@/core/orders/orders";
import { readJson, withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const GET = withAuth(async (ctx) => ({ orders: await listOrders(ctx, 20) }));

/** POST /api/orders {confirmation_id} — same rules as the place_order MCP tool. */
export const POST = withAuth(async (ctx, req) => {
  const b = await readJson(req);
  return placeOrder(ctx, { confirmation_id: String(b.confirmation_id ?? "") });
});
