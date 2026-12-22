import { updateProfile } from "@/core/auth/auth";
import { getProfile, profileForOutput } from "@/core/profile";
import { usualOrders } from "@/core/orders/orders";
import { readJson, withAuth } from "@/lib/http";

export const runtime = "nodejs";

export const GET = withAuth(async (ctx) => {
  const p = await getProfile(ctx.db, ctx.userId);
  return { email: p.email, locality: p.locality, address_line: p.addressLine, ...profileForOutput(p), usual_orders: await usualOrders(ctx) };
});

export const PUT = withAuth(async (ctx, req) => {
  await updateProfile(ctx.db, ctx.userId, await readJson(req));
  const p = await getProfile(ctx.db, ctx.userId);
  return { email: p.email, locality: p.locality, address_line: p.addressLine, ...profileForOutput(p) };
});
