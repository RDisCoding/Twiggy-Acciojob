import { isAffirmative } from "./consent";

/**
 * Who may loosen a limit the user stated ("under ₹150", "within 30 minutes")?
 * Only the user. Genie may tighten a limit or set a new one freely, but raising or removing one
 * needs the user's latest message to say so:
 *  - it names the new value ("ok, ₹200 is fine"), or
 *  - it is a plain yes to Genie's last reply, and that reply named the new value, or
 *  - it removes the limit outright ("no budget limit", "no rush").
 * "You pick" or "go ahead" hands Genie the choice, not a bigger budget. This is code, so the model
 * cannot argue its way past it (eval intent 34 raised ₹150 to ₹200 on its own before this).
 */

const DELEGATION =
  /\b(you pick|you choose|you decide|your choice|your call|up to you|upto you|whatever|anything|any one|best option|surprise me|aap dekh lo|tum dekh lo|aap decide|jo bhi|kuch bhi)\b/i;
const REMOVE_PRICE =
  /\b(no (budget|price)? ?limit|no budget|any (price|budget|amount)|(price|budget|cost) (doesn'?t|does not|dont|don't) matter|remove (the )?(budget|price )?limit|forget (the )?(budget|limit)|paisa (koi )?baat nahi|budget ki chinta mat)\b/i;
const REMOVE_TIME =
  /\b(no rush|no hurry|any ?time|take your time|(time|eta) (doesn'?t|does not|dont|don't) matter|late is fine|der chalegi|jaldi nahi)\b/i;

export type LimitKind = "max_total" | "max_eta_minutes";

/** Numbers written in the text: "₹1,200", "200rs", "30 min" → [1200, 200, 30]. */
export function numbersIn(text: string): number[] {
  return [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ""))).filter((n) => Number.isFinite(n));
}

export type LimitCheck = { ok: true } | { ok: false; message: string };

export function checkLimitChange(opts: {
  kind: LimitKind;
  current: number | undefined;
  next: number | null | undefined;
  lastUserText: string;
  lastAssistantText?: string;
}): LimitCheck {
  const { kind, current, next, lastUserText } = opts;
  if (next === undefined || current === undefined) return { ok: true };
  if (next !== null && next <= current) return { ok: true };

  const user = lastUserText.trim();
  if (next === null) {
    if ((kind === "max_total" ? REMOVE_PRICE : REMOVE_TIME).test(user)) return { ok: true };
  } else {
    if (numbersIn(user).includes(next)) return { ok: true };
    const yesToProposal = isAffirmative(user) && !DELEGATION.test(user) && numbersIn(opts.lastAssistantText ?? "").includes(next);
    if (yesToProposal) return { ok: true };
  }

  const what = kind === "max_total" ? `a total of at most ₹${current}` : `delivery within ${current} minutes`;
  return {
    ok: false,
    message:
      `The user asked for ${what} and has not given a new limit, so it stays. ` +
      `"You pick" or "go ahead" means choose within the limit. If nothing fits, say so and ask the user what limit they want.`,
  };
}
