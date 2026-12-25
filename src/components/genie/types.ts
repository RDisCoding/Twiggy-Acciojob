/** Client-side shapes of the data the Genie UI renders (mirrors the server's tool outputs). */

export type GenieProfile = {
  name: string;
  kind: "customer" | "eval";
  diet: string;
  allergens: string[];
  budget: number;
  city: string;
  locality: string;
  lat: number;
  lng: number;
};

export type Usual = { restaurant_name: string; items: string; total: number };

export type Eta = { eta_minutes: number; prep_minutes: number; travel_minutes: number; distance_km: number };

export type CartLine = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
  allergens: string[];
};

export type CartView = {
  cart_version: number;
  restaurant: { restaurant_id: string; name: string; city: string; is_open: boolean } | null;
  items: CartLine[];
  item_count: number;
  total: number;
  eta: Eta | null;
  budget: { profile_budget: number; over_budget: boolean; high_value_limit: number; above_high_value_limit: boolean };
  warnings: string[];
};

export type OrderSummary = {
  restaurant: { restaurant_id: string; name: string } | null;
  items: { dish_id: string; name: string; quantity: number; unit_price: number; line_total: number }[];
  total: number;
  eta_minutes: number | null;
  eta: Eta | null;
  deliver_to: string;
  profile_budget: number;
};

export type Preview = (
  | { status: "READY"; confirmation_id: string; expires_at: string; summary: OrderSummary }
  | { status: "NEEDS_AMOUNT_APPROVAL"; reasons: string[]; summary: OrderSummary }
) & { warnings?: string[] };

export type OrderStatus = "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";

export type Order = {
  order_id: string;
  status: OrderStatus;
  restaurant_id: string;
  restaurant_name?: string;
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
  total: number;
  eta_minutes: number;
  placed_at: string;
  estimated_delivery_at: string | null;
  minutes_remaining: number;
  deliver_to: string;
  timeline: { status: string; at: string }[];
  can_cancel: boolean;
  cancel_reason?: string;
};

export type Ledger = { max_total?: number; max_eta_minutes?: number; exclude_allergens?: string[]; diet?: string };

export type MessageMeta = {
  constraints?: Ledger;
  pending?: { status: "READY" | "NEEDS_AMOUNT_APPROVAL"; confirmation_id?: string; total: number; turn: number } | null;
};

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export const ALLERGEN_LABEL: Record<string, string> = {
  peanut: "peanuts",
  tree_nut: "tree nuts",
  dairy: "dairy",
  gluten: "gluten",
  egg: "egg",
  soy: "soy",
  shellfish: "shellfish",
  fish: "fish",
  sesame: "sesame",
};

export const DIET_LABEL: Record<string, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Eats everything" };
