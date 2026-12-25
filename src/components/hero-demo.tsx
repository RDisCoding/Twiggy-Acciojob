"use client";

import { useEffect, useRef, useState } from "react";
import { GenieAvatar, Icon } from "./brand";

/**
 * The landing page's looping, scripted preview of a Genie conversation.
 * Purely illustrative: no network calls. Shows the final frame when the user prefers reduced motion.
 */

const ASK = "kuch spicy chahiye, ₹250 ke andar";

// Each phase starts after the previous one plus its delay (ms).
const PHASES = [
  { id: "idle", ms: 900 },
  { id: "typing", ms: ASK.length * 42 + 350 },
  { id: "sent", ms: 650 },
  { id: "step1", ms: 850 },
  { id: "step2", ms: 850 },
  { id: "step3", ms: 750 },
  { id: "reply", ms: 900 },
  { id: "receipt", ms: 1900 },
  { id: "press", ms: 260 },
  { id: "placed", ms: 4200 },
  { id: "fade", ms: 700 },
] as const;
type Phase = (typeof PHASES)[number]["id"];
const at = (p: Phase) => PHASES.findIndex((x) => x.id === p);

function Step({ done, guard, title, meta }: { done: boolean; guard?: boolean; title: string; meta: string }) {
  return (
    <li className="unfold flex items-center gap-2.5 text-[12.5px]">
      <span
        className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-colors duration-500 ${
          !done ? "border-border" : guard ? "border-transparent bg-accent text-accent-ink" : "border-transparent bg-inverse text-inverse-fg"
        }`}
      >
        {!done ? (
          <span className="h-1.5 w-1.5 rounded-full bg-muted animate-breathe" />
        ) : guard ? (
          <Icon.Shield width={11} height={11} strokeWidth={2.2} />
        ) : (
          <Icon.Check width={10} height={10} strokeWidth={3} />
        )}
      </span>
      <span className={done ? "text-foreground" : "shimmer"}>{title}</span>
      <span className="ml-auto font-mono text-[10px] text-muted">{meta}</span>
    </li>
  );
}

export function HeroDemo() {
  const [phase, setPhase] = useState(0);
  const [typed, setTyped] = useState(0);
  const [cycle, setCycle] = useState(0);
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced.current) {
      setTyped(ASK.length);
      setPhase(at("placed"));
    }
  }, []);

  // Advance through the phases; loop back to the start after the fade.
  useEffect(() => {
    if (reduced.current) return;
    const timer = setTimeout(() => {
      if (phase === PHASES.length - 1) {
        setPhase(0);
        setTyped(0);
        setCycle((c) => c + 1);
      } else setPhase(phase + 1);
    }, PHASES[phase].ms);
    return () => clearTimeout(timer);
  }, [phase]);

  // Type the request into the composer, one character at a time.
  useEffect(() => {
    if (PHASES[phase].id !== "typing" || reduced.current) return;
    const timer = setInterval(() => setTyped((n) => (n >= ASK.length ? n : n + 1)), 42);
    return () => clearInterval(timer);
  }, [phase]);

  const past = (p: Phase) => phase >= at(p);
  const composing = PHASES[phase].id === "typing" || PHASES[phase].id === "idle";
  const thinking = past("sent") && !past("reply");

  return (
    <div className="relative w-full max-w-[440px]" aria-label="An example conversation with Genie" role="img">
      <div
        key={cycle}
        className={`card relative flex h-[540px] flex-col overflow-hidden shadow-lift transition-opacity duration-700 ${PHASES[phase].id === "fade" ? "opacity-0" : "opacity-100"}`}
      >
        <div className="flex items-center gap-2.5 border-b border-border px-5 py-3.5">
          <GenieAvatar thinking={thinking} />
          <div className="leading-tight">
            <p className="text-sm font-medium">Genie</p>
            <p className="font-mono text-[10px] text-muted">Indiranagar · veg · no peanuts</p>
          </div>
          <span className="ml-auto flex items-center gap-1.5 font-mono text-[10px] text-muted">
            <span className="relative flex h-1.5 w-1.5">
              <span className="ping-soft absolute inset-0 rounded-full bg-ok" />
              <span className="relative h-1.5 w-1.5 rounded-full bg-ok" />
            </span>
            LIVE
          </span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-end gap-4 overflow-hidden px-5 pb-4 [mask-image:linear-gradient(to_bottom,transparent,#000_56px)]">
          {past("sent") && (
            <div className="unfold flex justify-end">
              <p className="animate-pop max-w-[85%] rounded-[18px] rounded-br-[6px] bg-inverse px-3.5 py-2 text-[13.5px] text-inverse-fg">{ASK}</p>
            </div>
          )}

          {past("step1") && (
            <div className="unfold flex gap-2.5">
              <GenieAvatar size={22} />
              <div className="min-w-0 flex-1 space-y-3">
                <ul className="space-y-2 border-l border-border pl-3">
                  <Step done={past("step2")} title="Searched 18 kitchens nearby" meta="search" />
                  {past("step2") && <Step done={past("step3")} guard title="Hid 3 dishes with peanuts" meta="guardrail" />}
                  {past("step3") && <Step done={past("reply")} title="Added Paneer Tikka Roll" meta="cart" />}
                </ul>
                {past("reply") && (
                  <p className="unfold animate-fade text-[13.5px] leading-relaxed text-ink-2">
                    Found one you&rsquo;ll like: smoky, properly spicy, and peanut-free. Here&rsquo;s the bill.
                  </p>
                )}
                {past("receipt") && (
                  <div className="unfold">
                    <div className="animate-print receipt px-4 pt-3.5">
                      <div className="flex items-baseline justify-between">
                        <span className="eyebrow text-[9px]">Order preview</span>
                        <span className="font-mono text-[10px] text-muted">~25 min</span>
                      </div>
                      <p className="font-display mt-0.5 text-xl">Spice Route</p>
                      <div className="mt-2 space-y-1 font-mono text-[11.5px]">
                        <p className="flex items-baseline gap-2"><span>1 × Paneer Tikka Roll</span><span className="leader" /><span>₹229</span></p>
                        <p className="flex items-baseline gap-2 text-muted"><span>Delivery</span><span className="leader" /><span>free</span></p>
                      </div>
                      <div className="mt-2 flex items-baseline justify-between border-t border-dashed border-border pt-2">
                        <span className="text-xs text-muted">Total</span>
                        <span className="font-display text-2xl">₹229</span>
                      </div>
                      <div className="mt-2.5 flex items-center gap-2 pb-1">
                        <span
                          className={`btn px-3.5 py-1.5 text-xs transition-all duration-500 ${
                            past("placed") ? "bg-ok text-white" : "btn-primary"
                          } ${PHASES[phase].id === "press" ? "scale-95" : ""}`}
                        >
                          {past("placed") ? (
                            <>
                              <svg className="draw" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                              Ordered
                            </>
                          ) : (
                            "Place order"
                          )}
                        </span>
                        {!past("placed") && <span className="btn btn-ghost px-3.5 py-1.5 text-xs">Change</span>}
                        {past("placed") && <span className="animate-fade font-mono text-[10px] text-muted">TWG-48213</span>}
                      </div>
                    </div>
                  </div>
                )}
                {past("placed") && (
                  <div className="unfold">
                    <div className="animate-rise rounded-2xl border border-border p-3">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="font-medium">Cooking</span>
                        <span className="text-muted">arriving in <span className="font-display text-base text-foreground">24</span> min</span>
                      </div>
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-2">
                        <div className="h-full origin-left animate-[bar_3.5s_var(--ease-out)_both] rounded-full bg-accent" />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-border p-3">
          <div className="flex items-center gap-2 rounded-full border border-border bg-background px-4 py-2">
            <span className={`min-w-0 flex-1 truncate text-[13px] ${composing && typed ? "text-foreground" : "text-muted"}`}>
              {composing && typed ? ASK.slice(0, typed) : "Tell Genie what you'd like…"}
              {composing && <span className="ml-px inline-block h-3.5 w-px translate-y-0.5 animate-pulse bg-foreground" />}
            </span>
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-all duration-300 ${
                composing && typed === ASK.length ? "bg-inverse text-inverse-fg" : "bg-surface-2 text-muted"
              }`}
            >
              <Icon.Send width={14} height={14} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
