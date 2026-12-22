import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { makeCtx } from "@/core/context";
import { listOrders } from "@/core/orders/orders";
import { currentUser } from "@/lib/session";
import { McpTokens, ProfileForm } from "@/components/settings";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Cooking",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export default async function SettingsPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const baseUrl = process.env.APP_URL?.replace(/\/$/, "") || `${proto}://${host}`;
  const p = user.profile;
  const orders = await listOrders(makeCtx(user.db, user.userId), 10);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Settings</h1>
        <Link href="/chat" className="btn btn-ghost">Back to Genie</Link>
      </div>
      <ProfileForm
        initial={{ name: p.name, diet: p.diet, allergens: p.allergens, budget: p.budget, city: p.city, locality: p.locality, address_line: p.addressLine }}
      />
      <McpTokens baseUrl={baseUrl} />
      <section className="card p-5">
        <h2 className="text-lg font-semibold">Recent orders</h2>
        {orders.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No orders yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border text-sm">
            {orders.map((o) => (
              <li key={o.order_id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                <span className="font-mono text-xs">{o.order_id}</span>
                <span className="flex-1">
                  {o.restaurant_name}: {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                </span>
                <span className="tabular-nums">₹{o.total}</span>
                <span className="chip">{STATUS_LABEL[o.status] ?? o.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
