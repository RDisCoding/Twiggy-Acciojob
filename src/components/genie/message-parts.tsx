"use client";

import { useState } from "react";
import type { UIMessage } from "ai";
import { CONFIRM_BUTTON_TEXT } from "@/agent/consent";
import { Markdown } from "./markdown";
import { rupees, type OrderSummary, type Preview } from "./types";

export type ToolPart = {
  toolCallId: string;
  toolName: string;
  state: "input-streaming" | "input-available" | "output-available" | "output-error";
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

/** Normalises static (`tool-NAME`) and dynamic (`dynamic-tool`) tool parts. */
export function asToolPart(part: UIMessage["parts"][number]): ToolPart | null {
  const p = part as Record<string, unknown>;
  if (p.type === "dynamic-tool") return p as unknown as ToolPart;
  if (typeof p.type === "string" && p.type.startsWith("tool-")) return { ...(p as unknown as ToolPart), toolName: p.type.slice(5) };
  return null;
}

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
export const toolError = (t: ToolPart) => asObj(asObj(t.output).error) as { code?: string; message?: string };

const LABEL: Record<string, string> = {
  search_restaurants: "Search restaurants",
  get_menu: "Read menu",
  add_to_cart: "Add to cart",
  update_cart_item: "Update cart",
  clear_cart: "Clear cart",
  view_cart: "View cart",
  preview_order: "Preview order",
  place_order: "Place order",
  track_order: "Track order",
  cancel_order: "Cancel order",
  get_profile: "Read profile",
  set_order_limits: "Update chat limits",
};

/** Errors that mean a safety rule worked as intended (shown as a shield, not a failure). */
const GUARDRAIL_CODES = new Set([
  "ALLERGEN_CONFLICT", "DIET_CONFLICT", "RESTAURANT_CLOSED", "BUDGET_CONSTRAINT", "CONSTRAINT_VIOLATION",
  "USER_CONFIRMATION_REQUIRED", "AMOUNT_APPROVAL_REQUIRED", "CONFIRMATION_INVALID", "CONFIRMATION_EXPIRED",
  "CONFIRMATION_ALREADY_USED", "CART_CHANGED_SINCE_PREVIEW", "CANCEL_NOT_ALLOWED",
]);

function argSummary(t: ToolPart): string {
  const a = asObj(t.input);
  const bits: string[] = [];
  switch (t.toolName) {
    case "search_restaurants":
      if (a.query) bits.push(`“${a.query}”`);
      if (a.cuisine) bits.push(String(a.cuisine));
      if (a.max_price) bits.push(`≤ ${rupees(Number(a.max_price))}`);
      if (a.max_eta_minutes) bits.push(`≤ ${a.max_eta_minutes} min`);
      if (Array.isArray(a.exclude_allergens) && a.exclude_allergens.length) bits.push(`no ${a.exclude_allergens.join(", ")}`);
      if (a.diet) bits.push(String(a.diet));
      if (a.city) bits.push(String(a.city));
      break;
    case "get_menu":
      bits.push(String(a.restaurant_id ?? a.restaurant_name ?? ""));
      break;
    case "add_to_cart":
      bits.push(`${a.quantity ?? 1}× ${a.dish_id}`);
      break;
    case "update_cart_item":
      bits.push(`${a.dish_id} → ${a.quantity}`);
      break;
    case "preview_order":
      if (a.approved_total) bits.push(`approved ${rupees(Number(a.approved_total))}`);
      break;
    case "place_order":
      if (a.confirmation_id) bits.push(String(a.confirmation_id));
      break;
    case "track_order":
    case "cancel_order":
      if (a.order_id) bits.push(String(a.order_id));
      break;
    case "set_order_limits":
      if (a.max_total !== undefined) bits.push(a.max_total === null ? "no budget limit" : `≤ ${rupees(Number(a.max_total))}`);
      if (a.max_eta_minutes !== undefined) bits.push(a.max_eta_minutes === null ? "no time limit" : `≤ ${a.max_eta_minutes} min`);
      break;
  }
  return bits.filter(Boolean).join(" · ");
}

function resultSummary(t: ToolPart): string {
  if (t.state === "output-error") return t.errorText ?? "failed";
  const o = asObj(t.output);
  const err = toolError(t);
  if (err.code) return err.message ?? err.code;
  switch (t.toolName) {
    case "search_restaurants": {
      const results = (o.results as unknown[]) ?? [];
      const ex = asObj(o.excluded);
      const hidden = Number(ex.by_allergen ?? 0) + Number(ex.by_diet ?? 0);
      return `${results.length} restaurant${results.length === 1 ? "" : "s"}${hidden ? ` · ${hidden} unsafe dish${hidden === 1 ? "" : "es"} hidden` : ""}`;
    }
    case "get_menu": {
      const dishes = (o.dishes as unknown[]) ?? [];
      const hidden = Number(o.hidden_incompatible_count ?? 0);
      return `${dishes.length} dishes${hidden ? ` · ${hidden} hidden for your diet/allergies` : ""}`;
    }
    case "add_to_cart":
    case "update_cart_item":
    case "clear_cart":
    case "view_cart":
    {
      const c = o.cart ? asObj(o.cart) : o;
      return `cart ${rupees(Number(c.total ?? 0))} · ${c.item_count ?? 0} item${c.item_count === 1 ? "" : "s"}`;
    }
    case "preview_order":
      return o.status === "READY" ? `ready · ${rupees(Number(asObj(o.summary).total ?? 0))}` : `needs your approval · ${rupees(Number(asObj(o.summary).total ?? 0))}`;
    case "place_order":
      return `order ${o.order_id} placed`;
    case "track_order":
    case "cancel_order":
      return `${o.order_id} · ${String(o.status ?? "").toLowerCase().replace(/_/g, " ")}`;
    case "get_profile":
      return String(o.diet ?? "");
    default:
      return "done";
  }
}

function ToolRow({ t }: { t: ToolPart }) {
  const [open, setOpen] = useState(false);
  const running = t.state === "input-streaming" || t.state === "input-available";
  const err = toolError(t);
  const guarded = !!err.code && GUARDRAIL_CODES.has(err.code);
  const failed = t.state === "output-error" || (!!err.code && !guarded);
  const icon = running ? "◌" : guarded ? "🛡" : failed ? "✕" : "✓";
  const tone = running ? "text-muted" : guarded ? "text-warn" : failed ? "text-danger" : "text-ok";
  const args = argSummary(t);
  return (
    <li className="text-xs">
      <button className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-black/[0.03]" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className={`mt-px w-4 shrink-0 text-center ${tone} ${running ? "animate-spin" : ""}`} aria-hidden>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="font-mono font-semibold" title={LABEL[t.toolName]}>{t.toolName}</span>
          {args && <span className="text-muted"> ({args})</span>}
          {!running && (
            <span className={`block truncate ${guarded ? "text-warn" : failed ? "text-danger" : "text-muted"}`}>
              {guarded && <span className="font-semibold">{err.code} · </span>}
              {resultSummary(t)}
            </span>
          )}
        </span>
        <span className="text-muted" aria-hidden>{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="mb-1 ml-7 space-y-1">
          <pre className="max-h-48 overflow-auto rounded-md bg-black/[0.04] p-2 font-mono text-[11px] leading-snug">{JSON.stringify(t.input ?? {}, null, 2)}</pre>
          {t.output !== undefined && (
            <pre className="max-h-64 overflow-auto rounded-md bg-black/[0.04] p-2 font-mono text-[11px] leading-snug">{JSON.stringify(t.output, null, 2)}</pre>
          )}
          {t.errorText && <pre className="rounded-md bg-danger-soft p-2 font-mono text-[11px] text-danger">{t.errorText}</pre>}
        </div>
      )}
    </li>
  );
}

