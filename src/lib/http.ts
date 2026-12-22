import { getDb, type Db } from "@/core/db/client";
import { DomainError, HTTP_STATUS } from "@/core/errors";
import { makeCtx, type Ctx } from "@/core/context";
import { resolveBearer, resolveSession, SESSION_COOKIE } from "@/core/auth/auth";

export function json(data: unknown, init: ResponseInit = {}) {
  return Response.json(data, init);
}

export function errorResponse(e: unknown) {
  if (e instanceof DomainError) return json({ error: e.toJSON() }, { status: HTTP_STATUS[e.code] });
  if (e instanceof SyntaxError) return json({ error: { code: "INVALID_INPUT", message: "Request body must be valid JSON." } }, { status: 400 });
  console.error("[api] unexpected error", e);
  return json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong." } }, { status: 500 });
}

export function getCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.get("cookie");
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export function bearerToken(req: Request): string | undefined {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m?.[1]?.trim();
}

/** Authenticates with a bearer token (MCP/eval clients) or the web session cookie. */
export async function authenticate(req: Request): Promise<Ctx> {
  const db = await getDb();
  const bearer = bearerToken(req);
  if (bearer) {
    const auth = await resolveBearer(db, bearer);
    if (!auth) throw new DomainError("UNAUTHORIZED", "Invalid or expired token.");
    return makeCtx(db, auth.userId);
  }
  const userId = await resolveSession(db, getCookie(req, SESSION_COOKIE));
  if (!userId) throw new DomainError("UNAUTHORIZED", "Please log in.");
  return makeCtx(db, userId);
}

/** Wraps a route handler: authenticates, runs it, and turns errors into JSON responses. */
export function withAuth<P = Record<string, string>>(fn: (ctx: Ctx, req: Request, params: P) => Promise<Response | unknown>) {
  return async (req: Request, context: { params: Promise<P> }) => {
    try {
      const ctx = await authenticate(req);
      const out = await fn(ctx, req, await context.params);
      return out instanceof Response ? out : json(out);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function handle(fn: (req: Request, db: Db) => Promise<Response | unknown>) {
  return async (req: Request) => {
    try {
      const out = await fn(req, await getDb());
      return out instanceof Response ? out : json(out);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (!text.trim()) return {};
  const body = JSON.parse(text);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new DomainError("INVALID_INPUT", "Request body must be a JSON object.");
  return body as Record<string, unknown>;
}

export function sessionCookie(token: string, expiresAt: Date) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** Simple fixed-window rate limiter per key, per server instance. */
const buckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  b.count++;
  if (b.count > limit) throw new DomainError("RATE_LIMITED", "Too many requests, slow down.");
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
