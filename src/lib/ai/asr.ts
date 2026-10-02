/**
 * Speech-to-text with Qwen3-ASR on Model Studio (DashScope native API).
 * Supports Malay (`ms`) and English among ~30 languages; WAV or MP3 up to 10 MB.
 * We leave `language` unset so the model auto-detects, which is what mixed
 * Malay/English ("Manglish") entries need, and enable ITN so "five ringgit"
 * comes back as "5 ringgit".
 */
import { env } from "@/lib/env";
import { traced } from "./tracing";
import { ASR_OPTIONS } from "@/prompts/PROMPTS-INGEST-DATA/TRANSCRIBE/qwen3-asr";

export type Transcription = { text: string; language?: string; ms: number };

export const transcribe = traced("qwen3-asr.transcribe", transcribeInner, { runType: "llm" });

async function transcribeInner(audio: Buffer, mimeType: "audio/wav" | "audio/mpeg"): Promise<Transcription> {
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
  });
  const json = (await res.json()) as {
    code?: string;
    message?: string;
    output?: { choices?: { message?: { content?: { text?: string }[]; annotations?: { language?: string }[] } }[] };
  };
  if (!res.ok || json.code) throw new Error(`Qwen ASR failed: ${json.code ?? res.status} ${json.message ?? ""}`.trim());
  const message = json.output?.choices?.[0]?.message;
  const text = (message?.content ?? []).map((c) => c.text ?? "").join(" ").trim();
  return { text, language: message?.annotations?.[0]?.language, ms: Date.now() - started };
}
