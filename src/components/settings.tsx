"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ProfileFields, readProfile, type ProfileValues } from "./auth-forms";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "Request failed.");
  return data;
}

export function ProfileForm({ initial }: { initial: ProfileValues & { name: string } }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="card flex flex-col gap-4 p-5 sm:p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setMsg(null);
        try {
          await call("/api/me", "PUT", { name: f.get("name"), ...readProfile(f) });
          setMsg({ ok: true, text: "Saved. Genie will use these from your next message." });
          router.refresh();
        } catch (err) {
          setMsg({ ok: false, text: (err as Error).message });
        } finally {
          setBusy(false);
        }
      }}
    >
      <div>
        <h2 className="font-display text-xl font-bold">👤 Profile</h2>
        <p className="mt-0.5 text-sm text-muted">Genie and every MCP client follow these on each search, cart change and order.</p>
      </div>
      <label className="label">Name<input name="name" className="input mt-1.5 font-normal" defaultValue={initial.name} /></label>
      <ProfileFields initial={initial} />
      {msg && <p className={`rounded-xl px-3 py-2 text-sm ${msg.ok ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger"}`}>{msg.text}</p>}
      <button className="btn btn-primary self-start px-5" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
    </form>
  );
}

type TokenRow = { id: string; prefix: string; label: string; createdAt: string; lastUsedAt: string | null; expiresAt: string | null };

function Snippet({ title, code }: { title: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">{title}</p>
        <button
          type="button"
          className="btn btn-quiet px-2 py-1 text-xs text-accent"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="mt-1.5 overflow-x-auto rounded-xl border border-border bg-[#1e1915] p-3.5 font-mono dark:bg-[#0d0a08] text-xs leading-relaxed text-[#f6efe8]">{code}</pre>
    </div>
  );
}

export function McpTokens({ baseUrl }: { baseUrl: string }) {
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [label, setLabel] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState("");
  const mcpUrl = `${baseUrl}/mcp`;

  const load = () => call("/api/tokens", "GET").then((d) => setTokens(d.tokens)).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const token = fresh ?? "twg_YOUR_TOKEN";
  return (
    <section className="card flex flex-col gap-4 p-5 sm:p-6">
      <div>
        <h2 className="font-display text-xl font-bold">🔌 Use Twiggy from Claude, Cursor or any MCP client</h2>
        <p className="mt-1 text-sm text-muted">
          Create a personal token and add Twiggy as a remote MCP server at <code className="break-all rounded bg-surface-2 px-1 font-mono">{mcpUrl}</code>. The same safety rules (your diet,
          allergies, budget, and a confirmation before every order) apply there too.
        </p>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          try {
            const d = await call("/api/tokens", "POST", { label: label || "MCP client" });
            setFresh(d.token);
            setLabel("");
            load();
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <input className="input min-w-0 flex-1 sm:max-w-xs" placeholder="Label, e.g. Claude Desktop" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="btn btn-primary">Create token</button>
      </form>
      {fresh && (
        <div className="rounded-xl border border-ok/40 bg-ok-soft p-3 text-sm">
          <p className="font-semibold text-ok">Copy your token now. It won&rsquo;t be shown again.</p>
          <code className="mt-1 block break-all font-mono text-xs">{fresh}</code>
        </div>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      {tokens.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border text-sm">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
              <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs">{t.prefix}…</span>
              <span className="min-w-0 flex-1 truncate">{t.label || "MCP client"}</span>
              <span className="text-xs text-muted">{t.lastUsedAt ? `used ${new Date(t.lastUsedAt).toLocaleString("en-IN")}` : "never used"}</span>
              <button
                className="btn btn-danger px-2.5 py-1 text-xs"
                onClick={async () => {
                  await call(`/api/tokens/${t.id}`, "DELETE").catch((e) => setError(e.message));
                  load();
                }}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-3">
        <Snippet
          title="Claude Desktop (claude_desktop_config.json)"
          code={JSON.stringify(
            {
              mcpServers: {
                twiggy: {
                  command: "npx",
                  args: ["-y", "mcp-remote", mcpUrl, "--header", "Authorization:${TWIGGY_AUTH}"],
                  env: { TWIGGY_AUTH: `Bearer ${token}` },
                },
              },
            },
            null,
            2,
          )}
        />
        <Snippet
          title="Cursor (~/.cursor/mcp.json)"
          code={JSON.stringify({ mcpServers: { twiggy: { url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)}
        />
        <Snippet title="Claude Code" code={`claude mcp add --transport http twiggy ${mcpUrl} --header "Authorization: Bearer ${token}"`} />
        <Snippet title="MCP Inspector" code={`npx @modelcontextprotocol/inspector\n# Transport: Streamable HTTP · URL: ${mcpUrl}\n# Header: Authorization: Bearer ${token}`} />
      </div>
    </section>
  );
}
