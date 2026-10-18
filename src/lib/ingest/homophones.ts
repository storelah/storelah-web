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
 *  - "tree", "free", "won" and "ate" also right after a currency word said before the number ("RM tree");
 *  - never after an article or a possessive ("the tree", "a free ride"); the short function words (for, to, too) never
 *    before a time unit ("worked for hours" stays), and never right after a number or a currency word or within a few
 *    words of "from" ("100 ringgit to dollars", "from euro to dollars": a conversion), since there they are far more
 *    often the preposition.
 *
 * Which words are currencies and units comes from the tenant's own schema (each currency field's ISO code, each number
 * field's unit) plus the common currency names, so the rule is the same for every app. Pure and fast.
 */

/** A field as this step reads it: its type and options (a currency field's code, a number field's unit). */
export type NumberFieldLike = { type: string; options?: { currency?: string; unit?: string } | null };

export type NumberContext = {
  /** The tenant has somewhere to put a number: false turns the repair off. */
  enabled: boolean;
  /** Words that name money, lower-cased: the common names plus the tenant's own currencies. */
  currencies: Set<string>;
  /** Words that name a unit of the tenant's number fields, lower-cased. */
  units: Set<string>;
  /** "won" is the Korean currency for a tenant that uses KRW: then it is never read as "one". */
  wonIsCurrency: boolean;
};

export type HomophoneFix = { from: string; to: string; index: number };

/** Spoken names of currencies by ISO 4217 code: generic locale data, not any one app's vocabulary. */
export const CURRENCY_WORDS: Record<string, string[]> = {
  MYR: ["ringgit", "rm", "sen"],
  SGD: ["dollar", "sgd", "cents"],
  USD: ["dollar", "usd", "bucks", "cents"],
  AUD: ["dollar", "aud", "cents"],
  CAD: ["dollar", "cad", "cents"],
  NZD: ["dollar", "nzd", "cents"],
  HKD: ["dollar", "hkd", "cents"],
  TWD: ["dollar", "ntd", "twd"],
  EUR: ["euro", "eur", "cents"],
  GBP: ["pound", "quid", "pence", "gbp"],
  JPY: ["yen", "jpy"],
  CNY: ["yuan", "rmb", "renminbi", "cny"],
  INR: ["rupee", "inr"],
  IDR: ["rupiah", "idr"],
  PHP: ["peso", "php"],
  THB: ["baht", "thb"],
  VND: ["dong", "vnd"],
  KRW: ["won", "krw"],
  BND: ["dollar", "bnd"],
  CHF: ["franc", "chf"],
  AED: ["dirham", "aed"],
  SAR: ["riyal", "sar"],
  PKR: ["rupee", "pkr"],
  BDT: ["taka", "bdt"],
  LKR: ["rupee", "lkr"],
};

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
const STRONG: Record<string, string> = { tree: "three", free: "three", won: "one", ate: "eight" };
const WEAK: Record<string, string> = { for: "four", fore: "four", to: "two", too: "two", tu: "two" };

/** A word without a plural "s" ("dollars" → "dollar", "kgs" → "kg"); short words stay. */
const singular = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/** Builds the context from the tenant's tables' fields: the currencies and units they use. */
export function numberContext(fields: readonly NumberFieldLike[]): NumberContext {
  const currencies = new Set(COMMON_CURRENCIES);
  const units = new Set<string>();
  let enabled = false;
  let wonIsCurrency = false;
  for (const f of fields) {
    if (f.type === "currency") {
      enabled = true;
      const code = (f.options?.currency || "MYR").toUpperCase();
      currencies.add(code.toLowerCase());
      for (const w of CURRENCY_WORDS[code] ?? []) currencies.add(w);
      if (code === "KRW") wonIsCurrency = true;
    } else if (f.type === "number") {
      enabled = true;
      for (const w of (f.options?.unit ?? "").toLowerCase().split(/[^\p{L}]+/u)) if (w) units.add(singular(w));
    }
  }
  if (wonIsCurrency) currencies.add("won");
  return { enabled, currencies, units, wonIsCurrency };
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
    if (next) {
      if (isCurrency(next)) number = true;
      else if (SCALES.has(next)) number = true;
      else if (strong && STRONG_SCALES.has(next)) number = true;
      else if (isUnit(next) && (strong || !TIME_UNITS.has(singular(next)))) number = true;
      else if (word === "tree" && (TENS.has(next) || /^\p{N}/u.test(next))) number = true;
    }
    // "RM tree": a currency said before the number. Only the strong homophones ("USD to MYR" keeps its "to").
    if (!number && strong && prev && isCurrency(prev) && !(word === "won" && prev === "won")) number = true;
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
