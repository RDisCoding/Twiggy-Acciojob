"use client";

import { useState } from "react";
import type { UIMessage } from "ai";
import { CANCEL_PREVIEW_TEXT, CONFIRM_BUTTON_TEXT } from "@/agent/consent";
import { Icon } from "@/components/brand";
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

function StatusNode({ running, guarded, failed }: { running: boolean; guarded: boolean; failed: boolean }) {
  const cls = running
    ? "border-border bg-background"
    : guarded
      ? "border-transparent bg-accent text-accent-ink"
      : failed
        ? "border-transparent bg-danger text-white"
        : "border-transparent bg-inverse text-inverse-fg";
  return (
    <span className={`absolute -left-[29px] top-[3px] flex h-[18px] w-[18px] items-center justify-center rounded-full border transition-colors duration-500 ${cls}`} aria-hidden>
      {running ? (
        <span className="animate-breathe h-1.5 w-1.5 rounded-full bg-muted" />
      ) : guarded ? (
        <Icon.Shield width={11} height={11} strokeWidth={2.2} />
      ) : failed ? (
        <Icon.Close width={10} height={10} strokeWidth={3} />
      ) : (
        <Icon.Check width={10} height={10} strokeWidth={3} />
      )}
    </span>
  );
}

function ToolRow({ t }: { t: ToolPart }) {
  const [open, setOpen] = useState(false);
  const running = t.state === "input-streaming" || t.state === "input-available";
  const err = toolError(t);
  const guarded = !!err.code && GUARDRAIL_CODES.has(err.code);
  const failed = t.state === "output-error" || (!!err.code && !guarded);
  const args = argSummary(t);
  return (
    <li className="animate-rise relative text-[13px]">
      <StatusNode running={running} guarded={guarded} failed={failed} />
      <button className="group flex w-full items-start gap-2 rounded-lg py-0.5 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className={`font-medium ${running ? "shimmer" : "text-foreground"}`}>{LABEL[t.toolName] ?? t.toolName}</span>
            {args && <span className="min-w-0 truncate font-mono text-[11px] text-muted">{args}</span>}
          </span>
          {!running && (
            <span className={`mt-0.5 block break-words text-[12.5px] ${guarded ? "text-warn" : failed ? "text-danger" : "text-muted"}`}>
              {guarded && <span className="font-mono text-[10.5px] font-medium tracking-wide">{err.code} · </span>}
              {resultSummary(t)}
            </span>
          )}
        </span>
        <Icon.Chevron
          width={14}
          height={14}
          className={`mt-1 shrink-0 text-muted opacity-0 transition-all duration-300 group-hover:opacity-100 ${open ? "rotate-90 opacity-100" : ""}`}
          aria-hidden
        />
      </button>
      <div className={`grid transition-[grid-template-rows] duration-500 ease-[var(--ease-out)] ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-1.5 pb-1 pt-2">
            <p className="eyebrow text-[9.5px]">{t.toolName} · input</p>
            <pre className="max-h-48 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-[11px] leading-snug">{JSON.stringify(t.input ?? {}, null, 2)}</pre>
            {t.output !== undefined && (
              <>
                <p className="eyebrow pt-1 text-[9.5px]">output</p>
                <pre className="max-h-64 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-[11px] leading-snug">{JSON.stringify(t.output, null, 2)}</pre>
              </>
            )}
            {t.errorText && <pre className="whitespace-pre-wrap break-words rounded-xl bg-danger-soft p-3 font-mono text-[11px] text-danger">{t.errorText}</pre>}
          </div>
        </div>
      </div>
    </li>
  );
}

export function ToolTrace({ tools }: { tools: ToolPart[] }) {
  const running = tools.some((t) => t.state === "input-streaming" || t.state === "input-available");
  const guards = tools.filter((t) => GUARDRAIL_CODES.has(toolError(t).code ?? "")).length;
  return (
    <div className="w-full">
      <p className="eyebrow flex items-center gap-2 text-[10px]">
        {running ? <span className="shimmer">Working</span> : <span>{tools.length} step{tools.length === 1 ? "" : "s"}</span>}
        {guards > 0 && (
          <span className="flex items-center gap-1 text-warn">
            · <Icon.Shield width={11} height={11} /> {guards} guardrail{guards === 1 ? "" : "s"}
          </span>
        )}
      </p>
      <ul className="ml-[9px] mt-2.5 space-y-3 border-l border-foreground/15 pl-5">{tools.map((t) => <ToolRow key={t.toolCallId} t={t} />)}</ul>
    </div>
  );
}

function SummaryLines({ s }: { s: OrderSummary }) {
  return (
    <>
      <ul className="space-y-1.5 font-mono text-[12.5px]">
        {s.items.map((i) => (
          <li key={i.dish_id} className="flex items-baseline gap-2">
            <span className="min-w-0 break-words">
              <span className="text-muted">{i.quantity}×</span> {i.name}
            </span>
            <span className="leader" />
            <span className="shrink-0 tabular-nums">{rupees(i.line_total)}</span>
          </li>
        ))}
        <li className="flex items-baseline gap-2 text-muted">
          <span>Delivery</span>
          <span className="leader" />
          <span>free</span>
        </li>
      </ul>
      <div className="mt-4 flex items-end justify-between border-t border-dashed border-border pt-3">
        <span className="pb-1 text-sm text-muted">Total</span>
        <span className="font-display text-4xl leading-none tabular-nums">{rupees(s.total)}</span>
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {s.eta_minutes ? (
          <span className="flex items-center gap-1"><Icon.Clock width={13} height={13} /> ~{s.eta_minutes} min</span>
        ) : null}
        <span className="flex min-w-0 items-center gap-1 break-words"><Icon.Pin width={13} height={13} className="shrink-0" /> {s.deliver_to}</span>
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
    <div className={`animate-print relative w-full max-w-md transition-opacity duration-500 ${state === "stale" ? "opacity-55" : ""}`}>
      <div className="receipt px-5 pt-4">
        <div className="flex items-center justify-between gap-2">
          <span className="eyebrow text-[10px]">Order preview</span>
          {state === "stale" && <span className="font-mono text-[10px] uppercase tracking-wider text-muted">Out of date</span>}
          {state === "active" && (
            <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-foreground">
              <span className="animate-breathe h-1.5 w-1.5 rounded-full bg-accent" />
              {needsApproval ? "Needs approval" : "Awaiting your yes"}
            </span>
          )}
        </div>
        <p className="font-display mt-1 truncate text-[1.75rem] leading-tight">{s.restaurant?.name ?? "Your order"}</p>
        <div className="mt-3">
          <SummaryLines s={s} />
        </div>
        {preview.warnings?.length ? (
          <div className="mt-3 space-y-1 rounded-xl border border-warn/30 bg-warn-soft px-3 py-2.5 text-xs leading-relaxed text-warn" role="alert">
            {preview.warnings.map((w) => (
              <p key={w} className="flex gap-2">
                <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
                <span>{w}</span>
              </p>
            ))}
          </div>
        ) : null}
        {needsApproval && (
          <p className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-xs leading-relaxed text-warn">
            {reasons.includes("ABOVE_2000") && `Orders above ₹2,000 need you to approve the amount. `}
            {reasons.includes("OVER_PROFILE_BUDGET") && `This is above your budget of ${rupees(s.profile_budget)}.`}
          </p>
        )}
        {state === "active" && (
          <div className="mt-4 flex flex-wrap items-center gap-2 pb-1">
            {needsApproval ? (
              <button className="btn btn-primary" disabled={disabled} onClick={() => onSend(`Yes, I approve paying ${rupees(s.total)}`)}>
                Approve {rupees(s.total)}
                <Icon.Arrow className="arrow" width={15} height={15} />
              </button>
            ) : (
              <button className="btn btn-primary" disabled={disabled} onClick={() => onSend(CONFIRM_BUTTON_TEXT)}>
                Place order
                <Icon.Arrow className="arrow" width={15} height={15} />
              </button>
            )}
            <button className="btn btn-ghost" disabled={disabled} onClick={() => onSend("Not yet, I want to change something.")}>
              Change
            </button>
            <button className="btn btn-quiet hover:!bg-danger-soft hover:!text-danger" disabled={disabled} onClick={() => onSend(CANCEL_PREVIEW_TEXT)}>
              Cancel
            </button>
          </div>
        )}
      </div>
      {state === "placed" && (
        <span
          className="animate-stamp pointer-events-none absolute right-5 top-10 rotate-[-9deg] rounded-md border-2 border-ok px-2.5 py-1 font-mono text-sm font-semibold uppercase tracking-[0.2em] text-ok"
          aria-label="Ordered"
        >
          Ordered
        </span>
      )}
    </div>
  );
}

export function TextPart({ text, role }: { text: string; role: UIMessage["role"] }) {
  if (role === "user") return <p className="whitespace-pre-wrap">{text}</p>;
  return <Markdown text={text} />;
}
