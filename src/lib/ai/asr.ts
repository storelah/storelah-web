/**
 * Speech-to-text, two routes chosen by env.stt():
 *  - OpenRouter speech-to-text API (OPENROUTER_STT_MODEL, e.g. microsoft/mai-transcribe-2: 60 languages
 *    including Malay, automatic code-switching). POST /api/v1/audio/transcriptions with base64 WAV.
 *  - Qwen3-ASR on Model Studio (Malay `ms` and English among ~30 languages; WAV/MP3 up to 10 MB).
 * No language hint is sent on either route so mixed Malay/English is auto-detected. If the OpenRouter
 * call fails the Qwen route is tried and the result says so, so a capture never dies on one vendor.
 */
import { env } from "@/lib/env";
import { traced } from "./tracing";
import { ASR_OPTIONS } from "@/prompts/PROMPTS-INGEST-DATA/TRANSCRIBE/qwen3-asr";

export type Transcription = { text: string; language?: string; ms: number; route: "openrouter" | "qwen"; model: string; fallbackReason?: string };

type Mime = "audio/wav" | "audio/mpeg";

export const transcribe = traced("transcribe", transcribeInner, { runType: "llm" });

async function transcribeInner(audio: Buffer, mimeType: Mime): Promise<Transcription> {
  const cfg = env.stt();
  if (cfg.route === "openrouter") {
    try {
      return await transcribeOpenRouter(audio, mimeType, cfg.apiKey, cfg.model);
    } catch (e) {
      console.warn(`OpenRouter STT failed, falling back to Qwen3-ASR: ${(e as Error).message}`);
      const r = await transcribeQwen(audio, mimeType);
      return { ...r, fallbackReason: (e as Error).message.slice(0, 160) };
    }
  }
  return transcribeQwen(audio, mimeType);
}

async function transcribeOpenRouter(audio: Buffer, mimeType: Mime, apiKey: string, model: string): Promise<Transcription> {
  const started = Date.now();
  const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      input_audio: { data: audio.toString("base64"), format: mimeType === "audio/mpeg" ? "mp3" : "wav" },
      response_format: "verbose_json",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json()) as { text?: string; language?: string; duration?: number; error?: { message?: string } | string };
  if (!res.ok || json.error) {
    const msg = typeof json.error === "string" ? json.error : json.error?.message;
    throw new Error(`OpenRouter STT ${res.status}: ${msg ?? "unknown error"}`);
  }
  return { text: (json.text ?? "").trim(), language: json.language, ms: Date.now() - started, route: "openrouter", model };
}

async function transcribeQwen(audio: Buffer, mimeType: Mime): Promise<Transcription> {
  const cfg = env.dashscope();
  const started = Date.now();
  const res = await fetch(`${cfg.baseUrl}/api/v1/services/aigc/multimodal-generation/generation`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: cfg.asrModel,
      input: {
        messages: [{ role: "user", content: [{ audio: `data:${mimeType};base64,${audio.toString("base64")}` }] }],
      },
      parameters: { asr_options: ASR_OPTIONS },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json()) as {
    code?: string;
    message?: string;
    output?: { choices?: { message?: { content?: { text?: string }[]; annotations?: { language?: string }[] } }[] };
  };
  if (!res.ok || json.code) throw new Error(`Qwen ASR failed: ${json.code ?? res.status} ${json.message ?? ""}`.trim());
  const message = json.output?.choices?.[0]?.message;
  const text = (message?.content ?? []).map((c) => c.text ?? "").join(" ").trim();
  return { text, language: message?.annotations?.[0]?.language, ms: Date.now() - started, route: "qwen", model: cfg.asrModel };
}
