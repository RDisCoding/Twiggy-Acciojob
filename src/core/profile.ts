import { eq } from "drizzle-orm";
import type { Db } from "./db/client";
import { profiles, users, type Diet } from "./db/schema";
import { DomainError } from "./errors";
import type { Allergen } from "./guardrails/allergens";

export type Profile = {
  userId: string;
  email: string;
  name: string;
  kind: "customer" | "eval";
  diet: Diet;
  allergens: Allergen[];
  budget: number;
  city: string;
  locality: string;
  addressLine: string;
  lat: number;
  lng: number;
};

export async function getProfile(db: Db, userId: string): Promise<Profile> {
  const [row] = await db
    .select({
      userId: users.id, email: users.email, name: users.name, kind: users.kind,
      diet: profiles.diet, allergens: profiles.allergens, budget: profiles.defaultBudget,
      city: profiles.city, locality: profiles.locality, addressLine: profiles.addressLine,
      lat: profiles.lat, lng: profiles.lng,
    })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) throw new DomainError("UNAUTHORIZED", "User not found.");
  return row;
}

export function profileForOutput(p: Profile) {
  return {
    name: p.name,
    diet: p.diet,
    allergens: p.allergens,
    default_budget: p.budget,
    city: p.city,
    deliver_to: { locality: p.locality, address: p.addressLine || `${p.locality}, ${p.city}` },
  };
}

export function deliveryAddress(p: Profile) {
  return {
    city: p.city,
    locality: p.locality,
    address: p.addressLine || `${p.locality}, ${p.city}`,
    lat: p.lat,
    lng: p.lng,
  };
}
