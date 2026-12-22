import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { orderEvents, orders, type OrderStatus } from "../db/schema";

/**
 * Order lifecycle simulator: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.
 *
 * The full schedule is fixed when the order is placed. Status is advanced lazily whenever an
 * order is read (track_order, order API, SSE stream), so no background worker is needed:
 * this works on serverless and is deterministic under an injected clock.
 *
 * Timings: the restaurant accepts after 20 s and starts preparing after 60 s (the cancellation
 * window). Cooking and travel run at SIM_SPEED× real time: with SIM_SPEED=10 a 40-minute ETA
 * completes in about 4 real minutes.
 */

export const STAGES: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
export const CANCELLABLE: OrderStatus[] = ["PLACED", "ACCEPTED"];

export type Schedule = Partial<Record<OrderStatus, string>> & { sim_speed: number };

export function simSpeed(): number {
  const n = Number(process.env.SIM_SPEED ?? 10);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

export function buildSchedule(placedAt: Date, prepMinutes: number, travelMinutes: number, speed = simSpeed()): Schedule {
  const t = placedAt.getTime();
  const acceptedAt = t + 20_000;
  const preparingAt = t + 60_000;
  const readyAt = Math.max(preparingAt + 30_000, t + (prepMinutes * 60_000) / speed);
  const deliveredAt = readyAt + Math.max(30_000, (travelMinutes * 60_000) / speed);
  return {
    PLACED: new Date(t).toISOString(),
    ACCEPTED: new Date(acceptedAt).toISOString(),
    PREPARING: new Date(preparingAt).toISOString(),
    OUT_FOR_DELIVERY: new Date(readyAt).toISOString(),
    DELIVERED: new Date(deliveredAt).toISOString(),
    sim_speed: speed,
  };
}

/** The status an order should have at `now` according to its schedule. */
export function statusAt(schedule: Schedule, now: Date): OrderStatus {
  let current: OrderStatus = "PLACED";
  for (const s of STAGES) {
    const at = schedule[s];
    if (at && new Date(at).getTime() <= now.getTime()) current = s;
  }
  return current;
}

type OrderRow = typeof orders.$inferSelect;

/** Writes any transitions that are due and returns the up-to-date order row. */
export async function syncOrderStatus(db: Db, order: OrderRow, now: Date): Promise<OrderRow> {
  if (order.status === "CANCELLED" || order.status === "DELIVERED") return order;
  const schedule = order.schedule as Schedule;
  const target = statusAt(schedule, now);
  const from = STAGES.indexOf(order.status);
  const to = STAGES.indexOf(target);
  if (to <= from) return order;
  const due = STAGES.slice(from + 1, to + 1);
  await db
    .insert(orderEvents)
    .values(due.map((s) => ({ orderId: order.id, status: s, at: new Date(schedule[s]!) })))
    .onConflictDoNothing();
  // Only advance if nobody cancelled in the meantime.
  const [updated] = await db
    .update(orders)
    .set({ status: target })
    .where(and(eq(orders.id, order.id), inArray(orders.status, STAGES.slice(0, to))))
    .returning();
  return updated ?? order;
}
