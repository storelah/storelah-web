/**
 * Live A/B of STT gating against DashScope (needs DASHSCOPE_API_KEY; bills ~85 s ungated + ~8 s gated ≈ $0.009).
 *
 *   pnpm exec tsx --tsconfig tsconfig.json agent/tests/stt-gate-live.ts [a.wav] [b.wav]
 *
 * Builds one timeline from two real speech clips (default: the Qwen TTS bench's "Saved 12 ringgit to Expenses." and
 * "Expenses or Groceries?", .agent-logs/tts-bench/qwen/{1,4}.wav, so nothing new is synthesised): 25 s quiet, clip A,
 * 25 s quiet, clip B, 25 s quiet, with a faint noise floor like a real microphone. It plays that in real time (10 ms
 * frames) into two streams at once, gate off and gate on (real Silero VAD), and prints per stream the finals, the time
 * from the end of each clip to its FINAL, and seconds received vs sent (billed).
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { initializeLogger, stt as sttNs } from "@livekit/agents";
import * as silero from "@livekit/agents-plugin-silero";
import { AudioFrame } from "@livekit/rtc-node";
import { qwenSTT } from "../speech";

const GAP_SEC = 25;

function readWav(path: string): { pcm: Int16Array; rate: number } {
  const buf = readFileSync(path);
  let off = 12;
  let rate = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") {
      if (buf.readUInt16LE(off + 8) !== 1 || buf.readUInt16LE(off + 10) !== 1 || buf.readUInt16LE(off + 22) !== 16) throw new Error(`${path}: need PCM16 mono`);
      rate = buf.readUInt32LE(off + 12);
    } else if (id === "data") {
      const data = buf.subarray(off + 8, off + 8 + size);
      return { pcm: new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)), rate };
    }
    off += 8 + size + (size % 2);
  }
  throw new Error(`${path}: no data chunk`);
}

/** Quiet, clip, quiet, clip, quiet, with a faint deterministic noise floor (±40 of 32767, about -58 dBFS). */
function timeline(a: Int16Array, b: Int16Array, rate: number) {
  const gap = GAP_SEC * rate;
  const all = new Int16Array(gap * 3 + a.length + b.length);
  let seed = 1;
  for (let i = 0; i < all.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    all[i] = (seed % 81) - 40;
  }
  const aStart = gap;
  const bStart = gap * 2 + a.length;
  for (let i = 0; i < a.length; i++) all[aStart + i] = Math.max(-32768, Math.min(32767, all[aStart + i]! + a[i]!));
  for (let i = 0; i < b.length; i++) all[bStart + i] = Math.max(-32768, Math.min(32767, all[bStart + i]! + b[i]!));
  return { all, clipEnds: [aStart + a.length, bStart + b.length] };
}

type Final = { text: string; at: number; start: number; end: number };

async function main() {
  initializeLogger({ pretty: true, level: "warn" });
  const [pa = ".agent-logs/tts-bench/qwen/1.wav", pb = ".agent-logs/tts-bench/qwen/4.wav"] = process.argv.slice(2);
  const A = readWav(pa);
  const B = readWav(pb);
  if (A.rate !== B.rate) throw new Error("clips must share a sample rate");
  const rate = A.rate;
  const { all, clipEnds } = timeline(A.pcm, B.pcm, rate);
  console.log(`timeline ${(all.length / rate).toFixed(1)} s: clips ${(A.pcm.length / rate).toFixed(2)} s + ${(B.pcm.length / rate).toFixed(2)} s @ ${rate} Hz`);

  const vad = await silero.VAD.load();
  const runs = [
    { name: "gate off", stt: qwenSTT({ vocabulary: ["Expenses", "Groceries"] }) },
    { name: "gate on ", stt: qwenSTT({ vocabulary: ["Expenses", "Groceries"], gate: { vad } }) },
  ].map((r) => ({ ...r, stream: r.stt.stream(), finals: [] as Final[] }));

  const clipEndAt: number[] = [];
  const t0 = Date.now();
  const readers = runs.map(async (r) => {
    for await (const ev of r.stream) {
      if (ev.type === sttNs.SpeechEventType.FINAL_TRANSCRIPT) {
        const alt = ev.alternatives![0]!;
        r.finals.push({ text: alt.text, at: Date.now(), start: alt.startTime, end: alt.endTime });
        console.log(`  [${r.name}] +${((Date.now() - t0) / 1000).toFixed(2)} s FINAL "${alt.text}" t=${alt.startTime.toFixed(2)}-${alt.endTime.toFixed(2)}`);
      }
    }
  });

  const frame = rate / 100;
  const total = Math.ceil(all.length / frame);
  for (let i = 0; i < total; i++) {
    const s = i * frame;
    const data = new Int16Array(frame);
    data.set(all.subarray(s, Math.min(s + frame, all.length)));
    for (const r of runs) r.stream.pushFrame(new AudioFrame(data, rate, 1, frame));
    for (const end of clipEnds) if (s < end && s + frame >= end) clipEndAt.push(Date.now());
    const wait = t0 + (i + 1) * 10 - Date.now();
    if (wait > 0) await sleep(wait);
  }
  for (const r of runs) r.stream.endInput();
  await Promise.all(readers);

  console.log("\nresult");
  for (const r of runs) {
    const u = r.stream.audioUsage;
    // The first final after each clip's end belongs to that clip (server segments may split one clip into two finals:
    // the latency that matters is to the LAST final of the clip, before the next clip starts).
    const lat = clipEnds.map((_, k) => {
      const nextStart = k + 1 < clipEnds.length ? clipEndAt[k]! + GAP_SEC * 1000 : Infinity;
      const mine = r.finals.filter((f) => f.at >= clipEndAt[k]! - 3_000 && f.at < nextStart);
      return mine.length ? mine[mine.length - 1]!.at - clipEndAt[k]! : NaN;
    });
    console.log(
      `  ${r.name}: "${r.finals.map((f) => f.text).join(" | ")}"  end→final ${lat.map((x) => `${x} ms`).join(", ")}  sent ${u.sentSec.toFixed(1)} s of ${u.receivedSec.toFixed(1)} s ($${(u.sentSec * 0.00009).toFixed(5)})`,
    );
  }
  await Promise.all(runs.map((r) => r.stt.close()));
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
