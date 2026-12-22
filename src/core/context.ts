import type { Db } from "./db/client";

/** Everything a domain operation needs. userId always comes from authentication, never from tool arguments. */
export type Ctx = {
  db: Db;
  userId: string;
  now: () => Date;
};

export function makeCtx(db: Db, userId: string, now: () => Date = () => new Date()): Ctx {
  return { db, userId, now };
}

/** Orders at or above this amount always need a second, explicit approval of the amount. */
export const HIGH_VALUE_LIMIT = 2000;
/** Budget given to users whose profile does not specify one. */
export const DEFAULT_BUDGET = 500;
/** How long a preview_order confirmation id stays valid. */
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
export const MAX_QTY_PER_ITEM = 50;
