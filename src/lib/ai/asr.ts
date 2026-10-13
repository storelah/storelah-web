/**
 * Capture speech-to-text: OpenRouter's POST /api/v1/audio/transcriptions with OPENROUTER_STT_MODEL (default and
 * documented value x-ai/grok-stt-1.0), base64 WAV/MP3 in a JSON body. There is no second vendor: Qwen3-ASR is never
 * used for captures (it fails on broken English and Malay), and Microsoft MAI is no longer used either.
 *
 * Latency is bounded by hedging instead of a long timeout (2026-10-14 benchmark, 80 calls on real Malay/English
 * clips: grok-stt-1.0 p50 1.02 s, p95 1.39 s, max 1.51 s, but one EMPTY transcript and one different answer on a
 * repeat):
 *  - each attempt gets STT_POLICY.attemptTimeoutMs (3 s);
 *  - when nothing has answered after hedgeAfterMs (1.5 s), ONE identical hedge request is fired and the first
 *    non-empty answer wins, the other is aborted;
 *  - an empty transcript, an error or a timeout is a failed attempt, replaced at once while calls remain;
 *  - at most maxCalls (3) paid calls per capture. When all fail, transcribe() throws SttFailedError and the pipeline
 *    fails the capture with the plain STT_FAILED_MESSAGE (never the provider's text).
 *
 * Vocabulary hint: OFF by default. OpenRouter does forward xAI's `keyterm` through `provider.options.xai` (verified
 * 2026-10-14: a 51+ character term is rejected with "Provider returned 400", and ["nasi lemak", "ringgit"] turned
 * "Save fire and gun asalamu alaikum." into "Save five ringgit nasi lemak today."), but the app and table names as key
 * terms made grok return an EMPTY transcript for a clip it otherwise hears as "Nasi lemak five ringgit." (4 of 4 with
 * ["Expenses", "Daily Spending"], 1 of 1 fine without). OPENROUTER_STT_KEYTERMS=true sends them anyway; then a hinted
 * request that is rejected with a 4xx or comes back empty makes the remaining attempts go without the hint. xAI takes
 * at most 100 terms of up to 50 characters; longer names are dropped. The old top-level `prompt` field is not sent
 * (OpenRouter ignored it). No language hint, so Malay/English mixing is auto-detected.
 */
import { env } from "@/lib/env";
import { traced } from "./tracing";
import { clip } from "@/lib/usage/payload";
import { logModelCall } from "@/lib/usage/queue";

type Mime = "audio/wav" | "audio/mpeg";

export type Transcription = {
  text: string;
  language?: string;
  /** The whole wait, from the first request to the winning answer. */
  ms: number;
  route: "openrouter";
  model: string;
  /** Paid requests sent (1 to STT_POLICY.maxCalls), the hedge and any retries included. */
  attempts: number;
  /** The hedge request was fired (nothing had answered after hedgeAfterMs). */
  hedged: boolean;
  /** How many key terms were sent with the winning request (0: none). */
  keyterms: number;
};

/** The capture's reason when no attempt produced a transcript. Plain on purpose: no provider text reaches the card. */
export const STT_FAILED_MESSAGE = "Couldn't hear that — try again";

export const STT_POLICY = { attemptTimeoutMs: 3_000, hedgeAfterMs: 1_500, maxCalls: 3 };
export type SttPolicy = typeof STT_POLICY;

/** Every attempt failed (error, timeout or empty transcript). `failures` are short internal reasons, one per attempt. */
export class SttFailedError extends Error {
  constructor(
    readonly attempts: number,
    readonly hedged: boolean,
    readonly failures: string[],
  ) {
    super(`speech-to-text failed after ${attempts} attempt(s): ${failures.join("; ")}`);
    this.name = "SttFailedError";
  }
}

/** xAI keyterm limits: up to 100 terms, each up to 50 characters. Case-insensitive duplicates and blanks are dropped. */
export const KEYTERM_LIMITS = { maxTerms: 100, maxChars: 50 };
export function keyterms(names: readonly string[] = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const term = raw.replace(/\s+/g, " ").trim();
    const key = term.toLowerCase();
    if (!term || term.length > KEYTERM_LIMITS.maxChars || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length === KEYTERM_LIMITS.maxTerms) break;
  }
  return out;
}

/** The OpenRouter provider slug whose options carry the keyterm hint, by model prefix. Other models get no hint. */
function hintProvider(model: string): string | null {
  return model.startsWith("x-ai/") ? "xai" : null;
}

type Answer = { text: string; language?: string; keyterms: number };

/**
 * Runs `attempt` under the hedging policy above and resolves with the first non-empty answer. Pure orchestration
 * (no I/O of its own), so it is tested with fake attempts. Each attempt receives a signal that aborts on its own
 * timeout or when another attempt wins.
 */
