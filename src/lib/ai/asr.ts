/**
 * Speech-to-text, two routes chosen by env.stt():
 *  - OpenRouter speech-to-text API (OPENROUTER_STT_MODEL, e.g. microsoft/mai-transcribe-2: 60 languages
 *    including Malay, automatic code-switching). POST /api/v1/audio/transcriptions with base64 WAV.
 *  - Qwen3-ASR on Model Studio (Malay `ms` and English among ~30 languages; WAV/MP3 up to 10 MB).
 * No language hint is sent on either route so mixed Malay/English is auto-detected. If the OpenRouter
 * call fails the Qwen route is tried and the result says so, so a capture never dies on one vendor.
 * STT_ROUTE=qwen|openrouter|auto (or a per-call route) overrides the choice; see sttRoute().
 */
import { env } from "@/lib/env";
import { traced } from "./tracing";
import { clip } from "@/lib/usage/payload";
import { logModelCall } from "@/lib/usage/queue";
import { ASR_OPTIONS } from "@/prompts/PROMPTS-INGEST-DATA/TRANSCRIBE/qwen3-asr";

export type Transcription = { text: string; language?: string; ms: number; route: "openrouter" | "qwen"; model: string; fallbackReason?: string };

type Mime = "audio/wav" | "audio/mpeg";

export const transcribe = traced("transcribe", transcribeInner, { runType: "llm" });

/**
 * Model Studio bills Qwen3-ASR per second of audio; the log counts tokens, so audio is counted at its token rate
 * (25 audio tokens per second, as Qwen's audio encoder emits them) when the response carries no token counts.
 * ai_models prices qwen3-asr-flash per million of those tokens accordingly.
 */
const AUDIO_TOKENS_PER_SECOND = 25;

type AsrUsage = { input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number; seconds?: number };

/** Speech-to-text bypasses the AI SDK, so each call is logged here. The audio itself never reaches the log, only its size. */
function logAsr(model: string, provider: string, audio: Buffer, mimeType: Mime, started: number, out: { text?: string; usage?: AsrUsage; seconds?: number; error?: unknown }) {
  const seconds = out.usage?.seconds ?? out.seconds;
  const input = out.usage?.input_tokens ?? out.usage?.prompt_tokens;
  logModelCall({
    model,
    provider,
    step: "asr",
    inputTokens: input || (seconds ? Math.round(seconds * AUDIO_TOKENS_PER_SECOND) : 0),
    outputTokens: out.usage?.output_tokens ?? out.usage?.completion_tokens,
    durationMs: Date.now() - started,
    error: out.error,
    payload: {
      audio: { bytes: audio.length, mimeType, ...(seconds ? { seconds } : {}) },
      ...(out.usage ? { usage: out.usage } : {}),
      ...(out.text ? { response: clip(out.text) } : {}),
    },
  });
}

/** Which speech-to-text route a capture takes: `auto` = OpenRouter when configured (falling back to Qwen3-ASR), else Qwen3-ASR. */
export type SttRoute = "auto" | "qwen" | "openrouter";

/**
 * STT_ROUTE (env) picks the route for every capture: `qwen` forces Qwen3-ASR, `openrouter` forces OpenRouter (still
 * falling back to Qwen3-ASR on failure, with the reason recorded), `auto` (default) is the configured behaviour above.
 * A per-call `route` (the benchmark's comparison) wins over the env.
 */
export function sttRoute(override?: SttRoute): SttRoute {
  const raw = (override ?? process.env.STT_ROUTE ?? "auto").trim().toLowerCase();
  return raw === "qwen" || raw === "openrouter" ? raw : "auto";
}

/**
 * Why a transcription fell back to Qwen3-ASR, as stored with the capture's decision (which Logs and the capture API
 * return). Fixed phrases only: the provider's own error text is logged on the server and never stored.
 */
const FALLBACK = {
  notConfigured: "The main speech-to-text service is not set up.",
  failed: "The main speech-to-text service did not answer.",
} as const;

/**
 * `context`: words the speaker is likely to say that a general model mishears, such as the names of their own apps
 * and tables ("For Work Tasks…" came back as "For WorkPass…", 2026-10-05). Sent as the vocabulary hint each route
 * supports: OpenRouter's `prompt`, Qwen3-ASR's system message.
 */
