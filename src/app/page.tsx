import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { DemoButton } from "@/components/auth-forms";
import { Icon, Logo, Sprout } from "@/components/brand";
import { CopyButton } from "@/components/copy-button";
import { HeroDemo } from "@/components/hero-demo";
import { Reveal } from "@/components/reveal";

export const dynamic = "force-dynamic";

const CRAVINGS = [
  "kuch spicy chahiye",
  "my usual, please",
  "₹300 ke andar",
  "something light, no dairy",
  "fastest biryani near me",
  "jain thali for two",
  "dinner in 30 minutes",
  "garam garam momos",
];

const STATS = [
  { n: "120", label: "kitchens across six cities" },
  { n: "9", label: "allergens tracked on every dish" },
  { n: "2", label: "languages, plus your voice" },
  { n: "0", label: "orders placed without your yes" },
];

const RULES = [
  { rule: "Allergies", how: "Blocked on every search, cart change and order" },
  { rule: "Diet", how: "Veg, Jain and eggetarian checked dish by dish" },
  { rule: "Budget", how: "Going over it needs your explicit approval" },
  { rule: "Your yes", how: "No order without a one-time confirmation" },
  { rule: "Big orders", how: "Anything above ₹2,000 asks you twice" },
  { rule: "Prompt injection", how: "Menu text can't give Genie instructions" },
];

const TOOLS = ["search_restaurants", "get_menu", "add_to_cart", "update_cart_item", "clear_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order", "get_profile"];

function StepAsk() {
  return (
    <div className="flex flex-col items-end gap-2">
      {["Something light, no dairy, under ₹200", "kuch spicy, jaldi", "my usual, like last Friday"].map((t, i) => (
        <span
          key={t}
          className="rounded-[18px] rounded-br-[6px] bg-inverse px-3.5 py-2 text-sm text-inverse-fg shadow-soft transition-transform duration-700 ease-[var(--ease-out)] group-hover:-translate-x-2"
          style={{ transitionDelay: `${i * 60}ms`, opacity: 1 - i * 0.22 }}
        >
          {t}
        </span>
      ))}
    </div>
  );
}

function StepCheck() {
  const rows = [
    { name: "Peanut Chikki Kulfi", tag: "peanut", ok: false },
    { name: "Chicken 65", tag: "non-veg", ok: false },
    { name: "Paneer Tikka Roll", tag: "safe", ok: true },
    { name: "Gobi Manchurian", tag: "safe", ok: true },
  ];
  return (
    <ul className="w-full max-w-xs space-y-2 font-mono text-[12px]">
      {rows.map((r) => (
        <li key={r.name} className="flex items-baseline gap-2">
          <span className={r.ok ? "" : "text-muted line-through decoration-danger/70"}>{r.name}</span>
          <span className="leader" />
          <span className={`rounded-full px-1.5 py-px text-[10px] ${r.ok ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger"}`}>{r.tag}</span>
        </li>
      ))}
    </ul>
  );
}

function StepTrack() {
  const stages = ["Placed", "Accepted", "Cooking", "On the way", "Delivered"];
  return (
    <div className="w-full max-w-xs">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium">On the way</span>
        <span className="text-sm text-muted">
          <span className="font-display text-2xl text-foreground">9</span> min
        </span>
      </div>
      <div className="relative mt-3 flex justify-between">
        <span className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-border" />
        <span className="absolute left-1 top-1/2 h-px w-[72%] -translate-y-1/2 bg-foreground transition-[width] duration-1000 ease-[var(--ease-out)] group-hover:w-[calc(100%-0.5rem)]" />
        {stages.map((s, i) => (
          <span key={s} className={`relative h-2.5 w-2.5 rounded-full border-2 ${i < 4 ? "border-foreground bg-foreground" : "border-border bg-background"}`} title={s} />
        ))}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[9.5px] text-muted">
        {stages.map((s) => <span key={s}>{s}</span>)}
      </div>
    </div>
  );
}

const STEPS = [
  {
    n: "01",
    title: "Say it like you'd say it.",
    text: "A dish, a mood, a budget, a deadline. “Something light, no dairy, under ₹200.” Hinglish works. So does just “my usual”.",
    visual: <StepAsk />,
  },
  {
    n: "02",
    title: "Genie shops, carefully.",
    text: "It searches the kitchens open near you, reads their menus, and drops anything that breaks your rules before it can reach your cart.",
    visual: <StepCheck />,
  },
  {
    n: "03",
    title: "You say yes. They cook.",
    text: "You see the whole bill first. Nothing is ordered until you confirm, and then you can follow it from the kitchen to your door.",
    visual: <StepTrack />,
  },
];

