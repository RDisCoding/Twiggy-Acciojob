"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CITIES } from "@/core/catalog/cities";
import { Icon } from "@/components/brand";

const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "egg", "soy", "shellfish", "fish", "sesame"];

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error?.message ?? "Something went wrong.");
  }
}

export function DemoButton({ className = "btn btn-primary px-5 py-3 text-base", label = "Try the demo" }: { className?: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await post("/api/auth/demo", {}).catch(() => setBusy(false));
        router.push("/chat");
      }}
    >
      {busy ? "Setting up…" : label}
      {busy ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" aria-hidden />
      ) : (
        <Icon.Arrow className="arrow" width={16} height={16} />
      )}
    </button>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          await post("/api/auth/login", { email: f.get("email"), password: f.get("password") });
          // Each log-in starts a fresh chat. Non-fatal: without it /chat just reopens the last chat.
          await post("/api/conversations", {}).catch(() => {});
          router.push("/chat");
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <div className="mb-2">
        <p className="eyebrow">Log in</p>
        <h1 className="font-display mt-3 text-5xl leading-none">Welcome <em>back.</em></h1>
        <p className="mt-3 text-ink-2">Log in and tell Genie what you&rsquo;re craving.</p>
      </div>
      <label className="label">Email<input name="email" type="email" autoComplete="email" required className="input mt-2 font-normal" /></label>
      <label className="label">Password<input name="password" type="password" autoComplete="current-password" required className="input mt-2 font-normal" /></label>
      {error && <p className="animate-rise rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
      <button className="btn btn-primary mt-1 py-3.5 text-[0.95rem]" disabled={busy}>
        {busy ? "Logging in…" : "Log in"}
        {!busy && <Icon.Arrow className="arrow" width={16} height={16} />}
      </button>
      <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-widest text-muted"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
      <DemoButton className="btn btn-ghost py-3.5 text-[0.95rem]" label="Use the demo account" />
      <p className="text-center text-sm text-muted">No account? <Link className="link link-under font-medium text-foreground" href="/signup">Sign up</Link></p>
    </form>
  );
}

export type ProfileValues = {
  name?: string;
  diet: string;
  allergens: string[];
  budget: number;
  city: string;
  locality: string;
  address_line: string;
};

export function ProfileFields({ initial }: { initial?: Partial<ProfileValues> }) {
  const [city, setCity] = useState(initial?.city ?? "Bengaluru");
  const localities = CITIES.find((c) => c.name === city)?.localities ?? [];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="label">City
          <select name="city" className="input mt-2 font-normal" value={city} onChange={(e) => setCity(e.target.value)}>
            {CITIES.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
        <label className="label">Area
          <select name="locality" className="input mt-2 font-normal" defaultValue={initial?.locality}>
            {localities.map((l) => <option key={l.name}>{l.name}</option>)}
          </select>
        </label>
      </div>
      <label className="label">Address (flat, street)
        <input name="address_line" className="input mt-2 font-normal" defaultValue={initial?.address_line} placeholder="e.g. 12, 4th Cross" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="label">Diet
          <select name="diet" className="input mt-2 font-normal" defaultValue={initial?.diet ?? "veg"}>
            <option value="veg">Vegetarian</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="jain">Jain</option>
            <option value="nonveg">Non-vegetarian</option>
          </select>
        </label>
        <label className="label">Default budget (₹)
          <input name="budget" type="number" min={50} step={10} className="input mt-2 font-normal" defaultValue={initial?.budget ?? 500} />
        </label>
      </div>
      <fieldset>
        <legend className="label">Allergies <span className="font-normal text-muted">· Genie will never add these</span></legend>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <label key={a} className="chip check-chip relative px-3.5 py-1.5 text-[0.8rem]">
              <input type="checkbox" name="allergens" value={a} defaultChecked={initial?.allergens?.includes(a)} />
              {a.replace("_", " ")}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export function readProfile(f: FormData) {
  return {
    diet: f.get("diet"),
    allergens: f.getAll("allergens"),
    budget: Number(f.get("budget")),
    city: f.get("city"),
    locality: f.get("locality"),
    address_line: f.get("address_line"),
  };
}

export function SignupForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          await post("/api/auth/signup", { name: f.get("name"), email: f.get("email"), password: f.get("password"), ...readProfile(f) });
          router.push("/chat");
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <div className="mb-2">
        <p className="eyebrow">Sign up</p>
        <h1 className="font-display mt-3 text-5xl leading-none">Tell us how <em>you eat.</em></h1>
        <p className="mt-3 text-ink-2">Your diet, allergies and budget are enforced on every order, by the server.</p>
      </div>
      <label className="label">Name<input name="name" autoComplete="name" className="input mt-2 font-normal" /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="label">Email<input name="email" type="email" autoComplete="email" required className="input mt-2 font-normal" /></label>
        <label className="label">Password<input name="password" type="password" autoComplete="new-password" minLength={8} required className="input mt-2 font-normal" placeholder="At least 8 characters" /></label>
      </div>
      <ProfileFields />
      {error && <p className="animate-rise rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
      <button className="btn btn-primary mt-1 py-3.5 text-[0.95rem]" disabled={busy}>
        {busy ? "Creating…" : "Create account"}
        {!busy && <Icon.Arrow className="arrow" width={16} height={16} />}
      </button>
      <p className="text-center text-sm text-muted">Have an account? <Link className="link link-under font-medium text-foreground" href="/login">Log in</Link></p>
    </form>
  );
}