async function transcribeInner(audio: Buffer, mimeType: Mime, context?: string, route?: SttRoute): Promise<Transcription> {
  const chosen = sttRoute(route);
  const cfg = env.stt();
  if (chosen === "qwen") return transcribeQwen(audio, mimeType, context);
  if (chosen === "openrouter" && cfg.route !== "openrouter") {
    // Forced but not configured: say so on the result instead of failing the capture.
    const r = await transcribeQwen(audio, mimeType, context);
    console.warn("STT_ROUTE=openrouter but OPENROUTER_API_KEY / OPENROUTER_STT_MODEL are not set; used Qwen3-ASR");
    return { ...r, fallbackReason: FALLBACK.notConfigured };
  }
  if (cfg.route === "openrouter") {
    try {
      return await transcribeOpenRouter(audio, mimeType, cfg.apiKey, cfg.model, context);
    } catch (e) {
      console.warn(`OpenRouter STT failed, falling back to Qwen3-ASR: ${(e as Error).message}`);
      const r = await transcribeQwen(audio, mimeType, context);
      return { ...r, fallbackReason: FALLBACK.failed };
    }
  }
  return transcribeQwen(audio, mimeType, context);
}

async function transcribeOpenRouter(audio: Buffer, mimeType: Mime, apiKey: string, model: string, context?: string): Promise<Transcription> {
  const started = Date.now();
  const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      input_audio: { data: audio.toString("base64"), format: mimeType === "audio/mpeg" ? "mp3" : "wav" },
      response_format: "verbose_json",
      ...(context ? { prompt: context } : {}),
    }),
    signal: AbortSignal.timeout(20_000),
  }).catch((error: unknown) => {
    logAsr(model, "openrouter", audio, mimeType, started, { error });
    throw error;
  });
  const json = (await res.json().catch(() => ({}))) as { text?: string; language?: string; duration?: number; usage?: AsrUsage; error?: { message?: string } | string };
  if (!res.ok || json.error) {
    const msg = typeof json.error === "string" ? json.error : json.error?.message;
    const error = new Error(`OpenRouter STT ${res.status}: ${msg ?? "unknown error"}`);
    logAsr(model, "openrouter", audio, mimeType, started, { error });
    throw error;
  }
  logAsr(model, "openrouter", audio, mimeType, started, { text: json.text, usage: json.usage, seconds: json.duration });
  return { text: (json.text ?? "").trim(), language: json.language, ms: Date.now() - started, route: "openrouter", model };
}

async function transcribeQwen(audio: Buffer, mimeType: Mime, context?: string): Promise<Transcription> {
  const cfg = env.dashscope();
  const started = Date.now();
  const res = await fetch(`${cfg.baseUrl}/api/v1/services/aigc/multimodal-generation/generation`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: cfg.asrModel,
      input: {
        messages: [
          // Qwen3-ASR reads a system message as context for recognising names and terms; it is not an instruction.
          ...(context ? [{ role: "system", content: [{ text: context }] }] : []),
          { role: "user", content: [{ audio: `data:${mimeType};base64,${audio.toString("base64")}` }] },
        ],
      },
      parameters: { asr_options: ASR_OPTIONS },
    }),
    signal: AbortSignal.timeout(20_000),
  }).catch((error: unknown) => {
    logAsr(cfg.asrModel, "dashscope", audio, mimeType, started, { error });
    throw error;
  });
  const json = (await res.json().catch(() => ({}))) as {
    code?: string;
    message?: string;
    output?: { choices?: { message?: { content?: { text?: string }[]; annotations?: { language?: string }[] } }[] };
    usage?: AsrUsage;
  };
  if (!res.ok || json.code) {
    const error = new Error(`Qwen ASR failed: ${json.code ?? res.status} ${json.message ?? ""}`.trim());
    logAsr(cfg.asrModel, "dashscope", audio, mimeType, started, { error });
    throw error;
  }
  const message = json.output?.choices?.[0]?.message;
  const text = (message?.content ?? []).map((c) => c.text ?? "").join(" ").trim();
  logAsr(cfg.asrModel, "dashscope", audio, mimeType, started, { text, usage: json.usage });
  return { text, language: message?.annotations?.[0]?.language, ms: Date.now() - started, route: "qwen", model: cfg.asrModel };
}
