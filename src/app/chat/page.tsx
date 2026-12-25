import { redirect } from "next/navigation";
import { latestConversation } from "@/agent/conversations";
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

  // Resume the latest conversation (New chat and log-in save an empty one first), unless ?new is set.
  const latest = fresh ? null : await latestConversation(user.db, user.userId);
  const chatId = latest?.id ?? crypto.randomUUID();
  const initialMessages = latest?.messages ?? [];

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
