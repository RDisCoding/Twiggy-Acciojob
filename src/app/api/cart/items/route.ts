import { addToCart } from "@/core/cart";
import { DomainError } from "@/core/errors";
import { readJson, withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const POST = withAuth(async (ctx, req) => {
  const b = await readJson(req);
  if (typeof b.dish_id !== "string") throw new DomainError("INVALID_INPUT", "dish_id is required.");
  return addToCart(ctx, {
    dish_id: b.dish_id,
    quantity: b.quantity === undefined ? undefined : Number(b.quantity),
    replace_cart: b.replace_cart === true,
    constraints: (b.constraints ?? undefined) as Parameters<typeof addToCart>[1]["constraints"],
  });
});
