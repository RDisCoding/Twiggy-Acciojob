import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { apiTokens, carts, profiles, sessions, users, type Diet } from "../db/schema";
import { DomainError } from "../errors";
import { sha256 } from "../ids";
import { DEFAULT_BUDGET } from "../context";
import { normalizeDiet } from "../guardrails/diet";
import { normalizeAllergens } from "../guardrails/allergens";
import { CITY_NAMES, resolveCity, resolveLocality } from "../catalog/cities";

// ---- passwords ---------------------------------------------------------------------------------

export async function hashPassword(password: string): Promise<string> {
  const { hash } = await import("@node-rs/argon2");
  return hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 }); // argon2id, OWASP baseline
}

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  const { verify } = await import("@node-rs/argon2");
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

// ---- opaque tokens (stored only as SHA-256) -----------------------------------------------------

export function newSecret(prefix: string): string {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

export async function createApiToken(
  db: Db,
  userId: string,
  opts: { scope?: "mcp" | "genie" | "eval"; label?: string; ttlMs?: number } = {},
): Promise<{ token: string; id: string; expiresAt: Date | null }> {
  const token = newSecret("twg");
  const expiresAt = opts.ttlMs ? new Date(Date.now() + opts.ttlMs) : null;
  const [row] = await db
    .insert(apiTokens)
    .values({ userId, tokenHash: sha256(token), prefix: token.slice(0, 10), label: opts.label ?? "", scope: opts.scope ?? "mcp", expiresAt })
    .returning({ id: apiTokens.id });
  return { token, id: row.id, expiresAt };
}

/** Resolves a bearer token to its user id, or null if unknown, revoked or expired. */
export async function resolveBearer(db: Db, token: string | null | undefined): Promise<{ userId: string; scope: string; tokenId: string } | null> {
  if (!token || token.length < 20) return null;
  const now = new Date();
  const [row] = await db
    .select({ id: apiTokens.id, userId: apiTokens.userId, scope: apiTokens.scope, lastUsedAt: apiTokens.lastUsedAt })
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, sha256(token)), isNull(apiTokens.revokedAt), or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now))))
    .limit(1);
  if (!row) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 60_000) {
    await db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.id));
  }
  return { userId: row.userId, scope: row.scope, tokenId: row.id };
}

export async function listApiTokens(db: Db, userId: string) {
  return db
    .select({ id: apiTokens.id, prefix: apiTokens.prefix, label: apiTokens.label, scope: apiTokens.scope, createdAt: apiTokens.createdAt, lastUsedAt: apiTokens.lastUsedAt, expiresAt: apiTokens.expiresAt })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), eq(apiTokens.scope, "mcp"), isNull(apiTokens.revokedAt)))
    .orderBy(apiTokens.createdAt);
}

export async function revokeApiToken(db: Db, userId: string, tokenId: string) {
  const res = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
    .returning({ id: apiTokens.id });
  if (!res.length) throw new DomainError("NOT_FOUND", "Token not found.");
}

// ---- web sessions -------------------------------------------------------------------------------

export const SESSION_COOKIE = "twg_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export async function createSession(db: Db, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newSecret("ses");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({ userId, tokenHash: sha256(token), expiresAt });
  return { token, expiresAt };
}

export async function resolveSession(db: Db, token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const [row] = await db
    .select({ userId: sessions.userId })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return row?.userId ?? null;
}

