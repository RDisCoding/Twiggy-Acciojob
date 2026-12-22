import { deleteSession, SESSION_COOKIE } from "@/core/auth/auth";
import { clearSessionCookie, getCookie, handle, json } from "@/lib/http";

export const runtime = "nodejs";

export const POST = handle(async (req, db) => {
  await deleteSession(db, getCookie(req, SESSION_COOKIE));
  return json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie() } });
});
