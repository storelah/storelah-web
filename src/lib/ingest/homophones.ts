/**
 * Number homophones in a speech-to-text transcript: "tree ringgit" for "three ringgit", "to hundred" for "two hundred".
 *
 * Speech-to-text hears a short number word as the common word that sounds like it, and the deterministic parser
 * (src/lib/ingest/parse.ts) then finds no amount at all. This step runs after speech-to-text and before PARSE, only on
 * a voice capture, and only when the tenant has a table with a number or currency field (nothing to put a number into
 * otherwise). It is conservative on purpose: a homophone is changed only where a number is the one reading that makes
 * sense, decided by the word right after it (and, for a few words, the one before), never by the sentence's meaning:
 *
 *  - before a currency word ("tree ringgit", "for dollars"), a scale word ("to hundred", "tree thousand", "won k") or a
 *    unit one of the tenant's number fields uses ("ate kg" when a field's unit is kg);
 *  - "tree" also before a tens word or digits ("tree fifty", a price said as "three fifty");
 *  - "tree", "free", "won" and "ate" also right after a prefix currency, one said before its number ("RM tree"), never
 *    after a currency name said after its number ("Dollar Tree", "20 dollars ate at the mall" stay), and such a name
 *    is not money for the word before it either ("went to Dollar Tree");
 *  - never before a currency word that opens a number said right after it ("for RM 5", "Christmas tree USD 50", "I won
 *    RM 50"): that currency is the amount's own prefix, so the word before it is the ordinary word. Digits after any
 *    currency word count; a number word only after a prefix currency (the parser's own list), since "to ringgit fifty"
 *    is the "two ringgit fifty" form;
 *  - "tree" and "ate" also as the last word of a phrase that names something and has no number yet ("chicken rice
 *    tree", "teh tarik ate, and ..."), for a tenant with a money field: that is where an entry's price goes. Never after
 *    a pronoun or a determined noun ("I ate", "the dog ate"),
 *    and never when the word is in the person's own vocabulary (their apps, tables, categories and the words they
 *    write: a plant log with a "lemon tree" keeps it);
 *  - never after an article or a possessive ("the tree", "a free ride"); the short function words (for, to, too) never
 *    before a time unit ("worked for hours" stays), and never right after a number or a currency word or within a few
 *    words of "from" ("100 ringgit to dollars", "from euro to dollars": a conversion), since there they are far more
 *    often the preposition.
 *
 * Which words are currencies and units comes from the tenant's own schema (each currency field's ISO code, each number
 * field's unit) plus the common currency names, so the rule is the same for every app. Pure and fast.
 *
 * `repairFromPast` reads the person's own entries instead: a phrase that ends in a strong homophone and says no number
 * ("<words> tree") is the phrase they saved before with a number in that place ("<words> 7"). It runs on
 * every capture (a typed entry may come from a dictation keyboard), since what it needs is their own past wording.
 */
import { currencyNames, CURRENCY_WORDS, isNumberWord, moneyPrefixes } from "./parse";

export { CURRENCY_WORDS };

/** A field as this step reads it: its type and options (a currency field's code, a number field's unit). */
export type NumberFieldLike = { type: string; options?: { currency?: string; unit?: string } | null };

export type NumberContext = {
  /** The tenant has somewhere to put a number: false turns the repair off. */
  enabled: boolean;
  /** Words that name money, lower-cased: the common names plus the tenant's own currencies. */
  currencies: Set<string>;
  /** Currency words said before their number ("rm", "usd", "rp"), as the parser reads them (`moneyPrefixes`). */
  prefixes: Set<string>;
  /** Words that name a unit of the tenant's number fields, lower-cased. */
  units: Set<string>;
  /** "won" is the Korean currency for a tenant that uses KRW: then it is never read as "one". */
  wonIsCurrency: boolean;
  /** The tenant has a money field: a phrase that names something then usually ends in its price. */
  money?: boolean;
  /** The words the person uses themselves, lower-cased (their key terms): a homophone among them is never read at a phrase end. */
  vocabulary?: Set<string>;
};

export type HomophoneFix = { from: string; to: string; index: number };


/** Understood whatever the tenant's currency: the names people use most. */
const COMMON_CURRENCIES = ["dollar", "bucks", "buck", "cents", "cent", "ringgit", "rm"];

/** Words that scale a number ("two hundred"). The strong homophones also take a few that are names too ("Grand"). */
const SCALES = new Set(["hundred", "thousand", "k", "million"]);
const STRONG_SCALES = new Set(["mil", "grand", "dozen", "point"]);
const TENS = new Set(["ten", "eleven", "twelve", "fifteen", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]);

/** Units of time: "for hours", "to days" are almost always the preposition, so the weak homophones skip them. */
const TIME_UNITS = new Set(["second", "sec", "minute", "min", "hour", "hr", "day", "night", "week", "month", "year", "time", "moment"]);

