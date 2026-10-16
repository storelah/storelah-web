/**
 * Capture speech-to-text: OpenRouter's POST /api/v1/audio/transcriptions with OPENROUTER_STT_MODEL (default and
 * documented value x-ai/grok-stt-1.0), base64 WAV/MP3 in a JSON body. There is no second vendor: Qwen3-ASR is never
 * used for captures (it fails on broken English and Malay), and Microsoft MAI is no longer used either.
 *
 * Streaming is not available on this route: OpenRouter's transcription endpoint answers one JSON body, with no stream
 * mode (checked 2026-10-14). Grok STT does stream over xAI's own wss://api.x.ai/v1/stt or Vercel AI Gateway, but both
 * need a key this app does not have, so latency is cut on the batch request instead.
 *
 * Latency is bounded by parallel and hedged requests instead of a long timeout. The target is tap-to-send to "Saved to
 * <App>" within 3 s at p95, and the rest of the path (upload, decide, SSE) takes ~0.75 s, so speech-to-text must answer
 * within ~2 s. Two measurements of one grok request (2026-10-14, real Malay/English clips): the model benchmark, 80
 * calls on 10 clips, p50 1.02 s, p95 1.39 s, worst 1.51 s; and 24 timed requests through this code on the branch, p50
 * 1.02 s, p95 2.12 s, worst 3.4 s. The policy is tuned on the slower second set: the earlier policy (one request, hedges at 1.1 s and 2.0 s) gave speech-to-text
 * p95 2.1 to 2.9 s, because a hedge fired at 1.1 s itself needs ~1 s more. Resampling those requests, two requests sent
 * together with one hedge at 1.0 s give p50 ~0.93 s, p95 ~1.54 s, p99 ~1.7 s. A grok request costs USD 0.10 per hour of
 * audio, so the second request of a 4 s clip costs about USD 0.0001. sttPolicyFor() therefore:
 *  - sends `parallel` (2) identical requests at once, and a hedge at ~1.0 s while nothing has answered (all requests
 *    stay in flight; the first non-empty answer wins and the others are aborted);
 *  - gives each attempt ~2.2 s;
 *  - scales the timeout and the hedge with the clip's length (from the WAV header, or the byte length for MP3), so a
 *    long recording (the dock allows 120 s, ~3.8 MB of WAV) is not timed out on every attempt. Checked on long clips
 *    (2026-10-14, two requests each from a dev machine): 30 s took 2.2 and 4.9 s, 60 s 2.6 and 8.4 s, 120 s 3.4 and
 *    3.8 s. The usual answer fits the scaled timeout (4.0 s, 5.8 s, 9.4 s) and the slow tail is what the second
 *    request and the hedge cover; a capture whose requests all time out is retried by its job (below);
 *  - treats an empty transcript, an error or a timeout as a failed attempt, replaced at once while calls remain (an
 *    empty one only when no other request is still out);
 *  - gives up after `maxEmpty` (2) empty transcripts: grok answers a clip it cannot hear with nothing, fast and every
 *    time (one clip: 6 of 6 requests empty), so a third request only adds cost and a second of waiting;
 *  - sends at most maxCalls (3) paid requests per transcribe() call (one per job attempt; a job retry that has no saved
 *    transcript yet transcribes again). When all fail, transcribe() throws SttFailedError. When the clip itself came
 *    back empty (`unheard`) the pipeline fails the capture with the plain STT_FAILED_MESSAGE; any
 *    other failure (a burst of 429s, an outage, timeouts) is thrown on, so the capture job retries it with backoff
 *    from the stored audio. SttFailedError.failures holds internal codes only (timeout, empty, empty_hint,
 *    http_<status>, network, error); the provider's own text stays in the server log and the usage log.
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
  /** Paid requests sent (1 to STT_POLICY.maxCalls), the hedges and any replacements included. */
  attempts: number;
  /** A hedge request was fired (nothing had answered by the first of hedgeAtMs). */
  hedged: boolean;
  /** How many key terms were sent with the winning request (0: none). */
  keyterms: number;
};

/** The capture's reason when no attempt produced a transcript. Plain on purpose: no provider text reaches the card. */
export const STT_FAILED_MESSAGE = "Couldn't hear that — try again";

export type SttPolicy = {
  /** How long one request may take before it counts as failed (and is replaced while calls remain). */
  attemptTimeoutMs: number;
  /** Identical requests sent at once at the start (default 1); the first non-empty answer wins. */
  parallel?: number;
  /** When, from the first request, another identical request is fired while nothing has answered yet. Ascending. */
  hedgeAtMs: readonly number[];
  /** Paid requests per transcribe() call (one per job attempt), the parallel ones, hedges and replacements included. */
  maxCalls: number;
  /** Empty transcripts after which the capture fails without waiting for the requests still in flight (default: no limit). */
  maxEmpty?: number;
};

