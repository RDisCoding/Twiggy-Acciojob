import { createEvalUser } from "@/core/auth/auth";
import { DomainError } from "@/core/errors";
import { clientIp, handle, json, rateLimit, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Required contract for the organisers' automated tests.
 * POST {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
 * → 200 {"token": "..."} : a fresh user with that profile; the token works as the MCP bearer token.
 */
export const POST = handle(async (req, db) => {
  if (process.env.EVAL_TOKEN_ENABLED === "false") throw new DomainError("NOT_FOUND", "Eval tokens are disabled.");
  rateLimit(`eval:${clientIp(req)}`, 120, 60_000);
  const body = await readJson(req);
  const { token } = await createEvalUser(db, {
    diet: body.diet,
    allergens: body.allergens,
    city: body.city,
    budget: body.budget,
  });
  return json({ token });
});
