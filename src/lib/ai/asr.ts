/**
 * Speech-to-text for captures: Microsoft mai-transcribe-2 through OpenRouter (OPENROUTER_API_KEY, OPENROUTER_STT_MODEL),
 * and nothing else. Its 60 languages include Malay, and it handles Malay/English code-switching and broken English
 * where Qwen3-ASR did not, so there is no fallback to another model: a capture whose Microsoft request fails is tried
 * again with Microsoft, and when that keeps failing the capture ends in a clear "try again" state that keeps the audio
 * (SttUnavailable; the pipeline turns it into the card's retry).
 *
 * Speed (the target: tap-to-send to "Saved to <App>" well under 3 s): the model answers in 1.3-2 s when its single
 * provider (Azure) is not queued, and it often is (one request: p50 3.9 s, p95 62 s, measured 2026-10-14). So:
 *  - the request is hedged (src/lib/ai/stt-hedge.ts): STT_HEDGE_WIDTH identical requests at once (default 4; ~$0.0012
 *    per 10 s clip), the first transcript wins and the rest are aborted; a fresh batch after STT_BATCH_AFTER_MS (8 s)
 *    without one, giving up after STT_DEADLINE_MS (25 s) or two batches that failed outright;
 *  - the audio is sent as Ogg/Opus (src/lib/audio/transcode.ts), ~10x smaller than WAV;
 *  - the requests go over one keep-alive connection pool to openrouter.ai, warmed at boot and once a minute by a free
 *    GET (startSttWarmer), which saves the ~0.2 s of TLS setup a cold request pays.
 * No language hint is sent, so mixed Malay/English is detected; the vocabulary hint (`prompt`) is sent as before.
 */
import https from "node:https";
import { env } from "@/lib/env";
import { traced } from "./tracing";
import { clip } from "@/lib/usage/payload";
import { logModelCall } from "@/lib/usage/queue";
import type { AudioMime } from "@/lib/audio/formats";
import { prepareAudio, type PreparedAudio } from "@/lib/audio/transcode";
import { hedge, HedgeFailed, type HedgeAttempt, type HedgeOptions } from "./stt-hedge";

export type Transcription = {
  text: string;
  language?: string;
  /** Wall time of the hedge, from the first request to the winning answer. */
  ms: number;
  route: "openrouter";
  model: string;
  /** Every request fired (batch, index, start, duration, outcome), for captures.decision.stt. */
  attempts: HedgeAttempt[];
  batches: number;
  /** The winning request's own duration. */
  winnerMs?: number;
  /** The format sent (ogg unless ffmpeg was unavailable for a WAV/MP3 input). */
  format: PreparedAudio["format"];
  bytes: number;
  /** How long the re-encode took (it may have run while the upload was being stored). */
  transcodeMs: number;
};

/**
 * Microsoft speech-to-text did not answer (every request failed, or none answered in time), or it is not configured.
 * The capture is not lost: its audio is stored, and it ends as failed with RETRY_STT so the card offers "Try again".
 */
export class SttUnavailable extends Error {
  constructor(
    message: string,
    readonly attempts: HedgeAttempt[] = [],
    readonly batches = 0,
  ) {
    super(message);
    this.name = "SttUnavailable";
  }
}

export const transcribe = traced("transcribe", transcribeInner, { runType: "llm" });

const HOST = "openrouter.ai";
const PATH = "/api/v1/audio/transcriptions";

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** The hedge's settings; STT_HEDGE_WIDTH, STT_BATCH_AFTER_MS and STT_DEADLINE_MS tune it. */
export function hedgeOptions(): HedgeOptions {
  return {
    width: Math.min(8, Math.round(num(process.env.STT_HEDGE_WIDTH, 4))),
    batchAfterMs: num(process.env.STT_BATCH_AFTER_MS, 8_000),
    deadlineMs: num(process.env.STT_DEADLINE_MS, 25_000),
    maxBatches: 3,
    maxFailedBatches: 2,
  };
}

/**
 * One pool of kept-alive connections to openrouter.ai for this process: hedged requests reuse warm sockets instead of
 * paying DNS + TCP + TLS each time. Sockets stay open while idle (the server decides when to close them).
 */
const g = globalThis as unknown as { sttAgent?: https.Agent; sttWarm?: ReturnType<typeof setInterval> };
const agent = () => (g.sttAgent ??= new https.Agent({ keepAlive: true, keepAliveMsecs: 30_000, maxSockets: 32, maxFreeSockets: 16 }));

type OrResponse = { status: number; json: Record<string, unknown> };

function request(method: "GET" | "POST", path: string, apiKey: string, body: Buffer | null, signal?: AbortSignal): Promise<OrResponse> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: HOST,
        path,
        method,
        agent: agent(),
        signal,
        headers: { Authorization: `Bearer ${apiKey}`, ...(body ? { "Content-Type": "application/json", "Content-Length": body.length } : {}) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
          } catch {
            // not JSON (an HTML error page): the status says enough
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(body ?? undefined);
  });
}

