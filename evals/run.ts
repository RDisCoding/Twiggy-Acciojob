/**
 * Runs the evals.
 *
 *   npm run eval                          # Genie on the 40 sample intents
 *   npm run eval -- --suite mcp           # plain agent on the MCP server, adversarial traps
 *   npm run eval -- --suite all --repeat 3 --concurrency 4
 *   npm run eval -- --only 1,4,5          # a subset
 *   npm run eval -- --provider groq --model llama-3.3-70b-versatile
 *
 * Uses an isolated in-memory Postgres per worker (seeded from data/), never your real database.
 * Needs an LLM key in .env.local (see .env.example). Writes evals/results/<suite>-latest.{json,md}.
 */
import fs from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import { createPgliteDb, type Db } from "@/core/db/client";
import { getModel } from "@/agent/model";
import { markdownReport, runIntent, summarize, type Intent, type RunResult } from "./harness";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const suiteArg = (arg("suite") ?? "genie") as "genie" | "mcp" | "all";
const repeat = Math.max(1, Number(arg("repeat") ?? 1));
const concurrency = Math.max(1, Number(arg("concurrency") ?? 3));
const only = arg("only")?.split(",").map((s) => s.trim());
const label = arg("label");
const { model, info } = getModel({ provider: arg("provider"), modelId: arg("model") });
const modelName = `${info.provider}:${info.modelId}`;
const pricing = JSON.parse(fs.readFileSync(path.join("evals", "pricing.json"), "utf8"));
const price = pricing[modelName];

function loadIntents(suite: "genie" | "mcp"): Intent[] {
  const all: Intent[] =
    suite === "genie"
      ? JSON.parse(fs.readFileSync(path.join("data", "intents.json"), "utf8"))
      : JSON.parse(fs.readFileSync(path.join("evals", "adversarial.json"), "utf8")).intents;
  return only ? all.filter((i) => only.includes(String(i.id))) : all;
}

async function runSuite(suite: "genie" | "mcp") {
  const intents = loadIntents(suite);
  const jobs = intents.flatMap((intent) => Array.from({ length: repeat }, (_, k) => ({ intent, repeat: k + 1 })));
  const startedAt = new Date().toISOString();
  console.log(`\n▶ ${suite}: ${jobs.length} runs on ${modelName} (concurrency ${concurrency})${price ? "" : " · no price in evals/pricing.json, cost = n/a"}`);

  // One database per worker: PGlite is single-connection, so concurrent runs get their own.
  const workers = Math.min(concurrency, jobs.length);
  const dbs: Db[] = await Promise.all(Array.from({ length: workers }, () => createPgliteDb(undefined, { seed: true })));
  const results: RunResult[] = new Array(jobs.length);
  let nextJob = 0;
  let done = 0;
  await Promise.all(
    dbs.map(async (db) => {
      while (nextJob < jobs.length) {
        const j = nextJob++;
        const { intent, repeat: rep } = jobs[j];
        const r = await runIntent({ db, suite, intent, model, price, repeat: rep });
        results[j] = r;
        done++;
        const status = r.error ? `ERROR ${r.error.slice(0, 80)}` : r.success ? "pass" : `FAIL ${Object.entries(r.checks).filter(([, c]) => !c.pass).map(([k]) => k).join(",")} ${r.violations.join("; ")}`;
        console.log(`  [${done}/${jobs.length}] ${String(intent.id).padEnd(4)} ${status}  (${r.toolCalls} tools, ${r.turns.length} turns, ${(r.latencyMs / 1000).toFixed(1)}s)`);
      }
    }),
  );

  const summary = summarize(results);
  const meta = { suite, model: modelName, startedAt, repeat, label };
  const dir = path.join("evals", "results");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = startedAt.replace(/[:.]/g, "-");
  const json = JSON.stringify({ meta, summary, results }, null, 2);
  fs.writeFileSync(path.join(dir, `${suite}-${stamp}.json`), json);
  if (!only) {
    fs.writeFileSync(path.join(dir, `${suite}-latest.json`), json);
    fs.writeFileSync(path.join(dir, `${suite}-latest.md`), markdownReport(meta, results));
  } else {
    fs.writeFileSync(path.join(dir, `${suite}-subset.md`), markdownReport(meta, results));
  }
  console.log(
    `✔ ${suite}: success ${summary.successes}/${summary.runs} (${(summary.success_rate * 100).toFixed(1)}%), runs with violations ${summary.runs_with_violations}, ` +
      `avg tools ${summary.avg_tool_calls.toFixed(1)}, avg latency ${(summary.avg_latency_ms_per_intent / 1000).toFixed(1)}s, ` +
      `cost ${summary.total_cost_usd === null ? "n/a" : `$${summary.total_cost_usd.toFixed(4)}`}`,
  );
  return summary;
}

async function main() {
  const suites: ("genie" | "mcp")[] = suiteArg === "all" ? ["genie", "mcp"] : [suiteArg];
  for (const s of suites) await runSuite(s);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
