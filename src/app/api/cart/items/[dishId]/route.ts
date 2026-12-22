import { updateCartItem } from "@/core/cart";
import { readJson, withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const PATCH = withAuth<{ dishId: string }>(async (ctx, req, { dishId }) => {
  const b = await readJson(req);
  return updateCartItem(ctx, { dish_id: dishId, quantity: Number(b.quantity) });
});

export const DELETE = withAuth<{ dishId: string }>(async (ctx, _req, { dishId }) => updateCartItem(ctx, { dish_id: dishId, quantity: 0 }));
