/**
 * Deterministic consent check. Genie may only place an order (or approve an amount) when the
 * user's latest message, sent after the preview was shown, is a clear "yes". This is code,
 * not prompt: the model cannot talk its way past it.
 */

const YES = /\b(yes|yeah|yep|yup|ya|yah|haan|haa|han|ha|hanji|ji haan|theek hai|thik hai|ok|okay|okk|sure|confirm|confirmed|go ahead|go for it|place it|place the order|place order|order it|do it|proceed|sounds good|perfect|done|approve|approved|chalega|kar do|kardo)\b|👍|✅/i;
const NO = /\b(no|nope|nah|nahi|nahin|mat|don't|dont|do not|wait|stop|hold on|hold|not yet|cancel|change|instead|but|except|remove|swap|replace|add|make it|less|more|without)\b|\?/i;

export function isAffirmative(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 120) return false;
  return YES.test(t) && !NO.test(t);
}

/** The UI's Confirm button sends this exact text, so a click always counts as consent. */
export const CONFIRM_BUTTON_TEXT = "Yes, place the order";