/**
 * Keeps the connection pool warm: STT_WARM_SOCKETS (default the hedge width) free GETs of the model's endpoint list at
 * once, at boot and every 60 s, so a capture's hedged requests find open sockets. Started from src/instrumentation.ts;
 * idempotent; does nothing without OpenRouter configured.
 */
export function startSttWarmer() {
  if (g.sttWarm) return;
  const warm = () => {
    const cfg = env.stt();
    if (cfg.route !== "openrouter") return;
    const n = Math.round(num(process.env.STT_WARM_SOCKETS, hedgeOptions().width));
    for (let i = 0; i < n; i++) {
      void request("GET", `/api/v1/models/${cfg.model}/endpoints`, cfg.apiKey, null, AbortSignal.timeout(10_000)).catch(() => undefined);
    }
  };
  warm();
  g.sttWarm = setInterval(warm, 60_000);
  g.sttWarm.unref?.();
}

const AUDIO_TOKENS_PER_SECOND = 25;

type AsrUsage = { input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number; seconds?: number; cost?: number };

/** Speech-to-text bypasses the AI SDK, so each request is logged here. The audio never reaches the log, only its size. */
function logAsr(model: string, audio: PreparedAudio, ms: number, out: { text?: string; usage?: AsrUsage; seconds?: number; error?: unknown; hedge?: { batch: number; index: number } }) {
  const seconds = out.usage?.seconds ?? out.seconds;
  logModelCall({
    model,
    provider: "openrouter",
    step: "asr",
    // Counted as before: the response's tokens, else the audio at 25 tokens per second.
    inputTokens: (out.usage?.input_tokens ?? out.usage?.prompt_tokens) || (seconds ? Math.round(seconds * AUDIO_TOKENS_PER_SECOND) : 0),
    outputTokens: out.usage?.output_tokens ?? out.usage?.completion_tokens,
    durationMs: ms,
    error: out.error,
    payload: {
      audio: { bytes: audio.data.length, format: audio.format, ...(seconds ? { seconds } : {}) },
      ...(out.hedge ? { hedge: out.hedge } : {}),
      ...(out.usage ? { usage: out.usage } : {}),
      ...(out.text ? { response: clip(out.text) } : {}),
    },
  });
}

type Answer = { text: string; language?: string; ms: number };

/** One Microsoft request. Throws on a transport error or a non-200; an abort (the hedge was won) is not logged. */
async function once(audio: PreparedAudio, body: Buffer, apiKey: string, model: string, signal: AbortSignal, at: { batch: number; index: number }): Promise<Answer> {
  const started = Date.now();
  let res: OrResponse;
  try {
    res = await request("POST", PATH, apiKey, body, signal);
  } catch (error) {
    if (!signal.aborted) logAsr(model, audio, Date.now() - started, { error, hedge: at });
    throw error;
  }
  const json = res.json as { text?: string; language?: string; duration?: number; usage?: AsrUsage; error?: { message?: string } | string };
  if (res.status !== 200 || json.error) {
    const msg = typeof json.error === "string" ? json.error : json.error?.message;
    const error = new Error(`OpenRouter STT ${res.status}: ${msg ?? "unknown error"}`);
    logAsr(model, audio, Date.now() - started, { error, hedge: at });
    throw error;
  }
  logAsr(model, audio, Date.now() - started, { text: json.text, usage: json.usage, seconds: json.duration, hedge: at });
  return { text: (json.text ?? "").trim(), language: json.language, ms: Date.now() - started };
}

/**
 * `context`: words the speaker is likely to say that a general model mishears, such as the names of their own apps
 * and tables ("For Work Tasks…" came back as "For WorkPass…", 2026-10-05). Sent as OpenRouter's `prompt`.
 * `prepared`: the audio already re-encoded (the capture route starts that while it stores the upload).
 */
async function transcribeInner(audio: Buffer, mimeType: AudioMime, context?: string, prepared?: Promise<PreparedAudio>): Promise<Transcription> {
  const cfg = env.stt();
  if (cfg.route !== "openrouter") throw new SttUnavailable("Speech-to-text is not configured (OPENROUTER_API_KEY / OPENROUTER_STT_MODEL).");
  const sent = await (prepared ?? prepareAudio(audio, mimeType)).catch((e: Error) => {
    throw new SttUnavailable(e.message);
  });
  const body = Buffer.from(
    JSON.stringify({
      model: cfg.model,
      input_audio: { data: sent.data.toString("base64"), format: sent.format },
      response_format: "verbose_json",
      ...(context ? { prompt: context } : {}),
    }),
  );
  try {
    const r = await hedge((signal, at) => once(sent, body, cfg.apiKey, cfg.model, signal, at), (a) => a.text.length > 0, hedgeOptions());
    return {
      text: r.value.text,
      language: r.value.language,
      ms: r.ms,
      route: "openrouter",
      model: cfg.model,
      attempts: r.attempts,
      batches: r.batches,
      winnerMs: r.value.ms,
      format: sent.format,
      bytes: sent.data.length,
      transcodeMs: sent.ms,
    };
  } catch (e) {
    if (e instanceof HedgeFailed) throw new SttUnavailable(`Microsoft speech-to-text: ${e.message}`, e.attempts, e.batches);
    throw e;
  }
}
