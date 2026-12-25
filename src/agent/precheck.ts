import type { Diet } from "@/core/db/schema";
import { allergenConflicts, formatAllergen, type Allergen } from "@/core/guardrails/allergens";
import { checkDiet } from "@/core/guardrails/diet";

/**
 * Checks the user's request against their profile before any search: "I want peanut chikki" from
 * someone allergic to peanuts, or "chicken tikka" from a vegetarian, is answered straight away
 * ("that isn't safe for you") instead of searching for something the server would refuse anyway.
 *
 * It reuses the server's own dish-name rules (allergen and diet keywords), applied to the message.
 * It stays out of the way when the message has any negation ("no peanuts", "without onion",
 * "nut-free"): those are constraints, not requests, and the normal flow handles them. Missing a
 * conflict here is harmless: the server still refuses unsafe dishes on every call.
 */

const NEGATION = /\b(no|not|without|free|avoid|except|allergic|allergy|bina|mat|nahi|nahin|skip|minus|hold the)\b|-free\b/i;

export type ProfileConflict = { allergens: Allergen[]; dietReason?: string; summary: string };

export function profileConflict(text: string, profile: { diet: Diet; allergens: Allergen[] }): ProfileConflict | null {
  const t = text.trim();
  if (!t || NEGATION.test(t)) return null;
  const allergens = allergenConflicts(profile.allergens, { name: t, allergens: [] });
  const diet = checkDiet(profile.diet, { name: t, vegType: "veg", jainFriendly: true });
  const dietReason = diet.ok ? undefined : diet.reason;
  if (!allergens.length && !dietReason) return null;
  const parts = [
    ...(allergens.length ? [`contains ${allergens.map(formatAllergen).join(" and ")}, which the user is allergic to`] : []),
    ...(dietReason ? [dietReason] : []),
  ];
  return { allergens, dietReason, summary: parts.join("; ") };
}
