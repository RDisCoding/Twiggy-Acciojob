"use client";

import { useEffect, useState } from "react";
import { Icon, Sprout } from "@/components/brand";
import { rupees, type CartView, type Order, type OrderStatus } from "./types";

const VEG_DOT: Record<string, string> = { veg: "border-ok after:bg-ok", egg: "border-warn after:bg-warn", nonveg: "border-danger after:bg-danger" };

/** The Indian veg / egg / non-veg mark: a square with a dot. */
export function VegDot({ type }: { type: string }) {
  return (
    <span
      title={type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : "Non-vegetarian"}
      className={`relative inline-block h-3 w-3 shrink-0 rounded-[3px] border after:absolute after:inset-[2.5px] after:rounded-full ${VEG_DOT[type] ?? VEG_DOT.nonveg}`}
    />
  );
}

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "Request failed.");
  return data;
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="animate-rise mt-3 rounded-xl bg-warn-soft px-3 py-2 text-xs leading-relaxed text-warn">{children}</p>;
}

/**
 * The server's cart warnings are written for the assistant ("the user's budget…"). The panel words
 * these cases itself; the rest (a dish that no longer fits the profile) read fine as they are.
 */
const OWN_WORDING = [/^Total ₹/, /is closed right now/, /outside the user's delivery city/];

const hours = (m: number) => (m >= 120 ? `about ${Math.round(m / 60)} hours` : `about ${m} minutes`);

export function CartPanel({
  cart,
  userCity,
  onChange,
  onCheckout,
  busy,
}: {
  cart: CartView | null;
  userCity: string;
  onChange: (c: CartView) => void;
  onCheckout: () => void;
  busy: boolean;
}) {
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  async function setQty(dishId: string, quantity: number) {
    setWorking(true);
    setError("");
    try {
      onChange(await send(`/api/cart/items/${dishId}`, "PATCH", { quantity }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }

  if (!cart) {
    return (
      <section className="space-y-3">
        <p className="eyebrow">Cart</p>
        <div className="h-6 w-2/3 animate-pulse rounded-lg bg-surface-2" />
        <div className="h-4 w-1/2 animate-pulse rounded-lg bg-surface-2" />
      </section>
    );
  }
  if (!cart.items.length) {
    return (
      <section>
        <p className="eyebrow">Cart</p>
        <div className="mt-4 rounded-2xl border border-dashed border-border px-5 py-8 text-center">
          <Sprout width={22} height={22} className="mx-auto text-muted/60" />
          <p className="font-display mt-3 text-2xl">Nothing here yet.</p>
          <p className="mt-1 text-sm text-muted">Tell Genie what you feel like eating.</p>
        </div>
      </section>
    );
  }
  return (
    <section>
      <div className="flex items-baseline justify-between">
        <p className="eyebrow">Cart</p>
        <span className="font-mono text-[11px] text-muted">{cart.item_count} item{cart.item_count === 1 ? "" : "s"}</span>
      </div>
      {cart.restaurant && (
        <p className="font-display mt-2 truncate text-[1.65rem] leading-tight">
          {cart.restaurant.name}
          {!cart.restaurant.is_open && <span className="ml-2 align-middle font-sans text-xs text-danger">closed now</span>}
        </p>
      )}
      <ul className="mt-4 divide-y divide-border-soft">
        {cart.items.map((l) => (
          <li key={l.dish_id} className="animate-rise flex items-center gap-2.5 py-2.5 text-sm">
            <VegDot type={l.veg_type} />
            <span className="min-w-0 flex-1 truncate" title={l.name}>{l.name}</span>
            <span className="flex items-center rounded-full border border-border">
              <button
                aria-label={`One less ${l.name}`}
                disabled={working}
                className="flex h-7 w-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-foreground disabled:opacity-40"
                onClick={() => setQty(l.dish_id, l.quantity - 1)}
              >
                −
              </button>
              <span className="w-4 text-center font-mono text-xs tabular-nums">{l.quantity}</span>
              <button
                aria-label={`One more ${l.name}`}
                disabled={working}
                className="flex h-7 w-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-foreground disabled:opacity-40"
                onClick={() => setQty(l.dish_id, l.quantity + 1)}
              >
                +
              </button>
            </span>
            <span className="w-14 text-right font-mono text-[12.5px] tabular-nums">{rupees(l.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-1 flex items-end justify-between border-t border-dashed border-border pt-3">
        <span className="pb-0.5 text-sm text-muted">Total · free delivery</span>
        <span className="font-display text-3xl leading-none tabular-nums">{rupees(cart.total)}</span>
      </div>
      {cart.eta && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
          <Icon.Clock width={13} height={13} /> ~{cart.eta.eta_minutes} min · {cart.eta.prep_minutes} cooking + {cart.eta.travel_minutes} ride ({cart.eta.distance_km} km)
        </p>
      )}
      {cart.budget.over_budget && <Note>Above your budget of {rupees(cart.budget.profile_budget)}. Genie will ask you to approve the amount.</Note>}
      {cart.budget.above_high_value_limit && <Note>Above {rupees(cart.budget.high_value_limit)}: you&rsquo;ll be asked to approve the amount again.</Note>}
      {cart.restaurant && cart.restaurant.city !== userCity && (
        <Note>
          {cart.restaurant.name} is in {cart.restaurant.city}, not {userCity}
          {cart.eta ? `: ${Math.round(cart.eta.distance_km).toLocaleString("en-IN")} km away, so delivery would take ${hours(cart.eta.eta_minutes)}` : ""}.
        </Note>
      )}
      {cart.warnings.filter((w) => !OWN_WORDING.some((re) => re.test(w))).map((w) => <Note key={w}>{w}</Note>)}
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      <button className="btn btn-primary mt-4 w-full py-3" disabled={busy || working} onClick={onCheckout}>
        Review order with Genie
        <Icon.Arrow className="arrow" width={15} height={15} />
      </button>
    </section>
  );
}

const STAGES: { status: OrderStatus; label: string }[] = [
  { status: "PLACED", label: "Placed" },
  { status: "ACCEPTED", label: "Accepted" },
  { status: "PREPARING", label: "Cooking" },
  { status: "OUT_FOR_DELIVERY", label: "On the way" },
  { status: "DELIVERED", label: "Delivered" },
];

/** Live order tracking over Server-Sent Events. */
export function OrderTracker({ orderId, onDone }: { orderId: string; onDone?: () => void }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    const es = new EventSource(`/api/orders/${orderId}/stream`);
    es.addEventListener("status", (e) => {
      const o = JSON.parse((e as MessageEvent).data) as Order;
      setOrder(o);
      if (o.status === "DELIVERED" || o.status === "CANCELLED") es.close();
    });
    es.addEventListener("error", (e) => {
      const data = (e as MessageEvent).data;
      if (data) {
        setError(JSON.parse(data).message ?? "Tracking failed.");
        es.close();
      }
    });
    return () => es.close();
  }, [orderId]);

  if (!order) {
    return (
      <section>
        <p className="eyebrow">Live order</p>
        <p className="mt-3 text-sm text-muted">{error || <span className="shimmer">Connecting to your order…</span>}</p>
      </section>
    );
  }
  const cancelled = order.status === "CANCELLED";
  const delivered = order.status === "DELIVERED";
  const idx = STAGES.findIndex((s) => s.status === order.status);
  const progress = delivered ? 100 : Math.max(0, idx) * 25 + 6;
  return (
    <section className="animate-rise">
      <div className="flex items-baseline justify-between">
        <p className="eyebrow flex items-center gap-2">
          {!cancelled && !delivered && (
            <span className="relative flex h-1.5 w-1.5">
              <span className="ping-soft absolute inset-0 rounded-full bg-accent" />
              <span className="relative h-1.5 w-1.5 rounded-full bg-accent" />
            </span>
          )}
          Live order
        </p>
        <span className="font-mono text-[11px] text-muted">{order.order_id}</span>
      </div>

      <div className="mt-2 flex items-end justify-between gap-3">
        <p className={`font-display text-[2rem] leading-none ${cancelled ? "text-muted line-through decoration-1" : ""}`}>
          {cancelled ? "Cancelled" : STAGES[idx]?.label}
        </p>
        {!cancelled && !delivered && (
          <p className="text-right text-xs text-muted">
            arriving in <span className="font-display text-[2rem] leading-none text-foreground tabular-nums">{order.minutes_remaining}</span> min
          </p>
        )}
        {delivered && (
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ok text-white">
            <svg className="draw" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
          </span>
        )}
      </div>

      {!cancelled && (
        <div className="mt-4" aria-label={`Order progress: ${STAGES[idx]?.label ?? order.status}`}>
          <div className="relative h-1 rounded-full bg-surface-2">
            <div
              className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-[1400ms] ease-[var(--ease-out)] ${delivered ? "bg-ok" : "bg-foreground"}`}
              style={{ width: `${progress}%` }}
            >
              {!delivered && <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-background bg-accent" />}
            </div>
          </div>
          <ol className="mt-2.5 flex justify-between font-mono text-[9.5px] uppercase tracking-wide">
            {STAGES.map((s, i) => (
              <li key={s.status} className={`transition-colors duration-500 ${i <= idx ? "text-foreground" : "text-muted/70"}`}>{s.label}</li>
            ))}
          </ol>
        </div>
      )}

      <p className="mt-4 truncate text-xs text-muted">
        {order.restaurant_name ? `${order.restaurant_name} · ` : ""}
        {rupees(order.total)}
        {!cancelled && !delivered && " · simulated, sped up"}
      </p>
      {delivered && <p className="mt-2 text-sm text-ok">Delivered. Enjoy your meal.</p>}
      {cancelled && order.cancel_reason && <p className="mt-2 text-sm text-muted">{order.cancel_reason}</p>}
      {order.can_cancel && (
        <button
          className="btn btn-danger mt-4 w-full"
          disabled={cancelling}
          onClick={async () => {
            setCancelling(true);
            try {
              setOrder(await send(`/api/orders/${order.order_id}/cancel`, "POST", { reason: "Cancelled from the order tracker" }));
              onDone?.();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setCancelling(false);
            }
          }}
        >
          {cancelling ? "Cancelling…" : "Cancel order"}
        </button>
      )}
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </section>
  );
}
