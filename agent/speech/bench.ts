/**
 * Text-to-speech bench: latency, speed and cost of each server TTS provider on the agent's typical lines.
 *
 *   pnpm agent:tts-bench [--providers qwen,kokoro,chatterbox] [--runs 2]
 *
 * Per item it measures time to first audio frame (TTFA), total time, audio duration and real-time factor
 * (RTF = synthesis time / audio duration). The first synthesis of each provider is "cold" (fresh instance, no prewarm:
 * connection + TLS + session setup); every later one is "warm". Prints per-item rows, then p50/p95 per provider, plus
 * $ per 1M characters. WAVs land in .agent-logs/tts-bench/<provider>/<n>.wav for listening (quality is judged by ear).
 *
 * The raw adapters are constructed directly, never through select.ts, so a phrase cache wrapped around the session's
 * TTS can't serve a line from memory and fake the numbers. Providers without credentials or a reachable server are
 * skipped with the reason. Qwen bills per character, so keep --runs small (default 2; the whole set is ~250 chars/run).
 */
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { initializeLogger, type tts } from "@livekit/agents";
import { agentConfig } from "../config";
import { chatterboxTTS } from "./chatterbox";
import { qwenTTS } from "./index";
import { kokoroTTS } from "./kokoro-deepinfra";

const PROVIDERS = ["qwen", "kokoro", "chatterbox"] as const;
type Provider = (typeof PROVIDERS)[number];

/** USD per 1M input characters. Chatterbox is self-hosted: no per-character price (you pay for the box). */
const COST_PER_1M_CHARS: Record<Provider, number> = { qwen: 10, kokoro: 0.62, chatterbox: 0 };

type Item = { kind: "short-en" | "long-en" | "malay"; text: string };
const ITEMS: Item[] = [
  { kind: "short-en", text: "Saved 12 ringgit to Expenses." },
  { kind: "short-en", text: "Undone." },
  { kind: "short-en", text: "How much was it?" },
  { kind: "short-en", text: "Expenses or Groceries?" },
  {
    kind: "long-en",
    text: "Your last 3 expenses add up to 92 ringgit 50: 40 for groceries on Monday, 30 for petrol, and 22 ringgit 50 for lunch with Aina.",
  },
  { kind: "malay", text: "Sudah simpan dua belas ringgit untuk makan tengah hari." },
  { kind: "malay", text: "Berapa harganya?" },
];

const OUT_DIR = ".agent-logs/tts-bench";

type Sample = { provider: Provider; n: number; run: number; kind: Item["kind"]; text: string; cold: boolean; ttfaMs: number; totalMs: number; audioMs: number; rtf: number };

function parseArgs(argv: string[]): { providers: Provider[]; runs: number } {
  let providers: Provider[] = [...PROVIDERS];
  let runs = 2;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[i + 1];
    if (a.startsWith("--providers")) {
      if (!a.includes("=")) i++;
      const names = value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      const bad = names.filter((s) => !(PROVIDERS as readonly string[]).includes(s));
      if (bad.length) throw new Error(`Unknown provider(s) ${bad.join(", ")}; use ${PROVIDERS.join(", ")}.`);
      providers = names as Provider[];
    } else if (a.startsWith("--runs")) {
      if (!a.includes("=")) i++;
      runs = Number(value);
      if (!Number.isInteger(runs) || runs < 1) throw new Error(`--runs must be a positive integer, got "${value}".`);
    }
  }
  return { providers, runs };
}

/** Builds the raw adapter, or says why it can't run here. */
async function open(provider: Provider): Promise<{ tts: tts.TTS } | { skip: string }> {
  try {
    if (provider === "qwen") return { tts: qwenTTS() };
    if (provider === "kokoro") return { tts: kokoroTTS() };
    const url = agentConfig().chatterbox().url;
    try {
      await fetch(url, { signal: AbortSignal.timeout(2_000) });
    } catch {
      return { skip: `no Chatterbox server reachable at ${url} (set CHATTERBOX_URL or start infra/chatterbox)` };
    }
    return { tts: chatterboxTTS() };
  } catch (e) {
    return { skip: e instanceof Error ? e.message : String(e) };
  }
}

function wav(pcm: Int16Array, sampleRate: number): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** One `synthesize()` (how the agent speaks a fixed line), timed from the call to the first frame and to the end. */
async function measure(engine: tts.TTS, text: string): Promise<{ ttfaMs: number; totalMs: number; pcm: Int16Array; rate: number }> {
  const t0 = performance.now();
  const stream = engine.synthesize(text, { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 20_000 });
  let first = -1;
  let rate = engine.sampleRate;
  const chunks: Int16Array[] = [];
  for await (const ev of stream) {
    if (first < 0) first = performance.now() - t0;
    chunks.push(ev.frame.data);
    rate = ev.frame.sampleRate;
  }
  const totalMs = performance.now() - t0;
  if (stream.error) throw stream.error;
  if (first < 0) throw new Error("no audio returned");
  const pcm = new Int16Array(chunks.reduce((n, c) => n + c.length, 0));
  let off = 0;
  for (const c of chunks) {
    pcm.set(c, off);
    off += c.length;
  }
  return { ttfaMs: first, totalMs, pcm, rate };
}

