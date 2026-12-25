import type { ReactNode } from "react";
import { Logo, Sprout } from "./brand";

const LINES = [
  { ask: "Something light, no dairy, under ₹200", done: "14 dishes found · 31 hidden for dairy" },
  { ask: "kuch spicy chahiye, jaldi", done: "Arrives in 22 min · ₹238" },
  { ask: "Same as last Friday", done: "Reordered your usual · ₹412" },
];

/** Split layout for the log-in and sign-up pages: the form on paper, a quiet ink panel beside it. */
export function AuthShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="grain relative grid min-h-dvh lg:grid-cols-[1fr_minmax(0,0.85fr)]">
      <div className="relative z-10 flex flex-col px-5 py-6 sm:px-10">
        <Logo />
        <main className={`animate-rise mx-auto flex w-full flex-1 flex-col justify-center py-12 ${wide ? "max-w-xl" : "max-w-sm"}`}>{children}</main>
        <p className="text-xs text-muted">A demo: orders are simulated and nothing is delivered.</p>
      </div>
      <aside className="relative hidden overflow-hidden bg-inverse p-4 text-inverse-fg lg:block">
        <div className="sticky top-0 flex h-[calc(100dvh-2rem)] flex-col justify-between rounded-[28px] border border-inverse-border p-10">
          <Sprout width={36} height={36} className="text-accent" />
          <ul className="space-y-9">
            {LINES.map((l, i) => (
              <li key={l.ask} className="animate-rise" style={{ animationDelay: `${300 + i * 160}ms` }}>
                <p className="font-display text-[2.1rem] leading-tight">&ldquo;{l.ask}&rdquo;</p>
                <p className="mt-2 flex items-center gap-2 font-mono text-xs text-inverse-muted">
                  <span className="h-px w-6 bg-accent" /> {l.done}
                </p>
              </li>
            ))}
          </ul>
          <p className="max-w-xs text-sm leading-relaxed text-inverse-muted">
            Genie checks every dish against your diet, allergies and budget, and orders only after your yes.
          </p>
        </div>
      </aside>
    </div>
  );
}
