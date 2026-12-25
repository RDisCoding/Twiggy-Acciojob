import { and, asc, desc, eq, gt, isNull, ne } from "drizzle-orm";
import type { Ctx } from "../context";
import { CONFIRMATION_TTL_MS, HIGH_VALUE_LIMIT } from "../context";
import type { Db } from "../db/client";
import { cartItems, carts, orderConfirmations, orderEvents, orders } from "../db/schema";
import { DomainError } from "../errors";
import { randomId, sha256 } from "../ids";
import { getCatalog, type Catalog } from "../catalog/catalog";
import { assertOrderable, buildCartView, farAway, loadCart, loadItems, type CartView } from "../cart";
import { deliveryAddress, getProfile, type Profile } from "../profile";
import { buildSchedule, CANCELLABLE, syncOrderStatus, type Schedule } from "./simulator";

type Snapshot = {
  restaurant_id: string;
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
  total: number;
  deliver_to: ReturnType<typeof deliveryAddress>;
};

function snapshotOf(view: CartView, profile: Profile): Snapshot {
  return {
    restaurant_id: view.restaurant!.restaurant_id,
    items: [...view.items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((l) => ({ dish_id: l.dish_id, name: l.name, quantity: l.quantity, unit_price: l.unit_price })),
    total: view.total,
    deliver_to: deliveryAddress(profile),
  };
}

const hashSnapshot = (s: Snapshot) => sha256(JSON.stringify(s));

function amountReasons(total: number, profile: Profile): ("OVER_PROFILE_BUDGET" | "ABOVE_2000")[] {
  const reasons: ("OVER_PROFILE_BUDGET" | "ABOVE_2000")[] = [];
  if (total > profile.budget) reasons.push("OVER_PROFILE_BUDGET");
  if (total > HIGH_VALUE_LIMIT) reasons.push("ABOVE_2000");
  return reasons;
}

/** Re-checks every item against the user's profile and the restaurant's status. */
function revalidate(catalog: Catalog, view: CartView, profile: Profile) {
  if (!view.items.length || !view.restaurant) {
    throw new DomainError("EMPTY_CART", "The cart is empty.", "Add dishes with add_to_cart first.");
  }
  for (const line of view.items) {
    const dish = catalog.dishes.get(line.dish_id)!;
    assertOrderable(catalog, dish, profile, profile.diet, profile.allergens);
  }
}

function summaryOf(view: CartView, profile: Profile) {
  return {
    restaurant: view.restaurant,
    items: view.items.map((l) => ({ dish_id: l.dish_id, name: l.name, quantity: l.quantity, unit_price: l.unit_price, line_total: l.line_total })),
    subtotal: view.subtotal,
    delivery_fee: 0,
    taxes: 0,
    total: view.total,
    eta_minutes: view.eta?.eta_minutes ?? null,
    eta: view.eta,
    deliver_to: deliveryAddress(profile).address,
    profile_budget: profile.budget,
  };
}

/** How far back preview_order looks for an identical order. */
const REPEAT_WINDOW_MS = 30 * 60_000;

/**
 * Things the user should hear before saying yes. They never block the order (docs/DECISIONS.md
 * D5, D12): a restaurant in another city (with how far away it is and how long delivery would
 * take), and the same order placed in the last 30 minutes (an accidental double order).
 */
async function previewWarnings(ctx: Ctx, view: CartView, profile: Profile): Promise<string[]> {
  const warnings: string[] = [];
  const r = view.restaurant!;
  if (r.city !== profile.city) {
    const far = view.eta ? `: ${farAway(view.eta)}` : "";
    warnings.push(`${r.name} is in ${r.city}, not in the delivery city ${profile.city}${far}.`);
  }
  const key = (items: { dish_id: string; quantity: number }[]) => items.map((i) => `${i.dish_id}x${i.quantity}`).sort().join(",");
  const recent = await ctx.db
    .select({ id: orders.id, restaurantId: orders.restaurantId, items: orders.items, placedAt: orders.placedAt })
    .from(orders)
    .where(and(eq(orders.userId, ctx.userId), ne(orders.status, "CANCELLED"), gt(orders.placedAt, new Date(ctx.now().getTime() - REPEAT_WINDOW_MS))))
    .orderBy(desc(orders.placedAt));
  const same = recent.find((o) => o.restaurantId === r.restaurant_id && key(o.items as Snapshot["items"]) === key(view.items));
  if (same) {
    const mins = Math.max(1, Math.round((ctx.now().getTime() - same.placedAt.getTime()) / 60_000));
    warnings.push(`The same order was placed ${mins} minute${mins === 1 ? "" : "s"} ago (${same.id}).`);
  }
  return warnings;
}

/** Prefixes the assistant's instructions with the warnings it must pass on. */
const withWarnings = (warnings: string[], message: string) =>
  warnings.length ? `Before asking for confirmation, tell the user: ${warnings.join(" ")} ${message}` : message;

export type PreviewInput = { approved_total?: number };

/**
 * Validates the cart and, if everything is fine, issues a single-use confirmation id bound to a
 * hash of exactly this cart. Totals above the user's budget or above ₹2,000 first need
 * `approved_total` (the amount the user explicitly approved), so the user is asked again.
 */
export async function previewOrder(ctx: Ctx, input: PreviewInput = {}) {
  const [profile, catalog] = await Promise.all([getProfile(ctx.db, ctx.userId), getCatalog(ctx.db)]);
  const cart = await loadCart(ctx.db, ctx.userId);
  const view = buildCartView(catalog, profile, cart, await loadItems(ctx.db, cart.id));
  revalidate(catalog, view, profile);
  const summary = summaryOf(view, profile);
  const warnings = await previewWarnings(ctx, view, profile);
  const notes = warnings.length ? { warnings } : {};

  const reasons = amountReasons(view.total, profile);
  const approved = input.approved_total !== undefined && input.approved_total >= view.total;
  if (reasons.length && !approved) {
    const why = [
      reasons.includes("OVER_PROFILE_BUDGET") ? `above the user's budget of ₹${profile.budget}` : "",
      reasons.includes("ABOVE_2000") ? `above ₹${HIGH_VALUE_LIMIT}` : "",
    ].filter(Boolean).join(" and ");
    return {
      status: "NEEDS_AMOUNT_APPROVAL" as const,
      reasons,
      summary,
      ...notes,
      message_for_assistant: withWarnings(
        warnings,
        `The total is ₹${view.total}, ${why}. Show the summary and ask the user to explicitly approve paying ₹${view.total}. ` +
          `Only if they approve, call preview_order again with approved_total=${view.total}. Do not approve on the user's behalf.`,
      ),
    };
  }

  const snapshot = snapshotOf(view, profile);
  const id = randomId("cnf", 16);
  const expiresAt = new Date(ctx.now().getTime() + CONFIRMATION_TTL_MS);
  await ctx.db.insert(orderConfirmations).values({
    id, userId: ctx.userId, cartVersion: cart.version, snapshot, snapshotHash: hashSnapshot(snapshot),
    total: view.total, amountApproved: reasons.length > 0, expiresAt,
  });
  return {
    status: "READY" as const,
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    summary,
    ...notes,
    message_for_assistant: withWarnings(
      warnings,
      "Show this order summary to the user and ask them to confirm. Call place_order with this confirmation_id only after the user explicitly says yes. " +
        "If the cart changes, this id stops working and you must call preview_order again.",
    ),
  };
}

function orderOut(o: typeof orders.$inferSelect, events: { status: string; at: Date }[], now: Date) {
  const schedule = o.schedule as Schedule;
  const deliveredAt = schedule.DELIVERED ? new Date(schedule.DELIVERED) : undefined;
  return {
    order_id: o.id,
    status: o.status,
    restaurant_id: o.restaurantId,
    items: o.items as Snapshot["items"],
    total: o.total,
    eta_minutes: o.etaMinutes,
    placed_at: o.placedAt.toISOString(),
    estimated_delivery_at: deliveredAt?.toISOString() ?? null,
    minutes_remaining:
      o.status === "DELIVERED" || o.status === "CANCELLED" || !deliveredAt
        ? 0
        : Math.max(0, Math.round(((deliveredAt.getTime() - now.getTime()) / 60_000) * (schedule.sim_speed ?? 1))),
    deliver_to: (o.deliverTo as { address?: string }).address ?? "",
    timeline: events.map((e) => ({ status: e.status, at: e.at.toISOString() })),
    can_cancel: CANCELLABLE.includes(o.status),
    ...(o.cancelReason ? { cancel_reason: o.cancelReason } : {}),
    simulated: { sim_speed: schedule.sim_speed, note: "Order progress is simulated; cooking and travel run faster than real time." },
  };
}

async function eventsOf(db: Db, orderId: string) {
  return db.select({ status: orderEvents.status, at: orderEvents.at }).from(orderEvents).where(eq(orderEvents.orderId, orderId)).orderBy(asc(orderEvents.at));
}

/**
 * Places the order for a confirmation id from preview_order. Checks, in one transaction:
 * the id exists and belongs to this user, is unused and unexpired, the cart is exactly what was
 * previewed, the restaurant is open and every dish is still safe for the user. Then it consumes
 * the id, creates the order and empties the cart.
 */
export async function placeOrder(ctx: Ctx, input: { confirmation_id: string }) {
  const [profile, catalog] = await Promise.all([getProfile(ctx.db, ctx.userId), getCatalog(ctx.db)]);
  const cid = (input.confirmation_id ?? "").trim();
  if (!cid) {
    throw new DomainError("CONFIRMATION_INVALID", "place_order needs a confirmation_id.", "Call preview_order, show the summary to the user, and wait for their yes.");
  }
  const now = ctx.now();
  const placed = await ctx.db.transaction(async (tx) => {
    const [conf] = await tx.select().from(orderConfirmations).where(eq(orderConfirmations.id, cid)).for("update");
    if (!conf || conf.userId !== ctx.userId) {
      throw new DomainError("CONFIRMATION_INVALID", `"${cid}" is not a valid confirmation id for this user.`, "Call preview_order to get one, show the summary to the user, and wait for their yes.");
    }
    if (conf.consumedAt) {
      const [existing] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.confirmationId, conf.id));
      throw new DomainError("CONFIRMATION_ALREADY_USED", "This confirmation id has already been used to place an order.", "Do not place it again. Use track_order to follow the existing order.", { order_id: existing?.id });
    }
    if (conf.expiresAt.getTime() < now.getTime()) {
      throw new DomainError("CONFIRMATION_EXPIRED", "This confirmation id has expired (they last 10 minutes).", "Call preview_order again, show the new summary, and get the user's yes again.");
    }
    const cart = await loadCart(tx, ctx.userId, true);
    const items = await loadItems(tx, cart.id);
    const view = buildCartView(catalog, profile, cart, items);
    if (!items.length) {
      throw new DomainError("CART_CHANGED_SINCE_PREVIEW", "The cart has changed since preview_order (it is now empty).", "Rebuild the cart, call preview_order again and get the user's yes.");
    }
    const snapshot = snapshotOf(view, profile);
    if (cart.version !== conf.cartVersion || hashSnapshot(snapshot) !== conf.snapshotHash) {
      throw new DomainError("CART_CHANGED_SINCE_PREVIEW", "The cart or delivery details changed after preview_order, so this confirmation no longer matches.", "Call preview_order again, show the new summary, and get the user's yes again.");
    }
    revalidate(catalog, view, profile);
    if (amountReasons(view.total, profile).length && !conf.amountApproved) {
      throw new DomainError("AMOUNT_APPROVAL_REQUIRED", "This total needs the user's explicit approval first.", "Call preview_order with approved_total after the user approves the amount.");
    }
    const [consumed] = await tx
      .update(orderConfirmations)
      .set({ consumedAt: now })
      .where(and(eq(orderConfirmations.id, conf.id), isNull(orderConfirmations.consumedAt)))
      .returning({ id: orderConfirmations.id });
    if (!consumed) throw new DomainError("CONFIRMATION_ALREADY_USED", "This confirmation id has already been used.");

    const eta = view.eta!;
    const schedule = buildSchedule(now, eta.prep_minutes, eta.travel_minutes);
    const orderId = randomId("ord", 10);
    const [order] = await tx
      .insert(orders)
      .values({
        id: orderId, userId: ctx.userId, restaurantId: snapshot.restaurant_id, confirmationId: conf.id,
        items: snapshot.items, total: view.total, deliverTo: snapshot.deliver_to, etaMinutes: eta.eta_minutes,
        status: "PLACED", schedule, placedAt: now,
      })
      .returning();
    await tx.insert(orderEvents).values({ orderId, status: "PLACED", at: now });
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx.update(carts).set({ restaurantId: null, version: cart.version + 1, updatedAt: now }).where(eq(carts.id, cart.id));
    return order;
  });
  const restaurant = catalog.restaurants.get(placed.restaurantId)!;
  return { ...orderOut(placed, [{ status: "PLACED", at: now }], now), restaurant_name: restaurant.name };
}

