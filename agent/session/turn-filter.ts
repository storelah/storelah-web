/**
 * Echo and noise filter: decides, before any Jev, LLM or TTS work, whether something the ASR heard is a user turn.
 *
 * On a loudspeaker the agent hears itself (what the browser's echo canceller leaves), and noise comes back from the ASR
 * as one-word fragments ("Like." "If." "It."). Each of those used to become a turn: a Jev call, often an LLM reply and
 * its speech, and an interruption of what the agent was saying (2026-10-06). A heard text is dropped when it is:
 *
 *  - vocabulary: nothing but the ASR's own recognition hint, leaked (src/lib/ingest/vocab-echo.ts);
 *  - echo: it began while the agent was speaking, or within `windowMs` after it stopped, and at least `minOverlap` of
 *    its words are in what the agent just said. Kept anyway when it began after the agent stopped and reads as an
 *    answer (a command word, a number, or one of the user's table or app names): "Expenses" right after "Expenses or
 *    Savings?" is the user answering;
 *  - filler: at most 2 words, every one a filler word (FILLER_WORDS), no digit;
 *  - noise: at most 2 words heard over the agent (or within the window), with no digit, parsed value, command word or
 *    table/app name — unless a question is pending and it began after the agent stopped (a one-word answer such as
 *    "coffee").
 *
 * "yes", "no", "the first one", "undo", "lunch 12 ringgit" and a table name always pass. The rules are pure
 * (`classifyHeard`); `EchoGuard` keeps the timing state they read, fed from the session's events.
 */
import { FILLER_WORDS, isFillerOnly, stripVocabularyEcho, wordsOf } from "@/lib/ingest/vocab-echo";
import type { Route, RouterCall, SchemaSnapshot } from "../contracts";

/** The user's own words for their data: every app and table name (the ASR vocabulary, and the filter's "names"). */
export const vocabularyOf = (s: SchemaSnapshot): string[] => [...new Set(s.tables.flatMap((t) => [t.app.name, t.label]))];

export type DropReason = "vocabulary" | "echo" | "filler" | "noise";
export type Verdict = { drop: false; text: string } | { drop: true; reason: DropReason };

/** Words that make a short turn meaningful on their own: answers, commands, greetings and question words (EN + MS). */
export const COMMAND_WORDS = new Set(
  (
    "yes yeah yep yup ya ye yah ok okay okey sure correct right betul no nope nah tak tidak bukan jangan " +
    "undo cancel stop delete remove change move fix wrong salah batal padam buang tukar ubah " +
    "first second third last both neither none one two three satu dua tiga pertama kedua " +
    "hello hi hey thanks thank terima kasih bye " +
    "what how when where which who why total summary help berapa apa bila mana siapa kenapa jumlah " +
    "today yesterday tomorrow hari semalam esok"
  ).split(/\s+/),
);

export type FilterConfig = {
  /** After the agent stops speaking, how long a heard text still counts as possibly its echo. */
  windowMs: number;
  /** Share of a heard text's words found in the agent's recent speech for it to be its echo. */
  minOverlap: number;
};

export const FILTER_DEFAULTS: FilterConfig = { windowMs: 800, minOverlap: 0.6 };

/** When the heard speech began, relative to the agent's speech. */
export type Overlap = "during" | "after" | "none";

export type HeardContext = {
  /** The user's app and table names (the ASR vocabulary). */
  vocabulary: readonly string[];
  /** A clarification question is waiting for an answer. */
  pending: boolean;
  /** Values the deterministic parser found in the text (amounts, quantities, dates). */
  parsedCount: number;
  overlap: Overlap;
  /** What the agent said recently (its current or last utterances). */
  agentText: string;
  minOverlap: number;
};

function vocabularyWords(vocabulary: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const name of vocabulary) for (const w of wordsOf(name)) if (!FILLER_WORDS.has(w)) out.add(w);
  return out;
}

/** True when the text has something an answer or command is made of: a digit, a parsed value, a command word, a name. */
function answerLike(words: string[], text: string, ctx: Pick<HeardContext, "vocabulary" | "parsedCount">): boolean {
  if (/\p{N}/u.test(text) || ctx.parsedCount > 0) return true;
  if (words.some((w) => COMMAND_WORDS.has(w))) return true;
  const names = vocabularyWords(ctx.vocabulary);
  return words.some((w) => names.has(w));
}

/** Share of the text's non-filler words (all its words when it has only filler) that occur in `agentText`. */
export function overlapRatio(text: string, agentText: string): number {
  const said = new Set(wordsOf(agentText));
  if (said.size === 0) return 0;
  const all = wordsOf(text);
  const content = all.filter((w) => !FILLER_WORDS.has(w));
  const words = content.length > 0 ? content : all;
  if (words.length === 0) return 0;
  return words.filter((w) => said.has(w)).length / words.length;
}

