import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { DemoButton } from "@/components/auth-forms";
import { GenieAvatar, Icon, Logo } from "@/components/brand";

export const dynamic = "force-dynamic";

const FEATURES = [
  { icon: "🛡️", title: "Safe by design", text: "Your allergies, diet and budget are checked by the server on every search, cart change and order. Not just by the AI." },
  { icon: "🗣️", title: "Talk like you talk", text: "English, Hinglish or voice. “Kuch spicy chahiye, ₹250 ke andar” works just as well." },
  { icon: "✅", title: "Nothing without your yes", text: "Genie always shows the cart and total first. Bigger orders need a second OK." },
  { icon: "🔌", title: "Works in any assistant", text: "The same tools run over MCP, so Claude, Cursor and others can order safely too." },
];

const STEPS = [
  { n: "1", title: "Say what you feel like", text: "A dish, a mood, a budget, how fast. Or just “my usual”." },
  { n: "2", title: "Genie finds and checks", text: "It searches 120 restaurants, skips anything unsafe for you, and fills the cart." },
  { n: "3", title: "Say yes, track it live", text: "Confirm the summary and watch your order go from kitchen to door." },
];

/** A static preview of a Genie conversation for the hero. */
function SampleChat() {
  return (
    <div className="card relative w-full max-w-md overflow-hidden p-0 shadow-[var(--shadow-lg)]">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <GenieAvatar />
        <div className="leading-tight">
          <p className="text-sm font-semibold">Genie</p>
          <p className="text-xs text-ok">● online</p>
        </div>
        <span className="chip ml-auto text-[11px]">🌱 Veg · no peanuts</span>
      </div>
      <div className="space-y-3 bg-surface-2/60 p-4 text-sm">
        <div className="flex justify-end">
          <p className="bg-brand max-w-[80%] rounded-2xl rounded-br-md px-3.5 py-2 text-white">Something spicy under ₹300, in 30 min 🌶️</p>
        </div>
        <div className="flex gap-2">
          <GenieAvatar />
          <div className="min-w-0 flex-1 space-y-2">
            <ul className="space-y-1 rounded-xl border border-border bg-surface px-3 py-2 text-xs">
              <li className="flex gap-2"><span className="text-ok">✓</span> Searched 18 restaurants near Indiranagar</li>
              <li className="flex gap-2"><span className="text-warn">🛡</span> Skipped 3 dishes with peanuts</li>
              <li className="flex gap-2"><span className="text-ok">✓</span> Added Paneer Tikka to your cart</li>
            </ul>
            <div className="rounded-xl border border-accent/40 bg-surface p-3">
              <div className="flex items-center justify-between">
                <p className="font-semibold">Spice Route</p>
                <span className="chip border-accent/40 text-[11px] text-accent">25 min</span>
              </div>
              <div className="mt-1 flex justify-between text-muted"><span>1 × Paneer Tikka · 🌶️🌶️🌶️</span><span className="text-foreground">₹249</span></div>
              <div className="mt-2.5 flex gap-2">
                <span className="btn btn-primary px-3 py-1.5 text-xs">Yes, place the order</span>
                <span className="btn btn-ghost px-3 py-1.5 text-xs">Change</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default async function Home() {
  if (await currentUser()) redirect("/chat");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const mcpUrl = `${process.env.APP_URL?.replace(/\/$/, "") || `${proto}://${host}`}/mcp`;

  return (
    <div className="bg-glow min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/login" className="btn btn-quiet">Log in</Link>
          <Link href="/signup" className="btn btn-ghost">Sign up</Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="grid items-center gap-10 py-10 lg:grid-cols-[1.1fr_1fr] lg:py-16">
          <div className="animate-rise">
            <span className="chip border-accent/30 bg-accent-soft text-accent">✨ AI food ordering · English &amp; Hinglish</span>
            <h1 className="font-display mt-4 text-4xl font-extrabold leading-[1.05] sm:text-6xl">
              Hungry? <br className="hidden sm:block" />
              <span className="text-brand">Just tell Genie.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted">
              Say what you&rsquo;re craving, in your own words. Genie finds it across 120 restaurants, checks it against your diet and allergies, and
              orders only when you say yes.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <DemoButton />
              <Link href="/signup" className="btn btn-ghost px-5 py-3 text-base">Create an account</Link>
            </div>
            <p className="mt-3 text-sm text-muted">The demo signs you in as a vegetarian with a peanut allergy in Bengaluru. No sign-up needed.</p>
          </div>
          <div className="relative flex justify-center lg:justify-end">
            <span className="animate-float absolute z-10 -left-2 top-6 hidden text-5xl sm:block" style={{ ["--r" as string]: "-12deg" }} aria-hidden>🍛</span>
            <span className="animate-float absolute z-10 -bottom-4 right-2 hidden text-4xl [animation-delay:1.2s] sm:block" style={{ ["--r" as string]: "10deg" }} aria-hidden>🌶️</span>
            <span className="animate-float absolute z-10 -top-4 right-16 hidden text-4xl [animation-delay:2.4s] sm:block" aria-hidden>🥘</span>
            <SampleChat />
          </div>
        </section>

        <section className="grid gap-4 pb-12 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="card p-5">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-2xl" aria-hidden>{f.icon}</span>
              <p className="font-display mt-4 text-lg font-bold">{f.title}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
            </div>
          ))}
        </section>

        <section className="pb-12">
          <h2 className="font-display text-center text-3xl font-extrabold">How it works</h2>
          <ol className="mt-6 grid gap-4 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="card flex gap-4 p-5">
                <span className="bg-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold text-white">{s.n}</span>
                <div>
                  <p className="font-semibold">{s.title}</p>
                  <p className="mt-1 text-sm text-muted">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="card mb-12 grid items-center gap-6 p-6 md:grid-cols-[1fr_1.1fr] md:p-8">
          <div>
            <span className="chip">🔌 For developers</span>
            <h2 className="font-display mt-3 text-2xl font-extrabold">Bring Twiggy into your own AI assistant</h2>
            <p className="mt-2 text-sm text-muted">
              Twiggy is a remote MCP server. Create a token in Settings, add the endpoint to Claude Desktop, Cursor or Claude Code, and order with the
              same safety rules.
            </p>
          </div>
          <pre className="overflow-x-auto rounded-2xl border border-border bg-[#1e1915] p-4 font-mono dark:bg-[#0d0a08] text-xs leading-relaxed text-[#f6efe8]">
{`claude mcp add --transport http twiggy \\
  ${mcpUrl} \\
  --header "Authorization: Bearer twg_..."`}
          </pre>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-xs text-muted sm:px-6">
          <span className="flex items-center gap-1.5"><Icon.Shield width={14} height={14} /> Safety rules are enforced in code, on the server.</span>
          <span>Twiggy is a demo: orders are simulated and nothing is delivered.</span>
        </div>
      </footer>
    </div>
  );
}