/** Words before a homophone that make it a noun or an adjective ("the tree", "a free ride", "my to-do"). */
const BLOCKERS = new Set(["a", "an", "the", "this", "that", "these", "those", "my", "your", "his", "her", "its", "our", "their", "some", "any", "every", "no"]);

/**
 * The homophones: `strong` ones are rarely the word itself before a currency or unit, and also read after a currency
 * word said first; `weak` ones (prepositions) are changed only before a currency or a scale word, or a non-time unit.
 */
const STRONG: Record<string, string> = { tree: "three", free: "three", won: "one", ate: "eight", fire: "five" };
const WEAK: Record<string, string> = { for: "four", fore: "four", to: "two", too: "two", tu: "two" };
/** Strong homophones read as a number at the end of a phrase that names something ("chicken rice tree"). */
const PHRASE_END = new Set(["tree", "ate"]);
/** Words before a phrase-end homophone that make it the verb or the noun ("I ate", "they ate", "who ate"). */
const SUBJECTS = new Set(["i", "we", "you", "he", "she", "they", "it", "who", "everyone", "everybody", "someone", "somebody", "nobody", "and", "or", "of", "for", "to", "in", "on", "at", "with", "from", "by"]);

/** A word without a plural "s" ("dollars" → "dollar", "kgs" → "kg"); short words stay. */
const singular = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/**
 * Builds the context from the tenant's tables' fields: the currencies and units they use. A money field without its
 * own currency reads in the tenant's (`profile.currency`, src/lib/ingest/locale.ts), and the tenant's currency is
 * named as Intl names it in their locale, so a currency missing from CURRENCY_WORDS is still understood.
 */
export function numberContext(fields: readonly NumberFieldLike[], profile: { currency?: string; locale?: string } = {}, vocabulary: Iterable<string> = []): NumberContext {
  const currencies = new Set(COMMON_CURRENCIES);
  const prefixes = new Set(moneyPrefixes(undefined));
  const fallback = (profile.currency || "MYR").toUpperCase();
  const units = new Set<string>();
  let enabled = false;
  let wonIsCurrency = false;
  for (const f of fields) {
    if (f.type === "currency") {
      enabled = true;
      const code = (f.options?.currency || fallback).toUpperCase();
      currencies.add(code.toLowerCase());
      for (const w of moneyPrefixes(code, profile.locale)) prefixes.add(w);
      for (const w of CURRENCY_WORDS[code] ?? []) currencies.add(w);
      for (const w of currencyNames(code, profile.locale)) currencies.add(singular(w));
      if (code === "KRW") wonIsCurrency = true;
    } else if (f.type === "number") {
      enabled = true;
      for (const w of (f.options?.unit ?? "").toLowerCase().split(/[^\p{L}]+/u)) if (w) units.add(singular(w));
    }
  }
  if (wonIsCurrency) currencies.add("won");
  const words = new Set<string>();
  for (const term of vocabulary) for (const w of tokens(term)) words.add(w.word);
  const money = fields.some((f) => f.type === "currency");
  return { enabled, currencies, prefixes, units, wonIsCurrency, money, vocabulary: words };
}

type Tok = { word: string; start: number; end: number };
const tokens = (text: string): Tok[] => {
  const out: Tok[] = [];
  const re = /[\p{L}\p{N}]+(?:[.,]\p{N}+)*/gu;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push({ word: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });
  return out;
};

/** Only spaces (or nothing) between two tokens: a comma or a full stop breaks the phrase ("for. Dollars" is two). */
const adjacent = (text: string, a: Tok, b: Tok) => /^\s*$/.test(text.slice(a.end, b.start));

/** "Tree" → "Three", "TREE" → "THREE", "tree" → "three". */
function withCase(original: string, replacement: string): string {
  if (original === original.toUpperCase() && original.length > 1) return replacement.toUpperCase();
  if (original[0] === original[0].toUpperCase()) return replacement[0].toUpperCase() + replacement.slice(1);
  return replacement;
}