/** A short clip (the usual capture, 2 to 5 s): the bases of sttPolicyFor(). */
export const STT_POLICY: SttPolicy = { attemptTimeoutMs: 2_200, parallel: 2, hedgeAtMs: [1_000], maxCalls: 3, maxEmpty: 2 };
/** Extra time per second of audio (upload and transcription of a long clip). Estimates; capped at STT_MAX_TIMEOUT_MS. */
const PER_AUDIO_SECOND = { attemptTimeoutMs: 60, hedgeAtMs: [30] };
const STT_MAX_TIMEOUT_MS = 20_000;

/**
 * Seconds of audio in a capture: from the WAV header's byte rate (the dock records 16 kHz 16-bit mono WAV), else the
 * byte length at 128 kbit/s for MP3. 0 when it cannot be told.
 *
 * The header's chunks are walked: iOS writes a JUNK chunk before "fmt " and an FLLR one before "data", so the byte rate
 * is not at the canonical offset 28 there (read there, it is 0 and every long iOS clip got the short-clip timeout). A
 * header with no "fmt " chunk falls back to that offset.
 */
export function audioSeconds(audio: Buffer, mimeType: Mime): number {
  if (mimeType === "audio/wav" && audio.length >= 44 && audio.toString("ascii", 0, 4) === "RIFF" && audio.toString("ascii", 8, 12) === "WAVE") {
    const { byteRate, dataStart, dataBytes } = wavLayout(audio);
    if (byteRate > 0) return Math.max(0, dataBytes ?? audio.length - dataStart) / byteRate;
  }
  if (mimeType === "audio/mpeg") return audio.length / 16_000;
  return 0;
}

/** The WAV's byte rate and where its samples are: from its "fmt " and "data" chunks, else the canonical 44-byte header. */
function wavLayout(audio: Buffer): { byteRate: number; dataStart: number; dataBytes?: number } {
  let byteRate = 0;
  let sawFmt = false;
  for (let at = 12; at + 8 <= audio.length; ) {
    const id = audio.toString("ascii", at, at + 4);
    const size = audio.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt " && body + 12 <= audio.length) {
      byteRate = audio.readUInt32LE(body + 8);
      sawFmt = true;
    } else if (id === "data" && sawFmt) {
      // A recorder still writing (or one that never patched the size) leaves 0 or a size past the end.
      const rest = audio.length - body;
      return { byteRate, dataStart: body, dataBytes: size > 0 && size <= rest ? size : rest };
    }
    at = body + size + (size % 2);
  }
  return sawFmt ? { byteRate, dataStart: 44 } : { byteRate: audio.readUInt32LE(28), dataStart: 44 };
}

/** The hedging policy for one clip: STT_POLICY plus a little per second of audio. */
export function sttPolicyFor(seconds: number): SttPolicy {
  const s = Math.max(0, Math.min(seconds, 600));
  const cap = (ms: number) => Math.round(Math.min(ms, STT_MAX_TIMEOUT_MS));
  return {
    ...STT_POLICY,
    attemptTimeoutMs: cap(STT_POLICY.attemptTimeoutMs + PER_AUDIO_SECOND.attemptTimeoutMs * s),
    hedgeAtMs: STT_POLICY.hedgeAtMs.map((at, i) => cap(at + (PER_AUDIO_SECOND.hedgeAtMs[i] ?? 0) * s)),
  };
}

/** A failed attempt with an internal code (what SttFailedError.failures keeps); the message is for the server log. */
export class SttAttemptError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SttAttemptError";
  }
}

const failureCode = (e: unknown) => (e instanceof SttAttemptError ? e.code : "error");

/** The failure codes of an answer that came back empty (with or without the key-term hint). */
const EMPTY_CODES = new Set(["empty", "empty_hint"]);

/**
 * Every attempt failed (error, timeout or empty transcript). `failures` are internal codes, one per attempt.
 * `unheard`: the clip itself came back empty (maxEmpty empty answers, or nothing but empty answers), so asking again
 * would not help; otherwise the failure is the provider's (rate limit, outage, timeouts) and worth a later retry.
 */
export class SttFailedError extends Error {
  constructor(
    readonly attempts: number,
    readonly hedged: boolean,
    readonly failures: string[],
    readonly unheard: boolean,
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
    let empty = 0;
    const failures: string[] = [];
    const live = new Set<AbortController>();

    const stop = () => {
      done = true;
      for (const t of hedgeTimers) clearTimeout(t);
      for (const c of live) c.abort(new Error("another attempt answered first"));
      live.clear();
    };

    const launch = () => {
      const index = started++;
      inFlight++;
      const ctl = new AbortController();
      live.add(ctl);
      const timer = setTimeout(() => ctl.abort(new SttAttemptError("timeout", `timed out after ${policy.attemptTimeoutMs} ms`)), policy.attemptTimeoutMs);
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
          if (!value.text.trim()) return failed("empty", "empty transcript");
          stop();
          resolve({ value, attempts: started, hedged });
        },
        (e: unknown) => {
          settle();
          if (done) return;
          failed(failureCode(e), e instanceof Error ? e.message : String(e));
        },
      );
    };

    const failed = (code: string, why: string) => {
      failures.push(code);
      console.warn(`[stt] attempt failed (${code}): ${why.slice(0, 200)}`);
      if (code === "empty") empty++;
      // Enough empty answers: this clip has nothing grok can hear, and the requests still in flight would say the same.
      if (empty >= (policy.maxEmpty ?? Infinity)) {
        stop();
        return reject(new SttFailedError(started, hedged, failures, true));
      }
      // An empty answer while another request is still out is not replaced at once: the clip, not the request, is the
      // likely cause, so the one in flight decides (and the hedge timer still fires if nothing has answered).
      if (code === "empty" && inFlight > 0) return;
      if (started < policy.maxCalls) return launch();
      if (inFlight === 0) {
        stop();
        reject(new SttFailedError(started, hedged, failures, failures.every((c) => EMPTY_CODES.has(c))));
      }
    };

    // Each hedge fires only while nothing has answered and calls remain; an attempt replaced after a failure counts.
    const hedgeTimers = policy.hedgeAtMs.map((at) =>
      setTimeout(() => {
        if (done || inFlight === 0 || started >= policy.maxCalls) return;
        hedged = true;
        launch();
      }, at),
    );

    const first = Math.max(1, Math.min(policy.parallel ?? 1, policy.maxCalls));
    for (let i = 0; i < first && !done; i++) launch();
  });
}

