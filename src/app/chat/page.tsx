import { redirect } from "next/navigation";
import { and, desc, eq, gt } from "drizzle-orm";
import { conversations } from "@/core/db/schema";
import { makeCtx } from "@/core/context";
import { listOrders, usualOrders } from "@/core/orders/orders";
import { currentUser } from "@/lib/session";
import { Genie } from "@/components/genie/genie";

export const dynamic = "force-dynamic";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { new: fresh } = await searchParams;
  const ctx = makeCtx(user.db, user.userId);

  // Resume the latest conversation from the last 12 hours, unless a new chat was requested.
  let chatId: string = crypto.randomUUID();
  let initialMessages: unknown[] = [];
  if (!fresh) {
    const [latest] = await user.db
      .select({ id: conversations.id, messages: conversations.messages })
      .from(conversations)
      .where(and(eq(conversations.userId, user.userId), gt(conversations.updatedAt, new Date(Date.now() - 12 * 3600_000))))
      .orderBy(desc(conversations.updatedAt))
      .limit(1);
    if (latest) {
      chatId = latest.id;
      initialMessages = latest.messages as unknown[];
    }
  }

  const [usuals, recent] = await Promise.all([usualOrders(ctx), listOrders(ctx, 1)]);
  const active = recent.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED");
  const p = user.profile;
  return (
    <Genie
      chatId={chatId}
      initialMessages={initialMessages}
      profile={{ name: p.name, kind: p.kind, diet: p.diet, allergens: p.allergens, budget: p.budget, city: p.city, locality: p.locality, lat: p.lat, lng: p.lng }}
      usuals={usuals.map((u) => ({
        restaurant_name: u.restaurant_name,
        items: u.items.map((i) => `${i.quantity}× ${i.name}`).join(", "),
        total: u.last_total,
      }))}
      activeOrderId={active?.order_id ?? null}
    />
  );
}
