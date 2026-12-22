import type { Diet } from "@/core/db/schema";
import { strictestDiet } from "@/core/guardrails/diet";
import { interpretQuery } from "@/core/catalog/search";

/**
 * The constraint ledger: limits the user stated during this conversation ("under ₹300",
 * "no peanuts", "in 30 minutes", "I'm vegetarian"). They are extracted from every user
 * message in code, and injected into every search and add_to_cart call, so a later turn
 * ("swap it for something less spicy") cannot forget them.
 */
export type Ledger = {
  max_total?: number;
  max_eta_minutes?: number;
  exclude_allergens?: string[];
  diet?: Diet;
};

export function updateLedgerFromText(ledger: Ledger, text: string): Ledger {
  const q = interpretQuery(text);
  const next: Ledger = { ...ledger };
  if (q.maxPrice !== undefined) next.max_total = q.maxPrice;
  if (q.maxEta !== undefined) next.max_eta_minutes = q.maxEta;
  if (q.allergens.length) next.exclude_allergens = [...new Set([...(ledger.exclude_allergens ?? []), ...q.allergens])];
  if (q.diet) next.diet = strictestDiet(ledger.diet, q.diet);
  return next;
}

export function describeLedger(l: Ledger): string[] {
  const out: string[] = [];
  if (l.max_total !== undefined) out.push(`total ≤ ₹${l.max_total}`);
  if (l.max_eta_minutes !== undefined) out.push(`arrives within ${l.max_eta_minutes} min`);
  if (l.exclude_allergens?.length) out.push(`no ${l.exclude_allergens.join(", ").replace(/_/g, " ")}`);
  if (l.diet) out.push(`${l.diet} only`);
  return out;
}
