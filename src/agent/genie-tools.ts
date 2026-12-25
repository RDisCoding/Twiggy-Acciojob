import type { JSONValue, ModelMessage } from "ai";
import type { z } from "zod";
import type { Cart, Dish, Order, OrderSummary, Restaurant } from "@/mcp/schemas";

// Genie pays for every token it sends to the model, and each model call resends the tool list
// and every earlier tool result. This module keeps that small:
//  1. Genie gets shorter tool descriptions and only the parameters it needs. External MCP
//     clients (Claude Desktop, Cursor, the hidden tests) still get the full definitions.
//  2. Tool results are compacted for the model only (toModelOutput). The chat UI still
//     receives the full result for its cards and the tool trace.
//  3. Tool results older than the previous turn are replaced by a one-line stub, because the
//     system prompt already carries the current cart, pending preview and latest order.

type JsonSchema = { [k: string]: unknown; properties?: Record<string, JsonSchema>; items?: JsonSchema };

type ToolSpec = {
  description: string;
  /** Parameters to keep, with an optional short description. Parameters left out are removed. */
  params?: Record<string, string | null>;
};

const SPECS: Record<string, ToolSpec> = {
  search_restaurants: {
    description:
      "Find dishes in the user's city, grouped by restaurant, with price (₹), spice level (0-5), allergens and delivery ETA. " +
      "The user's diet and allergens and the limits they stated in this chat are applied automatically. " +
      "If nothing matches, near_misses relax one constraint each: ask the user before using one.",
    params: {
      query: "Dish, cuisine or mood, e.g. 'paneer', 'biryani', 'something spicy'",
      cuisine: "South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts or Seafood",
      max_price: "Max price per dish, ₹",
      max_eta_minutes: null,
      spice_min: "'spicy' = 3 or more",
      spice_max: "'mild' or 'less spicy' = 2 or less",
      exclude_allergens: null,
      diet: "Only to make the diet stricter",
      sort_by: null,
    },
  },
  get_menu: {
    description:
      "One restaurant's menu, by restaurant_id (e.g. R001) or exact name. Dishes the user cannot eat are hidden. " +
      "If the name is not found it returns suggestions: ask the user which one they meant.",
    params: { restaurant_id: null, restaurant_name: null, max_price: null, spice_min: null, spice_max: null },
  },
  add_to_cart: {
    description:
      "Add a dish by dish_id (adds to the quantity if it is already in the cart). The server refuses dishes that conflict with the user's diet or allergens, " +
      "closed restaurants, and adds over the stated limits. One restaurant per cart: replace_cart=true empties it first, only after the user agrees.",
    params: { dish_id: null, quantity: null, replace_cart: null, constraints: "Limits or allergens the user stated in this chat" },
  },
  update_cart_item: { description: "Set the quantity of a dish in the cart; 0 removes it.", params: { dish_id: null, quantity: null } },
  clear_cart: { description: "Empty the cart." },
  view_cart: { description: "The current cart." },
  preview_order: {
    description:
      "Check the cart and get the order summary. READY returns a confirmation_id: show the summary and ask the user to confirm. " +
      "NEEDS_AMOUNT_APPROVAL: ask the user to approve the total, then call again with approved_total.",
    params: { approved_total: "Only after the user approved this exact amount" },
  },
  place_order: {
    description: "Place the order. Only after the user said yes to the preview.",
    params: { confirmation_id: null },
  },
  track_order: { description: "Status of an order; the latest one if order_id is omitted.", params: { order_id: null } },
  cancel_order: { description: "Cancel an order while it is PLACED or ACCEPTED.", params: { order_id: null, reason: null } },
};

/** Tools Genie does not get: the system prompt already has the profile and usual orders. */
const HIDDEN = new Set(["get_profile"]);

function stripDescriptions(s: JsonSchema): JsonSchema {
  const out: JsonSchema = { ...s };
  for (const k of ["description", "$schema", "additionalProperties"]) delete out[k];
  if (s.properties) out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, stripDescriptions(v)]));
  if (s.items) out.items = stripDescriptions(s.items);
  return out;
}