/** Replaces number homophones where only a number makes sense (see the module comment). Unchanged when off. */
export function repairNumberHomophones(text: string, ctx: NumberContext): { text: string; fixes: HomophoneFix[] } {
  if (!ctx.enabled || !text) return { text, fixes: [] };
  const toks = tokens(text);
  const fixes: HomophoneFix[] = [];
  const isCurrency = (w: string) => ctx.currencies.has(w) || ctx.currencies.has(singular(w));
  const isUnit = (w: string) => ctx.units.has(w) || ctx.units.has(singular(w));
  // The currency word at `c` opens a number said right after it ("RM 5", "USD twelve", "RM tree"): digits after any
  // currency word, a number word (or a strong homophone of one) only after a prefix currency.
  const opensAmount = (c: number) => {
    const after = c + 1 < toks.length && adjacent(text, toks[c], toks[c + 1]) ? toks[c + 1].word : null;
    if (!after) return false;
    if (/^\p{N}/u.test(after)) return true;
    return ctx.prefixes.has(toks[c].word) && (isNumberWord(after) || !!STRONG[after]);
  };
  // The currency name at `c` is part of a name ("Dollar Tree"): a name said after its number is never followed by a
  // number, so a strong homophone right after it is the ordinary word, and the currency word does not count as money.
  const inName = (c: number) =>
    !ctx.prefixes.has(toks[c].word) && c + 1 < toks.length && adjacent(text, toks[c], toks[c + 1]) && !!STRONG[toks[c + 1].word];
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i];
    const word = tok.word;
    const strong = STRONG[word];
    const weak = WEAK[word];
    if (!strong && !weak) continue;
    if (word === "won" && ctx.wonIsCurrency) continue;
    const prev = i > 0 && adjacent(text, toks[i - 1], tok) ? toks[i - 1].word : null;
    if (prev && BLOCKERS.has(prev)) continue;
    const next = i + 1 < toks.length && adjacent(text, tok, toks[i + 1]) ? toks[i + 1].word : null;
    let number = false;
    // A conversion or a range ("100 ringgit to dollars", "from 5 to 10"): the weak words are the preposition there.
    if (weak && prev && (isCurrency(prev) || /^\p{N}/u.test(prev) || STRONG[prev] || WEAK[prev])) continue;
    if (weak && toks.slice(Math.max(0, i - 4), i).some((t) => t.word === "from")) continue;
    // Right after a currency name said after its number ("20 dollars ate at", "Dollar Tree 12"), the word is the
    // ordinary one: that currency closes an amount or names something, it never opens one (only prefixes do).
    if (strong && prev && isCurrency(prev) && !ctx.prefixes.has(prev)) continue;
    if (next) {
      if (isCurrency(next)) number = !opensAmount(i + 1) && !inName(i + 1);
      else if (SCALES.has(next)) number = true;
      else if (strong && STRONG_SCALES.has(next)) number = true;
      else if (isUnit(next) && (strong || !TIME_UNITS.has(singular(next)))) number = true;
      else if (word === "tree" && (TENS.has(next) || /^\p{N}/u.test(next))) number = true;
    }
    // "RM tree": a prefix currency said before the number (the parser's list, as in `opensAmount`). Only the strong
    // homophones ("USD to MYR" keeps its "to").
    if (!number && strong && prev && ctx.prefixes.has(prev) && !(word === "won" && prev === "won")) number = true;
    // "chicken rice tree": the last word of a phrase that names something and says no number yet, where its amount goes.
    const det = i > 1 && adjacent(text, toks[i - 2], toks[i - 1]) ? toks[i - 2].word : null;
    if (!number && ctx.money && PHRASE_END.has(word) && !next && prev && /^\p{L}+$/u.test(prev) && !SUBJECTS.has(prev) && !(det && BLOCKERS.has(det)) && !isCurrency(prev) && !ctx.vocabulary?.has(word)) {
      let k = i - 1;
      while (k > 0 && adjacent(text, toks[k - 1], toks[k])) k--;
      number = !toks.slice(k, i).some((t) => /^\p{N}/u.test(t.word) || isNumberWord(t.word) || STRONG[t.word] || isCurrency(t.word));
    }
    if (!number) continue;
    const to = strong ?? weak;
    fixes.push({ from: text.slice(tok.start, tok.end), to: withCase(text.slice(tok.start, tok.end), to), index: tok.start });
  }
  if (fixes.length === 0) return { text, fixes };
  let out = "";
  let from = 0;
  for (const f of fixes) {
    out += text.slice(from, f.index) + f.to;
    from = f.index + f.from.length;
  }
  return { text: out + text.slice(from), fixes };
}

/** A token that is a number: digits, or a number word the parser reads. */
const numberToken = (w: string) => /^\p{N}/u.test(w) || isNumberWord(w);

/**
 * The last word of `text` read as a number when it is a strong homophone ("tree", "free", "won", "ate", "fire"), the
 * text says no number yet, and one of the person's past entries (`past`, their saved or confirmed transcripts that read
 * like this one) is the same words with a number in that place: "<words> tree" after "<words> 7". The
 * person's own wording decides, never a list of items. Unchanged otherwise.
 */
export function repairFromPast(text: string, past: readonly string[]): { text: string; fixes: HomophoneFix[] } {
  const toks = tokens(text);
  const last = toks[toks.length - 1];
  const to = last ? STRONG[last.word] : undefined;
  if (!last || !to || toks.length < 2 || toks.some((t) => numberToken(t.word))) return { text, fixes: [] };
  if (!/^[\s.,!?]*$/.test(text.slice(last.end))) return { text, fixes: [] };
  const head = toks.slice(0, -1).map((t) => t.word);
  const said = past.some((p) => {
    const pt = tokens(p);
    return pt.length > head.length && head.every((w, i) => pt[i].word === w) && numberToken(pt[head.length].word);
  });
  if (!said) return { text, fixes: [] };
  const from = text.slice(last.start, last.end);
  const fix = { from, to: withCase(from, to), index: last.start };
  return { text: text.slice(0, last.start) + fix.to + text.slice(last.end), fixes: [fix] };
}
