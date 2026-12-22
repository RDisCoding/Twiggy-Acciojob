import { createSession, logIn } from "@/core/auth/auth";
import { clientIp, handle, json, rateLimit, readJson, sessionCookie } from "@/lib/http";

export const runtime = "nodejs";

export const POST = handle(async (req, db) => {
  rateLimit(`login:${clientIp(req)}`, 10, 60_000);
  const body = await readJson(req);
  const userId = await logIn(db, body.email, body.password);
  const { token, expiresAt } = await createSession(db, userId);
  return json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(token, expiresAt) } });
});
