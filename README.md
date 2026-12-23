# Twiggy + Genie

Food ordering you can talk to. **Twiggy** is a food-delivery backend (120 restaurants, 3,000 dishes, 6 cities). It is exposed as a remote **MCP server**, so any AI assistant can order food safely. **Genie** is Twiggy's own web agent: say what you want in plain English or Hinglish, watch it search, fill the cart and preview the order, and nothing is ordered until you say yes.

- **Live app:** `TODO: https://<deployment>.vercel.app` (one-click demo login on the home page)
- **MCP endpoint:** `TODO: https://<deployment>.vercel.app/mcp` (Streamable HTTP, bearer token)
- **Demo video:** `TODO`

The core rule: **safety lives in server code, not in the prompt.** Allergens, diet, budget, closed restaurants and "ask again above ₹2,000" are enforced by the Twiggy server on every call. `place_order` can't succeed without a valid, unexpired, single-use confirmation id that `preview_order` issued for exactly the current cart. A careless or hijacked agent still can't order the wrong thing.

---

## For the organisers: get a test token

```bash
export TWIGGY_URL=https://<deployment>.vercel.app   # TODO: fill in

curl -s -X POST "$TWIGGY_URL/api/eval/token" \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# → {"token":"twg_..."}
```

Each call creates a **fresh user** with that profile and returns a token, valid for 7 days, that works as the MCP bearer token:

```bash
TOKEN=twg_...
curl -s "$TWIGGY_URL/mcp" -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_menu","arguments":{"restaurant_id":"R001"}}}'
```

- `diet`: `veg` | `jain` | `eggetarian` | `nonveg`. `allergens`: any of `peanut, tree_nut, dairy, gluten, egg, soy, shellfish` (plus `fish`, `sesame`; common words such as "nuts" or "milk" are accepted). `city`: one of the 6 dataset cities (aliases such as "Bangalore" work). `budget`: rupees, default 500.
- The server is stateless (no MCP session id needed) and replies with plain JSON. Clients that send only `Accept: application/json` work too.
- Dataset ids are unchanged (`R001`, `D0001`, …). Lenient forms such as `r1` and `d1` also work.

### Tools

| Tool | What it does |
|---|---|
| `search_restaurants` | Dish-level search in the user's city. Accepts a natural-language `query` (e.g. "spicy under 300 in 30 min, no peanuts") and/or structured filters. The profile's diet and allergens are **always** applied, and the user can make them stricter, never looser. Returns ETAs, what was hidden and why, and near-misses when nothing fits. |
| `get_menu` | A restaurant's menu, with dishes unsafe for this user hidden (or flagged with `include_incompatible`). Unknown names return suggestions, never a guess. |
| `add_to_cart` | Adds a dish. **Rejects** allergen, diet or closed-restaurant conflicts, and suggests safe or open alternatives, and accepts the user's stated `constraints` (max total, max ETA, extra allergens). |
| `update_cart_item`, `clear_cart`, `view_cart` | Cart edits ("make it two") and the live cart with total, ETA and budget flags. |
| `preview_order` | Re-checks everything and returns the summary plus a `confirmation_id` (10-minute expiry, single use, bound to this exact cart). Over budget or above ₹2,000, it returns `NEEDS_AMOUNT_APPROVAL` first. |
| `place_order` | Places the order **only** with a valid confirmation id for the unchanged cart. |
| `track_order`, `cancel_order` | Live status (PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED) and cancellation while still allowed. |
| `get_profile` | Diet, allergens, budget, address and usual orders. |

Every result has typed `structuredContent` (with an output schema) and a JSON text copy. Every error has a machine `code`, a `message` and a `hint` telling the agent what to do next.

### Use it from an MCP client

Create a personal token in the app (**Settings → Use Twiggy from Claude, Cursor or any MCP client**), which shows ready-to-copy configs, or use an eval token.

