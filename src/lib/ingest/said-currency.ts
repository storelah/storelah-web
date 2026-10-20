/**
 * The currency an entry names next to its amount ("20 US dollars", "SGD 30", "15 euros"), read from locale data
 * (Intl's currency names in English and the tenant's locale, and the everyday names in parse.ts CURRENCY_WORDS), never
 * from a list per app. The parser reads only the tenant's own currency words, so "20 US dollars" in a ringgit
 * workspace parses as a bare 20 with "US dollars" left in the words. This module:
 *
 *   saidCurrency     finds the currency named right before or after an amount or number, with its span
 *   attachCurrency   makes that candidate an amount in that currency whose span covers the currency words, so the text
 *                    field no longer keeps them ("US dollars for a subscription" → "subscription")
 *   currencyFit      whether a table can record an amount in that currency: a money field in it, or a currency field
 *                    (a choice or text field about the currency) next to its money field
 *   withCurrency     fills such a currency field with the code when the entry named one and the row left it empty
 *
 * Only names that point to one currency count: "US dollars", "Singapore dollar", "Mexican pesos", "euros", "yen", "USD".
 * A bare "dollars", "pesos", "francs", "riyals", "dirhams" or "$" names several (the last word of several currencies'
 * English names) and is left to the parser and the tenant's own currency. A word that is one of the tenant's own money
 * words ("pesos" in a Mexican peso workspace) never names a foreign currency.
 */
import type { Field } from "@/lib/db/schema";
import { CURRENCY_WORDS, MINOR_UNIT_WORDS, currencyNames, isRegionWord, minorUnitOf } from "./parse";
import type { Candidate, ParsedValues } from "./types";

/** `factor`: the number was said in that currency's minor unit ("50 pence"), so its value is that many hundredths. */
export type SaidCurrency = { code: string; span: [number, number]; candidateKey: string; factor?: number };

/**
 * Currency names that are also everyday words or verbs ("for real", "to pound the garlic", "I won", "mark it"). The
 * number-homophone repair (homophones.ts) never reads a preposition before one as a number.
 */
export const EVERYDAY_CURRENCY_WORDS: ReadonlySet<string> = new Set(["won", "dong", "pound", "rand", "real", "mark"]);

/** Words that are also everyday words, units of measure or number homophones: never read as a currency on their own. */
const AMBIGUOUS = new Set([...EVERYDAY_CURRENCY_WORDS, "pounds", "cent", "cents", "sen", "dollar", "dollars", "bucks", "buck", "k"]);

type Lexicon = { phrases: Map<string, string>; codes: Set<string> };
const lexicons = new Map<string, Lexicon>();

const plural = (w: string) => (w.endsWith("s") ? w : `${w}s`);

/** Currency names by phrase (lowercase, one to three words) → code, built once per locale. */
function lexicon(locale?: string): Lexicon {
  const key = locale ?? "";
  const hit = lexicons.get(key);
  if (hit) return hit;
  const phrases = new Map<string, string>();
  const clash = new Set<string>();
  const add = (phrase: string, code: string) => {
    const p = phrase.toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
    // A country on its own ("malaysia") is never a currency's name, whatever a name's last word is.
    if (!p || AMBIGUOUS.has(p) || (!p.includes(" ") && isRegionWord(p, locale))) return;
    const had = phrases.get(p);
    if (had && had !== code) clash.add(p);
    else phrases.set(p, code);
  };
  const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  let codes: string[] = Object.keys(CURRENCY_WORDS);
  try {
    if (supported) codes = [...new Set([...codes, ...supported("currency")])];
  } catch {
    // An engine without the list: the built-in codes still count.
  }
  const DN = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined } }).DisplayNames;
  for (const loc of new Set([locale, "en"].filter((l): l is string => !!l))) {
    let names: { of(c: string): string | undefined } | null = null;
    try {
      names = DN ? new DN([loc], { type: "currency" }) : null;
    } catch {
      names = null;
    }
    for (const code of codes) {
      const name = names?.of(code);
      // A name of two or more words ("US Dollar", "Singapore Dollar") names one currency; one word ("Euro") too unless
      // another currency shares it (clash).
      if (name && name.toUpperCase() !== code) {
        add(name, code);
        const words = name.split(/\s+/);
        add([...words.slice(0, -1), plural(words[words.length - 1])].join(" "), code);
      }
    }
  }
  // The everyday names (parse.ts) and the last word of each currency's English name ("peso" of "Mexican Peso" and
  // "Philippine Peso"): an everyday word owned by one currency only names it ("euro", "quid", "yen", "baht"); one owned by several
  // ("peso", "franc", "riyal", "dirham", "dollar") names none on its own, whatever the full-name pass added for it.
  const owners = new Map<string, Set<string>>();
  const own = (w: string, code: string) => {
    for (const x of [w, plural(w)]) owners.set(x, (owners.get(x) ?? new Set()).add(code));
  };
  for (const [code, ws] of Object.entries(CURRENCY_WORDS)) for (const w of ws) own(w, code);
  for (const [code, ws] of Object.entries(MINOR_UNIT_WORDS)) for (const w of ws) own(w, code);
  const en = englishNames();
  for (const code of codes) {
    const last = en?.of(code)?.toLowerCase().split(/\s+/).pop();
    if (last && /^\p{L}+$/u.test(last)) own(last, code);
  }
  const everyday = new Set([...Object.values(CURRENCY_WORDS), ...Object.values(MINOR_UNIT_WORDS)].flat().flatMap((w) => [w, plural(w)]));
  for (const [w, cs] of owners) {
    if (cs.size > 1) clash.add(w);
    else if (w.length >= 3 && everyday.has(w)) add(w, [...cs][0]);
  }
  for (const p of clash) phrases.delete(p);
  const out = { phrases, codes: new Set(codes.map((c) => c.toLowerCase())) };
  lexicons.set(key, out);
  return out;
}

