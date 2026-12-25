import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { makeCtx } from "@/core/context";
import { listOrders } from "@/core/orders/orders";
import { currentUser } from "@/lib/session";
import { Icon, Logo } from "@/components/brand";
import { McpTokens, ProfileForm } from "@/components/settings";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tone: string }> = {
  PLACED: { label: "Placed", tone: "border-accent/40 text-accent" },
  ACCEPTED: { label: "Accepted", tone: "border-accent/40 text-accent" },
  PREPARING: { label: "Cooking", tone: "border-accent/40 text-accent" },
  OUT_FOR_DELIVERY: { label: "On the way", tone: "border-accent/40 text-accent" },
  DELIVERED: { label: "Delivered", tone: "border-ok/40 text-ok" },
  CANCELLED: { label: "Cancelled", tone: "border-danger/40 text-danger" },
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
    <div className="bg-glow min-h-screen">
      <header className="border-b border-border bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5">
          <Logo href="/chat" />
          <Link href="/chat" className="btn btn-ghost px-3 py-2">
            <Icon.Back width={16} height={16} /> Back to Genie
          </Link>
        </div>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-8">
        <div>
          <h1 className="font-display text-3xl font-extrabold">Settings</h1>
          <p className="mt-1 text-sm text-muted">Signed in as {p.name}.</p>
        </div>
        <ProfileForm
          initial={{ name: p.name, diet: p.diet, allergens: p.allergens, budget: p.budget, city: p.city, locality: p.locality, address_line: p.addressLine }}
        />
        <McpTokens baseUrl={baseUrl} />
        <section className="card p-5 sm:p-6">
          <h2 className="font-display text-xl font-bold">🧾 Recent orders</h2>
          {orders.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No orders yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-sm">
              {orders.map((o) => (
                <li key={o.order_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{o.restaurant_name}</span>
                    <span className="block break-words text-xs text-muted">
                      {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} · <span className="font-mono">{o.order_id}</span>
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">₹{o.total}</span>
                  <span className={`chip ${STATUS[o.status]?.tone ?? ""}`}>{STATUS[o.status]?.label ?? o.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
