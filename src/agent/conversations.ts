import { and, desc, eq, gt } from "drizzle-orm";
import { clearCart } from "@/core/cart";
import type { Ctx } from "@/core/context";
import type { Db } from "@/core/db/client";
import { conversations } from "@/core/db/schema";

// Which Genie conversation the web chat opens. Kept apart from genie.ts so the /chat page
// doesn't pull the AI SDK into its bundle. Saving a turn is saveConversation in genie.ts.

/** How long /chat keeps reopening the latest conversation. */
const RESUME_WINDOW_MS = 12 * 3600_000;

/** The conversation /chat opens: the user's most recently updated one from the last 12 hours, if any. */
export async function latestConversation(db: Db, userId: string, now = new Date()) {
  const [row] = await db
    .select({ id: conversations.id, messages: conversations.messages })
    .from(conversations)
    .where(and(eq(conversations.userId, userId), gt(conversations.updatedAt, new Date(now.getTime() - RESUME_WINDOW_MS))))
    .orderBy(desc(conversations.updatedAt))
    .limit(1);
  return row ? { id: row.id, messages: row.messages as unknown[] } : null;
}

/**
 * Starts a new, empty conversation ("New chat", or logging in). It is saved now rather than on the
 * first message, so it is the latest one and /chat keeps opening it when the user navigates away
 * and back. The cart is emptied too, so nothing from an earlier chat leaks into the next order.
 */
export async function startConversation(ctx: Ctx): Promise<string> {
  await clearCart(ctx);
  const id = crypto.randomUUID();
  await ctx.db.insert(conversations).values({ id, userId: ctx.userId, createdAt: ctx.now(), updatedAt: ctx.now() });
  return id;
}
