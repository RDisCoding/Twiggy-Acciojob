/**
 * Allergen handling. The dataset uses 7 canonical allergens; users write them many ways
 * ("peanuts", "groundnut", "nuts", "milk"...). Everything is normalised to canonical names,
 * and a dish conflicts if its allergen list OR its name mentions one of the user's allergens.
 */

export const CANONICAL_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "egg",
  "soy",
  "shellfish",
  "fish",
  "sesame",
] as const;
export type Allergen = (typeof CANONICAL_ALLERGENS)[number] | (string & {});

const SYNONYMS: Record<string, Allergen[]> = {
  peanut: ["peanut"], peanuts: ["peanut"], groundnut: ["peanut"], groundnuts: ["peanut"], moongphali: ["peanut"],
  nut: ["peanut", "tree_nut"], nuts: ["peanut", "tree_nut"],
  tree_nut: ["tree_nut"], tree_nuts: ["tree_nut"], "tree nut": ["tree_nut"], "tree nuts": ["tree_nut"], treenut: ["tree_nut"],
  cashew: ["tree_nut"], cashews: ["tree_nut"], kaju: ["tree_nut"], almond: ["tree_nut"], almonds: ["tree_nut"], badam: ["tree_nut"],
  walnut: ["tree_nut"], walnuts: ["tree_nut"], pistachio: ["tree_nut"], pistachios: ["tree_nut"], pista: ["tree_nut"],
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], cheese: ["dairy"], paneer: ["dairy"], ghee: ["dairy"], butter: ["dairy"], cream: ["dairy"], curd: ["dairy"],
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"], atta: ["gluten"],
  egg: ["egg"], eggs: ["egg"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], soybeans: ["soy"], "soy sauce": ["soy"],
  shellfish: ["shellfish"], prawn: ["shellfish"], prawns: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"],
  crustacean: ["shellfish"], crustaceans: ["shellfish"],
  seafood: ["shellfish", "fish"],
  fish: ["fish"],
  sesame: ["sesame"], til: ["sesame"],
};

/** Normalises user-supplied allergen strings to canonical names (deduplicated). Unknown words are kept, lower-cased. */
export function normalizeAllergens(input: unknown): Allergen[] {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(/[,;]/) : [];
  const out = new Set<Allergen>();
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const key = raw.trim().toLowerCase().replace(/[-\s]+/g, " ").replace(/^(no|without|allergic to)\s+/, "");
    if (!key) continue;
    const mapped = SYNONYMS[key] ?? SYNONYMS[key.replace(/ /g, "_")] ?? SYNONYMS[key.replace(/s$/, "")];
    if (mapped) mapped.forEach((a) => out.add(a));
    else out.add(key.replace(/ /g, "_"));
  }
  return [...out];
}

// Words in a dish NAME that reveal an allergen even if the allergen list misses it.
const NAME_KEYWORDS: Record<string, RegExp> = {
  peanut: /\b(peanuts?|groundnuts?|moongphali|kung pao)\b/i,
  tree_nut: /\b(cashews?|kaju|almonds?|badam|pista(chio)?s?|walnuts?)\b/i,
  dairy: /\b(paneer|cheese|butter|cream|malai|ghee|milk|curd|dahi|lassi|kheer|rabri|kulfi|khoya|makhani|rasmalai|raita)\b/i,
  gluten: /\b(naan|roti|paratha|bread|pasta|pizza|noodles?|maida|wheat|burger|kulcha|bhature)\b/i,
  egg: /\b(eggs?|omelett?e|anda)\b/i,
  soy: /\b(soy|soya|tofu)\b/i,
  shellfish: /\b(prawns?|shrimps?|crabs?|lobster)\b/i,
  fish: /\b(fish|pomfret|surmai|bangda|salmon|tuna)\b/i,
  sesame: /\b(sesame|til)\b/i,
};
const EGG_NEGATION = /\b(egg\s*less|egg-free)\b/i;

type DishAllergenFields = { name: string; allergens: string[] };

/** Returns the user's allergens present in the dish (empty array = safe). */
export function allergenConflicts(userAllergens: Allergen[], dish: DishAllergenFields): Allergen[] {
  if (userAllergens.length === 0) return [];
  const listed = new Set(dish.allergens.map((a) => a.toLowerCase()));
  const hits: Allergen[] = [];
  for (const a of userAllergens) {
    if (listed.has(a)) { hits.push(a); continue; }
    const re = NAME_KEYWORDS[a];
    if (re && re.test(dish.name) && !(a === "egg" && EGG_NEGATION.test(dish.name))) { hits.push(a); continue; }
    // Unknown allergen words: plain substring match on the name.
    if (!re && dish.name.toLowerCase().includes(a.replace(/_/g, " "))) hits.push(a);
  }
  return hits;
}

export function formatAllergen(a: Allergen): string {
  return a.replace(/_/g, " ");
}
