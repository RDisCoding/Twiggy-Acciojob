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
  PLACED: { label: "Placed", tone: "text-foreground" },
  ACCEPTED: { label: "Accepted", tone: "text-foreground" },
  PREPARING: { label: "Cooking", tone: "text-foreground" },
  OUT_FOR_DELIVERY: { label: "On the way", tone: "text-foreground" },
  DELIVERED: { label: "Delivered", tone: "text-ok" },
  CANCELLED: { label: "Cancelled", tone: "text-danger" },
};

function Section({ n, title, text, children }: { n: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-6 border-t border-border py-12 md:grid-cols-[15rem_1fr] md:gap-12">
      <div>
        <p className="font-mono text-[11px] text-muted">{n}</p>
        <h2 className="font-display mt-2 text-3xl leading-tight">{title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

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
    <div className="grain relative min-h-screen">
      <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-2.5 sm:px-8">
          <Logo href="/chat" />
          <Link href="/chat" className="btn btn-ghost px-3.5 py-2 text-[13px]">
            <Icon.Back width={15} height={15} /> Back to Genie
          </Link>
        </div>
      </header>
      <main className="relative z-10 mx-auto max-w-5xl px-5 pb-24 pt-14 sm:px-8">
        <div className="animate-rise pb-12">
          <p className="eyebrow">Signed in as {p.name}</p>
          <h1 className="font-display mt-4 text-[clamp(3rem,7vw,5.5rem)] leading-[0.95]">Settings</h1>
        </div>
        <Section n="01" title="Profile" text="Genie and every MCP client follow these on each search, cart change and order.">
          <ProfileForm
            initial={{ name: p.name, diet: p.diet, allergens: p.allergens, budget: p.budget, city: p.city, locality: p.locality, address_line: p.addressLine }}
          />
        </Section>
        <Section n="02" title="MCP access" text="Use Twiggy from Claude, Cursor or any MCP client, with the same guardrails.">
          <McpTokens baseUrl={baseUrl} />
        </Section>
        <Section n="03" title="Recent orders" text="Your last ten orders, newest first.">
          {orders.length === 0 ? (
            <p className="text-sm text-muted">No orders yet.</p>
          ) : (
            <ul className="divide-y divide-border border-y border-border text-sm">
              {orders.map((o) => (
                <li key={o.order_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-4">
                  <span className="min-w-0 flex-1">
                    <span className="font-display text-xl">{o.restaurant_name}</span>
                    <span className="mt-0.5 block break-words text-xs text-muted">
                      {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} · <span className="font-mono">{o.order_id}</span>
                    </span>
                  </span>
                  <span className="font-mono tabular-nums">₹{o.total}</span>
                  <span className={`w-20 text-right font-mono text-[11px] uppercase tracking-wider ${STATUS[o.status]?.tone ?? ""}`}>{STATUS[o.status]?.label ?? o.status}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </main>
    </div>
  );
}
