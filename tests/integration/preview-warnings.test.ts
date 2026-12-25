import { describe, expect, it } from "vitest";
import { addToCart } from "@/core/cart";
import { cancelOrder, placeOrder, previewOrder } from "@/core/orders/orders";
import { fakeClock, userCtx } from "../helpers";

/** Previews and places the current cart; returns the order id. */
async function order(ctx: Parameters<typeof previewOrder>[0]) {
  const p = await previewOrder(ctx);
  if (p.status !== "READY") throw new Error(`expected READY, got ${p.status}`);
  return (await placeOrder(ctx, { confirmation_id: p.confirmation_id })).order_id;
}

describe("preview warnings (shown to the user, never blocking)", () => {
  it("a restaurant in another city: says how far and how long, and still allows the order", async () => {
    const ctx = await userCtx({ diet: "veg", city: "Mumbai" });
    const added = await addToCart(ctx, { dish_id: "D0001" }); // R001 is in Bengaluru
    expect(added.cart.warnings.join(" ")).toMatch(/outside the user's delivery city Mumbai \([\d,]+ km away; delivery would take about [\d,]+ hours\)/);

    const p = await previewOrder(ctx);
    expect(p.status).toBe("READY");
    expect(p.warnings?.[0]).toMatch(/is in Bengaluru, not in the delivery city Mumbai: [\d,]+ km away; delivery would take about [\d,]+ hours/);
    expect(p.message_for_assistant).toMatch(/^Before asking for confirmation, tell the user: .*Bengaluru/);
    await expect(order(ctx)).resolves.toMatch(/^ord_/);
  });

  it("no warnings for an ordinary order in the user's city", async () => {
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru", budget: 1000 });
    await addToCart(ctx, { dish_id: "D0001" });
    const p = await previewOrder(ctx);
    expect(p.warnings).toBeUndefined();
    expect(p.message_for_assistant).not.toMatch(/Before asking/);
  });

  it("the same order placed in the last 30 minutes", async () => {
    const clock = fakeClock();
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru", budget: 1000 }, clock.now);
    await addToCart(ctx, { dish_id: "D0001" });
    const first = await order(ctx);

    clock.advance(12 * 60_000);
    await addToCart(ctx, { dish_id: "D0001" });
    expect((await previewOrder(ctx)).warnings).toEqual([`The same order was placed 12 minutes ago (${first}).`]);

    // A different quantity is a different order.
    await addToCart(ctx, { dish_id: "D0001" }); // now 2 × D0001
    expect((await previewOrder(ctx)).warnings).toBeUndefined();
  });

  it("ignores identical orders that were cancelled or are older than 30 minutes", async () => {
    const clock = fakeClock();
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru", budget: 1000 }, clock.now);
    await addToCart(ctx, { dish_id: "D0001" });
    const cancelled = await order(ctx);
    await cancelOrder(ctx, { order_id: cancelled });
    await addToCart(ctx, { dish_id: "D0001" });
    expect((await previewOrder(ctx)).warnings).toBeUndefined();

    await order(ctx);
    clock.advance(31 * 60_000);
    await addToCart(ctx, { dish_id: "D0001" });
    expect((await previewOrder(ctx)).warnings).toBeUndefined();
  });
});
