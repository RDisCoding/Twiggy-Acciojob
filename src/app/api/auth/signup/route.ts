import { createSession, signUp } from "@/core/auth/auth";
import { clientIp, handle, json, rateLimit, readJson, sessionCookie } from "@/lib/http";

export const runtime = "nodejs";

export const POST = handle(async (req, db) => {
  rateLimit(`signup:${clientIp(req)}`, 10, 60_000);
  const body = await readJson(req);
  const userId = await signUp(db, body as Parameters<typeof signUp>[1]);
  const { token, expiresAt } = await createSession(db, userId);
  return json({ ok: true }, { status: 201, headers: { "Set-Cookie": sessionCookie(token, expiresAt) } });
});
