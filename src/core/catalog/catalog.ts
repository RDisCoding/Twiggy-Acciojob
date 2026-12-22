import type { Db } from "../db/client";
import { dishes, restaurants, type Diet, type DishRow, type RestaurantRow } from "../db/schema";
import { checkDiet } from "../guardrails/diet";
import { allergenConflicts, formatAllergen, type Allergen } from "../guardrails/allergens";
import { INJECTION_NOTE } from "../guardrails/injection";
import { computeEta, haversineKm, travelMinutes, type LatLng } from "./eta";

/**
 * The catalogue (120 restaurants, 3,000 dishes) never changes at runtime, so each server
 * instance loads it once from Postgres and filters in memory. Postgres stays the source of truth.
 */
export type Catalog = {
  restaurants: Map<string, RestaurantRow>;
  dishes: Map<string, DishRow>;
  dishesByRestaurant: Map<string, DishRow[]>;
};

const TTL_MS = 10 * 60 * 1000;
const cache = new WeakMap<Db, { at: number; catalog: Promise<Catalog> }>();

export function getCatalog(db: Db): Promise<Catalog> {
  const hit = cache.get(db);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.catalog;
  const catalog = loadCatalog(db);
  cache.set(db, { at: Date.now(), catalog });
  catalog.catch(() => cache.delete(db));
  return catalog;
}

async function loadCatalog(db: Db): Promise<Catalog> {
  const [rs, ds] = await Promise.all([db.select().from(restaurants), db.select().from(dishes)]);
  const byRestaurant = new Map<string, DishRow[]>();
  for (const d of ds) {
    const list = byRestaurant.get(d.restaurantId) ?? [];
    list.push(d);
    byRestaurant.set(d.restaurantId, list);
  }
  return {
    restaurants: new Map(rs.map((r) => [r.id, r])),
    dishes: new Map(ds.map((d) => [d.id, d])),
    dishesByRestaurant: byRestaurant,
  };
}

/** Normalises user-typed ids: "r1", "R1", "r001" → "R001"; "d1" → "D0001". */
export function normalizeRestaurantId(id: string): string {
  const m = /^\s*r\s*0*(\d{1,3})\s*$/i.exec(id);
  return m ? `R${m[1].padStart(3, "0")}` : id.trim().toUpperCase();
}
export function normalizeDishId(id: string): string {
  const m = /^\s*d\s*0*(\d{1,4})\s*$/i.exec(id);
  return m ? `D${m[1].padStart(4, "0")}` : id.trim().toUpperCase();
}

export type DishVerdict = { ok: true } | { ok: false; code: "DIET_CONFLICT" | "ALLERGEN_CONFLICT"; reason: string; allergens?: Allergen[] };

/** The single safety check every path uses: search, menu, add_to_cart, preview and place. */
export function judgeDish(dish: DishRow, diet: Diet, allergens: Allergen[]): DishVerdict {
  const hits = allergenConflicts(allergens, dish);
  if (hits.length > 0) {
    return { ok: false, code: "ALLERGEN_CONFLICT", reason: `contains ${hits.map(formatAllergen).join(", ")}`, allergens: hits };
  }
  const d = checkDiet(diet, dish);
  if (!d.ok) return { ok: false, code: "DIET_CONFLICT", reason: d.reason };
  return { ok: true };
}

export function restaurantOut(r: RestaurantRow, from: LatLng, userCity: string) {
  const distance = haversineKm(from, r);
  return {
    restaurant_id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    is_open: r.isOpen,
    open_hours: r.openHours,
    price_band: r.priceBand,
    distance_km: Math.round(distance * 10) / 10,
    travel_minutes: travelMinutes(distance),
    description: r.descriptionSafe,
    ...(r.injectionFlag ? { content_warning: INJECTION_NOTE } : {}),
    ...(r.city !== userCity ? { out_of_city: true } : {}),
  };
}

export function dishOut(d: DishRow, r: RestaurantRow, from: LatLng) {
  const eta = computeEta(d.prepMinutes, from, r);
  return {
    dish_id: d.id,
    restaurant_id: d.restaurantId,
    name: d.name,
    price: d.price,
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel,
    allergens: d.allergens,
    prep_minutes: d.prepMinutes,
    eta_minutes: eta.eta_minutes,
    rating: d.rating,
  };
}

export type RestaurantOut = ReturnType<typeof restaurantOut>;
export type DishOut = ReturnType<typeof dishOut>;
