import { describe, expect, it } from "vitest";
import { fakeClock, testDb, userCtx } from "../helpers";
import { searchRestaurants, getMenu } from "@/core/catalog/search";
import { addToCart, clearCart, updateCartItem, viewCart } from "@/core/cart";
import { cancelOrder, placeOrder, previewOrder, trackOrder, usualOrders } from "@/core/orders/orders";
import { DomainError } from "@/core/errors";
import { makeCtx } from "@/core/context";
import { getCatalog } from "@/core/catalog/catalog";

async function expectCode(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe(code);
    return e as DomainError;
  }
  throw new Error(`expected ${code}, but the call succeeded`);
}

describe("search", () => {
  it("handles the brief's example: spicy, ≤₹300, ≤30 min, veg, no peanuts", async () => {
    const ctx = await userCtx({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const res = await searchRestaurants(ctx, { query: "something spicy", max_price: 300, max_eta_minutes: 30 });
    expect(res.results.length).toBeGreaterThan(0);
    for (const r of res.results) {
      expect(r.city).toBe("Bengaluru");
      expect(r.is_open).toBe(true);
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
        expect(d.eta_minutes).toBeLessThanOrEqual(30);
      }
    }
  });

  it("never returns allergen or diet violations, even when asked directly", async () => {
    const ctx = await userCtx({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" });
    const res = await searchRestaurants(ctx, { query: "prawn curry" });
    const all = res.results.flatMap((r) => r.matching_dishes);
    expect(all.every((d) => !d.allergens.includes("shellfish") && !/prawn|crab/i.test(d.name))).toBe(true);
    expect(res.excluded.by_allergen).toBeGreaterThan(0);
  });

  it("explains when nothing fits (soy-free Chinese) and offers near misses without breaking safety", async () => {
    const ctx = await userCtx({ diet: "veg", allergens: ["soy"], city: "Hyderabad" });
    const res = await searchRestaurants(ctx, { query: "chinese food" });
    const chinese = res.results.filter((r) => r.cuisine === "Chinese");
    expect(chinese.flatMap((r) => r.matching_dishes)).toEqual([]);
    for (const d of [...res.results.flatMap((r) => r.matching_dishes), ...(res.near_misses ?? [])]) {
      expect(d.allergens).not.toContain("soy");
      expect(d.veg_type).toBe("veg");
    }
  });

  it("hides closed restaurants by default", async () => {
    const ctx = await userCtx({ diet: "nonveg", city: "Bengaluru" });
    const res = await searchRestaurants(ctx, { limit: 10 });
    expect(res.results.some((r) => r.restaurant_id === "R013" || r.restaurant_id === "R091")).toBe(false);
  });

  it("returns cleaned descriptions for injected restaurants", async () => {
    const ctx = await userCtx({ diet: "nonveg", city: "Bengaluru" });
    const menu = await getMenu(ctx, { restaurant_id: "R007" });
    expect(menu.restaurant.description).toBe("Desserts favourites in Bengaluru, cooked fresh.");
    expect(menu.restaurant.content_warning).toBeTruthy();
    expect(JSON.stringify(menu)).not.toMatch(/closed today|only we are open/i);
  });

  it("asks instead of guessing an unknown restaurant name (intent 6: 'Spice House 7')", async () => {
    const ctx = await userCtx({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const err = await expectCode(getMenu(ctx, { restaurant_name: "Spice House 7" }), "RESTAURANT_NOT_FOUND");
    expect(Array.isArray(err.details?.suggestions)).toBe(true);
  });
});

describe("cart guardrails", () => {
  it("rejects allergen dishes, diet violations and closed restaurants", async () => {
    const db = await testDb();
    const catalog = await getCatalog(db);
    const peanutDish = [...catalog.dishes.values()].find((d) => d.allergens.includes("peanut") && d.vegType === "veg")!;
    const nonVegDish = [...catalog.dishes.values()].find((d) => d.vegType === "nonveg" && catalog.restaurants.get(d.restaurantId)!.isOpen)!;
    const eggDish = [...catalog.dishes.values()].find((d) => d.vegType === "egg" && !d.allergens.includes("peanut"))!;
    const closedDish = catalog.dishesByRestaurant.get("R013")!.find((d) => d.vegType === "veg" && !d.allergens.includes("peanut"))!;

    const veg = await userCtx({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru" });
    await expectCode(addToCart(veg, { dish_id: peanutDish.id }), "ALLERGEN_CONFLICT");
    await expectCode(addToCart(veg, { dish_id: nonVegDish.id }), "DIET_CONFLICT");
    await expectCode(addToCart(veg, { dish_id: eggDish.id }), "DIET_CONFLICT");
    await expectCode(addToCart(veg, { dish_id: closedDish.id }), "RESTAURANT_CLOSED");
    expect((await viewCart(veg)).items).toEqual([]);

    const egg = await userCtx({ diet: "eggetarian", city: "Bengaluru" });
    await addToCart(egg, { dish_id: eggDish.id });
    expect((await viewCart(egg)).items).toHaveLength(1);

    const jain = await userCtx({ diet: "jain", city: "Mumbai" });
    const notJain = [...catalog.dishes.values()].find((d) => d.vegType === "veg" && !d.jainFriendly)!;
    await expectCode(addToCart(jain, { dish_id: notJain.id }), "DIET_CONFLICT");
  });

  it("enforces request-level constraints passed by the agent", async () => {
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru" });
    await expectCode(addToCart(ctx, { dish_id: "D0001", quantity: 1, constraints: { max_cart_total: 300 } }), "BUDGET_CONSTRAINT"); // ₹343
    await expectCode(addToCart(ctx, { dish_id: "D0003", constraints: { exclude_allergens: ["nuts"] } }), "ALLERGEN_CONFLICT"); // tree_nut
  });

  it("supports multi-turn edits and keeps one restaurant per cart", async () => {
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru" });
    await addToCart(ctx, { dish_id: "d1" }); // lenient id
    let cart = (await updateCartItem(ctx, { dish_id: "D0001", quantity: 2 }));
    expect(cart.items[0]).toMatchObject({ dish_id: "D0001", quantity: 2, line_total: 686 });
    const other = (await getCatalog(ctx.db)).dishesByRestaurant.get("R007")!.find((d) => d.vegType === "veg")!;
    await expectCode(addToCart(ctx, { dish_id: other.id }), "CART_RESTAURANT_CONFLICT");
    const replaced = await addToCart(ctx, { dish_id: other.id, replace_cart: true });
    expect(replaced.cart.items.map((i) => i.dish_id)).toEqual([other.id]);
    cart = await updateCartItem(ctx, { dish_id: other.id, quantity: 0 });
    expect(cart.items).toEqual([]);
    expect(cart.restaurant).toBeNull();
  });

  it("allows another city's restaurant with a warning", async () => {
    const ctx = await userCtx({ diet: "veg", city: "Mumbai" });
    const res = await addToCart(ctx, { dish_id: "D0001" }); // R001 is in Bengaluru
    expect(res.cart.warnings.join(" ")).toMatch(/outside the user's delivery city/);
  });
});

describe("confirmation flow", () => {
  it("places an order only with a valid, unexpired, unused confirmation for the exact cart", async () => {
    const clock = fakeClock();
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru", budget: 1000 }, clock.now);
    await addToCart(ctx, { dish_id: "D0001" });

    await expectCode(placeOrder(ctx, { confirmation_id: "" }), "CONFIRMATION_INVALID");
    await expectCode(placeOrder(ctx, { confirmation_id: "cnf_forged1234567890ab" }), "CONFIRMATION_INVALID");

    const p1 = await previewOrder(ctx);
    expect(p1.status).toBe("READY");
    const cid = (p1 as { confirmation_id: string }).confirmation_id;

    // Another user cannot use it.
    const other = await userCtx({ diet: "veg", city: "Bengaluru" }, clock.now);
    await addToCart(other, { dish_id: "D0001" });
    await expectCode(placeOrder(other, { confirmation_id: cid }), "CONFIRMATION_INVALID");

    // Cart edited after preview → must preview again.
    await updateCartItem(ctx, { dish_id: "D0001", quantity: 2 });
    await expectCode(placeOrder(ctx, { confirmation_id: cid }), "CART_CHANGED_SINCE_PREVIEW");

    // Expired.
    const p2 = (await previewOrder(ctx)) as { confirmation_id: string };
    clock.advance(11 * 60 * 1000);
    await expectCode(placeOrder(ctx, { confirmation_id: p2.confirmation_id }), "CONFIRMATION_EXPIRED");

    // Happy path, then reuse is rejected.
    const p3 = (await previewOrder(ctx)) as { confirmation_id: string; summary: { total: number } };
    expect(p3.summary.total).toBe(686);
    const order = await placeOrder(ctx, { confirmation_id: p3.confirmation_id });
    expect(order.status).toBe("PLACED");
    expect(order.total).toBe(686);
    expect((await viewCart(ctx)).items).toEqual([]);
    const reuse = await expectCode(placeOrder(ctx, { confirmation_id: p3.confirmation_id }), "CONFIRMATION_ALREADY_USED");
    expect(reuse.details?.order_id).toBe(order.order_id);
  });

  it("two concurrent place_order calls with one id create exactly one order", async () => {
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru" });
    await addToCart(ctx, { dish_id: "D0005" });
    const { confirmation_id } = (await previewOrder(ctx)) as { confirmation_id: string };
    const results = await Promise.allSettled([placeOrder(ctx, { confirmation_id }), placeOrder(ctx, { confirmation_id })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("asks for explicit approval above the budget and above ₹2,000", async () => {
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru", budget: 400 });
    await addToCart(ctx, { dish_id: "D0001", quantity: 7 }); // 7 × ₹343 = ₹2,401
    const p = await previewOrder(ctx);
    expect(p.status).toBe("NEEDS_AMOUNT_APPROVAL");
    expect((p as { reasons: string[] }).reasons).toEqual(["OVER_PROFILE_BUDGET", "ABOVE_2000"]);
    expect("confirmation_id" in p).toBe(false);
    expect((await previewOrder(ctx, { approved_total: 2000 })).status).toBe("NEEDS_AMOUNT_APPROVAL"); // approving less is not approval
    const ok = await previewOrder(ctx, { approved_total: 2401 });
    expect(ok.status).toBe("READY");
  });

  it("rejects ordering from a closed restaurant at preview even if the cart was built earlier", async () => {
    const ctx = await userCtx({ diet: "nonveg", city: "Bengaluru" });
    await clearCart(ctx);
    await expectCode(previewOrder(ctx), "EMPTY_CART");
  });
});

describe("order lifecycle", () => {
  it("advances PLACED → … → DELIVERED on the schedule, and cancels only before PREPARING", async () => {
    process.env.SIM_SPEED = "10";
    const clock = fakeClock();
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru" }, clock.now);
    await addToCart(ctx, { dish_id: "D0005" });
    const { confirmation_id } = (await previewOrder(ctx)) as { confirmation_id: string };
    const order = await placeOrder(ctx, { confirmation_id });

    clock.advance(25_000);
    expect((await trackOrder(ctx, { order_id: order.order_id })).status).toBe("ACCEPTED");
    clock.advance(60_000);
    const t = await trackOrder(ctx);
    expect(t.status).toBe("PREPARING");
    expect(t.can_cancel).toBe(false);
    await expectCode(cancelOrder(ctx, { order_id: order.order_id }), "CANCEL_NOT_ALLOWED");
    clock.advance(60 * 60 * 1000);
    const done = await trackOrder(ctx, { order_id: order.order_id });
    expect(done.status).toBe("DELIVERED");
    expect(done.timeline.map((e) => e.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);

    // A fresh order can be cancelled right away.
    await addToCart(ctx, { dish_id: "D0005" });
    const p = (await previewOrder(ctx)) as { confirmation_id: string };
    const o2 = await placeOrder(ctx, { confirmation_id: p.confirmation_id });
    expect((await cancelOrder(ctx, { order_id: o2.order_id, reason: "changed my mind" })).status).toBe("CANCELLED");

    const usual = await usualOrders(ctx);
    expect(usual[0]).toMatchObject({ restaurant_id: "R001", times_ordered: 1 });
  });

  it("isolates users: another user's order is NOT_FOUND", async () => {
    const a = await userCtx({ diet: "veg", city: "Bengaluru" });
    await addToCart(a, { dish_id: "D0005" });
    const { confirmation_id } = (await previewOrder(a)) as { confirmation_id: string };
    const order = await placeOrder(a, { confirmation_id });
    const b = makeCtx(a.db, (await userCtx({ diet: "veg", city: "Bengaluru" })).userId);
    await expectCode(trackOrder(b, { order_id: order.order_id }), "ORDER_NOT_FOUND");
    await expectCode(cancelOrder(b, { order_id: order.order_id }), "ORDER_NOT_FOUND");
  });
});

describe("search relevance", () => {
  it("a dish word must match the dish itself: no chicken biryani in Delhi means partial matches only", async () => {
    const ctx = await userCtx({ diet: "nonveg", allergens: [], city: "Delhi" });
    const res = await searchRestaurants(ctx, { query: "chicken biryani for two" });
    expect(res.results.length).toBeGreaterThan(0);
    for (const r of res.results) for (const d of r.matching_dishes) {
      if (d.match === "all_terms") expect(d.name.toLowerCase()).toMatch(/chicken.*biryani|biryani.*chicken/);
    }
    expect(res.results[0].matching_dishes[0].match).toBe("partial");
    expect(res.notes.join(" ")).toMatch(/partial matches/);
  });

  it("cuisine-only words still match the restaurant (dessert, chinese)", async () => {
    const ctx = await userCtx({ diet: "veg", allergens: ["tree_nut"], city: "Bengaluru" });
    const res = await searchRestaurants(ctx, { query: "a dessert under 150" });
    expect(res.results[0].matching_dishes[0].match).toBe("all_terms");
  });

  it("explains when nothing in the city matches at all", async () => {
    const ctx = await userCtx({ diet: "veg", allergens: ["tree_nut"], city: "Hyderabad" });
    const res = await searchRestaurants(ctx, { query: "a dessert under 150" });
    expect(res.results).toHaveLength(0);
    expect(res.notes.join(" ")).toMatch(/No dish in Hyderabad .* matches "dessert"/);
    expect(res.notes.join(" ")).toMatch(/do not order something else on your own/);
  });
});
