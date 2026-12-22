import { clearCart, viewCart } from "@/core/cart";
import { withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const GET = withAuth(async (ctx) => viewCart(ctx));
export const DELETE = withAuth(async (ctx) => clearCart(ctx));
