import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/** Any Drizzle Postgres database (node-postgres or PGlite). Transactions are assignable to it. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

type Holder = { db?: Promise<Db> };
const holder: Holder = ((globalThis as unknown as { __twiggyDb?: Holder }).__twiggyDb ??= {});

/**
 * Returns the process-wide database. DATABASE_URL decides the driver:
 *  - `postgres://…` / `postgresql://…`  → node-postgres pool (Neon in production)
 *  - `pglite://<dir>` or `pglite://memory` → embedded PGlite (local dev, tests); migrated + seeded on first use
 */
export function getDb(): Promise<Db> {
  holder.db ??= createDb(process.env.DATABASE_URL ?? "").catch((err) => {
    holder.db = undefined;
    throw err;
  });
  return holder.db;
}

/** Test hook: use a specific database instance. */
export function setDb(db: Db) {
  holder.db = Promise.resolve(db);
}

async function createDb(url: string): Promise<Db> {
  if (!url) {
    throw new Error("DATABASE_URL is not set. Use a Postgres URL, or pglite://./.data/pglite for local dev.");
  }
  if (url.startsWith("pglite://")) {
    const target = url.slice("pglite://".length);
    return createPgliteDb(target === "memory" ? undefined : target, { seed: true });
  }
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 5) });
  return drizzle(pool, { schema }) as unknown as Db;
}

/** Creates a migrated PGlite database (in memory when dataDir is undefined), optionally seeded. */
export async function createPgliteDb(dataDir?: string, opts: { seed?: boolean } = {}): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (dataDir) (await import("node:fs")).mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  if (opts.seed) {
    const { seedCatalog } = await import("./seed");
    await seedCatalog(db as unknown as Db, { onlyIfEmpty: true });
  }
  return db as unknown as Db;
}
