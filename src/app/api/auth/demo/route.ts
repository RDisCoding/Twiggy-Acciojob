import { randomBytes } from "node:crypto";
import { createSession, signUp } from "@/core/auth/auth";
import { clientIp, handle, json, rateLimit, readJson, sessionCookie } from "@/lib/http";

export const runtime = "nodejs";

/** One-click demo account for judges: a fresh customer with the profile from the brief's example. */
export const POST = handle(async (req, db) => {
  rateLimit(`demo:${clientIp(req)}`, 20, 60_000);
  const body = await readJson(req);
  const id = randomBytes(4).toString("hex");
  const userId = await signUp(db, {
    email: `demo-${id}@demo.twiggy.local`,
    password: randomBytes(16).toString("hex"),
    name: "Demo user",
    diet: body.diet ?? "veg",
    allergens: body.allergens ?? ["peanut"],
    city: body.city ?? "Bengaluru",
    budget: body.budget ?? 500,
    locality: body.locality ?? "Indiranagar",
  });
  const { token, expiresAt } = await createSession(db, userId);
  return json({ ok: true }, { status: 201, headers: { "Set-Cookie": sessionCookie(token, expiresAt) } });
});
