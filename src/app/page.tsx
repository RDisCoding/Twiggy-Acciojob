import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { DemoButton } from "@/components/auth-forms";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (await currentUser()) redirect("/chat");
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-8 px-4 py-12">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-accent">Twiggy</p>
        <h1 className="mt-2 text-4xl font-bold leading-tight">Order food by just saying what you want.</h1>
        <p className="mt-3 text-lg text-muted">
          &ldquo;Something spicy under ₹300 that arrives in 30 minutes, no peanuts, I&rsquo;m vegetarian.&rdquo; Genie finds it, checks it
          against your diet and allergies, shows you the cart, and orders only when you say yes.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <DemoButton />
        <Link href="/signup" className="btn btn-ghost">Create an account</Link>
        <Link href="/login" className="btn btn-ghost">Log in</Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["Safe by design", "Allergen, diet and budget rules are enforced on the server, not just in the prompt."],
          ["Works in any assistant", "The same tools are exposed over MCP for Claude, Cursor and others."],
          ["You stay in control", "Every order needs a preview and your explicit yes."],
        ].map(([t, d]) => (
          <div key={t} className="card p-4">
            <p className="font-semibold">{t}</p>
            <p className="mt-1 text-sm text-muted">{d}</p>
          </div>
        ))}
      </div>
    </main>
  );
}
