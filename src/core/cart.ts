import { and, eq, sql } from "drizzle-orm";
import type { Ctx } from "./context";
import { HIGH_VALUE_LIMIT, MAX_QTY_PER_ITEM } from "./context";
import type { Db } from "./db/client";
import { cartItems, carts, type Diet, type DishRow, type RestaurantRow } from "./db/schema";
import { DomainError } from "./errors";
import { strictestDiet } from "./guardrails/diet";
import { normalizeAllergens, type Allergen } from "./guardrails/allergens";
import { getCatalog, judgeDish, normalizeDishId, type Catalog } from "./catalog/catalog";
import { computeEta, type EtaBreakdown } from "./catalog/eta";
import { getProfile, type Profile } from "./profile";

export type CartConstraints = {
  max_cart_total?: number;
  exclude_allergens?: string[];
  diet?: Diet;
  max_eta_minutes?: number;
};

type CartRow = typeof carts.$inferSelect;
type ItemRow = { dishId: string; quantity: number };

export type CartLine = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
};

export type CartView = {
  cart_version: number;
  restaurant: { restaurant_id: string; name: string; city: string; is_open: boolean } | null;
  items: CartLine[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta: EtaBreakdown | null;
  budget: { profile_budget: number; over_budget: boolean; high_value_limit: number; above_high_value_limit: boolean };
  warnings: string[];
};

/** Gets (creating if needed) the user's single cart, optionally locking it for the transaction. */
export async function loadCart(db: Db, userId: string, lock = false): Promise<CartRow> {
  await db.insert(carts).values({ userId }).onConflictDoNothing({ target: carts.userId });
  const q = db.select().from(carts).where(eq(carts.userId, userId));
  const [row] = lock ? await q.for("update") : await q;
  return row;
}

export async function loadItems(db: Db, cartId: string): Promise<ItemRow[]> {
  return db
    .select({ dishId: cartItems.dishId, quantity: cartItems.quantity })
    .from(cartItems)
    .where(eq(cartItems.cartId, cartId))
    .orderBy(cartItems.addedAt, cartItems.dishId);
}

/** "1,733 km away; delivery would take about 87 hours": how far an out-of-city restaurant is. */
export function farAway(eta: { distance_km: number; eta_minutes: number }): string {
  const m = eta.eta_minutes;
  const time = m >= 120 ? `about ${Math.round(m / 60).toLocaleString("en-IN")} hours` : `about ${m} minutes`;
  return `${Math.round(eta.distance_km).toLocaleString("en-IN")} km away; delivery would take ${time}`;
}

export function buildCartView(catalog: Catalog, profile: Profile, cart: CartRow, items: ItemRow[]): CartView {
  const lines: CartLine[] = [];
  const warnings: string[] = [];
  let restaurant: RestaurantRow | undefined;
  for (const it of items) {
    const d = catalog.dishes.get(it.dishId);
    if (!d) continue;
    restaurant ??= catalog.restaurants.get(d.restaurantId);
    lines.push({
      dish_id: d.id, name: d.name, quantity: it.quantity, unit_price: d.price, line_total: d.price * it.quantity,
      veg_type: d.vegType, spice_level: d.spiceLevel, allergens: d.allergens, prep_minutes: d.prepMinutes,
    });
    const v = judgeDish(d, profile.diet, profile.allergens);
    if (!v.ok) warnings.push(`${d.name} (${d.id}) ${v.reason}; remove it before ordering.`);
  }
  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  const total = subtotal; // no delivery fee or tax (docs/DECISIONS.md)
  const maxPrep = Math.max(0, ...lines.map((l) => l.prep_minutes));
  const eta = restaurant && lines.length ? computeEta(maxPrep, profile, restaurant) : null;
  if (restaurant && !restaurant.isOpen) warnings.push(`${restaurant.name} is closed right now; this cart cannot be ordered.`);
  if (restaurant && restaurant.city !== profile.city) {
    const far = eta ? ` (${farAway(eta)})` : "";
    warnings.push(`${restaurant.name} is in ${restaurant.city}, outside the user's delivery city ${profile.city}${far}. Tell the user before they order.`);
  }
  const overBudget = total > profile.budget;
  const highValue = total > HIGH_VALUE_LIMIT;
  if (overBudget || highValue) {
    warnings.push(
      `Total ₹${total} is ${[overBudget ? `above the user's budget of ₹${profile.budget}` : "", highValue ? `above ₹${HIGH_VALUE_LIMIT}` : ""].filter(Boolean).join(" and ")}; preview_order will need the user's explicit approval of this amount.`,
    );
  }
  return {
    cart_version: cart.version,
    restaurant: restaurant ? { restaurant_id: restaurant.id, name: restaurant.name, city: restaurant.city, is_open: restaurant.isOpen } : null,
    items: lines,
    item_count: lines.reduce((s, l) => s + l.quantity, 0),
    subtotal,
    delivery_fee: 0,
    taxes: 0,
    total,
    eta,
    budget: { profile_budget: profile.budget, over_budget: overBudget, high_value_limit: HIGH_VALUE_LIMIT, above_high_value_limit: highValue },
    warnings,
  };
}

export async function viewCart(ctx: Ctx): Promise<CartView> {
  const [profile, catalog] = await Promise.all([getProfile(ctx.db, ctx.userId), getCatalog(ctx.db)]);
  const cart = await loadCart(ctx.db, ctx.userId);
  return buildCartView(catalog, profile, cart, await loadItems(ctx.db, cart.id));
}

function safeAlternatives(catalog: Catalog, dish: DishRow, diet: Diet, allergens: Allergen[]) {
  return (catalog.dishesByRestaurant.get(dish.restaurantId) ?? [])
    .filter((d) => d.id !== dish.id && judgeDish(d, diet, allergens).ok)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3)
    .map((d) => ({ dish_id: d.id, name: d.name, price: d.price, spice_level: d.spiceLevel }));
}

function openAlternatives(catalog: Catalog, r: RestaurantRow, city: string) {
  return [...catalog.restaurants.values()]
    .filter((x) => x.isOpen && x.city === city && x.cuisine === r.cuisine && x.id !== r.id)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3)
    .map((x) => ({ restaurant_id: x.id, name: x.name, cuisine: x.cuisine, rating: x.rating }));
}

/** Throws if this dish may not be ordered by this user (closed restaurant, diet, allergens). */
export function assertOrderable(catalog: Catalog, dish: DishRow, profile: Profile, diet: Diet, allergens: Allergen[]) {
  const r = catalog.restaurants.get(dish.restaurantId)!;
  const v = judgeDish(dish, diet, allergens);
  if (!v.ok) {
    throw new DomainError(
      v.code,
      `${dish.name} (${dish.id}) cannot be added: it ${v.reason}.`,
      "Do not retry with this dish. Tell the user why, and offer one of the safe_alternatives or search for another dish.",
      { dish_id: dish.id, ...(v.allergens ? { conflicting_allergens: v.allergens } : {}), safe_alternatives: safeAlternatives(catalog, dish, diet, allergens) },
    );
  }
  if (!r.isOpen) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `${r.name} (${r.id}) is closed and cannot take orders right now.`,
      "Tell the user it is closed and suggest one of the open_alternatives.",
      { restaurant_id: r.id, open_hours: r.openHours, open_alternatives: openAlternatives(catalog, r, profile.city) },
    );
  }
}

export type AddToCartInput = { dish_id: string; quantity?: number; replace_cart?: boolean; constraints?: CartConstraints };

export async function addToCart(ctx: Ctx, input: AddToCartInput) {
  const [profile, catalog] = await Promise.all([getProfile(ctx.db, ctx.userId), getCatalog(ctx.db)]);
  const dishId = normalizeDishId(input.dish_id);
  const dish = catalog.dishes.get(dishId);
  if (!dish) {
    throw new DomainError("DISH_NOT_FOUND", `No dish with id "${input.dish_id}".`, "Use dish ids (like D0001) returned by search_restaurants or get_menu.");
  }
  const qty = input.quantity ?? 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_ITEM) {
    throw new DomainError("INVALID_INPUT", `quantity must be a whole number from 1 to ${MAX_QTY_PER_ITEM}.`);
  }
  const c = input.constraints ?? {};
  const diet = strictestDiet(profile.diet, c.diet);
  const allergens = [...new Set([...profile.allergens, ...normalizeAllergens(c.exclude_allergens ?? [])])];
  assertOrderable(catalog, dish, profile, diet, allergens);

  return ctx.db.transaction(async (tx) => {
    const cart = await loadCart(tx, ctx.userId, true);
    let items = await loadItems(tx, cart.id);
    const notes: string[] = [];
    if (items.length && cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
      if (!input.replace_cart) {
        const current = catalog.restaurants.get(cart.restaurantId);
        throw new DomainError(
          "CART_RESTAURANT_CONFLICT",
          `The cart already has items from ${current?.name ?? cart.restaurantId}. A cart can only hold one restaurant's dishes.`,
          "Ask the user whether to clear the cart and start a new one from this restaurant; if yes, call add_to_cart again with replace_cart=true.",
          { cart_restaurant_id: cart.restaurantId, dish_restaurant_id: dish.restaurantId },
        );
      }
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      notes.push(`Cleared ${items.length} item(s) from ${catalog.restaurants.get(cart.restaurantId)?.name ?? "the previous restaurant"}.`);
      items = [];
    }
    const existing = items.find((i) => i.dishId === dish.id);
    const newQty = (existing?.quantity ?? 0) + qty;
    if (newQty > MAX_QTY_PER_ITEM) throw new DomainError("INVALID_INPUT", `At most ${MAX_QTY_PER_ITEM} of one dish per order.`);
    const nextItems = existing
      ? items.map((i) => (i.dishId === dish.id ? { ...i, quantity: newQty } : i))
      : [...items, { dishId: dish.id, quantity: qty }];

    // Request-level constraints are checked against the cart as it would be after the add.
    const preview = buildCartView(catalog, profile, cart, nextItems);
    if (c.max_cart_total !== undefined && preview.total > c.max_cart_total) {
      throw new DomainError(
        "BUDGET_CONSTRAINT",
        `Adding this would make the cart total ₹${preview.total}, above the requested limit of ₹${c.max_cart_total}.`,
        "Pick a cheaper dish or a smaller quantity, or ask the user whether they accept the higher total.",
        { cart_total_after_add: preview.total, max_cart_total: c.max_cart_total },
      );
    }
    if (c.max_eta_minutes !== undefined && preview.eta && preview.eta.eta_minutes > c.max_eta_minutes) {
      throw new DomainError(
        "CONSTRAINT_VIOLATION",
        `With this dish the order would arrive in about ${preview.eta.eta_minutes} min, more than the requested ${c.max_eta_minutes} min.`,
        "Pick a dish with a shorter prep time or a closer restaurant, or ask the user.",
        { eta: preview.eta, max_eta_minutes: c.max_eta_minutes },
      );
    }

    if (existing) {
      await tx.update(cartItems).set({ quantity: newQty }).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)));
    } else {
      await tx.insert(cartItems).values({ cartId: cart.id, dishId: dish.id, quantity: qty });
    }
    const [updated] = await tx
      .update(carts)
      .set({ restaurantId: dish.restaurantId, version: sql`${carts.version} + 1`, updatedAt: ctx.now() })
      .where(eq(carts.id, cart.id))
      .returning();
    const view = buildCartView(catalog, profile, updated, await loadItems(tx, cart.id));
    return { added: { dish_id: dish.id, name: dish.name, quantity: qty, unit_price: dish.price }, cart: view, notes };
  });
}

