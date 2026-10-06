/**
 * Live router eval: every labelled utterance through parseValues → callRouter (real Jev, no time pressure) →
 * decideRoute with the fixture schema. Prints intent / binning / route accuracy, a per-category breakdown, the misses,
 * Jev latency, and a T_table × T_margin sweep of auto-save precision vs coverage so the thresholds in config can be
 * tuned from data. Writes the full report (answers included) to .agent-logs/eval-<timestamp>.json.
 *
 *   pnpm agent:eval                      model from AGENT_JEV_MODEL (default jev-1.13.0)
 *   pnpm agent:eval -- --model jev-latest
 *
 * Needs a Jev key in .env (loaded like scripts/jev-check.ts). Every call is also logged to the usage log, as any Jev call is.
 */
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { env } from "@/lib/env";
import { agentConfig, type RouterThresholds } from "../config";
import { NONE_FITS, type Route, type RouterCall } from "../contracts";
import { parseValues } from "../extract/parse";
import { callRouter } from "../router/call";
import { decideRoute } from "../router/decide";
import { CLOCK, SCHEMA, tableKeyOf } from "./fixtures/schema";
import { UTTERANCES, turnFor, type Utterance } from "./fixtures/utterances";

const CONCURRENCY = 4;
const TIMEOUT_MS = 5000;

type Result = { u: Utterance; call: RouterCall; route: Route; intentOk: boolean | null; tableOk: boolean | null; routeOk: boolean; fieldsOk: boolean | null; topTable: string | null };

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const label = (key: string | null) => (key === NONE_FITS ? NONE_FITS : (SCHEMA.tables.find((t) => t.key === key)?.collectionKey ?? key ?? "-"));
const pct = (a: number, b: number) => (b === 0 ? "  -  " : `${((100 * a) / b).toFixed(0).padStart(3)}%`);
const quantile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

function topTable(call: RouterCall): string | null {
  const a = call.answers?.table;
  if (!a) return null;
  return Object.entries(a.probabilities).sort((x, y) => y[1] - x[1])[0]?.[0] ?? a.choice;
}

/** The table a route acted on, as a collection key. */
function routeTable(r: Route): string | null {
  if (r.kind === "save") return r.record.table.collectionKey;
  if (r.kind === "correct") return r.tableKey ? label(r.tableKey) : null;
  if (r.kind === "clarify") return r.pending.tableKey ? label(r.pending.tableKey) : null;
  return null;
}

function fieldsMatch(u: Utterance, r: Route): boolean | null {
  if (!u.expect.fields) return null;
  const data = r.kind === "save" ? r.record.data : r.kind === "correct" ? (r.patch ?? {}) : null;
  if (!data) return false;
  return Object.entries(u.expect.fields).every(([k, v]) => data[k] === v);
}

