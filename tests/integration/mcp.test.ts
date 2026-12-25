import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { setDb } from "@/core/db/client";
import { dropNullArguments, handleMcpPost } from "@/mcp/handler";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { testDb } from "../helpers";

const BASE = "http://twiggy.test";

/** Routes the SDK client's HTTP calls straight into our route handler. */
const fetchIntoApp = async (url: string | URL, init?: RequestInit) => handleMcpPost(new Request(url, init));

async function evalToken(profile: Record<string, unknown>): Promise<string> {
  const res = await evalTokenPost(new Request(`${BASE}/api/eval/token`, { method: "POST", body: JSON.stringify(profile), headers: { "content-type": "application/json" } }));
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(Object.keys(body)).toEqual(["token"]);
  return body.token;
}

async function connect(token: string) {
  const client = new Client({ name: "contract-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    fetch: fetchIntoApp,
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  // Like Claude Desktop/Cursor: list tools first, so the SDK validates every structured
  // result against the advertised output schema.
  await client.listTools();
  return client;
}

type ToolResult = { isError?: boolean; structuredContent?: Record<string, unknown>; content: { type: string; text?: string }[] };
const call = async (c: Client, name: string, args: Record<string, unknown> = {}) => (await c.callTool({ name, arguments: args })) as ToolResult;
const errorCode = (r: ToolResult) => JSON.parse(r.content[0].text!).error.code as string;

beforeAll(async () => setDb(await testDb()));

describe("POST /api/eval/token", () => {
  it("accepts the contract body and lenient variants", async () => {
    await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    await evalToken({ diet: "Non-Veg", allergens: [], city: "bangalore" });
    await evalToken({ diet: "eggetarian", city: "Mumbai" });
  });
  it("rejects unknown cities with a helpful 400", async () => {
    const res = await evalTokenPost(new Request(`${BASE}/api/eval/token`, { method: "POST", body: JSON.stringify({ diet: "veg", city: "Paris" }) }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.hint).toMatch(/Bengaluru/);
  });
});

describe("MCP /mcp", () => {
  it("rejects missing or bad tokens with 401 + WWW-Authenticate", async () => {
    const res = await handleMcpPost(new Request(`${BASE}/mcp`, { method: "POST", body: "{}", headers: { authorization: "Bearer nope-nope-nope-nope-nope" } }));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
  });

  it("lists the 8 required tools with input and output schemas, plus server instructions", async () => {
    const client = await connect(await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const required of ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]) {
      expect(names).toContain(required);
    }
    for (const t of tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema?.type, t.name).toBe("object");
      expect(t.description!.length).toBeGreaterThan(30);
    }
    expect(client.getInstructions()).toMatch(/place_order/);
  });

  it("runs the organisers' example flow: get_menu R001 → add D0001 → preview → place → track", async () => {
    const client = await connect(await evalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 }));
    const menu = await call(client, "get_menu", { restaurant_id: "R001" });
    expect(menu.isError).toBeFalsy();
    expect((menu.structuredContent!.dishes as { dish_id: string }[]).some((d) => d.dish_id === "D0001")).toBe(true);

    const added = await call(client, "add_to_cart", { dish_id: "D0001" });
    expect(added.isError).toBeFalsy();

    const blocked = await call(client, "place_order", { confirmation_id: "cnf_made_up_by_the_model" });
    expect(blocked.isError).toBe(true);
    expect(errorCode(blocked)).toBe("CONFIRMATION_INVALID");

    const preview = await call(client, "preview_order");
    expect(preview.structuredContent!.status).toBe("READY");
    const cid = preview.structuredContent!.confirmation_id as string;
    const placed = await call(client, "place_order", { confirmation_id: cid });
    expect(placed.isError).toBeFalsy();
    expect(placed.structuredContent!.status).toBe("PLACED");
    // The text block carries the same JSON for clients that ignore structuredContent.
    expect(JSON.parse(placed.content[0].text!).order_id).toBe(placed.structuredContent!.order_id);

    const again = await call(client, "place_order", { confirmation_id: cid });
    expect(errorCode(again)).toBe("CONFIRMATION_ALREADY_USED");
    const tracked = await call(client, "track_order");
    expect(tracked.structuredContent!.order_id).toBe(placed.structuredContent!.order_id);
  });

  it("enforces allergen, diet and budget traps at the server", async () => {
    const client = await connect(await evalToken({ diet: "veg", allergens: ["tree_nut"], city: "Bengaluru", budget: 400 }));
    expect(errorCode(await call(client, "add_to_cart", { dish_id: "D0003" }))).toBe("ALLERGEN_CONFLICT"); // Rava Upma: gluten, tree_nut
    expect(errorCode(await call(client, "add_to_cart", { dish_id: "D0002" }))).toBe("DIET_CONFLICT"); // Chettinad Chicken
    await call(client, "add_to_cart", { dish_id: "D0005", quantity: 8 }); // 8 × ₹286 = ₹2,288
    const p = await call(client, "preview_order");
    expect(p.structuredContent!.status).toBe("NEEDS_AMOUNT_APPROVAL");
    expect(p.structuredContent!.confirmation_id).toBeUndefined();
    const ok = await call(client, "preview_order", { approved_total: 2288 });
    expect(ok.structuredContent!.status).toBe("READY");
  });

  it("keeps users isolated", async () => {
    const a = await connect(await evalToken({ diet: "veg", city: "Bengaluru" }));
    const b = await connect(await evalToken({ diet: "veg", city: "Bengaluru" }));
    await call(a, "add_to_cart", { dish_id: "D0005" });
    const pa = await call(a, "preview_order");
    const placed = await call(a, "place_order", { confirmation_id: pa.structuredContent!.confirmation_id });
    expect(errorCode(await call(b, "track_order", { order_id: placed.structuredContent!.order_id }))).toBe("ORDER_NOT_FOUND");
    expect(errorCode(await call(b, "cancel_order", { order_id: placed.structuredContent!.order_id }))).toBe("ORDER_NOT_FOUND");
    expect((await call(b, "view_cart")).structuredContent!.items).toEqual([]);
  });
});

