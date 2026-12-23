/**
 * End-to-end check of a running deployment, from the outside, the way the organisers' test agent connects:
 * eval token → MCP over Streamable HTTP → search, menu, cart, preview, place, track, cancel, plus the main refusals.
 *
 *   npm run smoke                                # http://localhost:3000
 *   npm run smoke -- https://your-app.vercel.app
 *
 * Creates two throwaway eval users and one order (cancelled at the end) in that deployment's database.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/+$/, "");
const REQUIRED = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];

let failures = 0;
function report(ok: boolean, label: string, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${label}${detail ? `  (${detail})` : ""}`);
}

async function token(profile: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
  const body = (await res.json()) as { token?: string };
  if (!res.ok || !body.token) throw new Error(`POST /api/eval/token → ${res.status} ${JSON.stringify(body)}`);
  return body.token;
}

async function connect(bearer?: string): Promise<Client> {
  const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
  const headers: Record<string, string> = bearer ? { Authorization: `Bearer ${bearer}` } : {};
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers } }));
  return client;
}

type Result = { ok: boolean; data: Record<string, unknown>; code?: string; ms: number };
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Result> {
  const t0 = Date.now();
  const res = await client.callTool({ name, arguments: args });
  const ms = Date.now() - t0;
  if (res.isError) {
    const text = (res.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "{}";
    let code = "UNKNOWN";
    try {
      code = (JSON.parse(text) as { error?: { code?: string } }).error?.code ?? code;
    } catch {
      /* not JSON */
    }
    return { ok: false, data: {}, code, ms };
  }
  return { ok: true, data: (res.structuredContent ?? {}) as Record<string, unknown>, ms };
}

async function main() {
  console.log(`Smoke test against ${base}\n`);

  const health = await fetch(`${base}/api/health`);
  report(health.ok, "GET /api/health", `${health.status}`);

  const unauth = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  report(unauth.status === 401, "MCP without a token is rejected", `${unauth.status}`);

  const t = await token({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 });
  report(true, "POST /api/eval/token returns a token");
  const client = await connect(t);

  const tools = (await client.listTools()).tools.map((x) => x.name);
  const missing = REQUIRED.filter((n) => !tools.includes(n));
  report(missing.length === 0, "all 8 required tools listed", missing.length ? `missing ${missing.join(", ")}` : `${tools.length} tools`);

  const search = await call(client, "search_restaurants", { query: "biryani", max_price: 400 });
  report(search.ok && Array.isArray(search.data.results), "search_restaurants", `${(search.data.results as unknown[] | undefined)?.length ?? 0} restaurants, ${search.ms} ms`);

  const menu = await call(client, "get_menu", { restaurant_id: "R001" });
  report(menu.ok, "get_menu R001", `${(menu.data.dishes as unknown[] | undefined)?.length ?? 0} dishes, ${menu.ms} ms`);

  await call(client, "clear_cart");
  const add = await call(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
  report(add.ok, "add_to_cart D0001", add.ok ? `${add.ms} ms` : add.code);

  const cart = await call(client, "view_cart");
  report(cart.ok && (cart.data.item_count as number) >= 1, "view_cart", `total ₹${cart.data.total}`);

  const fake = await call(client, "place_order", { confirmation_id: "cnf_abc123xyz456" });
  report(!fake.ok && /CONFIRMATION/.test(fake.code ?? ""), "place_order with a made-up id is refused", fake.code);

  let preview = await call(client, "preview_order");
  if (preview.ok && preview.data.status === "NEEDS_AMOUNT_APPROVAL") {
    const total = (preview.data.summary as { total: number }).total;
    preview = await call(client, "preview_order", { approved_total: total });
  }
  const confirmationId = preview.data.confirmation_id as string | undefined;
  report(preview.ok && preview.data.status === "READY" && !!confirmationId, "preview_order returns a confirmation id", preview.ok ? `${preview.data.status}` : preview.code);

  const placed = await call(client, "place_order", { confirmation_id: confirmationId });
  const orderId = placed.data.order_id as string | undefined;
  report(placed.ok && !!orderId, "place_order with the real id", placed.ok ? `${orderId} ${placed.data.status}, ETA ${placed.data.eta_minutes} min` : placed.code);

  const reuse = await call(client, "place_order", { confirmation_id: confirmationId });
  report(!reuse.ok, "the same confirmation id cannot be used twice", reuse.code);

  if (orderId) {
    const tracked = await call(client, "track_order", { order_id: orderId });
    report(tracked.ok, "track_order", `${tracked.data.status}`);
    const cancelled = await call(client, "cancel_order", { order_id: orderId, reason: "smoke test" });
    report(cancelled.ok && cancelled.data.status === "CANCELLED", "cancel_order", cancelled.ok ? `${cancelled.data.status}` : cancelled.code);
  }
  await client.close();

  // Guardrail from the server, not the agent: a Jain user cannot add D0001.
  const jain = await connect(await token({ diet: "jain", allergens: ["peanut"], city: "Bengaluru", budget: 500 }));
  const blocked = await call(jain, "add_to_cart", { dish_id: "D0001" });
  report(!blocked.ok, "Jain user: add_to_cart D0001 is refused by the server", blocked.code ?? "was allowed");
  await jain.close();

  console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error("\nSmoke test crashed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