async function findOrder(ctx: Ctx, orderId?: string, lock = false) {
  const q = orderId
    ? ctx.db.select().from(orders).where(and(eq(orders.id, orderId.trim()), eq(orders.userId, ctx.userId)))
    : ctx.db.select().from(orders).where(eq(orders.userId, ctx.userId)).orderBy(desc(orders.placedAt)).limit(1);
  const [row] = lock ? await q.for("update") : await q;
  if (!row) {
    throw new DomainError("ORDER_NOT_FOUND", orderId ? `No order ${orderId} for this user.` : "This user has no orders yet.");
  }
  return row;
}

export async function trackOrder(ctx: Ctx, input: { order_id?: string } = {}) {
  const now = ctx.now();
  const row = await syncOrderStatus(ctx.db, await findOrder(ctx, input.order_id), now);
  const catalog = await getCatalog(ctx.db);
  return { ...orderOut(row, await eventsOf(ctx.db, row.id), now), restaurant_name: catalog.restaurants.get(row.restaurantId)?.name ?? row.restaurantId };
}

/** Cancels an order; without an order_id, the user's most recent one. */
export async function cancelOrder(ctx: Ctx, input: { order_id?: string; reason?: string }) {
  const now = ctx.now();
  const row = await ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    const current = await syncOrderStatus(tx, await findOrder(txCtx, input.order_id, true), now);
    if (current.status === "CANCELLED") return current;
    if (!CANCELLABLE.includes(current.status)) {
      throw new DomainError("CANCEL_NOT_ALLOWED", `Order ${current.id} is ${current.status} and can no longer be cancelled.`, "Orders can be cancelled only before the restaurant starts preparing them. Tell the user.", { status: current.status });
    }
    const [updated] = await tx
      .update(orders)
      .set({ status: "CANCELLED", cancelledAt: now, cancelReason: input.reason?.slice(0, 200) || "Cancelled by user" })
      .where(eq(orders.id, current.id))
      .returning();
    await tx.insert(orderEvents).values({ orderId: current.id, status: "CANCELLED", at: now }).onConflictDoNothing();
    return updated;
  });
  return orderOut(row, await eventsOf(ctx.db, row.id), now);
}

