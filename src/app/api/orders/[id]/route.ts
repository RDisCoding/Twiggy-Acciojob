import { trackOrder } from "@/core/orders/orders";
import { withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const GET = withAuth<{ id: string }>(async (ctx, _req, { id }) => trackOrder(ctx, { order_id: id }));