/** Intl's English currency names, or null in an engine without them. */
function englishNames(): { of(c: string): string | undefined } | null {
  const DN = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined } }).DisplayNames;
  try {
    return DN ? new DN(["en"], { type: "currency" }) : null;
  } catch {
    return null;
  }
}

/** The tenant's own money words (parse.ts: its names in its locale and English, its built-in words, its code). */
function ownWords(currency: string | undefined, locale: string | undefined): Set<string> {
  const code = currency?.toUpperCase();
  if (!code) return new Set();
  const out = new Set<string>([code.toLowerCase()]);
  for (const w of [...currencyNames(code, locale), ...(CURRENCY_WORDS[code] ?? []), ...(MINOR_UNIT_WORDS[code] ?? [])]) {
    out.add(w);
    out.add(plural(w));
  }
  return out;
}

const WORD = /\p{L}+/gu;

/** The words of `s` with their offsets. */
function wordsAt(s: string): { w: string; at: number; end: number }[] {
  return [...s.matchAll(WORD)].map((m) => ({ w: m[0].toLowerCase(), at: m.index!, end: m.index! + m[0].length }));
}

/**
 * The currency named right next to an amount or a number (only spaces between), longest name first. Null when none is,
 * or the name is one word of the tenant's own currency (`currency`): "50 pesos" in a Mexican peso workspace is its own
 * money, never another country's.
 */
export function saidCurrency(transcript: string, parsed: ParsedValues, locale?: string, currency?: string): SaidCurrency | null {
  const lex = lexicon(locale);
  const mine = ownWords(currency, locale);
  const words = wordsAt(transcript);
  for (const c of parsed.candidates) {
    if (c.role !== "amount" && c.role !== "number") continue;
    // After the number: "20 US dollars", "15 euros".
    const after = words.filter((x) => x.at >= c.span[1]);
    if (after.length && /^\s*$/.test(transcript.slice(c.span[1], after[0].at))) {
      for (let n = Math.min(3, after.length); n >= 1; n--) {
        const run = after.slice(0, n);
        if (!run.every((x, i) => i === 0 || /^\s+$/.test(transcript.slice(run[i - 1].end, x.at)))) continue;
        if (n === 1 && mine.has(run[0].w)) break;
        const code = lex.phrases.get(run.map((x) => x.w).join(" ")) ?? (n === 1 && lex.codes.has(run[0].w) && isCode(transcript, run[0]) ? run[0].w.toUpperCase() : undefined);
        if (code) {
          // "50 pence": a minor-unit word of that currency, so the number is in its hundredths.
          const minor = n === 1 ? minorUnitOf(run[0].w) : null;
          return { code, span: [c.span[0], run[n - 1].end], candidateKey: c.key, ...(minor && minor.code === code && minor.factor > 1 ? { factor: minor.factor } : {}) };
        }
      }
    }
    // Before the number: "USD 20", "SGD30", "US dollars 20". One word before a number is a code only: a lone word
    // there is as often a name ("<name> 300").
    const before = words.filter((x) => x.end <= c.span[0]);
    if (before.length && /^\s*$/.test(transcript.slice(before[before.length - 1].end, c.span[0]))) {
      for (let n = Math.min(3, before.length); n >= 1; n--) {
        if (n === 1) {
          const x = before[before.length - 1];
          if (mine.has(x.w)) continue;
          if (lex.codes.has(x.w) && isCode(transcript, x)) return { code: x.w.toUpperCase(), span: [x.at, c.span[1]], candidateKey: c.key };
          continue;
        }
        const run = before.slice(-n);
        if (!run.every((x, i) => i === 0 || /^\s+$/.test(transcript.slice(run[i - 1].end, x.at)))) continue;
        const code = lex.phrases.get(run.map((x) => x.w).join(" "));
        if (code) return { code, span: [run[0].at, c.span[1]], candidateKey: c.key };
      }
    }
    // The parser already read a currency word: its unit, when that word names one currency ("15 euros" in a euro tenant).
    if (c.role === "amount" && c.unit && !mine.has(c.unit.toLowerCase())) {
      const code = lex.phrases.get(c.unit.toLowerCase()) ?? (lex.codes.has(c.unit.toLowerCase()) ? c.unit.toUpperCase() : undefined);
      if (code) return { code, span: c.span, candidateKey: c.key };
    }
  }
  return null;
}

