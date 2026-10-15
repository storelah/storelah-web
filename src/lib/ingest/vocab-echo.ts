/**
 * Speech-to-text vocabulary echo, and filler-only fragments.
 *
 * Both speech routes send the user's own app and table names to the ASR as a recognition hint (the voice agent as
 * Qwen realtime `corpus.text`, agent/speech/qwen-stt.ts; the web capture as xAI key terms through OpenRouter when
 * OPENROUTER_STT_KEYTERMS=true, src/lib/ai/asr.ts). On noise, echo or a near-silent clip the model sometimes returns that
 * hint as if it had been said: on 2026-10-06 a voice-channel turn came back as "Car Maintenance Log, Maintenance Logs,
 * Daily Spending Tracker, Expenses, … Daily Summary. Uh, cafe. I just spent …", and a pending entry was logged from it.
 *
 * `stripVocabularyEcho` removes such a leaked list: a run of at least MIN_RUN vocabulary names in a row, separated only
 * by punctuation, spaces or "and"/"or", in any order, case and punctuation ignored (an optional leaked "Names the
 * speaker may say:" prefix goes with it). One or two names in a sentence ("move it to Expenses") are left alone. When
 * nothing but filler is left the transcript is empty: nothing was heard.
 *
 * Pure and fast (one tokenizer pass per call); shared by the agent and the web pipeline.
 */

/** Names in a row that make a leaked list (a person rarely says three of their table names back to back). */
export const MIN_RUN = 3;

/**
 * Words that carry nothing on their own: hesitations, and the pronouns and function words echo and noise come back as
 * ("Like." "If." "It."). A fragment made only of these is not an entry, a command or a question.
 */
export const FILLER_WORDS = new Set(
  (
    "uh uhh uhm um umm hmm hm mm mmm mhm er erm ah ahh eh oh ooh huh ha haha " +
    "like if it its it's i a an the and or but so then well just um-hmm " +
    "is was be to of in on at for with as by this that these those there here you your we he she they me my " +
    "lah la loh lor meh ni tu tu-tu kan pun je"
  ).split(/\s+/),
);

export type Token = { word: string; start: number; end: number };

/** Words with their positions in `text`: letters and digits (with inner apostrophes), lower-cased, NFKC. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const re = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push({ word: m[0].normalize("NFKC").toLowerCase().replace(/’/g, "'"), start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export const wordsOf = (text: string) => tokenize(text).map((t) => t.word);

/** True when `text` has no word that is not filler (an empty text included) and no digit. */
export function isFillerOnly(text: string): boolean {
  if (/\p{N}/u.test(text)) return false;
  return wordsOf(text).every((w) => FILLER_WORDS.has(w));
}

/** Leaked forms of the hint's own lead-in (src/lib/ai/pipeline.ts and agent/speech/qwen-stt.ts write it). */
const PREFIXES = [["names", "the", "speaker", "may", "say"], ["names", "the", "speaker", "may", "use"]];
/** Joiners allowed between names in a run; they do not count as names. */
const JOINERS = new Set(["and", "or", "dan", "atau"]);

function phrasesOf(vocabulary: readonly string[]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const name of vocabulary) {
    const words = wordsOf(name);
    const key = words.join(" ");
    if (words.length === 0 || seen.has(key)) continue;
    seen.add(key);
    out.push(words);
  }
  // Longest first, so "Daily Spending Tracker" wins over "Spending".
  return out.sort((a, b) => b.length - a.length);
}

function matchAt(tokens: Token[], i: number, phrases: string[][]): number {
  for (const p of phrases) {
    if (i + p.length > tokens.length) continue;
    let ok = true;
    for (let k = 0; k < p.length; k++) {
      if (tokens[i + k].word !== p[k]) {
        ok = false;
        break;
      }
    }
    if (ok) return p.length;
  }
  return 0;
}

/**
 * Removes every leaked vocabulary list (≥ MIN_RUN names in a row) from `text`. Returns the rest, trimmed; "" when only
 * filler (or nothing) remains. A transcript with no such run comes back unchanged.
 */
export function stripVocabularyEcho(text: string, vocabulary: readonly string[]): string {
  if (!text || vocabulary.length < MIN_RUN) return text;
  const tokens = tokenize(text);
  const names = phrasesOf(vocabulary);
  const prefixes = PREFIXES;
  const cuts: { start: number; end: number }[] = [];
  let i = 0;
  while (i < tokens.length) {
    // A run: an optional leaked prefix, then names separated by joiners.
    let j = i;
    const pre = matchAt(tokens, j, prefixes);
    j += pre;
    let count = 0;
    let last = j;
    while (j < tokens.length) {
      const n = matchAt(tokens, j, names);
      if (n > 0) {
        count += 1;
        j += n;
        last = j;
        continue;
      }
      if (count > 0 && JOINERS.has(tokens[j].word) && matchAt(tokens, j + 1, names) > 0) {
        j += 1;
        continue;
      }
      break;
    }
    if (count >= MIN_RUN) {
      cuts.push({ start: tokens[i].start, end: tokens[last - 1].end });
      i = last;
    } else {
      i += 1;
    }
  }
  if (cuts.length === 0) return text;
  let out = "";
  let from = 0;
  for (const c of cuts) {
    out += `${text.slice(from, c.start)} `;
    // The list's own trailing punctuation goes with it ("…, Daily Summary. Uh, cafe" → "Uh, cafe").
    const tail = /^[\s\p{P}]*/u.exec(text.slice(c.end));
    from = c.end + (tail?.[0].length ?? 0);
  }
  out += text.slice(from);
  const rest = out
    .replace(/\s+/g, " ")
    .replace(/^[\s\p{P}]+/u, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
  return isFillerOnly(rest) ? "" : rest;
}