export default async function Home() {
  if (await currentUser()) redirect("/chat");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const mcpUrl = `${process.env.APP_URL?.replace(/\/$/, "") || `${proto}://${host}`}/mcp`;
  const command = `claude mcp add --transport http twiggy \\\n  ${mcpUrl} \\\n  --header "Authorization: Bearer twg_…"`;

  return (
    <div className="grain relative min-h-screen overflow-x-clip">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-3 sm:px-8">
          <Logo />
          <nav className="hidden items-center gap-8 text-sm text-ink-2 md:flex">
            <a href="#how" className="link">How it works</a>
            <a href="#safety" className="link">Guardrails</a>
            <a href="#developers" className="link">For developers</a>
          </nav>
          <div className="flex items-center gap-1.5">
            <Link href="/login" className="btn btn-quiet hidden sm:inline-flex">Log in</Link>
            <DemoButton className="btn btn-primary" label="Try the demo" />
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero */}
        <section className="mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-14 sm:px-8 lg:grid-cols-[1.15fr_1fr] lg:gap-10 lg:pb-28 lg:pt-20">
          <div>
            <p className="eyebrow animate-fade flex items-center gap-2">
              <span className="h-px w-8 bg-muted/60" /> An AI food concierge
            </p>
            <h1 className="font-display mt-6 text-[clamp(3.1rem,8.4vw,7.6rem)] leading-[0.92]">
              <span className="line-mask"><span>Order dinner</span></span>
              <span className="line-mask"><span style={{ animationDelay: "90ms" }}>the way you&rsquo;d</span></span>
              <span className="line-mask">
                <span style={{ animationDelay: "180ms" }}>
                  <em className="relative">
                    ask a friend.
                    <svg className="absolute bottom-[0.12em] left-0 h-[0.16em] w-full text-accent" viewBox="0 0 300 20" preserveAspectRatio="none" aria-hidden>
                      <path d="M3 14C60 6 140 4 297 9" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" pathLength="1" className="animate-[underline_1.2s_0.9s_var(--ease-out)_both] [stroke-dasharray:1] [stroke-dashoffset:1]" />
                    </svg>
                  </em>
                </span>
              </span>
            </h1>
            <p className="animate-rise mt-8 max-w-[34rem] text-lg leading-relaxed text-ink-2 [animation-delay:400ms]">
              Say what you&rsquo;re craving, in English, Hinglish or out loud. Genie searches 120 kitchens, checks every dish against your diet, allergies
              and budget, and orders only after you say yes.
            </p>
            <div className="animate-rise mt-9 flex flex-wrap items-center gap-x-6 gap-y-4 [animation-delay:520ms]">
              <DemoButton className="btn btn-primary px-6 py-3.5 text-[0.95rem]" label="Try the live demo" />
              <Link href="/signup" className="link link-under text-[0.95rem] font-medium">Create an account</Link>
            </div>
            <p className="animate-rise mt-5 max-w-md text-[13px] text-muted [animation-delay:600ms]">
              No sign-up needed: the demo signs you in as a vegetarian with a peanut allergy in Bengaluru.
            </p>
          </div>
          <div className="animate-rise flex justify-center [animation-delay:300ms] lg:justify-end">
            <HeroDemo />
          </div>
        </section>

        {/* Numbers */}
        <section className="mx-auto max-w-7xl px-5 sm:px-8">
          <dl className="grid grid-cols-2 border-y border-border lg:grid-cols-4">
            {STATS.map((s, i) => (
              <Reveal key={s.label} delay={i * 90} className={`py-8 pr-4 ${i % 2 ? "pl-6 border-l border-border" : ""} ${i >= 2 ? "border-t border-border lg:border-t-0" : ""} ${i === 2 ? "lg:border-l lg:pl-6" : ""}`}>
                <dt className="font-display text-6xl leading-none">{s.n}</dt>
                <dd className="mt-3 max-w-[12rem] text-sm text-muted">{s.label}</dd>
              </Reveal>
            ))}
          </dl>
        </section>

        {/* Cravings marquee */}
        <section className="marquee-wrap relative mt-20 overflow-hidden py-4 [mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]" aria-label="Things people ask Genie">
          <div className="marquee">
            {[...CRAVINGS, ...CRAVINGS].map((c, i) => (
              <span key={i} className="font-display flex shrink-0 items-center gap-10 pr-10 text-[clamp(2rem,4.4vw,3.8rem)] italic text-ink-2">
                &ldquo;{c}&rdquo;
                <Sprout width={22} height={22} className="not-italic text-accent" />
              </span>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto max-w-7xl scroll-mt-20 px-5 pt-24 sm:px-8 lg:pt-32">
          <Reveal className="grid gap-6 lg:grid-cols-[1fr_1.2fr] lg:items-end">
            <p className="eyebrow">How it works</p>
            <h2 className="font-display text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.98]">
              From craving to doorbell in <em>three sentences.</em>
            </h2>
          </Reveal>
          <ol className="mt-16 border-t border-border">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.n} delay={i * 80} className="group grid items-center gap-8 border-b border-border py-12 md:grid-cols-[6rem_1fr_1fr] lg:py-14">
                <span className="font-display text-5xl text-muted transition-colors duration-500 group-hover:text-accent">{s.n}</span>
                <div className="max-w-md">
                  <h3 className="font-display text-3xl lg:text-4xl">{s.title}</h3>
                  <p className="mt-3 leading-relaxed text-ink-2">{s.text}</p>
                </div>
                <div className="flex md:justify-end">{s.visual}</div>
              </Reveal>
            ))}
          </ol>
        </section>

        {/* Guardrails */}
        <section id="safety" className="scroll-mt-20 px-3 pt-24 sm:px-5 lg:pt-32">
          <div className="mx-auto max-w-[88rem] overflow-hidden rounded-[32px] bg-inverse text-inverse-fg">
            <div className="mx-auto grid max-w-7xl gap-14 px-6 py-20 sm:px-10 lg:grid-cols-[1fr_1.1fr] lg:gap-20 lg:py-28">
              <Reveal>
                <p className="eyebrow !text-inverse-muted flex items-center gap-2"><Icon.Shield width={14} height={14} /> Guardrails</p>
                <h2 className="font-display mt-6 text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.98]">
                  The rules live in the server, <em className="text-accent">not in the prompt.</em>
                </h2>
                <p className="mt-7 max-w-md leading-relaxed text-inverse-muted">
                  A language model can be talked into things. So Twiggy doesn&rsquo;t ask it nicely: every search, cart change and order is checked in code
                  against your profile. If a step breaks a rule, the server refuses it, and Genie tells you why.
                </p>
              </Reveal>
              <ul className="self-end">
                {RULES.map((r, i) => (
                  <Reveal as="li" key={r.rule} delay={i * 70} className="group flex items-baseline gap-4 border-b border-inverse-border py-5 first:border-t">
                    <span className="font-mono text-[11px] text-inverse-muted">{String(i + 1).padStart(2, "0")}</span>
                    <span className="font-display text-2xl transition-transform duration-500 ease-[var(--ease-out)] group-hover:translate-x-1.5 sm:text-3xl">{r.rule}</span>
                    <span className="hidden flex-1 border-b border-dotted border-inverse-muted/50 sm:block" />
                    <span className="ml-auto max-w-[15rem] text-right text-sm text-inverse-muted">{r.how}</span>
                  </Reveal>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Developers */}
        <section id="developers" className="mx-auto grid max-w-7xl scroll-mt-20 gap-12 px-5 pt-24 sm:px-8 lg:grid-cols-[1fr_1.15fr] lg:items-center lg:pt-32">
          <Reveal>
            <p className="eyebrow">For developers</p>
            <h2 className="font-display mt-6 text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.98]">
              Same tools, <em>any assistant.</em>
            </h2>
            <p className="mt-6 max-w-md leading-relaxed text-ink-2">
              Twiggy is also a remote MCP server. Create a token in Settings, connect Claude, Cursor or any MCP client, and it gets the same tools with
              the same guardrails Genie uses.
            </p>
            <ul className="mt-7 flex max-w-lg flex-wrap gap-1.5">
              {TOOLS.map((t) => (
                <li key={t} className="rounded-md border border-border px-2 py-1 font-mono text-[11px] text-ink-2">{t}</li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={120}>
            <div className="overflow-hidden rounded-[24px] bg-inverse text-inverse-fg shadow-lift">
              <div className="flex items-center justify-between border-b border-inverse-border px-5 py-3">
                <span className="font-mono text-[11px] text-inverse-muted">Claude Code</span>
                <CopyButton text={command.replace(/\\\n\s*/g, "")} className="text-inverse-muted hover:bg-inverse-fg/10 hover:text-inverse-fg" />
              </div>
              <pre className="overflow-x-auto p-6 font-mono text-[13px] leading-7">
                <span className="text-inverse-muted">$ </span>
                {command}
                <span className="ml-1 inline-block h-4 w-2 translate-y-0.5 animate-pulse bg-accent" />
              </pre>
            </div>
          </Reveal>
        </section>

        {/* Closing call to action */}
        <section className="mx-auto max-w-7xl px-5 pb-10 pt-32 text-center sm:px-8 lg:pt-40">
          <Reveal>
            <h2 className="font-display text-[clamp(3rem,9vw,8rem)] leading-[0.9]">Hungry yet?</h2>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
              <DemoButton className="btn btn-accent px-7 py-4 text-base" label="Talk to Genie" />
              <Link href="/signup" className="link link-under font-medium">or create an account</Link>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="relative z-10 mt-16 border-t border-border">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3 py-6 text-xs text-muted">
            <span className="flex items-center gap-1.5"><Icon.Shield width={14} height={14} /> Safety rules are enforced in code, on the server.</span>
            <span>A demo: orders are simulated and nothing is delivered.</span>
          </div>
          <Reveal>
            <p className="font-display select-none text-center text-[clamp(6rem,27vw,24rem)] leading-[0.8] pb-[0.2em] tracking-[-0.04em] text-foreground" aria-hidden>
              twiggy
            </p>
          </Reveal>
        </div>
      </footer>
    </div>
  );
}