function score(u: Utterance, call: RouterCall, route: Route): Result {
  const top = topTable(call);
  const intentOk = call.answers?.intent ? call.answers.intent.choice === u.expect.intent : null;
  const wantTable = u.expect.table ? (u.expect.table === NONE_FITS ? NONE_FITS : tableKeyOf(u.expect.table)) : null;
  // Binning is judged on new entries and on pending replies that name a table; a move correction by the route's target.
  let tableOk: boolean | null = null;
  if (wantTable && call.answers) {
    if (u.expect.route === "correct") tableOk = routeTable(route) === u.expect.table;
    else if (u.context?.pending) tableOk = routeTable(route) === u.expect.table || top === wantTable;
    else tableOk = top === wantTable;
  }
  let routeOk = route.kind === u.expect.route;
  if (routeOk && route.kind === "correct" && u.expect.correction) routeOk = route.action === u.expect.correction;
  if (routeOk && route.kind === "save" && u.expect.table) routeOk = route.record.table.collectionKey === u.expect.table;
  return { u, call, route, intentOk, tableOk, routeOk, fieldsOk: fieldsMatch(u, route), topTable: top };
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** Re-decides every recorded call under other thresholds: saved, saved to the right table, and should-save counts. */
function sweep(results: Result[], base: RouterThresholds) {
  const tables = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  const margins = [0, 0.1, 0.2, 0.3, 0.4];
  const shouldSave = results.filter((r) => r.u.expect.route === "save").length;
  const grid: { table: number; margin: number; saved: number; correct: number; precision: number; coverage: number }[] = [];
  for (const tt of tables) {
    for (const mm of margins) {
      const thresholds = { ...base, table: tt, margin: mm };
      let saved = 0;
      let correct = 0;
      for (const r of results) {
        if (!r.call.answers) continue;
        const route = decideRoute({ call: r.call, schema: SCHEMA, turn: turnFor(r.u), thresholds });
        if (route.kind !== "save") continue;
        saved++;
        if (r.u.expect.route === "save" && r.u.expect.table === route.record.table.collectionKey) correct++;
      }
      grid.push({ table: tt, margin: mm, saved, correct, precision: saved ? correct / saved : 1, coverage: shouldSave ? correct / shouldSave : 0 });
    }
  }
  return { grid, tables, margins, shouldSave };
}

async function main() {
  const cfg = env.jev();
  if (!cfg) throw new Error("No Jev route: set TYPESAFE_AI_API_KEY or AI_GATEWAY_API_KEY in .env");
  const config = agentConfig();
  const model = arg("model") ?? config.jevModel;
  console.log(`Jev route ${cfg.route}, model ${cfg.route === "typesafe" ? model : `${cfg.model} (gateway ignores the pinned id)`}, ${UTTERANCES.length} utterances, concurrency ${CONCURRENCY}`);
  console.log(`thresholds ${JSON.stringify(config.thresholds)}\n`);

  const started = Date.now();
  const results = await pool(UTTERANCES, CONCURRENCY, async (u) => {
    const turn = turnFor(u);
    const parsed = parseValues(u.text, CLOCK);
    const call = await callRouter(SCHEMA, turn, parsed, { model, timeoutMs: TIMEOUT_MS });
    const route = decideRoute({ call, schema: SCHEMA, turn, thresholds: config.thresholds });
    const r = score(u, call, route);
    process.stdout.write(r.call.error ? "E" : r.routeOk ? "." : "x");
    return r;
  });
  console.log(`\n\ndone in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);

  const failed = results.filter((r) => r.call.error);
  if (failed.length) {
    console.log(`${failed.length} Jev call(s) failed: ${[...new Set(failed.map((r) => `${r.call.error}: ${r.call.errorMessage}`))].slice(0, 3).join(" | ")}\n`);
  }

  const count = (xs: Result[], k: "intentOk" | "tableOk" | "routeOk" | "fieldsOk") => {
    const judged = xs.filter((r) => r[k] !== null);
    return { ok: judged.filter((r) => r[k]).length, n: judged.length };
  };
  const line = (name: string, xs: Result[]) => {
    const i = count(xs, "intentOk");
    const t = count(xs, "tableOk");
    const r = count(xs, "routeOk");
    const f = count(xs, "fieldsOk");
    return `${name.padEnd(12)} n=${String(xs.length).padStart(3)}  intent ${pct(i.ok, i.n)} (${i.ok}/${i.n})  table ${pct(t.ok, t.n)} (${t.ok}/${t.n})  route ${pct(r.ok, r.n)} (${r.ok}/${r.n})  fields ${pct(f.ok, f.n)} (${f.ok}/${f.n})`;
  };
  console.log(line("ALL", results));
  console.log("");
  const categories = [...new Set(results.map((r) => r.u.category))];
  for (const c of categories) console.log(line(c, results.filter((r) => r.u.category === c)));

  const ms = results.filter((r) => !r.call.error).map((r) => r.call.ms);
  console.log(`\nJev latency  p50 ${quantile(ms, 0.5)} ms  p95 ${quantile(ms, 0.95)} ms  max ${Math.max(0, ...ms)} ms  (n=${ms.length}, concurrency ${CONCURRENCY})`);

  const misses = results.filter((r) => !r.routeOk || r.intentOk === false || r.tableOk === false || r.fieldsOk === false);
  if (misses.length) {
    console.log(`\nMisses (${misses.length}):`);
    for (const r of misses) {
      const a = r.call.answers;
      const intent = a?.intent ? `${a.intent.choice} ${(a.intent.probabilities[a.intent.choice] ?? 0).toFixed(2)}` : "-";
      const tbl = a?.table
        ? Object.entries(a.table.probabilities)
            .sort((x, y) => y[1] - x[1])
            .slice(0, 3)
            .map(([k, p]) => `${label(k)} ${p.toFixed(2)}`)
            .join(", ")
        : "-";
      const got = r.route.kind === "llm" ? `llm/${r.route.reason}` : r.route.kind === "clarify" ? `clarify/${r.route.reason} "${r.route.say}"` : r.route.kind === "correct" ? `correct/${r.route.action}${r.route.patch ? ` ${JSON.stringify(r.route.patch)}` : ""}` : `save ${r.route.record.table.collectionKey} ${JSON.stringify(Object.fromEntries(Object.entries(r.route.record.data).filter(([, v]) => v !== null)))}`;
      const flags = [r.intentOk === false && "intent", r.tableOk === false && "table", !r.routeOk && "route", r.fieldsOk === false && "fields"].filter(Boolean).join("+");
      console.log(`  [${r.u.id}] "${r.u.text}"  ✗${flags}`);
      console.log(`      want ${r.u.expect.intent} → ${r.u.expect.route}${r.u.expect.table ? ` ${r.u.expect.table}` : ""}${r.u.expect.correction ? `/${r.u.expect.correction}` : ""}${r.u.expect.fields ? ` ${JSON.stringify(r.u.expect.fields)}` : ""}`);
      console.log(`      got  intent ${intent}; table ${tbl}${a?.answers_pending ? `; answers_pending ${a.answers_pending.choice}` : ""}${a?.correction_kind ? `; correction ${a.correction_kind.choice}` : ""} → ${got}`);
    }
  }

  const sw = sweep(results, config.thresholds);
  console.log(`\nThreshold sweep: auto-save precision (saved to the right table / saved) · coverage (correct saves / ${sw.shouldSave} that should save)`);
  console.log(`T_table \\ T_margin ${sw.margins.map((m) => m.toFixed(1).padStart(14)).join("")}`);
  for (const tt of sw.tables) {
    const cells = sw.margins.map((mm) => {
      const g = sw.grid.find((x) => x.table === tt && x.margin === mm)!;
      return `${pct(g.correct, g.saved)} · ${pct(g.correct, sw.shouldSave)}`.padStart(14);
    });
    console.log(`${tt.toFixed(1).padStart(17)} ${cells.join("")}`);
  }

  mkdirSync(".agent-logs", { recursive: true });
  const file = `.agent-logs/eval-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(
    file,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        route: cfg.route,
        model,
        servedBy: [...new Set(results.map((r) => r.call.model).filter(Boolean))],
        thresholds: config.thresholds,
        summary: { all: count(results, "routeOk"), intent: count(results, "intentOk"), table: count(results, "tableOk"), fields: count(results, "fieldsOk"), latency: { p50: quantile(ms, 0.5), p95: quantile(ms, 0.95) } },
        sweep: sw.grid,
        results: results.map((r) => ({ id: r.u.id, category: r.u.category, text: r.u.text, expect: r.u.expect, intentOk: r.intentOk, tableOk: r.tableOk, routeOk: r.routeOk, fieldsOk: r.fieldsOk, route: r.route, ms: r.call.ms, error: r.call.error, errorMessage: r.call.errorMessage, parsed: r.call.parsed, answers: r.call.answers })),
      },
      null,
      2,
    ),
  );
  console.log(`\nreport: ${file}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