/** A three-letter word read as a currency code only when it is written in capitals or is a code the parser knows. */
function isCode(transcript: string, x: { w: string; at: number; end: number }): boolean {
  const raw = transcript.slice(x.at, x.end);
  return x.w.length === 3 && (raw === raw.toUpperCase() || x.w.toUpperCase() in CURRENCY_WORDS);
}

/** The parsed values with the named currency attached to its amount: role amount, unit the code, span over the words. */
export function attachCurrency(parsed: ParsedValues, said: SaidCurrency | null): ParsedValues {
  if (!said) return parsed;
  const scale = (v: Candidate["value"]) => (said.factor && typeof v === "number" ? v / said.factor : v);
  const candidates = parsed.candidates.map((c): Candidate => (c.key === said.candidateKey ? { ...c, role: "amount", unit: said.code, span: said.span, value: scale(c.value) } : c));
  return { ...parsed, candidates, looksLikeIngest: true };
}

const CURRENCY_FIELD = /\bcurrenc(?:y|ies)\b|\bmata wang\b/i;

/** A field that records which currency an amount is in: a choice field offering currency codes, or one named for it. */
export function currencyField(fields: Pick<Field, "key" | "label" | "type" | "options">[]): Pick<Field, "key" | "label" | "type" | "options"> | null {
  return (
    fields.find((f) => f.type === "select" && (f.options?.choices ?? []).some((ch) => /^[A-Z]{3}$/.test(ch.value) || /^[A-Z]{3}$/.test(ch.label)) && CURRENCY_FIELD.test(`${f.key.replace(/_/g, " ")} ${f.label}`)) ??
    fields.find((f) => (f.type === "select" || f.type === "text") && CURRENCY_FIELD.test(`${f.key.replace(/_/g, " ")} ${f.label}`)) ??
    null
  );
}

/**
 * How well a table can record an amount in `code`, as a factor for the route: 1 when it can (a money field in that
 * currency, or a currency field that takes it), `mismatch` when its only money fields are in another currency (the
 * amount would be stored as the wrong money), 1 for a table without a money field (fill-ability judges that).
 * `tenantCurrency` stands for a money field that stores none.
 */
export function currencyFit(fields: Pick<Field, "key" | "label" | "type" | "options">[], code: string, tenantCurrency: string, mismatch: number): number {
  const money = fields.filter((f) => f.type === "currency");
  if (money.length === 0) return 1;
  if (money.some((f) => (f.options?.currency ?? tenantCurrency).toUpperCase() === code)) return 1;
  const cf = currencyField(fields);
  if (cf && (cf.type === "text" || (cf.options?.choices ?? []).some((ch) => ch.value.toUpperCase() === code || ch.label.toUpperCase() === code))) return 1;
  return mismatch;
}

/** The row with its currency field set to the named currency, when the table has one and the row left it empty. */
export function withCurrency(fields: Pick<Field, "key" | "label" | "type" | "options">[], row: Record<string, unknown>, code: string | null): Record<string, unknown> {
  if (!code) return row;
  const cf = currencyField(fields);
  if (!cf || (row[cf.key] != null && row[cf.key] !== "")) return row;
  if (cf.type === "text") return { ...row, [cf.key]: code };
  const choice = (cf.options?.choices ?? []).find((ch) => ch.value.toUpperCase() === code || ch.label.toUpperCase() === code);
  return choice ? { ...row, [cf.key]: choice.value } : row;
}