function pct(values: number[], p: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

const ms = (v: number) => (Number.isFinite(v) ? `${Math.round(v)}` : "-");
const pad = (s: string, w: number) => (s.length >= w ? s : s + " ".repeat(w - s.length));
const lpad = (s: string, w: number) => (s.length >= w ? s : " ".repeat(w - s.length) + s);

/** Prints an aligned table; the first and last columns (names, notes) are left-aligned, numbers right-aligned. */
function table(header: string[], rows: string[][]) {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r: string[]) => r.map((c, i) => (i === 0 || i === r.length - 1 ? pad(c, widths[i]) : lpad(c, widths[i]))).join("  ");
  console.log(line(header));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const r of rows) console.log(line(r));
}

async function main() {
  initializeLogger({ pretty: true, level: "warn" });
  const { providers, runs } = parseArgs(process.argv.slice(2));
  const samples: Sample[] = [];
  const skipped: { provider: Provider; reason: string }[] = [];
  const chars = ITEMS.reduce((n, it) => n + it.text.length, 0);
  console.log(`TTS bench: ${providers.join(", ")}; ${runs} run(s) x ${ITEMS.length} items (${chars} chars/run)\n`);

  for (const provider of providers) {
    const opened = await open(provider);
    if ("skip" in opened) {
      skipped.push({ provider, reason: opened.skip });
      console.log(`[${provider}] skipped: ${opened.skip}`);
      continue;
    }
    const engine = opened.tts;
    engine.on("error", () => {}); // failures are reported from stream.error below
    const dir = join(OUT_DIR, provider);
    mkdirSync(dir, { recursive: true });
    let n = 0;
    try {
      for (let run = 1; run <= runs; run++) {
        for (const item of ITEMS) {
          n++;
          const r = await measure(engine, item.text);
          const audioMs = (r.pcm.length / r.rate) * 1000;
          const s: Sample = { provider, n, run, kind: item.kind, text: item.text, cold: n === 1, ttfaMs: r.ttfaMs, totalMs: r.totalMs, audioMs, rtf: r.totalMs / audioMs };
          samples.push(s);
          writeFileSync(join(dir, `${n}.wav`), wav(r.pcm, r.rate));
          console.log(`[${provider}] #${n}${s.cold ? " (cold)" : ""} ${item.kind}: first audio ${ms(s.ttfaMs)} ms, total ${ms(s.totalMs)} ms, audio ${ms(audioMs)} ms, RTF ${s.rtf.toFixed(2)}`);
        }
      }
    } catch (e) {
      const reason = `failed at item ${n}: ${e instanceof Error ? e.message : String(e)}`;
      skipped.push({ provider, reason });
      console.log(`[${provider}] ${reason}`);
    } finally {
      await engine.close();
    }
  }

  console.log("\nPer item (ms):");
  table(
    ["provider", "#", "kind", "cold", "ttfa", "total", "audio", "rtf", "text"],
    samples.map((s) => [s.provider, String(s.n), s.kind, s.cold ? "yes" : "", ms(s.ttfaMs), ms(s.totalMs), ms(s.audioMs), s.rtf.toFixed(2), s.text.length > 40 ? `${s.text.slice(0, 37)}...` : s.text]),
  );

  console.log("\nSummary (warm = every call after the first; ms):");
  const rows: string[][] = [];
  for (const provider of providers) {
    const all = samples.filter((s) => s.provider === provider);
    if (!all.length) {
      const why = skipped.find((s) => s.provider === provider)?.reason ?? "no samples";
      rows.push([provider, "-", "-", "-", "-", "-", "-", "-", `$${COST_PER_1M_CHARS[provider]}`, `blocked: ${why}`]);
      continue;
    }
    const warm = all.filter((s) => !s.cold);
    const short = warm.filter((s) => s.kind === "short-en");
    const ttfa = warm.map((s) => s.ttfaMs);
    const total = warm.map((s) => s.totalMs);
    const rtf = warm.map((s) => s.rtf);
    const benchChars = all.reduce((n, s) => n + s.text.length, 0);
    rows.push([
      provider,
      ms(all[0].ttfaMs),
      ms(pct(ttfa, 50)),
      ms(pct(ttfa, 95)),
      ms(pct(short.map((s) => s.ttfaMs), 50)),
      ms(pct(total, 50)),
      ms(pct(total, 95)),
      pct(rtf, 50).toFixed(2),
      `$${COST_PER_1M_CHARS[provider]}`,
      `${all.length} items, ${benchChars} chars = $${((benchChars / 1e6) * COST_PER_1M_CHARS[provider]).toFixed(5)}`,
    ]);
  }
  table(["provider", "cold ttfa", "ttfa p50", "ttfa p95", "short ttfa p50", "total p50", "total p95", "rtf p50", "$/1M chars", "notes"], rows);
  console.log(`\nWAVs: ${OUT_DIR}/<provider>/<n>.wav (items 1-${ITEMS.length} are run 1; 6-7 are Malay; Kokoro has no Malay voice).`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