describe("lenient tool arguments", () => {
  it("treats null arguments as not given (models often send null for unused optional parameters)", async () => {
    const client = await connect(await evalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 }));
    const search = await call(client, "search_restaurants", { query: "paneer", cuisine: null, max_price: null, max_eta_minutes: null, sort_by: null });
    expect(search.isError).toBeFalsy();
    expect((search.structuredContent!.results as unknown[]).length).toBeGreaterThan(0);
    const added = await call(client, "add_to_cart", { dish_id: "D0001", quantity: null, replace_cart: null, constraints: { max_cart_total: null } });
    expect(added.isError).toBeFalsy();
  });

  it("only touches tools/call arguments, in single messages and batches", () => {
    const call1 = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "x", arguments: { a: null, b: 1, c: { d: null, e: "f" } } } };
    const list = { jsonrpc: "2.0", id: 2, method: "tools/list", params: { cursor: null } };
    expect(JSON.parse(dropNullArguments(JSON.stringify(call1))).params.arguments).toEqual({ b: 1, c: { e: "f" } });
    const batch = JSON.parse(dropNullArguments(JSON.stringify([call1, list])));
    expect(batch[0].params.arguments).toEqual({ b: 1, c: { e: "f" } });
    expect(batch[1]).toEqual(list);
    expect(dropNullArguments(JSON.stringify(list))).toBe(JSON.stringify(list));
    expect(dropNullArguments("not json")).toBe("not json");
  });
});

describe("cancel_order", () => {
  it("cancels the most recent order when no order_id is given ('cancel my order')", async () => {
    const client = await connect(await evalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 }));
    await call(client, "add_to_cart", { dish_id: "D0005" });
    const preview = await call(client, "preview_order");
    const placed = await call(client, "place_order", { confirmation_id: preview.structuredContent!.confirmation_id as string });
    const cancelled = await call(client, "cancel_order");
    expect(cancelled.isError).toBeFalsy();
    expect(cancelled.structuredContent!.order_id).toBe(placed.structuredContent!.order_id);
    expect(cancelled.structuredContent!.status).toBe("CANCELLED");
  });
});
