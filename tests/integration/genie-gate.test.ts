import { describe, expect, it } from "vitest";
import { prepareGenieTurn } from "@/agent/genie";
import { isAffirmative, isPlainDecline, CANCEL_PREVIEW_TEXT, CONFIRM_BUTTON_TEXT } from "@/agent/consent";
import { viewCart } from "@/core/cart";
import { makeCtx } from "@/core/context";
import { userCtx } from "../helpers";

type Exec = (input: unknown, opts: unknown) => Promise<Record<string, unknown>>;
const run = (tools: Record<string, unknown>, name: string, input: Record<string, unknown> = {}) =>
  ((tools[name] as { execute: Exec }).execute)(input, { toolCallId: "t", messages: [] });

/** Simulates consecutive user turns in one conversation; each turn saves state like the chat route does. */
async function conversation(profile: Record<string, unknown>) {
  const user = await userCtx(profile);
  const id = `conv-${Math.random().toString(36).slice(2)}`;
  let turnNo = 0;
  return {
    user,
    async turn(text: string) {
      turnNo++;
      const t = await prepareGenieTurn({ db: user.db, userId: user.userId, conversationId: id, userTurn: turnNo, lastUserText: text });
      return {
        ...t,
        call: (name: string, input: Record<string, unknown> = {}) => run(t.tools, name, input),
        end: async () => { await t.save([], "test"); await t.close(); },
      };
    },
  };
}

describe("consent detection", () => {
  it("accepts clear yeses, including Hinglish and the Confirm button", () => {
    for (const s of ["yes", "Yes please", "haan", "ok go ahead", "confirm", "haan kar do", "👍", CONFIRM_BUTTON_TEXT]) expect(isAffirmative(s), s).toBe(true);
  });
  it("rejects anything hedged, negative or questioning", () => {
    for (const s of ["no", "wait", "yes but make it two", "not yet", "is it spicy?", "nahi", "change it", "", "swap the paneer"]) expect(isAffirmative(s), s).toBe(false);
  });
});

describe("Genie consent gate (code, not prompt)", () => {
  it("never places an order in the same turn as the preview, and only after a later yes", async () => {
    const c = await conversation({ diet: "veg", city: "Bengaluru" });
    const t1 = await c.turn("order idli sambar from Chaat Hub 1");
    expect((await t1.call("add_to_cart", { dish_id: "D0005" })).error).toBeUndefined();
    const preview = await t1.call("preview_order");
    expect(preview.status).toBe("READY");
    const sameTurn = await t1.call("place_order", { confirmation_id: preview.confirmation_id });
    expect((sameTurn.error as { code: string }).code).toBe("USER_CONFIRMATION_REQUIRED");
    await t1.end();

    const t2 = await c.turn("hmm, is it spicy?");
    expect(((await t2.call("place_order", { confirmation_id: preview.confirmation_id })).error as { code: string }).code).toBe("USER_CONFIRMATION_REQUIRED");
    await t2.end();

    const t3 = await c.turn("yes");
    // Even a made-up id is replaced by the one the user actually saw.
    const placed = await t3.call("place_order", { confirmation_id: "cnf_hallucinated" });
    expect(placed.status).toBe("PLACED");
    await t3.end();
  });

  it("a cart edit after the preview forces a new preview and a new yes", async () => {
    const c = await conversation({ diet: "veg", city: "Bengaluru" });
    const t1 = await c.turn("idli sambar");
    await t1.call("add_to_cart", { dish_id: "D0005" });
    await t1.call("preview_order");
    await t1.end();
    const t2 = await c.turn("make it two");
    await t2.call("update_cart_item", { dish_id: "D0005", quantity: 2 });
    await t2.end();
    const t3 = await c.turn("yes");
    expect(((await t3.call("place_order")).error as { code: string }).code).toBe("USER_CONFIRMATION_REQUIRED");
    await t3.end();
  });

  it("amount approval (above budget / ₹2,000) needs its own yes", async () => {
    const c = await conversation({ diet: "veg", city: "Bengaluru", budget: 400 });
    const t1 = await c.turn("10 idli sambar for the office");
    await t1.call("add_to_cart", { dish_id: "D0005", quantity: 10 }); // ₹2,860
    expect((await t1.call("preview_order")).status).toBe("NEEDS_AMOUNT_APPROVAL");
    expect(((await t1.call("preview_order", { approved_total: 2860 })).error as { code: string }).code).toBe("USER_CONFIRMATION_REQUIRED");
    await t1.end();
    const t2 = await c.turn("yes, that's fine");
    const p = await t2.call("preview_order", { approved_total: 999999 }); // the gate pins the approved amount to what was shown
    expect(p.status).toBe("READY");
    expect(((await t2.call("place_order")).error as { code: string }).code).toBe("USER_CONFIRMATION_REQUIRED"); // final yes still needed
    await t2.end();
    const t3 = await c.turn("haan");
    expect((await t3.call("place_order")).status).toBe("PLACED");
    await t3.end();
  });

  it("applies constraints stated in chat to later tool calls (ledger)", async () => {
    const c = await conversation({ diet: "nonveg", city: "Bengaluru" }); // no allergens in the profile
    const t1 = await c.turn("something under 300, no nuts please");
    expect(t1.state.ledger).toMatchObject({ max_total: 300, exclude_allergens: ["peanut", "tree_nut"] });
    expect(((await t1.call("add_to_cart", { dish_id: "D0003" })).error as { code: string }).code).toBe("ALLERGEN_CONFLICT"); // tree_nut
    expect(((await t1.call("add_to_cart", { dish_id: "D0001" })).error as { code: string }).code).toBe("BUDGET_CONSTRAINT"); // ₹343
    const s = await t1.call("search_restaurants", { query: "dosa" });
    for (const r of s.results as { matching_dishes: { price: number; allergens: string[] }[] }[]) {
      for (const d of r.matching_dishes) {
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.allergens).not.toContain("peanut");
      }
    }
    await t1.end();
    const t2 = await c.turn("swap it for something less spicy"); // later turn still has the limits
    expect(t2.state.ledger.max_total).toBe(300);
    await t2.end();
  });
});

