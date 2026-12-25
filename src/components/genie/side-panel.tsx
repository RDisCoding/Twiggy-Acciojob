"use client";

import { useEffect, useState } from "react";
import { rupees, type CartView, type Order, type OrderStatus } from "./types";

const VEG_DOT: Record<string, string> = { veg: "border-ok after:bg-ok", egg: "border-warn after:bg-warn", nonveg: "border-danger after:bg-danger" };

export function VegDot({ type }: { type: string }) {
  return (
    <span
      title={type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : "Non-vegetarian"}
      className={`relative inline-block h-3 w-3 shrink-0 rounded-[3px] border after:absolute after:inset-[2px] after:rounded-full ${VEG_DOT[type] ?? VEG_DOT.nonveg}`}
    />
  );
}

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "Request failed.");
  return data;
}

export function CartPanel({
  cart,
  onChange,
  onCheckout,
  busy,
}: {
  cart: CartView | null;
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

  if (!cart) return <div className="card animate-pulse p-4 text-sm text-muted">Loading cart…</div>;
  if (!cart.items.length) {
    return (
      <div className="card p-5 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-2xl" aria-hidden>🛒</span>
        <h2 className="font-display mt-2 font-bold">Your cart is empty</h2>
        <p className="mt-1 text-sm text-muted">Tell Genie what you feel like eating.</p>
      </div>
    );
  }
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="font-display font-bold">Your cart</h2>
          {cart.restaurant && (
            <p className="truncate text-xs text-muted">
              from <span className="font-medium text-foreground">{cart.restaurant.name}</span>
              {!cart.restaurant.is_open && <span className="ml-1 text-danger">(closed now)</span>}
            </p>
          )}
        </div>
        <span className="chip shrink-0">{cart.item_count} item{cart.item_count === 1 ? "" : "s"}</span>
      </div>
      <div className="p-4">
        <ul className="space-y-2.5">
          {cart.items.map((l) => (
            <li key={l.dish_id} className="flex items-center gap-2 text-sm">
              <VegDot type={l.veg_type} />
              <span className="min-w-0 flex-1 truncate" title={l.name}>{l.name}</span>
              <span className="flex items-center rounded-full border border-border bg-surface-2">
                <button aria-label={`One less ${l.name}`} disabled={working} className="h-7 w-7 rounded-full font-bold text-accent hover:bg-accent-soft disabled:opacity-40" onClick={() => setQty(l.dish_id, l.quantity - 1)}>−</button>
                <span className="w-5 text-center text-xs font-semibold tabular-nums">{l.quantity}</span>
                <button aria-label={`One more ${l.name}`} disabled={working} className="h-7 w-7 rounded-full font-bold text-accent hover:bg-accent-soft disabled:opacity-40" onClick={() => setQty(l.dish_id, l.quantity + 1)}>+</button>
              </span>
              <span className="w-14 text-right tabular-nums">{rupees(l.line_total)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-baseline justify-between border-t border-dashed border-border pt-3">
          <span className="text-sm text-muted">Total · no delivery fee</span>
          <span className="font-display text-xl font-extrabold tabular-nums">{rupees(cart.total)}</span>
        </div>
        {cart.eta && (
          <p className="mt-1 text-xs text-muted">
            ⏱ ~{cart.eta.eta_minutes} min · {cart.eta.prep_minutes} min cooking + {cart.eta.travel_minutes} min ride ({cart.eta.distance_km} km)
          </p>
        )}
        {cart.budget.over_budget && (
          <p className="mt-2 rounded-xl bg-warn-soft px-3 py-1.5 text-xs text-warn">Above your budget of {rupees(cart.budget.profile_budget)}. Genie will ask you to approve the amount.</p>
        )}
        {cart.budget.above_high_value_limit && (
          <p className="mt-2 rounded-xl bg-warn-soft px-3 py-1.5 text-xs text-warn">Above {rupees(cart.budget.high_value_limit)}: you&rsquo;ll be asked to approve the amount again.</p>
        )}
        {cart.warnings.map((w) => (
          <p key={w} className="mt-2 rounded-xl bg-warn-soft px-3 py-1.5 text-xs text-warn">{w}</p>
        ))}
        {error && <p className="mt-2 text-xs text-danger">{error}</p>}
        <button className="btn btn-primary mt-3.5 w-full" disabled={busy || working} onClick={onCheckout}>Review order with Genie</button>
      </div>
    </div>
  );
}

const STAGES: { status: OrderStatus; label: string; icon: string }[] = [
  { status: "PLACED", label: "Placed", icon: "📝" },
  { status: "ACCEPTED", label: "Accepted", icon: "👍" },
  { status: "PREPARING", label: "Cooking", icon: "🍳" },
  { status: "OUT_FOR_DELIVERY", label: "On the way", icon: "🛵" },
  { status: "DELIVERED", label: "Delivered", icon: "✅" },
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

  if (!order) return <div className="card p-4 text-sm text-muted">{error || "Connecting to your order…"}</div>;
  const cancelled = order.status === "CANCELLED";
  const delivered = order.status === "DELIVERED";
  const idx = STAGES.findIndex((s) => s.status === order.status);
  return (
    <div className={`card overflow-hidden ${cancelled ? "" : delivered ? "border-ok/40" : "border-accent/50"}`}>
      <div className={`flex items-center justify-between gap-2 px-4 py-3 ${cancelled ? "bg-surface-2" : delivered ? "bg-ok-soft" : "bg-accent-soft"}`}>
        <div className="min-w-0">
          <h2 className="font-display font-bold">{cancelled ? "Order cancelled" : delivered ? "Delivered" : "Your order is live"}</h2>
          <p className="truncate text-xs text-muted">
            {order.restaurant_name ? `${order.restaurant_name} · ` : ""}{rupees(order.total)} · {order.order_id}
          </p>
        </div>
        <span className={`chip shrink-0 ${cancelled ? "border-danger/40 text-danger" : delivered ? "border-ok/40 text-ok" : "border-accent/40 text-accent"}`}>
          {cancelled ? "Cancelled" : STAGES[idx]?.label}
        </span>
      </div>
      <div className="p-4">
        {!cancelled && (
          <ol className="flex items-start" aria-label="Order progress">
            {STAGES.map((s, i) => (
              <li key={s.status} className="relative flex flex-1 flex-col items-center gap-1 text-center">
                {i > 0 && <span className={`absolute right-1/2 top-[15px] h-0.5 w-full ${i <= idx ? "bg-accent" : "bg-border"}`} aria-hidden />}
                <span
                  className={`relative flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm ${
                    i < idx || delivered ? "border-accent bg-accent-soft" : i === idx ? "border-accent bg-surface animate-pulse" : "border-border bg-surface grayscale"
                  }`}
                  aria-hidden
                >
                  {s.icon}
                </span>
                <span className={`text-[10px] leading-tight ${i <= idx ? "font-semibold text-foreground" : "text-muted"}`}>{s.label}</span>
              </li>
            ))}
          </ol>
        )}
        {!cancelled && !delivered && (
          <p className="mt-3 text-sm">
            Arriving in about <span className="font-display text-lg font-extrabold text-accent">{order.minutes_remaining} min</span>
            <span className="block text-xs text-muted">Simulated: cooking and travel run faster than real time.</span>
          </p>
        )}
        {delivered && <p className="mt-3 text-sm font-medium text-ok">Delivered. Enjoy your meal! 🎉</p>}
        {cancelled && order.cancel_reason && <p className="text-sm text-muted">{order.cancel_reason}</p>}
        {order.can_cancel && (
          <button
            className="btn btn-danger mt-3 w-full"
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
      </div>
    </div>
  );
}
