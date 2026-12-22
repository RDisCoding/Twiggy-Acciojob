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

  if (!cart) return <div className="card p-4 text-sm text-muted">Loading cart…</div>;
  if (!cart.items.length) {
    return (
      <div className="card p-4">
        <h2 className="font-semibold">Your cart</h2>
        <p className="mt-2 text-sm text-muted">Empty. Tell Genie what you feel like eating.</p>
      </div>
    );
  }
  return (
    <div className="card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">Your cart</h2>
        <span className="text-xs text-muted">{cart.item_count} item{cart.item_count === 1 ? "" : "s"}</span>
      </div>
      {cart.restaurant && (
        <p className="mt-0.5 text-sm text-muted">
          from <span className="font-medium text-foreground">{cart.restaurant.name}</span>
          {!cart.restaurant.is_open && <span className="ml-1 text-danger">(closed now)</span>}
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {cart.items.map((l) => (
          <li key={l.dish_id} className="flex items-center gap-2 text-sm">
            <VegDot type={l.veg_type} />
            <span className="min-w-0 flex-1 truncate" title={l.name}>{l.name}</span>
            <span className="flex items-center rounded-lg border border-border">
              <button aria-label={`One less ${l.name}`} disabled={working} className="px-2 py-0.5 disabled:opacity-40" onClick={() => setQty(l.dish_id, l.quantity - 1)}>−</button>
              <span className="w-5 text-center tabular-nums">{l.quantity}</span>
              <button aria-label={`One more ${l.name}`} disabled={working} className="px-2 py-0.5 disabled:opacity-40" onClick={() => setQty(l.dish_id, l.quantity + 1)}>+</button>
            </span>
            <span className="w-14 text-right tabular-nums">{rupees(l.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-baseline justify-between border-t border-border pt-3">
        <span className="text-sm text-muted">Total (no delivery fee)</span>
        <span className="text-lg font-bold tabular-nums">{rupees(cart.total)}</span>
      </div>
      {cart.eta && (
        <p className="mt-1 text-xs text-muted">
          Arrives in ~{cart.eta.eta_minutes} min · {cart.eta.prep_minutes} min cooking + {cart.eta.travel_minutes} min ride ({cart.eta.distance_km} km)
        </p>
      )}
      {cart.budget.over_budget && (
        <p className="mt-2 rounded-lg bg-warn-soft px-2 py-1 text-xs text-warn">Above your budget of {rupees(cart.budget.profile_budget)}. Genie will ask you to approve the amount.</p>
      )}
      {cart.budget.above_high_value_limit && (
        <p className="mt-2 rounded-lg bg-warn-soft px-2 py-1 text-xs text-warn">Above {rupees(cart.budget.high_value_limit)}: you&rsquo;ll be asked to approve the amount again.</p>
      )}
      {cart.warnings.map((w) => (
        <p key={w} className="mt-2 rounded-lg bg-warn-soft px-2 py-1 text-xs text-warn">{w}</p>
      ))}
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      <button className="btn btn-primary mt-3 w-full" disabled={busy || working} onClick={onCheckout}>Review order with Genie</button>
    </div>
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

  if (!order) return <div className="card p-4 text-sm text-muted">{error || "Connecting to your order…"}</div>;
  const cancelled = order.status === "CANCELLED";
  const idx = STAGES.findIndex((s) => s.status === order.status);
  return (
    <div className="card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">Order {order.order_id}</h2>
        <span className={`chip ${cancelled ? "border-danger text-danger" : order.status === "DELIVERED" ? "border-ok text-ok" : "border-accent text-accent"}`}>
          {cancelled ? "Cancelled" : STAGES[idx]?.label}
        </span>
      </div>
      {order.restaurant_name && <p className="text-sm text-muted">{order.restaurant_name} · {rupees(order.total)}</p>}
      {!cancelled && (
        <ol className="mt-3 flex items-center gap-1" aria-label="Order progress">
          {STAGES.map((s, i) => (
            <li key={s.status} className="flex flex-1 flex-col items-center gap-1 text-center">
              <span className={`h-1.5 w-full rounded-full ${i <= idx ? "bg-accent" : "bg-border"} ${i === idx && order.status !== "DELIVERED" ? "animate-pulse" : ""}`} />
              <span className={`text-[10px] leading-tight ${i <= idx ? "text-foreground" : "text-muted"}`}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}
      {!cancelled && order.status !== "DELIVERED" && (
        <p className="mt-2 text-sm">
          Arriving in about <span className="font-semibold">{order.minutes_remaining} min</span>
          <span className="block text-xs text-muted">Simulated: cooking and travel run faster than real time.</span>
        </p>
      )}
      {order.status === "DELIVERED" && <p className="mt-2 text-sm text-ok">Delivered. Enjoy your meal!</p>}
      {cancelled && order.cancel_reason && <p className="mt-2 text-sm text-muted">{order.cancel_reason}</p>}
      {order.can_cancel && (
        <button
          className="btn btn-ghost mt-3 w-full text-danger"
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
  );
}