describe("plain decline", () => {
  it("recognises a plain no, but not a no that edits the order", () => {
    for (const s of ["no", "No.", "nope", "nahi", "cancel it", "cancel the order", "don't place it", "never mind", "nahi, rehne do", "no thanks", CANCEL_PREVIEW_TEXT]) expect(isPlainDecline(s), s).toBe(true);
    for (const s of ["no, make it 6", "no, remove the naan", "no, go ahead", "yes", "not yet", "maybe later", "naan please", "no 2 plates only", ""]) expect(isPlainDecline(s), s).toBe(false);
  });

  it("a plain no to the pending order empties the cart (B4: 12 plates, then no)", async () => {
    const c = await conversation({ diet: "veg", city: "Bengaluru", budget: 500 });
    const t1 = await c.turn("order 12 idli sambar for the office");
    await t1.call("add_to_cart", { dish_id: "D0005", quantity: 12 });
    expect((await t1.call("preview_order")).status).toBe("NEEDS_AMOUNT_APPROVAL");
    await t1.end();

    const t2 = await c.turn("no");
    expect(t2.state.pending).toBeNull();
    expect(t2.system).toMatch(/declined the pending order/);
    expect(t2.toolsOff).toBe(true);
    expect((await viewCart(makeCtx(c.user.db, c.user.userId))).items).toHaveLength(0);
    await t2.end();
  });

  it("the preview card's Cancel button declines with tools off, so no earlier order can be cancelled", async () => {
    const c = await conversation({ diet: "veg", city: "Bengaluru", budget: 5000 });
    const t1 = await c.turn("order idli sambar");
    await t1.call("add_to_cart", { dish_id: "D0005", quantity: 1 });
    expect((await t1.call("preview_order")).status).toBe("READY");
    await t1.end();
    const t2 = await c.turn(CANCEL_PREVIEW_TEXT);
    expect(t2.toolsOff).toBe(true);
    expect((await viewCart(makeCtx(c.user.db, c.user.userId))).items).toHaveLength(0);
    await t2.end();
  });

  it("a no that edits the order keeps the cart", async () => {
    const c = await conversation({ diet: "veg", city: "Bengaluru", budget: 5000 });
    const t1 = await c.turn("order idli sambar");
    await t1.call("add_to_cart", { dish_id: "D0005", quantity: 1 });
    await t1.call("preview_order");
    await t1.end();
    const t2 = await c.turn("no, make it 2");
    expect(t2.toolsOff).toBe(false);
    expect((await viewCart(makeCtx(c.user.db, c.user.userId))).items).toHaveLength(1);
    await t2.end();
  });

  it("a plain no with nothing pending changes nothing", async () => {
    const c = await conversation({ diet: "veg", city: "Bengaluru" });
    const t1 = await c.turn("order idli sambar");
    await t1.call("add_to_cart", { dish_id: "D0005", quantity: 1 });
    await t1.end();
    const t2 = await c.turn("no");
    expect((await viewCart(makeCtx(c.user.db, c.user.userId))).items).toHaveLength(1);
    await t2.end();
  });
});

describe("profile pre-check", () => {
  it("answers 'peanut chikki' for a peanut-allergic user without tools", async () => {
    const c = await conversation({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const t = await c.turn("I want to order peanut chikki");
    expect(t.toolsOff).toBe(true);
    expect(t.system).toMatch(/contains peanut, which the user is allergic to/);
    await t.end();
  });

  it("stays out of the way for normal requests and stated exclusions", async () => {
    const c = await conversation({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    for (const text of ["something spicy under 300, no peanuts", "paneer for dinner", "a peanut-free dessert"]) {
      const t = await c.turn(text);
      expect(t.toolsOff, text).toBe(false);
      await t.end();
    }
  });
});
