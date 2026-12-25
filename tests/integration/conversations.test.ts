import { describe, expect, it } from "vitest";
import { latestConversation, startConversation } from "@/agent/conversations";
import { saveConversation } from "@/agent/genie";
import { addToCart, viewCart } from "@/core/cart";
import { userCtx } from "../helpers";

const state = { ledger: {}, pending: null };
const msg = (id: string) => ({ id, role: "user", parts: [{ type: "text", text: "hi" }] });

describe("which chat /chat opens", () => {
  it("a new chat stays open after navigating away, and starts with an empty cart", async () => {
    const ctx = await userCtx({ diet: "veg", city: "Bengaluru" });
    expect(await latestConversation(ctx.db, ctx.userId)).toBeNull();

    await saveConversation(ctx.db, ctx.userId, "old-chat", [msg("m1")], state, "old chat");
    expect((await latestConversation(ctx.db, ctx.userId))?.id).toBe("old-chat");

    await addToCart(ctx, { dish_id: "D0001" });
    const fresh = await startConversation(ctx);
    // Before its first message, the new chat is already the one /chat reopens.
    expect(await latestConversation(ctx.db, ctx.userId)).toEqual({ id: fresh, messages: [] });
    expect((await viewCart(ctx)).items).toEqual([]);

    // Its first message updates that same conversation, which stays the latest.
    await saveConversation(ctx.db, ctx.userId, fresh, [msg("m2")], state, "paneer under 300");
    const latest = await latestConversation(ctx.db, ctx.userId);
    expect(latest?.id).toBe(fresh);
    expect(latest?.messages).toHaveLength(1);
  });

  it("only reopens chats from the last 12 hours, and only the user's own", async () => {
    const a = await userCtx({ diet: "veg", city: "Bengaluru" });
    const b = await userCtx({ diet: "veg", city: "Bengaluru" });
    const id = await startConversation(a);
    expect(await latestConversation(b.db, b.userId)).toBeNull();
    expect((await latestConversation(a.db, a.userId))?.id).toBe(id);
    expect(await latestConversation(a.db, a.userId, new Date(Date.now() + 13 * 3600_000))).toBeNull();
  });
});