export const transcribe = traced("transcribe", transcribeInner, { runType: "llm" });

/**
 * Whether transcribe() uses its `vocabulary` (OPENROUTER_STT_KEYTERMS=true). When it does not (the default), the
 * pipeline starts transcribing before it has loaded the app and table names.
 */
export function sttUsesVocabulary(): boolean {
  return env.sttKeyterms();
}

/**
 * `vocabulary`: words the speaker is likely to say that a general model mishears, such as the names of their own apps
 * and tables ("For Work Tasks…" came back as "For WorkPass…", 2026-10-05). Sent as xAI key terms only when
 * OPENROUTER_STT_KEYTERMS=true (see above).
 */
async function transcribeInner(audio: Buffer, mimeType: Mime, vocabulary?: readonly string[], policy: SttPolicy = sttPolicyFor(audioSeconds(audio, mimeType))): Promise<Transcription> {
  const { apiKey, model, keyterms: hintOn } = env.stt();
  const provider = hintOn ? hintProvider(model) : null;
  const terms = provider ? keyterms(vocabulary) : [];
  let useHint = terms.length > 0;
  const started = Date.now();
  const out = await hedgedAttempts<Answer>(async (signal) => {
    const hint = useHint;
    try {
      const answer = await requestOpenRouter(audio, mimeType, apiKey, model, hint && provider ? { provider, terms } : null, signal);
      // The hint can make grok return nothing at all: the next attempts go without it, and this empty answer does not
      // count toward maxEmpty (it says nothing about the clip).
      if (hint && !answer.text) {
        useHint = false;
        throw new SttAttemptError("empty_hint", "empty transcript with the key-term hint");
      }
      return answer;
    } catch (e) {
      // A rejected hint (a term xAI refuses) must not cost the capture: the next attempts go without it.
      if (hint && e instanceof SttHttpError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) useHint = false;
      throw e;
    }
  }, policy);
  return { text: out.value.text, language: out.value.language, ms: Date.now() - started, route: "openrouter", model, attempts: out.attempts, hedged: out.hedged, keyterms: out.value.keyterms };
}

class SttHttpError extends SttAttemptError {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(`http_${status}`, message);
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
    if (signal.aborted && signal.reason instanceof Error) throw signal.reason;
    throw new SttAttemptError("network", error instanceof Error ? error.message : String(error));
  });
  const json = (await res.json().catch(() => ({}))) as { text?: string; language?: string; duration?: number; usage?: AsrUsage; error?: { message?: string } | string };
  // Aborted while the body was read (a losing hedge, a timeout): logged as the error it is, not as an empty answer.
  if (signal.aborted) {
    logAsr(model, audio, mimeType, started, { error: signal.reason, keyterms: sent });
    throw signal.reason instanceof Error ? signal.reason : new SttAttemptError("aborted", String(signal.reason));
  }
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

/** Keep-warm: at most one per WARM_EVERY_MS per process. */
const WARM_EVERY_MS = 2_500;
let lastWarm = 0;

/**
 * Opens (or keeps open) this server's HTTPS connection to OpenRouter while the person is still speaking, so the
 * transcription request that follows skips the TCP and TLS handshakes. Node's fetch keeps an idle connection for ~4 s,
 * so the dock calls this when the microphone opens and every few seconds while it records
 * (POST /api/capture/warm). The request is OpenRouter's free GET /api/v1/key; its answer is ignored and a failure is
 * only logged. Never throws.
 */
export function warmStt(): void {
  const now = Date.now();
  if (now - lastWarm < WARM_EVERY_MS) return;
  lastWarm = now;
  let apiKey: string;
  try {
    apiKey = env.stt().apiKey;
  } catch {
    return;
  }
  void fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(5_000) })
    .then((res) => res.arrayBuffer())
    .catch((e: Error) => console.warn(`[stt] keep-warm failed: ${e.message}`));
}
