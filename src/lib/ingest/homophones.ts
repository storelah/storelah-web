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
 *  - "tree" also before a tens word or two digits ("tree fifty", "tree 50": a price said as "three fifty"), when the
 *    sentence says no other number, and never before digits that are an amount of their own ("Christmas tree 120
 *    ringgit", "tree 50 ringgit": the amount is said, so the tree is the tree);
 *  - "tree", "free", "won" and "ate" also right after a prefix currency, one said before its number ("RM tree"), never
 *    after a currency name said after its number ("Dollar Tree", "20 dollars ate at the mall" stay), and such a name
 *    is not money for the word before it either ("went to Dollar Tree");
 *  - never before a currency word that opens a number said right after it ("for RM 5", "Christmas tree USD 50", "I won
 *    RM 50"): that currency is the amount's own prefix, so the word before it is the ordinary word. Digits after any
 *    currency word count; a number word only after a prefix currency (the parser's own list), since "to ringgit fifty"
 *    is the "two ringgit fifty" form;
 *  - never before a currency word that opens a name ("went to dollar store, spent 12 dollars", "for dollar store 8"):
 *    when a word that can be a noun follows the currency word and the sentence says another number, that number is
 *    the amount; with no other number ("soap and fire ringgit candles") the homophone is still the amount, and so is
 *    a strong one when another amount is said the same way, number then that currency word then its item ("Ten
 *    ringgit nasi lemak and fire ringgit cafe coffee");
 *  - never after an article or a possessive ("the tree", "a free ride"); the short function words (for, to, too) never
 *    before a time unit ("worked for hours" stays), and never right after a number or a currency word or within a few
 *    words of "from" ("100 ringgit to dollars", "from euro to dollars": a conversion), since there they are far more
 *    often the preposition; nor before a currency name that is also an everyday word ("for real", "to pound").
 *
 * Which words are currencies and units comes from the tenant's own schema (each currency field's ISO code, each number
 * field's unit) plus the common currency names, so the rule is the same for every app. Pure and fast.
 *
 * A homophone at the end of a phrase, with nothing after it ("<words> tree"), is never read as a number here: the
 * next word is what decides, and there is none. Two narrower reads handle it once more is known:
 *  - `repairFromPast` reads the person's own entries: such a phrase is read as a number when it is the phrase they
 *    saved before with a number in that place ("<words> 7");
 *  - `repairPhraseEnd` reads the table the entry is filed in: the whole entry is a bare noun phrase and then the
 *    homophone ("<item> <item> tree"), nothing else said as a number, and the table takes a money amount and a name.
 *    Never after a verb, a pronoun, an article or a preposition ("Bought Christmas tree", "the baby ate"), never
 *    after a single word ("Baby ate", "lemon tree" name a thing), never inside a sentence.
 * Both run on every capture, typed ones too (a typed entry is often dictated by the phone keyboard), before the
 * entry is read, so the fast path and the LLM read the same words.
 */
import { DEFAULT_LOCALE_PROFILE } from "@storelah/shared/capture/locale";
import { currencyNames, CURRENCY_WORDS, isNumberWord, moneyPrefixes, singular } from "./parse";
import { EVERYDAY_CURRENCY_WORDS } from "./said-currency";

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
};

export type HomophoneFix = { from: string; to: string; index: number };


/**
 * Understood whatever the tenant's currency: the generic money words people use most. The tenant's own currency words
 * ("ringgit", "rm" for MYR) come from their locale profile in numberContext.
 */
const COMMON_CURRENCIES = ["dollar", "bucks", "buck", "cents", "cent"];

/** Words that scale a number ("two hundred"). The strong homophones also take a few that are names too ("Grand"). */
const SCALES = new Set(["hundred", "thousand", "k", "million"]);
const STRONG_SCALES = new Set(["mil", "grand", "dozen", "point"]);
const TENS = new Set(["ten", "eleven", "twelve", "fifteen", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]);

/** Units of time: "for hours", "to days" are almost always the preposition, so the weak homophones skip them. */
const TIME_UNITS = new Set(["second", "sec", "minute", "min", "hour", "hr", "day", "night", "week", "month", "year", "time", "moment"]);

/** Words before a homophone that make it a noun or an adjective ("the tree", "a free ride", "my to-do"). */
const BLOCKERS = new Set(["a", "an", "the", "this", "that", "these", "those", "my", "your", "his", "her", "its", "our", "their", "some", "any", "every", "no"]);

/**
 * Words that cannot be the noun of a name, said right after a currency word: prepositions, conjunctions, articles,
 * time words and particles ("tree ringgit for parking", "to dollars each", "for ringgit lah"). A currency word followed
 * by any other word may be the start of a name ("Dollar store", "Euro shop").
 */
const NOT_A_NOUN = new Set([
  ...BLOCKERS, "for", "to", "too", "at", "on", "in", "of", "and", "or", "but", "with", "from", "by", "each", "both", "per",
  "apiece", "only", "just", "already", "total", "altogether", "today", "yesterday", "tonight", "tomorrow", "now", "then",
  "again", "also", "please", "lah", "la", "je", "saja", "untuk", "dan", "di", "ke", "pada", "dengan", "tadi", "semalam", "esok",
]);

/**
 * The homophones: `strong` ones are rarely the word itself before a currency or unit, and also read after a currency
 * word said first; `weak` ones (prepositions) are changed only before a currency or a scale word, or a non-time unit.
 */
const STRONG: Record<string, string> = { tree: "three", free: "three", won: "one", ate: "eight", fire: "five" };
const WEAK: Record<string, string> = { for: "four", fore: "four", to: "two", too: "two", tu: "two" };

/**
 * Words after which "to"/"for" is the preposition of a conversion or a move, never a number: verbs that take a target
 * ("convert to ringgit", "change it to kg", "switch to dollars", "move them to savings") and the pronouns and
 * quantifiers that stand between such a verb and its "to" ("change it to", "put all to"). Grammar words, English and
 * Malay, not anyone's items.
 */
const TARGET_LEAD = new Set([
  "convert", "converts", "converted", "converting", "conversion", "change", "changes", "changed", "changing", "switch", "switches", "switched",
  "switching", "turn", "turns", "turned", "turning", "move", "moves", "moved", "moving", "put", "puts", "putting", "set", "transfer",
  "transferred", "transferring", "exchange", "exchanged", "exchanging", "swap", "swapped", "translate", "translated", "make", "made", "send",
  "sent", "go", "goes", "went", "walk", "walked", "drive", "drove", "ride", "rode", "fly", "flew", "come", "came", "head", "headed", "return",
  "returned", "back", "over", "it", "them", "him", "her", "me", "us", "all", "everything", "both", "tukar", "pindah", "tukarkan",
]);

/**
 * Builds the context from the tenant's tables' fields: the currencies and units they use. A money field without its
 * own currency reads in the tenant's (`profile.currency`, src/lib/ingest/locale.ts), and the tenant's currency is
 * named as Intl names it in their locale, so a currency missing from CURRENCY_WORDS is still understood.
 */
export function numberContext(fields: readonly NumberFieldLike[], profile: { currency?: string; locale?: string } = {}): NumberContext {
  const currencies = new Set(COMMON_CURRENCIES);
  const prefixes = new Set(moneyPrefixes(undefined));
  const fallback = (profile.currency || DEFAULT_LOCALE_PROFILE.currency).toUpperCase();
  const units = new Set<string>();
  let enabled = false;
  let wonIsCurrency = false;
  const addCurrency = (code: string) => {
    currencies.add(code.toLowerCase());
    for (const w of moneyPrefixes(code, profile.locale)) prefixes.add(w);
    for (const w of CURRENCY_WORDS[code] ?? []) currencies.add(w);
    for (const w of currencyNames(code, profile.locale)) currencies.add(singular(w));
    if (code === "KRW") wonIsCurrency = true;
  };
  // The tenant's own currency is money to them whatever their fields store ("ringgit" for a Malaysian tenant).
  addCurrency(fallback);
  for (const f of fields) {
    if (f.type === "currency") {
      enabled = true;
      addCurrency((f.options?.currency || fallback).toUpperCase());
    } else if (f.type === "number") {
      enabled = true;
      for (const w of (f.options?.unit ?? "").toLowerCase().split(/[^\p{L}]+/u)) if (w) units.add(singular(w));
    }
  }
  if (wonIsCurrency) currencies.add("won");
  return { enabled, currencies, prefixes, units, wonIsCurrency };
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
  // The currency word at `c` may open a name ("to dollar store", "for Euro shop"): a word that can be a noun follows it
  // in the same phrase. Then a homophone before it is read as a number only when the sentence says no other number:
  // "went to dollar store spent 12 dollars" and "for dollar store 8" say their amount elsewhere.
  const numberAt = (k: number) => /^\p{N}/u.test(toks[k].word) || isNumberWord(toks[k].word);
  const nounAfter = (c: number) => {
    const after = c + 1 < toks.length && adjacent(text, toks[c], toks[c + 1]) ? toks[c + 1].word : null;
    return !!after && !NOT_A_NOUN.has(after) && !numberAt(c + 1) && !STRONG[after] && !WEAK[after] && !isCurrency(after);
  };
  // Another amount of the sentence said the same way: a number, then the same currency word, then the item ("Ten
  // ringgit nasi lemak and fire ringgit cafe coffee"). The person puts the amount before the item, so a strong
  // homophone in that place is that form too, not a name ("tree euro shop items 20 euro" says its amount after).
  const sameForm = (c: number) =>
    toks.some((_, k) => k !== c - 1 && numberAt(k) && k + 1 < toks.length && adjacent(text, toks[k], toks[k + 1]) && singular(toks[k + 1].word) === singular(toks[c].word) && nounAfter(k + 1));
  const opensName = (c: number) => {
    if (!nounAfter(c)) return false;
    if (STRONG[toks[c - 1]?.word] && sameForm(c)) return false;
    return toks.some((t, k) => k !== c - 1 && numberAt(k));
  };
  // The number said right after the homophone at `i`: that token and the number words joined to it ("fifty five").
  const runAfter = (i: number) => {
    let k = i + 1;
    while (k + 1 < toks.length && adjacent(text, toks[k], toks[k + 1]) && numberAt(k + 1)) k++;
    return k;
  };
  // The sentence says a number besides the one right after `i`: it has its amount, so the homophone is the word.
  const saysOtherNumber = (i: number) => {
    const end = runAfter(i);
    return toks.some((_, k) => (k <= i || k > end) && numberAt(k));
  };
  // "tree 20" is a price said as "three twenty" only when the digits can be its cents: two plain digits, not an amount
  // of their own (no currency, unit or scale word after them) and no other number in the sentence. "Christmas tree 120
  // ringgit" and "lemon tree 20 ringgit" keep their tree.
  const spokenCents = (i: number) => {
    if (!/^\d{2}$/.test(toks[i + 1].word)) return false;
    const after = i + 2 < toks.length && adjacent(text, toks[i + 1], toks[i + 2]) ? toks[i + 2].word : null;
    if (after && (isCurrency(after) || isUnit(after) || SCALES.has(after) || STRONG_SCALES.has(after))) return false;
    return !saysOtherNumber(i);
  };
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
    // After a verb that takes a target or a pronoun ("convert to ringgit", "change it to kg", "switch to dollars"), the
    // weak words are that preposition.
    if (weak && i > 0 && TARGET_LEAD.has(toks[i - 1].word)) continue;
    // A sentence that already says an amount in another currency ("hotel 300 dollars, to ringgit please") has its
    // amount: a weak word before a different currency word is the preposition of a conversion. The same currency said
    // again is another amount ("tolls to ringgit fifty and parking 3 ringgit").
    if (weak && next && isCurrency(next) && toks.some((_, k) => k !== i && k + 1 < toks.length && numberAt(k) && adjacent(text, toks[k], toks[k + 1]) && isCurrency(toks[k + 1].word) && singular(toks[k + 1].word) !== singular(next))) continue;
    // A currency name that is also an everyday word or verb, in that form ("for real", "to pound the garlic"; "to pounds"
    // is still money): the preposition reading is as likely, so the weak words stay (said-currency.ts).
    if (weak && next && EVERYDAY_CURRENCY_WORDS.has(next)) continue;
    // Right after a currency name said after its number ("20 dollars ate at", "Dollar Tree 12"), the word is the
    // ordinary one: that currency closes an amount or names something, it never opens one (only prefixes do).
    if (strong && prev && isCurrency(prev) && !ctx.prefixes.has(prev)) continue;
    if (next) {
      if (isCurrency(next)) number = !opensAmount(i + 1) && !inName(i + 1) && !opensName(i + 1);
      else if (SCALES.has(next)) number = true;
      else if (strong && STRONG_SCALES.has(next)) number = true;
      else if (isUnit(next) && (strong || !TIME_UNITS.has(singular(next)))) number = true;
      else if (word === "tree" && TENS.has(next)) number = !saysOtherNumber(i);
      else if (word === "tree" && /^\p{N}/u.test(next)) number = spokenCents(i);
    }
    // "RM tree": a prefix currency said before the number (the parser's list, as in `opensAmount`). Only the strong
    // homophones ("USD to MYR" keeps its "to").
    if (!number && strong && prev && ctx.prefixes.has(prev) && !(word === "won" && prev === "won")) number = true;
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
 * Strong homophones read at the very end of an entry (`repairFromPast`, `repairPhraseEnd`). Not "free" (a price of
 * nothing: "parking at mall free") or "fire" ("house on fire"): at the end of a phrase they are the word itself.
 */
const PHRASE_END: Record<string, string> = { tree: "three", won: "one", ate: "eight" };

/**
 * The last word of `text` read as a number when it is a phrase-end homophone ("tree", "won", "ate"), the
 * text says no number yet, and one of the person's past entries (`past`, their saved or confirmed transcripts that read
 * like this one) is the same words with a number in that place: "<words> tree" after "<words> 7". The
 * person's own wording decides, never a list of items. At least two words must lead to it: one shared word ("<name>
 * ate" after "<name> 120 ml") says nothing about the phrase being the same. The pipeline runs it on every capture (a
 * dictation keyboard mishears as speech-to-text does). Unchanged otherwise.
 */
export function repairFromPast(text: string, past: readonly string[]): { text: string; fixes: HomophoneFix[] } {
  const toks = tokens(text);
  const last = toks[toks.length - 1];
  const to = last ? PHRASE_END[last.word] : undefined;
  if (!last || !to || toks.length < 3 || toks.some((t) => numberToken(t.word))) return { text, fixes: [] };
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

/**
 * Words that make the phrase before a final homophone something other than an item's name: pronouns and question words
 * (the subject of "ate", "won"), prepositions and conjunctions ("up the tree", "and won"), auxiliaries and negation.
 * Grammar words, English and Malay, not anyone's items.
 */
const NOT_A_NAME = new Set([
  ...BLOCKERS, "i", "we", "you", "he", "she", "they", "it", "me", "us", "him", "them", "who", "what", "which", "everyone", "everybody", "someone",
  "somebody", "nobody", "one", "and", "or", "but", "of", "for", "to", "too", "in", "on", "at", "with", "from", "by", "up", "down", "into",
  "over", "under", "near", "off", "out", "is", "are", "was", "were", "be", "been", "has", "have", "had", "did", "do", "does", "not", "never",
  "just", "also", "already", "finally", "then", "saya", "aku", "kami", "kita", "dia", "mereka", "dan", "atau", "di", "ke", "dari", "untuk",
  "dengan", "pada", "yang", "sudah", "dah", "telah",
]);

/** Verbs that open an entry, in their common irregular forms: what follows them is their object, not a priced item. */
export const OPENING_VERBS = new Set([
  "bought", "buy", "got", "get", "had", "have", "paid", "pay", "spent", "spend", "gave", "give", "sent", "send", "made", "make", "took",
  "take", "grew", "grow", "saw", "see", "found", "find", "won", "lost", "sold", "sell", "put", "cut", "ate", "eat", "drank", "drink", "beli",
  "bayar", "tanam", "makan", "minum", "jual",
]);

/** A word that reads as a verb by its form: a past or progressive ending ("planted", "decorating"). */
const verbForm = (w: string) => OPENING_VERBS.has(w) || (w.length > 4 && /(?:ed|ing)$/.test(w));

/**
 * The last word of a voice entry read as its number ("chicken rice tree" → "chicken rice three") when the table it is
 * filed in takes it (see the module comment):
 *  - the table has a money field (`money`) and a text field that names a thing (`names`);
 *  - the word is a strong homophone (tree, won, ate) and the entry's very last word, with only punctuation after it;
 *  - nothing else in the entry is a number, a number word or another homophone of one;
 *  - the words right before it, back to the start of their phrase, are two to four plain words, none a grammar word
 *    (pronoun, article, preposition, auxiliary) and the first not a verb by its form or one of the common opening
 *    verbs ("Bought Christmas tree", "Planted lemon tree" stay);
 *  - the person has not stored that phrase with the word as text (`own`: their own rows' text values hold "lemon tree").
 * Unchanged otherwise.
 */
export function repairPhraseEnd(text: string, table: { money: boolean; names: boolean; own?: Iterable<string> }): { text: string; fixes: HomophoneFix[] } {
  const none = { text, fixes: [] as HomophoneFix[] };
  if (!table.money || !table.names || !text) return none;
  const toks = tokens(text);
  const i = toks.length - 1;
  const last = toks[i];
  const to = last ? PHRASE_END[last.word] : undefined;
  if (!last || !to || !/^[\s.!?]*$/.test(text.slice(last.end))) return none;
  if (toks.slice(0, i).some((t) => numberToken(t.word) || STRONG[t.word])) return none;
  if (/\p{N}/u.test(text.slice(0, last.start))) return none;
  let k = i;
  while (k > 0 && adjacent(text, toks[k - 1], toks[k])) k--;
  const phrase = toks.slice(k, i);
  if (phrase.length < 2 || phrase.length > 4) return none;
  if (phrase.some((t) => !/^\p{L}+$/u.test(t.word) || NOT_A_NAME.has(t.word)) || verbForm(phrase[0].word)) return none;
  const bigram = `${phrase[phrase.length - 1].word} ${last.word}`;
  for (const v of table.own ?? []) if (v.toLowerCase().replace(/\s+/g, " ").includes(bigram)) return none;
  const from = text.slice(last.start, last.end);
  const fix = { from, to: withCase(from, to), index: last.start };
  return { text: text.slice(0, last.start) + fix.to + text.slice(last.end), fixes: [fix] };
}
