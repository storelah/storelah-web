/**
 * Speech-to-text vocabulary echo, and filler-only fragments.
 *
 * Both speech routes send the user's own app and table names to the ASR as a recognition hint (the voice agent as
 * Qwen realtime `corpus.text`, agent/speech/qwen-stt.ts; the web capture as xAI key terms through OpenRouter, on by
 * default, src/lib/ai/asr.ts and src/lib/ingest/keyterms.ts). On noise, echo or a near-silent clip the model sometimes returns that
 * hint as if it had been said: on 2026-10-06 a voice-channel turn came back as "Car Maintenance Log, Maintenance Logs,
 * Daily Spending Tracker, Expenses, … Daily Summary. Uh, cafe. I just spent …", and a pending entry was logged from it.
 *
 * `stripVocabularyEcho` removes such a leaked list: a run of at least MIN_RUN vocabulary names in a row, separated only
 * by punctuation, spaces or "and"/"or", in any order, case and punctuation ignored (an optional leaked "Names the
 * speaker may say:" prefix goes with it). One or two names in a sentence ("move it to Expenses") are left alone. When
 * nothing but filler is left the transcript is empty: nothing was heard. The web pipeline runs it with the app and
 * table names (≥ 3), with those names and the select labels in any order (a run of ≥ 4 written as a list, set off by
 * commas or joiners, or ≥ 3 that is the whole transcript; on 2026-10-21 grok returned "High, Medium, Low, To do, Doing, Done, Food, …, Tech, ringgit", the labels
 * of the person's choice fields, for a near-silent clip), and with every key term in the order they were sent (currency
 * names, units and the person's frequent words included, which may only be cut as the hint replayed from its head).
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

type Phrase = { words: string[]; index: number };

function phrasesOf(vocabulary: readonly string[]): Phrase[] {
  const seen = new Set<string>();
  const out: Phrase[] = [];
  vocabulary.forEach((name) => {
    const words = wordsOf(name);
    const key = words.join(" ");
    if (words.length === 0 || seen.has(key)) return;
    seen.add(key);
    // The place among the distinct phrases, so "the next term of the hint" is index + 1 even past a duplicate.
    out.push({ words, index: out.length });
  });
  // Longest first, so "Daily Spending Tracker" wins over "Spending".
  return out.sort((a, b) => b.words.length - a.words.length);
}

/** The phrase that starts at token i (its length and its place in the vocabulary), or null. */
function matchAt(tokens: Token[], i: number, phrases: Phrase[]): Phrase | null {
  for (const p of phrases) {
    if (i + p.words.length > tokens.length) continue;
    let ok = true;
    for (let k = 0; k < p.words.length; k++) {
      if (tokens[i + k].word !== p.words[k]) {
        ok = false;
        break;
      }
    }
    if (ok) return p;
  }
  return null;
}

/**
 * Removes every leaked vocabulary list (≥ MIN_RUN names in a row) from `text`. Returns the rest, trimmed; "" when only
 * filler (or nothing) remains. A transcript with no such run comes back unchanged.
 *
 * `minRun` raises the run length. `whole` lowers it for a run that is the whole transcript (nothing but the names and
 * their joiners was heard), never below MIN_RUN. `listed`: names count in a run only when set off from each other by
 * punctuation or a joiner, as a list is written (for a vocabulary of everyday words, such as choice labels). `leftover`: terms that, once a list was cut, count as part of it when
 * nothing else is left (a currency name the hint ended with): the transcript is then empty. `ordered` is for a vocabulary that holds the person's own everyday words (the key
 * terms, whose tail is what they write most, src/lib/ingest/keyterms.ts): a run counts only when it repeats the
 * vocabulary as it was sent, from its first term, each next term the one right after the last (joiners allowed). An
 * echo replays the hint from its head; a person listing their usual items ("bread, butter, eggs and milk") says terms
 * from the hint's tail, which may well sit side by side there (ranked by count, ties alphabetical), so neither an
 * increasing order nor adjacency alone may cut it.
 */
export function stripVocabularyEcho(
  text: string,
  vocabulary: readonly string[],
  opts: { minRun?: number; whole?: number; ordered?: boolean; listed?: boolean; leftover?: readonly string[] } = {},
): string {
  const minRun = Math.max(MIN_RUN, opts.minRun ?? MIN_RUN);
  const wholeRun = Math.min(minRun, Math.max(MIN_RUN, opts.whole ?? minRun));
  if (!text || vocabulary.length < wholeRun) return text;
  const tokens = tokenize(text);
  const names = phrasesOf(vocabulary);
  const byIndex: Phrase[] = [];
  for (const p of names) byIndex[p.index] = p;
  const prefixes = PREFIXES.map((words, index) => ({ words, index }));
  const cuts: { start: number; end: number }[] = [];
  let i = 0;
  while (i < tokens.length) {
    // A run: an optional leaked prefix, then names separated by joiners.
    let j = i;
    const pre = matchAt(tokens, j, prefixes);
    j += pre?.words.length ?? 0;
    let count = 0;
    let last = j;
    let lastIndex = -1;
    while (j < tokens.length) {
      // Ordered: only the hint's next term (its first one to begin a run); otherwise any name.
      const candidates = opts.ordered ? (byIndex[lastIndex + 1] ? [byIndex[lastIndex + 1]] : []) : names;
      const n = matchAt(tokens, j, candidates);
      // Listed: each next name set off from the one before by punctuation or a joiner, as a list is written ("Food,
      // Transport"), never two names side by side in a phrase ("a transport card").
      const apart = !opts.listed || count === 0 || tokens[j - 1] === undefined || JOINERS.has(tokens[j - 1].word) || /\p{P}/u.test(text.slice(tokens[j - 1].end, tokens[j].start));
      if (n && apart) {
        count += 1;
        j += n.words.length;
        last = j;
        lastIndex = n.index;
        continue;
      }
      if (count > 0 && JOINERS.has(tokens[j].word) && matchAt(tokens, j + 1, candidates)) {
        j += 1;
        continue;
      }
      break;
    }
    // The whole transcript, from its first word to its last, is the run: a shorter list counts (opts.whole).
    if (count >= minRun || (count >= wholeRun && i === 0 && last === tokens.length)) {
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
  return isFillerOnly(rest) || onlyTerms(rest, opts.leftover ?? []) ? "" : rest;
}

/** Whether `text` is nothing but `terms` (any order, joiners and filler between them), with at least one of them. */
function onlyTerms(text: string, terms: readonly string[]): boolean {
  if (terms.length === 0 || /\p{N}/u.test(text)) return false;
  const tokens = tokenize(text);
  const phrases = phrasesOf(terms);
  let found = false;
  for (let i = 0; i < tokens.length; ) {
    const p = matchAt(tokens, i, phrases);
    if (p) {
      found = true;
      i += p.words.length;
    } else if (JOINERS.has(tokens[i].word) || FILLER_WORDS.has(tokens[i].word)) i += 1;
    else return false;
  }
  return found;
}