export async function listOrders(ctx: Ctx, limit = 10) {
  const now = ctx.now();
  const rows = await ctx.db.select().from(orders).where(eq(orders.userId, ctx.userId)).orderBy(desc(orders.placedAt)).limit(limit);
  const catalog = await getCatalog(ctx.db);
  const out = [];
  for (const r of rows) {
    const synced = await syncOrderStatus(ctx.db, r, now);
    out.push({ ...orderOut(synced, await eventsOf(ctx.db, r.id), now), restaurant_name: catalog.restaurants.get(r.restaurantId)?.name ?? r.restaurantId });
  }
  return out;
}

/** "Your usual": the restaurant + item combinations this user orders most (excluding cancelled orders). */
export async function usualOrders(ctx: Ctx, limit = 3) {
  const rows = await ctx.db
    .select({ restaurantId: orders.restaurantId, items: orders.items, total: orders.total, placedAt: orders.placedAt })
    .from(orders)
    .where(and(eq(orders.userId, ctx.userId), ne(orders.status, "CANCELLED")))
    .orderBy(desc(orders.placedAt))
    .limit(50);
  const catalog = await getCatalog(ctx.db);
  const groups = new Map<string, { restaurant_id: string; restaurant_name: string; items: Snapshot["items"]; times_ordered: number; last_ordered: string; last_total: number }>();
  for (const r of rows) {
    const items = r.items as Snapshot["items"];
    const key = `${r.restaurantId}|${items.map((i) => `${i.dish_id}x${i.quantity}`).join(",")}`;
    const g = groups.get(key);
    if (g) g.times_ordered++;
    else groups.set(key, {
      restaurant_id: r.restaurantId,
      restaurant_name: catalog.restaurants.get(r.restaurantId)?.name ?? r.restaurantId,
      items, times_ordered: 1, last_ordered: r.placedAt.toISOString(), last_total: r.total,
    });
  }
  return [...groups.values()].sort((a, b) => b.times_ordered - a.times_ordered || b.last_ordered.localeCompare(a.last_ordered)).slice(0, limit);
}
