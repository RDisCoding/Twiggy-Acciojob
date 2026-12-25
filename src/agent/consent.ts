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
/**
 * What the preview card's Cancel button sends: a plain "no", which empties the cart (see isPlainDecline).
 * It deliberately avoids the words "cancel order", which mean cancelling an order already placed.
 */
export const CANCEL_PREVIEW_TEXT = "No, I don't want this order";

const DECLINE =
  /^(no|nope|nah|nahi|nahin|na|nai|don'?t|do not|cancel|never ?mind|leave it|skip|forget it|not interested|rehne do|rehne de|mat karo|chhodo|chodo)\b/i;
const EDIT = /\b(make|change|swap|replace|add|remove|less|more|increase|decrease|reduce|only|just|quantity|plates?|portions?|pieces?)\b|\d/i;

/**
 * A plain "no" to the order Genie is waiting on ("no", "cancel it", "nahi, rehne do"). Genie then
 * empties the cart, so a declined order can't leak into the next request. A "no" that edits the
 * order instead ("no, make it 6", "no, remove the naan") is not a plain decline: Genie edits the cart.
 */
export function isPlainDecline(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 80) return false;
  // "no, go ahead" contradicts itself, so it doesn't count; "don't place it" does.
  return DECLINE.test(t) && !EDIT.test(t) && (/^(don'?t|do not)\b/i.test(t) || !YES.test(t.replace(DECLINE, "")));
}