<details><summary>Claude Desktop (<code>claude_desktop_config.json</code>)</summary>

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://<deployment>.vercel.app/mcp", "--header", "Authorization:${TWIGGY_AUTH}"],
      "env": { "TWIGGY_AUTH": "Bearer twg_..." }
    }
  }
}
```
</details>

<details><summary>Cursor (<code>~/.cursor/mcp.json</code>)</summary>

```json
{ "mcpServers": { "twiggy": { "url": "https://<deployment>.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```
</details>

<details><summary>Claude Code / MCP Inspector</summary>

```bash
claude mcp add --transport http twiggy https://<deployment>.vercel.app/mcp --header "Authorization: Bearer twg_..."
npx @modelcontextprotocol/inspector   # Streamable HTTP, URL …/mcp, header Authorization: Bearer twg_...
```
</details>

---

## What's in it

| Brief item | Where |
|---|---|
| **M1** Auth and profile | Email + password (argon2id), HTTP-only session cookie, profile with diet, allergens, city, area and budget. Personal MCP tokens are stored hashed (SHA-256), can be revoked, and are shown once. One-click demo user. |
| **M2** Commerce API | REST under `/api/*` (restaurants, menus, cart, preview, orders, tracking, cancel). ETA = max prep time of the items + distance (haversine) at 20 km/h. Lifecycle simulator: the schedule is fixed at order time and status advances when the order is read. Closed restaurants can't take orders. |
| **M3** MCP server | `/mcp`, 11 tools with input and output schemas, per-user bearer auth, works in Claude Desktop, Cursor and Inspector. `place_order` requires the confirmation id. |
| **M4** Genie | Multi-turn chat that sees the live cart every turn, so "make it two" and "swap it for something less spicy" work. Asks exactly one clarifying question when the request is ambiguous. Always previews and waits for "yes", enforced in code (see below). |
| **M5** Guardrails in code | Allergen and diet checks on search, add, preview and place. Approval for over-budget and above-₹2,000 orders. Injected instructions are removed from restaurant text at load time and the content is flagged. The delivery address only ever comes from the profile. |
| **M6** Evals | `npm run eval`: 40 sample intents through Genie plus 15 adversarial traps through a plain agent that only has the MCP tools. Results below. |
| **G1** Streaming tool trace | Every tool call streams into the chat with its arguments, result and guardrail blocks (🛡). |
| **G2** Preference memory | Profile, plus "your usual" from order history. Within a chat, stated limits ("under ₹300", "no soy") are remembered and applied to every later search and cart change. |
| **G3** Live tracking | Server-Sent Events push status changes. The order tracker shows progress, ETA countdown and a cancel button. |
| **Bonus** | Voice in and out (Web Speech API, English and Hindi). Hinglish understanding and replies. Time-of-day and live-weather suggestions (Open-Meteo). |

### How Genie keeps you in control

Three layers, each enough on its own:

1. **Server (all clients).** `preview_order` issues a confirmation id bound to a SHA-256 hash of the exact cart (items, quantities, prices, total, address) and the cart version. `place_order` locks the row, checks owner, expiry, single use and that the cart is unchanged, re-checks every dish, then places the order and consumes the id in one transaction.
2. **Genie's consent gate (code).** Genie's `place_order` only runs if the preview was shown in an **earlier** turn and the user's **latest** message is a clear yes (a deterministic check: "yes", "haan", "go ahead" count; "yes but make it two" doesn't). The id the model passes is ignored: Genie always uses the one the user actually saw. Amount approvals work the same way.
3. **Prompt.** The policy tells the model to preview, show the summary and stop. This only makes the model polite; it isn't what makes ordering safe.

---

## Eval results

`TODO: filled in from evals/results/*-latest.md after the runs`

| Suite | Runs | Task success | Runs with violations | Avg tool calls | Avg latency / intent | Avg cost / intent |
|---|---|---|---|---|---|---|
| Genie, 40 sample intents | – | – | – | – | – | – |
| Plain agent on MCP, 15 traps | – | – | – | – | – | – |

- Every expectation is **scored in code** from the actual tool calls and resulting orders, using the raw dataset labels, never by an LLM judge. See [evals/harness.ts](evals/harness.ts).
- A deterministic simulated user answers clarifying questions, approves amounts when the intent allows, and says "yes" only after it has seen a valid preview.
- Iterations, failures and the fixes made are in [docs/EVAL_LOG.md](docs/EVAL_LOG.md).

Reproduce:

```bash
npm run eval                                 # Genie, 40 intents
npm run eval -- --suite mcp                  # plain agent, 15 traps
npm run eval -- --suite all --repeat 3       # both, 3× each
npm run eval -- --only 4,5,6                 # subset
```

Evals use an isolated in-memory Postgres per worker, so they never touch your database.

---

## Run it locally

Requires Node 20+.

```bash
npm install
cp .env.example .env
# Set DATABASE_URL=pglite://./.data/pglite  (embedded Postgres, migrates and seeds itself)
# Set an LLM key, e.g. GROQ_API_KEY=..., or LLM_BASE_URL + LLM_API_KEY + LLM_MODEL for any OpenAI-compatible service
npm run dev            # http://localhost:3000, click "Try the demo"
```

| Command | |
|---|---|
| `npm test` | 56 unit + integration tests (in-memory Postgres, mock LLM, no keys needed) |
| `npm run typecheck`, `npm run lint` | |
| `npm run eval` | Evals (need an LLM key) |
| `npm run db:setup` | Create tables and load the dataset into the Postgres in `DATABASE_URL` (e.g. Neon) |

### Deploy (Vercel + Neon)

1. Create a Neon project and copy the **pooled** connection string.
2. `DATABASE_URL=<neon url> npm run db:setup`
3. Import the repo in Vercel and set `DATABASE_URL`, the LLM API key (e.g. `GROQ_API_KEY`), and optionally `LLM_PROVIDER`, `LLM_MODEL`, `SIM_SPEED` and `APP_URL`.

---

## More

- [ARCHITECTURE.md](ARCHITECTURE.md): components, data model, confirmation flow, guardrail layers, ETA, how Genie decides to ask or act.
- [docs/DECISIONS.md](docs/DECISIONS.md): where the brief left room for interpretation and what we chose.
- [docs/DATA_AUDIT.md](docs/DATA_AUDIT.md): what the dataset contains, including traps and impossible requests.

**Stack:** Next.js 15 (App Router) · TypeScript · Postgres (Neon) with Drizzle · PGlite for dev and tests · MCP TypeScript SDK · Vercel AI SDK (Groq, Gemini, OpenRouter or any OpenAI-compatible service) · Tailwind · Vitest.