export async function updateCartItem(ctx: Ctx, input: { dish_id: string; quantity: number }) {
  const [profile, catalog] = await Promise.all([getProfile(ctx.db, ctx.userId), getCatalog(ctx.db)]);
  const dishId = normalizeDishId(input.dish_id);
  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > MAX_QTY_PER_ITEM) {
    throw new DomainError("INVALID_INPUT", `quantity must be a whole number from 0 to ${MAX_QTY_PER_ITEM} (0 removes the item).`);
  }
  return ctx.db.transaction(async (tx) => {
    const cart = await loadCart(tx, ctx.userId, true);
    const items = await loadItems(tx, cart.id);
    if (!items.some((i) => i.dishId === dishId)) {
      throw new DomainError("NOT_FOUND", `Dish ${dishId} is not in the cart.`, "Call view_cart to see the dish ids in the cart.", {
        cart_dish_ids: items.map((i) => i.dishId),
      });
    }
    if (input.quantity === 0) {
      await tx.delete(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));
    } else {
      await tx.update(cartItems).set({ quantity: input.quantity }).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));
    }
    const remaining = await loadItems(tx, cart.id);
    const [updated] = await tx
      .update(carts)
      .set({ version: sql`${carts.version} + 1`, updatedAt: ctx.now(), ...(remaining.length ? {} : { restaurantId: null }) })
      .where(eq(carts.id, cart.id))
      .returning();
    return buildCartView(catalog, profile, updated, remaining);
  });
}

export async function clearCart(ctx: Ctx) {
  const [profile, catalog] = await Promise.all([getProfile(ctx.db, ctx.userId), getCatalog(ctx.db)]);
  return ctx.db.transaction(async (tx) => {
    const cart = await loadCart(tx, ctx.userId, true);
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    const [updated] = await tx
      .update(carts)
      .set({ restaurantId: null, version: sql`${carts.version} + 1`, updatedAt: ctx.now() })
      .where(eq(carts.id, cart.id))
      .returning();
    return buildCartView(catalog, profile, updated, []);
  });
}