/**
 * Models often send null for an optional parameter they don't need ("cuisine": null), and Groq
 * rejects a tool call that doesn't match the schema. Optional parameters therefore accept null;
 * withoutNulls() removes those nulls before the call reaches the MCP server.
 */
function nullable(s: JsonSchema): JsonSchema {
  if (typeof s.type !== "string") return s;
  return { ...s, type: [s.type, "null"], ...(Array.isArray(s.enum) ? { enum: [...s.enum, null] } : {}) };
}

export function withoutNulls<T>(v: T): T {
  if (Array.isArray(v)) return v.map(withoutNulls) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => [k, withoutNulls(x)])) as T;
  return v;
}

/** Genie's version of an MCP tool definition, or null when Genie should not get the tool. */
export function genieToolDefinition(name: string, description: string | undefined, inputSchema: unknown): { description: string; inputSchema: JsonSchema } | null {
  if (HIDDEN.has(name)) return null;
  const spec = SPECS[name];
  const schema = inputSchema as JsonSchema;
  if (!spec) return { description: description ?? name, inputSchema: schema };
  const props = schema.properties ?? {};
  const keep = spec.params ?? {};
  const required = Array.isArray(schema.required) ? (schema.required as string[]).filter((k) => k in keep) : [];
  const properties = Object.fromEntries(
    Object.entries(keep)
      .filter(([k]) => props[k])
      .map(([k, d]) => [k, d ? { ...stripDescriptions(props[k]), description: d } : stripDescriptions(props[k])]),
  );
  return {
    description: spec.description,
    inputSchema: optionalNullable({ type: "object", properties, ...(required.length ? { required } : {}) }),
  };
}

/** Makes every optional property (at any depth) accept null. */
function optionalNullable(s: JsonSchema): JsonSchema {
  if (!s.properties) return s;
  const req = Array.isArray(s.required) ? (s.required as string[]) : [];
  const properties = Object.fromEntries(
    Object.entries(s.properties).map(([k, v]) => [k, req.includes(k) ? optionalNullable(v) : nullable(optionalNullable(v))]),
  );
  return { ...s, properties };
}

// ---------------------------------------------------------------------------------------------
// Compact results for the model

type DishT = z.infer<typeof Dish> & { match?: string; compatible?: boolean; reason?: string; restaurant_name?: string; violates?: string };
type RestaurantT = z.infer<typeof Restaurant>;
type CartT = z.infer<typeof Cart>;
type OrderT = z.infer<typeof Order>;
type SummaryT = z.infer<typeof OrderSummary>;

// Dishes and restaurants become one labelled line each: about 40% fewer tokens than JSON objects
// that repeat every key, and just as easy for the model to read.
const line = (parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" | ");

const dish = (d: DishT) =>
  line([
    d.dish_id,
    d.name,
    `₹${d.price}`,
    d.veg_type,
    `spice ${d.spice_level}`,
    `allergens ${d.allergens.length ? d.allergens.join(", ") : "none"}`,
    `${d.eta_minutes} min`,
    `rating ${d.rating}`,
    d.match === "partial" && "partial match",
    d.compatible === false && `cannot order: ${d.reason ?? "conflicts with the user's diet or allergens"}`,
  ]);

const restaurant = (r: RestaurantT) =>
  line([
    r.restaurant_id,
    r.name,
    r.cuisine,
    `rating ${r.rating}`,
    !r.is_open && "CLOSED",
    r.out_of_city && `in ${r.city}, outside the user's city`,
    r.content_warning,
  ]);

const cart = (c: CartT) =>
  c.items.length
    ? {
        restaurant: c.restaurant ? line([c.restaurant.restaurant_id, c.restaurant.name, !c.restaurant.is_open && "CLOSED"]) : null,
        items: c.items.map((i) => line([i.dish_id, `${i.quantity} × ${i.name}`, `₹${i.unit_price} each`, `spice ${i.spice_level}`])),
        total: c.total,
        eta_minutes: c.eta?.eta_minutes ?? null,
        ...(c.warnings.length ? { warnings: c.warnings } : {}),
      }
    : { items: [], total: 0 };