/** The filter's rules, pure. `text` is what the ASR returned (a final segment, or the whole turn). */
export function classifyHeard(text: string, ctx: HeardContext): Verdict {
  const raw = text.trim();
  const cleaned = stripVocabularyEcho(raw, ctx.vocabulary);
  if (raw && !cleaned) return { drop: true, reason: "vocabulary" };
  const words = wordsOf(cleaned);
  if (words.length === 0 || (words.length <= 2 && isFillerOnly(cleaned))) return { drop: true, reason: "filler" };
  const answer = answerLike(words, cleaned, ctx);
  if (ctx.overlap !== "none" && overlapRatio(cleaned, ctx.agentText) >= ctx.minOverlap && !(ctx.overlap === "after" && answer)) {
    return { drop: true, reason: "echo" };
  }
  if (ctx.overlap !== "none" && words.length <= 2 && !answer && !(ctx.pending && ctx.overlap === "after")) {
    return { drop: true, reason: "noise" };
  }
  return { drop: false, text: cleaned };
}

/**
 * Whether a clarify route is about a real entry, and so worth a question and a needs_confirmation capture in Logs: the
 * open question asked again, or a turn with a parsed value (amount, quantity, date), or a table at or above the router's
 * table threshold (process.ts asks nothing otherwise).
 */
export function plausibleEntry(call: Pick<RouterCall, "parsed">, route: Extract<Route, { kind: "clarify" }>, pendingTurnId: string | null, tableMin: number): boolean {
  if (pendingTurnId !== null && route.pending.turnId === pendingTurnId) return true;
  if (call.parsed.candidates.length > 0) return true;
  return (route.alternatives[0]?.probability ?? 0) >= tableMin;
}

/** A user speech start older than this is not the start of what the ASR just returned. */
const STALE_START_MS = 15_000;
/** How long the agent's earlier lines are kept for the echo comparison. */
const AGENT_TEXT_KEEP_MS = 20_000;

/**
 * The timing the echo rule needs: when the agent spoke (agent state "speaking" → anything else), what it said (its
 * transcription, as it is sent), and when the user's speech began (session VAD, user state "speaking").
 */
export class EchoGuard {
  #speakingSince: number | null = null;
  /** The last finished stretch of agent speech. */
  #spokeFrom = -Infinity;
  #stoppedAt = -Infinity;
  #lines: { text: string; at: number }[] = [];
  #userStartedAt: number | null = null;
  #turnStartedAt: number | null = null;
  /** Push-to-talk: "holding" while the mic is held, "released" from the release until the turn is taken. */
  #hold: "off" | "holding" | "released" = "off";

  constructor(
    readonly cfg: FilterConfig = FILTER_DEFAULTS,
    private readonly now: () => number = Date.now,
  ) {}

  agentSpeaking(on: boolean): void {
    const t = this.now();
    if (on) this.#speakingSince ??= t;
    else if (this.#speakingSince !== null) {
      this.#spokeFrom = this.#speakingSince;
      this.#speakingSince = null;
      this.#stoppedAt = t;
    }
  }

  /** Starts a new line of agent speech; returns a function that appends text to it as it streams. */
  agentLine(text = ""): (more: string) => void {
    const line = { text, at: this.now() };
    this.#lines.push(line);
    this.#prune();
    return (more) => {
      line.text += more;
      line.at = this.now();
    };
  }

  /** The user started speaking (session VAD). */
  userSpeaking(): void {
    const t = this.now();
    this.#userStartedAt = t;
    this.#turnStartedAt ??= t;
  }

  /** The turn was taken: the next speech start begins a new turn. */
  turnTaken(): void {
    this.#turnStartedAt = null;
    if (this.#hold === "released") this.#hold = "off";
  }

  /**
   * Push-to-talk (agent/session/push-to-talk.ts): the user pressed (true) or released (false) the mic. What is heard
   * during a hold, up to the turn being taken, is the user's: holding is an explicit "I am talking now" and stopped the
   * agent's speech, so the echo and noise rules (which judge speech against the agent's) do not apply to it. The
   * vocabulary and filler rules still do.
   */
  hold(on: boolean): void {
    if (on) {
      this.#hold = "holding";
      this.#turnStartedAt = null;
    } else if (this.#hold === "holding") this.#hold = "released";
  }

  get holding(): boolean {
    return this.#hold !== "off";
  }

  /**
   * Where speech that began at `at` falls against the agent's: "during" its speech, "after" it (within the window), or
   * "none". Default: the latest user speech start; when there is none recent (the session VAD may miss quiet echo that
   * the ASR still transcribes), now.
   */
  overlapAt(at: number | null = this.#userStartedAt): Overlap {
    if (this.#hold !== "off") return "none";
    const now = this.now();
    const t = at !== null && now - at <= STALE_START_MS ? at : now;
    if (this.#speakingSince !== null && t >= this.#speakingSince) return "during";
    if (t >= this.#spokeFrom && t <= this.#stoppedAt) return "during";
    if (t > this.#stoppedAt && t - this.#stoppedAt <= this.cfg.windowMs) return "after";
    return "none";
  }

  /** Overlap of the current turn (its first speech start). */
  turnOverlap(): Overlap {
    return this.overlapAt(this.#turnStartedAt ?? this.#userStartedAt);
  }

  get agentText(): string {
    this.#prune();
    return this.#lines.map((l) => l.text).join(" ");
  }

  #prune() {
    const cut = this.now() - AGENT_TEXT_KEEP_MS;
    // The newest line stays whatever its age: it is the one a late echo would repeat.
    while (this.#lines.length > 1 && this.#lines[0].at < cut) this.#lines.shift();
  }
}
