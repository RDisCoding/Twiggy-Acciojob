import { dynamicTool, jsonSchema, tool, type ToolSet } from "ai";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/core/db/client";
import { conversations } from "@/core/db/schema";
import { makeCtx } from "@/core/context";
import { strictestDiet } from "@/core/guardrails/diet";
import { getProfile } from "@/core/profile";
import { viewCart } from "@/core/cart";
import { listOrders, usualOrders } from "@/core/orders/orders";
import { connectGenieMcp, type McpCallResult } from "./mcp-bridge";
import { isAffirmative, isPlainDecline } from "./consent";
import { checkLimitChange } from "./limits";
import { profileConflict } from "./precheck";
import { updateLedgerFromText, type Ledger } from "./constraints";
import { buildSystemPrompt } from "./prompt";
import { compactForModel, genieToolDefinition, withoutNulls } from "./genie-tools";

export type PendingPreview = {
  status: "READY" | "NEEDS_AMOUNT_APPROVAL";
  confirmation_id?: string;
  total: number;
  /** The user turn in which the preview was shown. Consent must come in a later turn. */
  turn: number;
};

export type ConversationState = { ledger: Ledger; pending: PendingPreview | null; lastOrderId?: string };

const emptyState = (): ConversationState => ({ ledger: {}, pending: null });

export async function loadConversation(db: Db, userId: string, id: string) {
  const [row] = await db.select().from(conversations).where(and(eq(conversations.id, id), eq(conversations.userId, userId))).limit(1);
  return row ? { exists: true, state: { ...emptyState(), ...(row.state as Partial<ConversationState>) }, messages: row.messages as unknown[] } : { exists: false, state: emptyState(), messages: [] };
}

export async function saveConversation(db: Db, userId: string, id: string, messages: unknown[], state: ConversationState, title: string) {
  await db
    .insert(conversations)
    .values({ id, userId, messages, state, title: title.slice(0, 80) || "New chat" })
    .onConflictDoUpdate({
      target: conversations.id,
      // The title is set here too: chats started with "New chat" are saved empty, titled "New chat", before their first message.
      set: { messages, state, title: title.slice(0, 80) || "New chat", updatedAt: new Date() },
      where: eq(conversations.userId, userId),
    });
}

function gateError(message: string) {
  return { error: { code: "USER_CONFIRMATION_REQUIRED", message, hint: "Show the preview to the user and ask them to reply yes. Do not call this tool again until they do." } };
}

/**
 * Sets up one Genie turn: loads the conversation state, updates the constraint ledger from the
 * user's message, connects to the Twiggy MCP server, and wraps its tools with code-level rules:
 *  - the ledger is merged into search_restaurants and add_to_cart arguments;
 *  - preview_order(approved_total) and place_order only run after an explicit "yes" from the
 *    user in a turn after the preview was shown (consent gate);
 *  - place_order always uses the confirmation id the user was actually shown.
 */
