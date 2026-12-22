import { createPgliteDb, type Db } from "@/core/db/client";
import { createEvalUser, type ProfileInput } from "@/core/auth/auth";
import { makeCtx, type Ctx } from "@/core/context";

let shared: Promise<Db> | undefined;

/** One migrated + seeded in-memory Postgres per test file. */
export function testDb(): Promise<Db> {
  shared ??= createPgliteDb(undefined, { seed: true });
  return shared;
}

export async function userCtx(profile: ProfileInput, now?: () => Date): Promise<Ctx & { token: string }> {
  const db = await testDb();
  const { userId, token } = await createEvalUser(db, profile);
  return { ...makeCtx(db, userId, now), token };
}

/** A controllable clock. */
export function fakeClock(start = new Date("2026-12-24T12:00:00Z")) {
  let t = start.getTime();
  return { now: () => new Date(t), advance: (ms: number) => { t += ms; } };
}
