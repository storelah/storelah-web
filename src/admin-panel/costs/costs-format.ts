/**
 * Labels, colours and number formats for the Costs pages and their export. Money reuses the admin's formats: up to
 * four decimals below one dollar, and three significant digits below a hundredth of a cent so it never reads $0.0000.
 */
import type { CostBreakdown } from "@/lib/usage/costs";
import { isPeriod, type Period } from "@/lib/usage/report";
import { money } from "../admin-format";
import { cost } from "../usage/usage-format";

export const PERIOD_LABEL: Record<Period, string> = { today: "Today", "7d": "7 days", "30d": "30 days", all: "All time" };

/** The period inside a sentence: "412 requests in the last 7 days". */
export const PERIOD_PHRASE: Record<Period, string> = { today: "today", "7d": "in the last 7 days", "30d": "in the last 30 days", all: "over all time" };

export function periodParam(v: unknown): Period {
  return isPeriod(v) ? v : "7d";
}

export function usd(value: number) {
  return value !== 0 && Math.abs(value) < 0.0001 ? cost(value, "USD") : money(value, "USD");
}

export type Component = keyof CostBreakdown;

/**
 * The cost components in a fixed order, each with its categorical colour: the dataviz reference palette's first six
 * slots in order, validated as a set on the light surface (adjacent CVD separation passes, worst 9.1; three sit under
 * 3:1 on white, so every chart here has its figures written beside it or a table under it). Colour follows the
 * component, never its rank, and the same label and colour are used by every bar, legend, table and the export.
 */
export const COMPONENTS: { key: Component; label: string; short: string; color: string }[] = [
  { key: "asr", label: "Speech-to-text (ASR)", short: "ASR", color: "#2a78d6" },
  { key: "tts", label: "Text-to-speech (TTS)", short: "TTS", color: "#eb6834" },
  { key: "llmBuild", label: "LLM · app building", short: "LLM build", color: "#1baf7a" },
  { key: "llmIngest", label: "LLM · ingestion", short: "LLM ingest", color: "#eda100" },
  { key: "jev", label: "Jev (routing)", short: "Jev", color: "#e87ba4" },
  { key: "other", label: "Other", short: "Other", color: "#008300" },
];

/** The export's column stem for each component (asr, tts, llm_build, llm_ingest, jev, other), in COMPONENTS order. */
export const EXPORT_KEY: Record<Component, string> = { asr: "asr", tts: "tts", llmBuild: "llm_build", llmIngest: "llm_ingest", jev: "jev", other: "other" };

/** "45 s", "7 min", "2 h 5 min". */
export function seconds(sec: number) {
  const s = Math.round(sec);
  if (s < 60) return `${s} s`;
  const mins = Math.round(s / 60);
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}`;
}

export function num(value: number, digits = 0) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
}

/** A latency: "—" when nothing was timed, "850 ms" below a second, "1.4 s", then "12 s". */
export function ms(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value < 1000) return `${Math.round(value)} ms`;
  return value < 10_000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value / 1000)} s`;
}

/** "avg 1.4 s (p95 3.2 s)", or "—" when nothing was timed. */
export function avgP95(f: { avgMs: number | null; p95Ms: number | null }) {
  return f.avgMs == null ? "—" : `${ms(f.avgMs)} (p95 ${ms(f.p95Ms)})`;
}

/** Plain names for the request kinds (src/lib/usage/latency.ts); an unknown kind shows as itself. */
export const REQUEST_LABEL: Record<string, string> = {
  "ingest.web_text": "Ingestion · typed (web)",
  "ingest.web_voice": "Ingestion · recorded voice (web)",
  "ingest.voice_turn.save": "Ingestion · voice turn, saved",
  "ingest.voice_turn.clarify": "Ingestion · voice turn, asked back",
  "ingest.voice_turn.correct": "Ingestion · voice turn, correction",
  "ack.web_capture": "Capture · stored and acknowledged (web)",
  "ack.ios_capture": "Capture · stored and acknowledged (iOS app)",
  "ack.android_capture": "Capture · stored and acknowledged (Android app)",
  "voice.answer": "Voice · LLM answer",
  "build.app": "App build",
  "build.view.blocks": "View design · blocks",
  // Retired with coded views; kept so older samples still read plainly.
  "build.view.code": "View design · bespoke code",
  "build.view.repair": "View repair",
  "build.chat_reply": "Build chat reply",
};

/** Plain names for the stage timings; model-call steps are shown as "step · model". */
export const STEP_LABEL: Record<string, string> = {
  "capture.transcribe": "Capture · transcribe",
  "capture.decide": "Capture · understand (Jev)",
  "capture.extract": "Capture · extract",
  "capture.list_collections": "Capture · load tables",
  "capture.storage": "Capture · store audio",
  "capture.parse": "Capture · parse values",
  "capture.extract_wait": "Capture · wait for extraction",
  "capture.queued": "Capture · queued",
  "capture.recent": "Capture · last table lookup",
  "capture.receive": "Capture · receive upload",
  "capture.to_routed": "Capture · request → Saved to app",
  "asr.final": "Voice ASR · end of speech → final",
  "tts.first_audio": "TTS · first audio",
  "tts.first_audio.cached": "TTS · first audio (cached)",
  "llm.first_token": "Voice LLM · first token",
  "voice.jev_wait": "Voice · Jev decision ready",
  "voice.db_save": "Voice · DB save",
};