export async function prepareGenieTurn(opts: {
  db: Db;
  userId: string;
  conversationId: string;
  userTurn: number;
  lastUserText: string;
  /** Genie's reply just before lastUserText, so "yes" to "is ₹200 ok?" can raise a limit. */
  lastAssistantText?: string;
  now?: () => Date;
}) {
  const ctx = makeCtx(opts.db, opts.userId, opts.now);
  const conv = await loadConversation(opts.db, opts.userId, opts.conversationId);
  const state = conv.state;
  state.ledger = updateLedgerFromText(state.ledger, opts.lastUserText);
  const consent = isAffirmative(opts.lastUserText);
  const turn = opts.userTurn;

  const mcp = await connectGenieMcp(ctx);
  const notes: string[] = [];

  // A plain "no" to the order Genie was waiting on empties the cart, so the declined order can't
  // leak into the next request (code, not prompt). Tools are off for that reply: "no, cancel it"
  // must not reach cancel_order, which would cancel an earlier order the user still wants.
  let declined = false;
  if (state.pending && isPlainDecline(opts.lastUserText)) {
    const r = await mcp.call("clear_cart", {});
    if (r.ok) {
      notes.push(`The user declined the pending order (₹${state.pending.total}), so the cart has been emptied and nothing was ordered. Tools are off for this reply. Confirm that in one short line and ask what they'd like instead.`);
      state.pending = null;
      declined = true;
    }
  }

  const [profile, cart, usuals, recent] = await Promise.all([
    getProfile(opts.db, opts.userId),
    viewCart(ctx),
    usualOrders(ctx),
    listOrders(ctx, 1),
  ]);
  const lastOrder = recent[0] ? { order_id: recent[0].order_id, status: recent[0].status, restaurant_name: recent[0].restaurant_name } : null;
  // A request that clashes with the profile ("peanut chikki" with a peanut allergy) is answered
  // straight away, with tools switched off for this reply: no pointless search.
  const conflict = profileConflict(opts.lastUserText, {
    diet: strictestDiet(profile.diet, state.ledger.diet),
    allergens: [...new Set([...profile.allergens, ...(state.ledger.exclude_allergens ?? [])])],
  });
  if (conflict && !declined) {
    notes.push(
      `The user's message asks for something that ${conflict.summary}. Tools are off for this reply. Say plainly, in one or two lines, that it isn't safe for them and why, then offer to find something similar that is safe. Don't name specific dishes or prices.`,
    );
  }
  const system = buildSystemPrompt({ profile, cart, ledger: state.ledger, pending: state.pending, usuals, lastOrder, now: ctx.now(), notes });

  const out = (r: McpCallResult) => (r.ok ? r.data : { error: r.error });

  async function callWrapped(name: string, rawArgs: Record<string, unknown>) {
    const args = withoutNulls({ ...rawArgs });
    const L = state.ledger;
    switch (name) {
      case "search_restaurants": {
        if (L.exclude_allergens?.length) args.exclude_allergens = [...new Set([...((args.exclude_allergens as string[]) ?? []), ...L.exclude_allergens])];
        if (L.max_total !== undefined) args.max_price = Math.min(Number(args.max_price ?? Infinity), L.max_total);
        if (L.max_eta_minutes !== undefined) args.max_eta_minutes = Math.min(Number(args.max_eta_minutes ?? Infinity), L.max_eta_minutes);
        if (L.diet) args.diet = strictestDiet(args.diet as never, L.diet);
        return out(await mcp.call(name, args));
      }
      case "add_to_cart": {
        const c = { ...((args.constraints as Record<string, unknown>) ?? {}) };
        if (L.max_total !== undefined) c.max_cart_total = Math.min(Number(c.max_cart_total ?? Infinity), L.max_total);
        if (L.max_eta_minutes !== undefined) c.max_eta_minutes = Math.min(Number(c.max_eta_minutes ?? Infinity), L.max_eta_minutes);
        if (L.exclude_allergens?.length) c.exclude_allergens = [...new Set([...((c.exclude_allergens as string[]) ?? []), ...L.exclude_allergens])];
        if (L.diet) c.diet = strictestDiet(c.diet as never, L.diet);
        args.constraints = c;
        const r = await mcp.call(name, args);
        if (r.ok) state.pending = null;
        return out(r);
      }
      case "update_cart_item":
      case "clear_cart": {
        const r = await mcp.call(name, args);
        if (r.ok) state.pending = null;
        return out(r);
      }
      case "preview_order": {
        if (args.approved_total !== undefined) {
          const p = state.pending;
          if (!(p && p.status === "NEEDS_AMOUNT_APPROVAL" && p.turn < turn && consent)) {
            return gateError("The user has not approved this amount yet. Tell them the total and why it needs approval, and ask them to approve it.");
          }
          args.approved_total = p.total;
        }
        const r = await mcp.call(name, args);
        if (r.ok) {
          const d = r.data as { status: PendingPreview["status"]; confirmation_id?: string; summary: { total: number } };
          state.pending = { status: d.status, confirmation_id: d.confirmation_id, total: d.summary.total, turn };
        }
        return out(r);
      }
      case "place_order": {
        const p = state.pending;
        if (!p || p.status !== "READY" || !p.confirmation_id) {
          return gateError("There is no confirmed preview. Call preview_order, show the summary, and ask the user to confirm.");
        }
        if (p.turn >= turn) {
          return gateError("The user has not seen and confirmed this preview yet. Show the summary and ask 'Shall I place the order?'.");
        }
        if (!consent) {
          return gateError("The user's last message is not a clear yes. Ask them to confirm the order explicitly.");
        }
        const r = await mcp.call(name, { confirmation_id: p.confirmation_id });
        if (r.ok) {
          state.pending = null;
          state.lastOrderId = String(r.data.order_id);
        } else if (["CART_CHANGED_SINCE_PREVIEW", "CONFIRMATION_EXPIRED", "CONFIRMATION_ALREADY_USED"].includes(r.error.code)) {
          state.pending = null;
        }
        return out(r);
      }
      default:
        return out(await mcp.call(name, args));
    }
  }

  const tools: ToolSet = {};
  for (const t of mcp.tools) {
    const def = genieToolDefinition(t.name, t.description, t.inputSchema);
    if (!def) continue;
    tools[t.name] = dynamicTool({
      description: def.description,
      inputSchema: jsonSchema(def.inputSchema as Parameters<typeof jsonSchema>[0]),
      execute: async (input) => callWrapped(t.name, (input ?? {}) as Record<string, unknown>),
      toModelOutput: (output) => ({ type: "json", value: compactForModel(t.name, output) }),
    });
  }
  tools.set_order_limits = tool({
    description:
      "Change the budget or delivery-time limit the user stated in this chat when they change it (e.g. 'ok, up to ₹500 is fine'). null removes a limit. Cannot change diet or allergens.",
    inputSchema: z.object({
      max_total: z.number().nullable().optional(),
      max_eta_minutes: z.number().nullable().optional(),
    }),
    execute: async ({ max_total, max_eta_minutes }) => {
      // Only the user can loosen a limit they stated (see limits.ts).
      for (const [kind, next] of [["max_total", max_total], ["max_eta_minutes", max_eta_minutes]] as const) {
        const check = checkLimitChange({ kind, current: state.ledger[kind], next, lastUserText: opts.lastUserText, lastAssistantText: opts.lastAssistantText });
        if (!check.ok) return { error: { code: "LIMIT_SET_BY_USER", message: check.message }, limits: state.ledger };
      }
      if (max_total === null) delete state.ledger.max_total;
      else if (max_total !== undefined) state.ledger.max_total = max_total;
      if (max_eta_minutes === null) delete state.ledger.max_eta_minutes;
      else if (max_eta_minutes !== undefined) state.ledger.max_eta_minutes = max_eta_minutes;
      return { ok: true, limits: state.ledger };
    },
  });

  return {
    ctx,
    system,
    tools,
    /** True when this reply must not call tools (see profileConflict). */
    toolsOff: declined || !!conflict,
    state,
    exists: conv.exists,
    async save(messages: unknown[], title: string) {
      await saveConversation(opts.db, opts.userId, opts.conversationId, messages, state, title);
    },
    close: () => mcp.close().catch(() => {}),
  };
}
