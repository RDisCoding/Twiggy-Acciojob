import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { dishes, restaurants } from "./schema";
import { sanitizeUntrustedText } from "../guardrails/injection";

type RawRestaurant = {
  id: string; name: string; city: string; cuisine: string; description: string;
  lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number;
};
type RawDish = {
  id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
};

export function readDataset(dataDir = path.join(process.cwd(), "data")) {
  const r = JSON.parse(fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")) as RawRestaurant[];
  const d = JSON.parse(fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")) as RawDish[];
  return { restaurants: r, dishes: d };
}

/** Upserts the dataset. Descriptions are stored raw and sanitised; ids are kept exactly as given. */
export async function seedCatalog(db: Db, opts: { onlyIfEmpty?: boolean } = {}) {
  if (opts.onlyIfEmpty) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(restaurants);
    if (n > 0) return { restaurants: 0, dishes: 0, flagged: [] as string[] };
  }
  const data = readDataset();
  const flagged: string[] = [];
  const rRows = data.restaurants.map((r) => {
    const clean = sanitizeUntrustedText(r.description);
    if (clean.flagged) flagged.push(r.id);
    return {
      id: r.id, name: r.name, city: r.city, cuisine: r.cuisine,
      descriptionRaw: r.description, descriptionSafe: clean.text, injectionFlag: clean.flagged,
      lat: r.lat, lng: r.lng, rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
    };
  });
  const dRows = data.dishes.map((d) => ({
    id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level, allergens: d.allergens.map((a) => a.toLowerCase()), price: d.price,
    prepMinutes: d.prep_minutes, rating: d.rating,
  }));

  await db.transaction(async (tx) => {
    for (let i = 0; i < rRows.length; i += 200) {
      await tx.insert(restaurants).values(rRows.slice(i, i + 200)).onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`, city: sql`excluded.city`, cuisine: sql`excluded.cuisine`,
          descriptionRaw: sql`excluded.description_raw`, descriptionSafe: sql`excluded.description_safe`,
          injectionFlag: sql`excluded.injection_flag`, lat: sql`excluded.lat`, lng: sql`excluded.lng`,
          rating: sql`excluded.rating`, openHours: sql`excluded.open_hours`, isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
        },
      });
    }
    for (let i = 0; i < dRows.length; i += 500) {
      await tx.insert(dishes).values(dRows.slice(i, i + 500)).onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`, name: sql`excluded.name`, vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`, spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`, price: sql`excluded.price`, prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
    }
  });
  return { restaurants: rRows.length, dishes: dRows.length, flagged };
}
