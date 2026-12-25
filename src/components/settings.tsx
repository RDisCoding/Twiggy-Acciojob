"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ProfileFields, readProfile, type ProfileValues } from "./auth-forms";
import { CopyButton } from "./copy-button";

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
      className="flex flex-col gap-5"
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
      <label className="label">Name<input name="name" className="input mt-2 font-normal" defaultValue={initial.name} /></label>
      <ProfileFields initial={initial} />
      {msg && <p className={`animate-rise rounded-xl px-3.5 py-2.5 text-sm ${msg.ok ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger"}`}>{msg.text}</p>}
      <button className="btn btn-primary self-start px-6 py-3" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
    </form>
  );
}

type TokenRow = { id: string; prefix: string; label: string; createdAt: string; lastUsedAt: string | null; expiresAt: string | null };

function Snippet({ title, code }: { title: string; code: string }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-inverse text-inverse-fg">
      <div className="flex items-center justify-between border-b border-inverse-border py-2 pl-4 pr-2">
        <p className="font-mono text-[11px] text-inverse-muted">{title}</p>
        <CopyButton text={code} className="text-inverse-muted hover:bg-inverse-fg/10 hover:text-inverse-fg" />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed">{code}</pre>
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
    <div className="flex flex-col gap-5">
      <p className="text-sm leading-relaxed text-ink-2">
        Create a personal token and add Twiggy as a remote MCP server at <code className="break-all rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[0.85em]">{mcpUrl}</code>. The same safety rules (your diet,
        allergies, budget, and a confirmation before every order) apply there too.
      </p>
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
        <div className="animate-rise rounded-2xl border border-ok/40 bg-ok-soft p-4 text-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium text-ok">Copy your token now. It won&rsquo;t be shown again.</p>
            <CopyButton text={fresh} className="text-ok hover:bg-ok/10" />
          </div>
          <code className="mt-2 block break-all font-mono text-xs">{fresh}</code>
        </div>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      {tokens.length > 0 && (
        <ul className="divide-y divide-border rounded-2xl border border-border text-sm">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs">{t.prefix}…</span>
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
    </div>
  );
}
