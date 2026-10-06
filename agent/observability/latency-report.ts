/**
 * `pnpm agent:latency [path]`: p50 / p95 of the voice agent's per-turn timings from the JSONL turn log.
 *
 * The number that matters is end of speech → first audio heard, per route: A (save, answered without the LLM) should
 * sit well under C (llm). jev_ms shows how much of that the router call costs.
 *
 * The second table is TTS spend: characters sent to the provider per turn (what is billed), characters served from
 * the phrase cache (free), the cache hit rate by characters, and a cost estimate at Qwen's $0.10 per 10K characters
 * (override with AGENT_TTS_USD_PER_10K for another provider). Turns logged before the counters existed are skipped.
 */
import "dotenv/config";
import { readFile } from "node:fs/promises";
import type { TurnLog } from "../contracts";

const ROUTE_NAMES: Record<string, string> = { save: "A save", clarify: "B clarify", correct: "D correct", llm: "C llm", ignored: "ignored" };

/** Dropped echo / filler / noise / vocabulary turns, by reason (route "ignored", agent/session/turn-filter.ts). */
export function ignoredByReason(logs: Pick<TurnLog, "route" | "route_detail">[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of logs) if (l.route === "ignored") out[l.route_detail || "unknown"] = (out[l.route_detail || "unknown"] ?? 0) + 1;
  return out;
}

function pct(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

const fmt = (v: number | null) => (v === null ? "-" : `${Math.round(v)}`.padStart(6));

const USD_PER_10K = Number(process.env.AGENT_TTS_USD_PER_10K || 0.1);

/** One row of the TTS table: per-turn billed characters, cache hit rate and cost for a group of turns. */
export function ttsRow(logs: Pick<TurnLog, "tts_chars" | "tts_cached_chars">[]) {
  const counted = logs.filter((l) => typeof l.tts_chars === "number");
  const chars = counted.map((l) => l.tts_chars ?? 0);
  const billed = chars.reduce((a, b) => a + b, 0);
  const cached = counted.reduce((a, l) => a + (l.tts_cached_chars ?? 0), 0);
  return {
    n: counted.length,
    p50: pct(chars, 50),
    mean: counted.length ? billed / counted.length : null,
    billed,
    cached,
    hitRate: billed + cached > 0 ? cached / (billed + cached) : null,
    usd: (billed / 10_000) * USD_PER_10K,
  };
}

async function main() {
  const path = process.argv[2] || process.env.AGENT_TURN_LOG || ".agent-logs/turns.jsonl";
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    console.log(`No turn log at ${path} yet. Talk to the agent first (pnpm agent:dev).`);
    return;
  }
  const logs: TurnLog[] = text
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as TurnLog];
      } catch {
        return [];
      }
    });
  const ignored = ignoredByReason(logs);
  const real = logs.filter((l) => l.route !== "ignored");
  const groups = new Map<string, TurnLog[]>();
  for (const l of real) {
    const key = `${ROUTE_NAMES[l.route] ?? l.route}${l.route === "save" && l.route_detail === "save+answer" ? "+answer" : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const dropped = logs.length - real.length;
  console.log(`${real.length} turns from ${path}; ${dropped} heard texts ignored by the echo and noise filter${dropped ? ` (${Object.entries(ignored).map(([k, n]) => `${k} ${n}`).join(", ")})` : ""}\n`);
  console.log(`${"route".padEnd(16)} ${"n".padStart(5)} | eos→audio p50    p95 | jev p50    p95 | timeouts errors | no audio`);
  const rows = [...groups.entries(), ["ALL", real] as [string, TurnLog[]]];
  for (const [name, ls] of rows) {
    const audio = ls.map((l) => l.t.first_tts_audio).filter((v): v is number => v !== null);
    const jev = ls.map((l) => l.jev_ms).filter((v): v is number => v !== null);
    const timeouts = ls.filter((l) => l.jev_error === "timeout").length;
    const errors = ls.filter((l) => l.jev_error && l.jev_error !== "timeout").length;
    console.log(
      `${name.padEnd(16)} ${String(ls.length).padStart(5)} |      ${fmt(pct(audio, 50))} ${fmt(pct(audio, 95))} | ${fmt(pct(jev, 50))} ${fmt(pct(jev, 95))} | ${String(timeouts).padStart(8)} ${String(errors).padStart(6)} | ${String(ls.length - audio.length).padStart(8)}`,
    );
  }

  console.log(`\nTTS characters per turn (billed = sent to the provider; cached = played from the phrase cache), $${USD_PER_10K} per 10K chars`);
  console.log(`${"route".padEnd(16)} ${"n".padStart(5)} | billed p50   mean |  billed  cached  hit% |      USD`);
  for (const [name, ls] of rows) {
    const r = ttsRow(ls);
    if (r.n === 0) continue;
    console.log(
      `${name.padEnd(16)} ${String(r.n).padStart(5)} |     ${fmt(r.p50)} ${fmt(r.mean)} | ${String(r.billed).padStart(7)} ${String(r.cached).padStart(7)} ${(r.hitRate === null ? "-" : `${Math.round(r.hitRate * 100)}`).padStart(5)} | ${r.usd.toFixed(4).padStart(8)}`,
    );
  }
  if (ttsRow(real).n === 0) console.log("(no turns with TTS counts yet)");
}

if (process.argv[1] && /latency-report\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
