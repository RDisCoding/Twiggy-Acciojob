import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Money is stored as integer rupees: the dataset has whole-rupee prices and
// orders carry no delivery fee or tax (see docs/DECISIONS.md).

export const dietEnum = pgEnum("diet", ["veg", "eggetarian", "jain", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const userKindEnum = pgEnum("user_kind", ["customer", "eval"]);
export const tokenScopeEnum = pgEnum("token_scope", ["mcp", "genie", "eval"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  passwordHash: text("password_hash"),
  name: text("name").notNull().default(""),
  kind: userKindEnum("kind").notNull().default("customer"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("users_email_lower_idx").on(sql`lower(${t.email})`)]);

export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  diet: dietEnum("diet").notNull().default("nonveg"),
  allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  defaultBudget: integer("default_budget").notNull().default(500),
  city: text("city").notNull(),
  locality: text("locality").notNull().default("City centre"),
  addressLine: text("address_line").notNull().default(""),
  lat: real("lat").notNull(),
  lng: real("lng").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("profiles_budget_positive", sql`${t.defaultBudget} > 0`)]);

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("sessions_token_hash_idx").on(t.tokenHash)]);

export const apiTokens = pgTable("api_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  prefix: text("prefix").notNull(),
  label: text("label").notNull().default(""),
  scope: tokenScopeEnum("scope").notNull().default("mcp"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("api_tokens_hash_idx").on(t.tokenHash), index("api_tokens_user_idx").on(t.userId)]);

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(), // dataset id, e.g. R001 (kept as-is: organiser tests use it)
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  descriptionRaw: text("description_raw").notNull(),
  descriptionSafe: text("description_safe").notNull(),
  injectionFlag: boolean("injection_flag").notNull().default(false),
  lat: real("lat").notNull(),
  lng: real("lng").notNull(),
  rating: real("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
}, (t) => [index("restaurants_city_idx").on(t.city)]);

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(), // dataset id, e.g. D0001
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  name: text("name").notNull(),
  vegType: vegTypeEnum("veg_type").notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  price: integer("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: real("rating").notNull(),
}, (t) => [
  index("dishes_restaurant_idx").on(t.restaurantId),
  check("dishes_price_positive", sql`${t.price} > 0`),
]);

export const carts = pgTable("carts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  version: integer("version").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("carts_user_idx").on(t.userId)]);

export const cartItems = pgTable("cart_items", {
  cartId: uuid("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  quantity: integer("quantity").notNull(),
  addedBy: text("added_by"),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.cartId, t.dishId] }),
  check("cart_items_qty_range", sql`${t.quantity} between 1 and 50`),
]);

export const orderConfirmations = pgTable("order_confirmations", {
  id: text("id").primaryKey(), // cnf_xxx
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  cartVersion: integer("cart_version").notNull(),
  snapshot: jsonb("snapshot").notNull(),
  snapshotHash: text("snapshot_hash").notNull(),
  total: integer("total").notNull(),
  amountApproved: boolean("amount_approved").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("order_confirmations_user_idx").on(t.userId)]);

export const orders = pgTable("orders", {
  id: text("id").primaryKey(), // ord_xxx
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  confirmationId: text("confirmation_id").notNull().references(() => orderConfirmations.id),
  items: jsonb("items").notNull(),
  total: integer("total").notNull(),
  deliverTo: jsonb("deliver_to").notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  status: orderStatusEnum("status").notNull().default("PLACED"),
  schedule: jsonb("schedule").notNull(),
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelReason: text("cancel_reason"),
}, (t) => [
  uniqueIndex("orders_confirmation_idx").on(t.confirmationId), // one order per confirmation, ever
  index("orders_user_placed_idx").on(t.userId, t.placedAt),
]);

export const orderEvents = pgTable("order_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  status: orderStatusEnum("status").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull(),
}, (t) => [uniqueIndex("order_events_order_status_idx").on(t.orderId, t.status)]);

export const toolCalls = pgTable("tool_calls", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  source: text("source").notNull(), // mcp | genie | rest
  tool: text("tool").notNull(),
  args: jsonb("args"),
  resultCode: text("result_code").notNull(),
  latencyMs: integer("latency_ms").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("tool_calls_user_at_idx").on(t.userId, t.at)]);

export const conversations = pgTable("conversations", {
  id: text("id").primaryKey(), // chat id generated by the web client
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull().default("New chat"),
  messages: jsonb("messages").notNull().default(sql`'[]'::jsonb`),
  state: jsonb("state").notNull().default(sql`'{}'::jsonb`), // constraint ledger + pending preview
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("conversations_user_idx").on(t.userId, t.updatedAt)]);

export type Diet = (typeof dietEnum.enumValues)[number];
export type VegType = (typeof vegTypeEnum.enumValues)[number];
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export type RestaurantRow = typeof restaurants.$inferSelect;
export type DishRow = typeof dishes.$inferSelect;