export function hedgedAttempts<T extends { text: string }>(
  attempt: (signal: AbortSignal, index: number) => Promise<T>,
  policy: SttPolicy = STT_POLICY,
): Promise<{ value: T; attempts: number; hedged: boolean }> {
  return new Promise((resolve, reject) => {
    let started = 0;
    let inFlight = 0;
    let done = false;
    let hedged = false;
    const failures: string[] = [];
    const live = new Set<AbortController>();

    const stop = () => {
      done = true;
      clearTimeout(hedgeTimer);
      for (const c of live) c.abort(new Error("another attempt answered first"));
      live.clear();
    };

    const launch = () => {
      const index = started++;
      inFlight++;
      const ctl = new AbortController();
      live.add(ctl);
      const timer = setTimeout(() => ctl.abort(new Error(`timed out after ${policy.attemptTimeoutMs} ms`)), policy.attemptTimeoutMs);
      const settle = () => {
        clearTimeout(timer);
        live.delete(ctl);
        inFlight--;
      };
      // An attempt that ignores its signal still loses at its timeout.
      const timedOut = new Promise<never>((_, no) => ctl.signal.addEventListener("abort", () => no(ctl.signal.reason), { once: true }));
      Promise.race([attempt(ctl.signal, index), timedOut]).then(
        (value) => {
          settle();
          if (done) return;
          if (!value.text.trim()) return failed("empty transcript");
          stop();
          resolve({ value, attempts: started, hedged });
        },
        (e: unknown) => {
          settle();
          if (done) return;
          failed(e instanceof Error ? e.message : String(e));
        },
      );
    };

    const failed = (why: string) => {
      failures.push(why.slice(0, 120));
      if (started < policy.maxCalls) return launch();
      if (inFlight === 0) {
        stop();
        reject(new SttFailedError(started, hedged, failures));
      }
    };

    const hedgeTimer = setTimeout(() => {
      if (done || hedged || inFlight === 0 || started >= policy.maxCalls) return;
      hedged = true;
      launch();
    }, policy.hedgeAfterMs);

    launch();
  });
}

export const transcribe = traced("transcribe", transcribeInner, { runType: "llm" });

/**
 * `vocabulary`: words the speaker is likely to say that a general model mishears, such as the names of their own apps
 * and tables ("For Work Tasks…" came back as "For WorkPass…", 2026-10-05). Sent as xAI key terms only when
 * OPENROUTER_STT_KEYTERMS=true (see above).
 */
async function transcribeInner(audio: Buffer, mimeType: Mime, vocabulary?: readonly string[], policy: SttPolicy = STT_POLICY): Promise<Transcription> {
  const { apiKey, model, keyterms: hintOn } = env.stt();
  const provider = hintOn ? hintProvider(model) : null;
  const terms = provider ? keyterms(vocabulary) : [];
  let useHint = terms.length > 0;
  const started = Date.now();
  const out = await hedgedAttempts<Answer>(async (signal) => {
    const hint = useHint;
    try {
      const answer = await requestOpenRouter(audio, mimeType, apiKey, model, hint && provider ? { provider, terms } : null, signal);
      // The hint can make grok return nothing at all: the next attempts go without it.
      if (hint && !answer.text) useHint = false;
      return answer;
    } catch (e) {
      // A rejected hint (a term xAI refuses) must not cost the capture: the next attempts go without it.
      if (hint && e instanceof SttHttpError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) useHint = false;
      throw e;
    }
  }, policy);
  return { text: out.value.text, language: out.value.language, ms: Date.now() - started, route: "openrouter", model, attempts: out.attempts, hedged: out.hedged, keyterms: out.value.keyterms };
}

class SttHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Speech-to-text bypasses the AI SDK, so each paid request is logged here (the losing hedge included, as an error, since
 * it may still be billed). OpenRouter reports seconds of audio; the log counts them at 25 tokens per second, the rate
 * ai_models prices x-ai/grok-stt-1.0 at. The audio itself never reaches the log, only its size.
 */
const AUDIO_TOKENS_PER_SECOND = 25;
type AsrUsage = { input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number; seconds?: number };

function logAsr(model: string, audio: Buffer, mimeType: Mime, started: number, out: { text?: string; usage?: AsrUsage; seconds?: number; keyterms?: number; error?: unknown }) {
  const seconds = out.usage?.seconds ?? out.seconds;
  const input = out.usage?.input_tokens ?? out.usage?.prompt_tokens;
  logModelCall({
    model,
    provider: "openrouter",
    step: "asr",
    inputTokens: input || (seconds ? Math.round(seconds * AUDIO_TOKENS_PER_SECOND) : 0),
    outputTokens: out.usage?.output_tokens ?? out.usage?.completion_tokens,
    durationMs: Date.now() - started,
    error: out.error,
    payload: {
      audio: { bytes: audio.length, mimeType, ...(seconds ? { seconds } : {}) },
      ...(out.keyterms ? { keyterms: out.keyterms } : {}),
      ...(out.usage ? { usage: out.usage } : {}),
      ...(out.text ? { response: clip(out.text) } : {}),
    },
  });
}

async function requestOpenRouter(audio: Buffer, mimeType: Mime, apiKey: string, model: string, hint: { provider: string; terms: string[] } | null, signal: AbortSignal): Promise<Answer> {
  const started = Date.now();
  const sent = hint?.terms.length ?? 0;
  const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      input_audio: { data: audio.toString("base64"), format: mimeType === "audio/mpeg" ? "mp3" : "wav" },
      response_format: "verbose_json",
      ...(hint ? { provider: { options: { [hint.provider]: { keyterm: hint.terms } } } } : {}),
    }),
    signal,
  }).catch((error: unknown) => {
    logAsr(model, audio, mimeType, started, { error: signal.aborted ? signal.reason : error, keyterms: sent });
    throw signal.aborted && signal.reason instanceof Error ? signal.reason : error;
  });
  const json = (await res.json().catch(() => ({}))) as { text?: string; language?: string; duration?: number; usage?: AsrUsage; error?: { message?: string } | string };
  if (!res.ok || json.error) {
    const msg = typeof json.error === "string" ? json.error : json.error?.message;
    const error = new SttHttpError(res.status, `OpenRouter STT ${res.status}: ${msg ?? "unknown error"}`);
    logAsr(model, audio, mimeType, started, { error, keyterms: sent });
    throw error;
  }
  const text = (json.text ?? "").trim();
  logAsr(model, audio, mimeType, started, { text, usage: json.usage, seconds: json.duration, keyterms: sent });
  return { text, language: json.language, keyterms: sent };
}