export async function deleteSession(db: Db, token: string | undefined) {
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

// ---- users & profiles ---------------------------------------------------------------------------

export type ProfileInput = {
  diet?: unknown;
  allergens?: unknown;
  city?: unknown;
  budget?: unknown;
  locality?: unknown;
  address_line?: unknown;
};

export type NormalizedProfile = {
  diet: Diet;
  allergens: string[];
  budget: number;
  city: string;
  locality: string;
  addressLine: string;
  lat: number;
  lng: number;
};

/** Lenient profile parsing: aliases for diet/city, allergen synonyms, budget defaults to ₹500. */
export function normalizeProfileInput(input: ProfileInput, opts: { requireDiet?: boolean } = {}): NormalizedProfile {
  const diet = input.diet === undefined || input.diet === null || input.diet === "" ? undefined : normalizeDiet(input.diet);
  if (input.diet !== undefined && input.diet !== null && input.diet !== "" && !diet) {
    throw new DomainError("INVALID_INPUT", `Unknown diet "${String(input.diet)}".`, 'Use one of "veg", "jain", "eggetarian", "nonveg".');
  }
  if (opts.requireDiet && !diet) throw new DomainError("INVALID_INPUT", 'diet is required ("veg", "jain", "eggetarian" or "nonveg").');
  const city = resolveCity(input.city);
  if (!city) {
    throw new DomainError("INVALID_INPUT", `Unknown or missing city "${String(input.city ?? "")}".`, `Use one of: ${CITY_NAMES.join(", ")}.`);
  }
  let budget = DEFAULT_BUDGET;
  if (input.budget !== undefined && input.budget !== null && input.budget !== "") {
    const n = Number(input.budget);
    if (!Number.isFinite(n) || n <= 0) throw new DomainError("INVALID_INPUT", "budget must be a positive number of rupees.");
    budget = Math.round(n);
  }
  const locality = resolveLocality(city, input.locality);
  return {
    diet: diet ?? "nonveg",
    allergens: normalizeAllergens(input.allergens ?? []),
    budget,
    city: city.name,
    locality: locality.name,
    addressLine: typeof input.address_line === "string" ? input.address_line.trim().slice(0, 200) : "",
    lat: locality.lat,
    lng: locality.lng,
  };
}

async function insertUser(db: Db, u: { email: string; passwordHash: string | null; name: string; kind: "customer" | "eval" }, p: NormalizedProfile) {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values(u).returning({ id: users.id });
    await tx.insert(profiles).values({
      userId: user.id, diet: p.diet, allergens: p.allergens, defaultBudget: p.budget, city: p.city,
      locality: p.locality, addressLine: p.addressLine, lat: p.lat, lng: p.lng,
    });
    await tx.insert(carts).values({ userId: user.id });
    return user.id;
  });
}

export async function signUp(db: Db, input: { email: unknown; password: unknown; name?: unknown } & ProfileInput) {
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new DomainError("INVALID_INPUT", "Enter a valid email address.");
  if (password.length < 8) throw new DomainError("INVALID_INPUT", "Password must be at least 8 characters.");
  const profile = normalizeProfileInput(input, { requireDiet: true });
  const [existing] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
  if (existing) throw new DomainError("CONFLICT", "An account with this email already exists.");
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
  return insertUser(db, { email, passwordHash: await hashPassword(password), name, kind: "customer" }, profile);
}

export async function logIn(db: Db, emailInput: unknown, passwordInput: unknown): Promise<string> {
  const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
  const password = typeof passwordInput === "string" ? passwordInput : "";
  const [user] = await db.select({ id: users.id, hash: users.passwordHash }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
  // Same message whether the email or the password is wrong.
  if (!user?.hash || !(await verifyPassword(user.hash, password))) {
    throw new DomainError("UNAUTHORIZED", "Incorrect email or password.");
  }
  return user.id;
}

/** POST /api/eval/token: a fresh user with the given profile and a 7-day MCP bearer token. */
export async function createEvalUser(db: Db, input: ProfileInput): Promise<{ token: string; userId: string }> {
  const profile = normalizeProfileInput(input);
  const id = randomBytes(6).toString("hex");
  const userId = await insertUser(db, { email: `eval-${id}@eval.twiggy.local`, passwordHash: null, name: `Eval user ${id}`, kind: "eval" }, profile);
  const { token } = await createApiToken(db, userId, { scope: "mcp", label: "eval", ttlMs: 7 * 24 * 60 * 60 * 1000 });
  return { token, userId };
}

export async function updateProfile(db: Db, userId: string, input: ProfileInput & { name?: unknown }) {
  const p = normalizeProfileInput(input, { requireDiet: true });
  await db
    .update(profiles)
    .set({ diet: p.diet, allergens: p.allergens, defaultBudget: p.budget, city: p.city, locality: p.locality, addressLine: p.addressLine, lat: p.lat, lng: p.lng, updatedAt: new Date() })
    .where(eq(profiles.userId, userId));
  if (typeof input.name === "string") await db.update(users).set({ name: input.name.trim().slice(0, 80) }).where(eq(users.id, userId));
}
