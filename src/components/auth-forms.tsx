"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CITIES } from "@/core/catalog/cities";

const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "egg", "soy", "shellfish", "fish", "sesame"];

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error?.message ?? "Something went wrong.");
  }
}

export function DemoButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn btn-primary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await post("/api/auth/demo", {}).catch(() => setBusy(false));
        router.push("/chat");
      }}
    >
      {busy ? "Setting up…" : "Try the demo (veg, peanut allergy, Bengaluru)"}
    </button>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="card flex flex-col gap-3 p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          await post("/api/auth/login", { email: f.get("email"), password: f.get("password") });
          router.push("/chat");
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <h1 className="text-2xl font-bold">Log in</h1>
      <label className="text-sm font-medium">Email<input name="email" type="email" required className="input mt-1" /></label>
      <label className="text-sm font-medium">Password<input name="password" type="password" required className="input mt-1" /></label>
      {error && <p className="text-sm text-danger">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
      <p className="text-sm text-muted">No account? <Link className="text-accent underline" href="/signup">Sign up</Link></p>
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
        <label className="text-sm font-medium">City
          <select name="city" className="input mt-1" value={city} onChange={(e) => setCity(e.target.value)}>
            {CITIES.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Area
          <select name="locality" className="input mt-1" defaultValue={initial?.locality}>
            {localities.map((l) => <option key={l.name}>{l.name}</option>)}
          </select>
        </label>
      </div>
      <label className="text-sm font-medium">Address (flat, street)
        <input name="address_line" className="input mt-1" defaultValue={initial?.address_line} placeholder="e.g. 12, 4th Cross" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Diet
          <select name="diet" className="input mt-1" defaultValue={initial?.diet ?? "veg"}>
            <option value="veg">Vegetarian</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="jain">Jain</option>
            <option value="nonveg">Non-vegetarian</option>
          </select>
        </label>
        <label className="text-sm font-medium">Default budget (₹)
          <input name="budget" type="number" min={50} step={10} className="input mt-1" defaultValue={initial?.budget ?? 500} />
        </label>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Allergies</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <label key={a} className="chip cursor-pointer">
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
      className="card flex flex-col gap-3 p-6"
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
      <h1 className="text-2xl font-bold">Create your account</h1>
      <label className="text-sm font-medium">Name<input name="name" className="input mt-1" /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Email<input name="email" type="email" required className="input mt-1" /></label>
        <label className="text-sm font-medium">Password<input name="password" type="password" minLength={8} required className="input mt-1" /></label>
      </div>
      <ProfileFields />
      {error && <p className="text-sm text-danger">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Sign up"}</button>
      <p className="text-sm text-muted">Have an account? <Link className="text-accent underline" href="/login">Log in</Link></p>
    </form>
  );
}
