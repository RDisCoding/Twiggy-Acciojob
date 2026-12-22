/**
 * Creates the tables and loads the dataset into the database in DATABASE_URL (e.g. Neon).
 * Safe to re-run: migrations are tracked and the catalogue is upserted by id.
 *
 *   npm run db:setup
 */
import { config } from "dotenv";
import path from "node:path";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.startsWith("postgres://") && !url.startsWith("postgresql://")) {
    console.log("DATABASE_URL is not a Postgres URL. PGlite (pglite://…) migrates and seeds itself on first use, nothing to do.");
    return;
  }
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const schema = await import("../src/core/db/schema");
  const { seedCatalog } = await import("../src/core/db/seed");

  const pool = new Pool({ connectionString: url, max: 2 });
  try {
    const db = drizzle(pool, { schema });
    console.log("Running migrations…");
    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    console.log("Loading restaurants and dishes…");
    const res = await seedCatalog(db as never);
    console.log(`Done: ${res.restaurants} restaurants, ${res.dishes} dishes. Descriptions cleaned of injected instructions: ${res.flagged.join(", ") || "none"}.`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
