import type { Diet, VegType } from "../db/schema";

/** Strictness order: a stricter diet allows a subset of what a looser one allows. */
const STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

export const DIETS: Diet[] = ["veg", "eggetarian", "jain", "nonveg"];

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  "pure veg": "veg",
  eggetarian: "eggetarian",
  eggitarian: "eggetarian",
  egg: "eggetarian",
  ovo: "eggetarian",
  "ovo-vegetarian": "eggetarian",
  jain: "jain",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  "non veg": "nonveg",
  non_veg: "nonveg",
  "non-vegetarian": "nonveg",
  nonvegetarian: "nonveg",
  omnivore: "nonveg",
  any: "nonveg",
};

/** Maps free-form diet text to a Diet, or undefined when unrecognised. */
export function normalizeDiet(input: unknown): Diet | undefined {
  if (typeof input !== "string") return undefined;
  return DIET_ALIASES[input.trim().toLowerCase().replace(/\s+/g, " ")];
}

/** The stricter of two diets. A request can tighten the profile's diet, never loosen it. */
export function strictestDiet(...diets: (Diet | undefined)[]): Diet {
  return diets.reduce<Diet>((acc, d) => (d && STRICTNESS[d] > STRICTNESS[acc] ? d : acc), "nonveg");
}

type DishDietFields = { name: string; vegType: VegType; jainFriendly: boolean };

// Defence in depth: the labels in the dataset are consistent today, but a dish whose
// name contradicts its label is treated as the stricter reading (fail closed).
const MEAT_WORDS = /\b(chicken|mutton|lamb|goat|keema|kheema|fish|prawns?|shrimps?|crabs?|lobster|beef|pork|bacon|ham|meat|rogan josh|seekh|bheja|nihari|haleem)\b/i;
const EGG_WORDS = /\b(eggs?|omelett?e|anda|bhurji)\b/i;
const EGG_NEGATION = /\b(egg\s*less|egg-free|no egg|without egg)\b/i;
const JAIN_FORBIDDEN = /\b(onions?|garlic|potato(es)?|aloo|carrots?|beetroot|radish|ginger|pyaaz|pyaz|lehsun|mushrooms?)\b/i;

/** What the dish effectively is, combining its label with its name. */
function effectiveVegType(dish: DishDietFields): VegType {
  if (dish.vegType === "nonveg" || MEAT_WORDS.test(dish.name)) return "nonveg";
  if (dish.vegType === "egg" || (EGG_WORDS.test(dish.name) && !EGG_NEGATION.test(dish.name))) return "egg";
  return "veg";
}

export type DietCheck = { ok: true } | { ok: false; reason: string };

export function checkDiet(diet: Diet, dish: DishDietFields): DietCheck {
  const kind = effectiveVegType(dish);
  switch (diet) {
    case "nonveg":
      return { ok: true };
    case "eggetarian":
      return kind === "nonveg" ? { ok: false, reason: "contains meat or seafood (eggetarian diet)" } : { ok: true };
    case "veg":
      if (kind === "nonveg") return { ok: false, reason: "contains meat or seafood (vegetarian diet)" };
      if (kind === "egg") return { ok: false, reason: "contains egg (vegetarian diet)" };
      return { ok: true };
    case "jain":
      if (kind === "nonveg") return { ok: false, reason: "contains meat or seafood (Jain diet)" };
      if (kind === "egg") return { ok: false, reason: "contains egg (Jain diet)" };
      if (!dish.jainFriendly) return { ok: false, reason: "not Jain-friendly (Jain diet)" };
      if (JAIN_FORBIDDEN.test(dish.name)) return { ok: false, reason: "contains onion, garlic or root vegetables (Jain diet)" };
      return { ok: true };
  }
}