const order = (o: OrderT, withRemaining = true) => ({
  order_id: o.order_id,
  status: o.status,
  restaurant_name: o.restaurant_name,
  items: o.items.map((i) => `${i.quantity} × ${i.name}`),
  total: o.total,
  eta_minutes: o.eta_minutes,
  // At placement the ETA is the promise; the simulator's remaining time can differ slightly and confuses replies.
  ...(withRemaining ? { minutes_remaining: o.minutes_remaining } : {}),
  can_cancel: o.can_cancel,
  ...(o.cancel_reason ? { cancel_reason: o.cancel_reason } : {}),
});

/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are plain JSON from our own MCP server */
const COMPACT: Record<string, (o: any) => unknown> = {
  search_restaurants: (o) => ({
    results: o.results.map((r: RestaurantT & { matching_dishes: DishT[] }) => ({ restaurant: restaurant(r), dishes: r.matching_dishes.map(dish) })),
    total_matching_dishes: o.total_matching_dishes,
    ...(o.near_misses?.length
      ? { near_misses: o.near_misses.map((d: DishT) => line([d.dish_id, d.name, d.restaurant_name, `₹${d.price}`, `${d.eta_minutes} min`, `breaks: ${d.violates}`])) }
      : {}),
    ...(o.notes?.length ? { notes: o.notes } : {}),
  }),
  get_menu: (o) => ({
    restaurant: restaurant(o.restaurant),
    dishes: o.dishes.map(dish),
    ...(o.hidden_incompatible_count ? { hidden_incompatible_count: o.hidden_incompatible_count } : {}),
    ...(o.notes?.length ? { notes: o.notes } : {}),
  }),
  add_to_cart: (o) => ({
    added: `${o.added.quantity} × ${o.added.name} (${o.added.dish_id})`,
    cart: cart(o.cart),
    ...(o.notes?.length ? { notes: o.notes } : {}),
  }),
  update_cart_item: cart,
  clear_cart: cart,
  view_cart: cart,
  preview_order: (o) => {
    const s = o.summary as SummaryT;
    return {
      status: o.status,
      ...(o.confirmation_id ? { confirmation_id: o.confirmation_id } : {}),
      ...(o.reasons ? { reasons: o.reasons } : {}),
      restaurant: s.restaurant?.name,
      items: s.items.map((i) => `${i.quantity} × ${i.name} = ₹${i.line_total}`),
      total: s.total,
      eta_minutes: s.eta_minutes,
      deliver_to: s.deliver_to,
      message_for_assistant: o.message_for_assistant,
    };
  },
  place_order: (o) => order(o, false),
  track_order: order,
  cancel_order: order,
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * What the model sees of a tool result. Errors pass through unchanged (their hints and safe
 * alternatives matter). If a result has an unexpected shape, the full result is used.
 */
export function compactForModel(toolName: string, output: unknown): JSONValue {
  const o = output as Record<string, unknown> | null;
  const fn = COMPACT[toolName];
  if (!fn || !o || typeof o !== "object" || "error" in o) return (output ?? null) as JSONValue;
  try {
    return JSON.parse(JSON.stringify(fn(o))) as JSONValue;
  } catch {
    return o as JSONValue;
  }
}

export const OMITTED_RESULT = "Older result omitted to save space. The current cart, pending preview and latest order are in the system prompt; call the tool again if you need more.";

/**
 * Replaces tool results from turns before the previous one with a short stub. The current
 * turn and the previous one keep their (compact) results, so "the second one" or "make it two"
 * still resolve against what the user just saw.
 */
export function dropOldToolResults(messages: ModelMessage[]): ModelMessage[] {
  const userAt = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  if (userAt.length < 2) return messages;
  const cutoff = userAt[userAt.length - 2];
  return messages.map((m, i) =>
    i < cutoff && m.role === "tool"
      ? { ...m, content: m.content.map((p) => (p.type === "tool-result" ? { ...p, output: { type: "text" as const, value: OMITTED_RESULT } } : p)) }
      : m,
  );
}