export function ToolTrace({ tools }: { tools: ToolPart[] }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-surface/60 px-2 py-1.5">
      <p className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">Tool calls</p>
      <ul>{tools.map((t) => <ToolRow key={t.toolCallId} t={t} />)}</ul>
    </div>
  );
}

function SummaryLines({ s }: { s: OrderSummary }) {
  return (
    <>
      <ul className="space-y-1 text-sm">
        {s.items.map((i) => (
          <li key={i.dish_id} className="flex justify-between gap-3">
            <span>{i.quantity} × {i.name}</span>
            <span className="tabular-nums">{rupees(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-baseline justify-between border-t border-border pt-2">
        <span className="text-sm text-muted">Total · no delivery fee</span>
        <span className="text-lg font-bold tabular-nums">{rupees(s.total)}</span>
      </div>
      <p className="mt-1 text-xs text-muted">
        {s.eta_minutes ? `Arrives in ~${s.eta_minutes} min · ` : ""}Deliver to {s.deliver_to}
      </p>
    </>
  );
}

export type PreviewState = "active" | "placed" | "stale";

export function PreviewCard({
  preview,
  state,
  disabled,
  onSend,
}: {
  preview: Preview;
  state: PreviewState;
  disabled: boolean;
  onSend: (text: string) => void;
}) {
  const s = preview.summary;
  const needsApproval = preview.status === "NEEDS_AMOUNT_APPROVAL";
  const reasons = needsApproval ? preview.reasons : [];
  return (
    <div className={`card p-4 ${state === "active" ? "border-accent shadow-sm" : "opacity-70"}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-semibold">{s.restaurant?.name ?? "Your order"}</p>
        {state === "placed" && <span className="chip border-ok text-ok">Ordered</span>}
        {state === "stale" && <span className="chip text-muted">Out of date</span>}
        {state === "active" && <span className="chip border-accent text-accent">{needsApproval ? "Needs approval" : "Awaiting your yes"}</span>}
      </div>
      <SummaryLines s={s} />
      {needsApproval && (
        <p className="mt-2 rounded-lg bg-warn-soft px-2 py-1.5 text-xs text-warn">
          {reasons.includes("ABOVE_2000") && `Orders above ₹2,000 need you to approve the amount. `}
          {reasons.includes("OVER_PROFILE_BUDGET") && `This is above your budget of ${rupees(s.profile_budget)}.`}
        </p>
      )}
      {state === "active" && (
        <div className="mt-3 flex flex-wrap gap-2">
          {needsApproval ? (
            <button className="btn btn-primary" disabled={disabled} onClick={() => onSend(`Yes, I approve paying ${rupees(s.total)}`)}>
              Approve {rupees(s.total)}
            </button>
          ) : (
            <button className="btn btn-primary" disabled={disabled} onClick={() => onSend(CONFIRM_BUTTON_TEXT)}>
              Yes, place the order
            </button>
          )}
          <button className="btn btn-ghost" disabled={disabled} onClick={() => onSend("Not yet, I want to change something.")}>
            Change something
          </button>
        </div>
      )}
    </div>
  );
}

export function TextPart({ text, role }: { text: string; role: UIMessage["role"] }) {
  if (role === "user") return <p className="whitespace-pre-wrap">{text}</p>;
  return <Markdown text={text} />;
}
