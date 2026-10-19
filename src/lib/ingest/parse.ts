/**
 * Deterministic value parsing for spoken and typed entries: amounts, plain numbers, quantities with a unit, dates and
 * times, in English, Malay and the mix of both people actually say ("lunch twelve bucks lah", "beli barang dapur 45
 * hinggit semalam", "lari 5km pagi tadi"). Runs on every turn before Jev answers, so it must be fast (one tokenizer pass
 * plus a left-to-right scan, well under a millisecond for a sentence) and must never throw.
 *
 * Jev cannot read numbers out of text; these candidates are what a record's numeric and date fields are filled from.
 * When several candidates share a role (two amounts, two dates) the router asks Jev a `pick:<role>` question with the
 * candidate keys as options instead of guessing.
 *
 * Shared by the voice agent (agent/extract/parse.ts re-exports it) and the web capture pipeline's fast path
 * (src/lib/ai/pipeline.ts), so a number or a date reads the same whichever way it was captured.
 */
import { monthFirst } from "@storelah/shared/capture/locale";
import type { Candidate, ParsedValues, ValueRole } from "./types";

export type ParseContext = {
  /** Local date YYYY-MM-DD. */
  today: string;
  /** Local ISO time with offset, e.g. 2026-10-05T14:30:00+08:00 (the offset is reused for parsed times). */
  now: string;
  timeZone: string;
  /**
   * The tenant's currency (ISO 4217): its code, symbol and name (in `locale` and in English) are money words too, on
   * top of the built-in ones. Absent: the built-in words only.
   */
  currency?: string;
  /** The tenant's locale (BCP 47): names the currency and decides whether 3/4 is the 3rd of April or March 4th. */
  locale?: string;
};

// ---------- Vocabulary ----------

/** Words for a currency, as said. "hinggit" and "ringit" are how speech-to-text often hears "ringgit". */
const MONEY_SUFFIX = new Set(["ringgit", "ringgits", "ringit", "hinggit", "ringget", "rinngit", "rm", "myr", "bucks", "buck", "dollar", "dollars", "sen", "cent", "cents"]);
const MONEY_PREFIX = new Set(["rm", "myr", "$", "usd"]);
const CENTS = new Set(["sen", "cent", "cents"]);
/** Currency signs the tokenizer reads as a token of their own (letters such as "RM" or "Rp" are words). */
const SIGNS = "$£€¥₹₩฿₱₫₺₦₽₪¢";

type MoneyVocab = { suffix: Set<string>; prefix: Set<string> };
const vocabs = new Map<string, MoneyVocab>();

/** Lowercased last word of a currency name ("US dollars" → "dollars"); null for a name that is not words. */
function lastWord(name: string | undefined): string | null {
  const w = name?.toLowerCase().split(/\s+/).pop();
  return w && /^[a-zà-ɏ]+$/.test(w) ? w : null;
}

/**
 * Spoken names of currencies by ISO 4217 code, including the everyday ones Intl does not know ("quid", "bucks"):
 * generic locale data, not any one app's vocabulary. The parser, the number-homophone repair and the key terms read it.
 */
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

const names = new Map<string, string[]>();
/**
 * The spoken names of a currency from Intl, lower-cased: the last word of its singular and plural names in `locale` and
 * in English ("pound", "pounds", "zloty", "euros"). Built once per currency and locale; empty for an unknown code or an
 * engine without the data. Shared by the parser, the number-homophone repair and the speech-to-text key terms.
 */
export function currencyNames(currency: string | undefined, locale?: string): string[] {
  const code = currency?.toUpperCase();
  if (!code || !/^[A-Z]{3}$/.test(code)) return [];
  const key = `${code}|${locale ?? ""}`;
  const hit = names.get(key);
  if (hit) return hit;
  const out = new Set<string>();
  const add = (w: string | null) => {
    if (w && !["a", "an", "the", "of", "k"].includes(w)) out.add(w);
  };
  for (const loc of new Set([locale, "en"].filter((l): l is string => !!l))) {
    try {
      for (const n of [1, 2]) add(lastWord(new Intl.NumberFormat(loc, { style: "currency", currency: code, currencyDisplay: "name" }).formatToParts(n).find((x) => x.type === "currency")?.value));
      const DN = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined } }).DisplayNames;
      if (DN) add(lastWord(new DN([loc], { type: "currency" }).of(code)));
    } catch {
      // No names in this engine: the code and symbols still count.
    }
  }
  const list = [...out];
  names.set(key, list);
  return list;
}

/**
 * The money words for a tenant's currency, built once per currency and locale: the built-in words plus the code
 * ("usd"), the symbols Intl writes for it ("£", "rp", "kr"), and the last word of its singular and plural names in the
 * tenant's locale and in English ("pound", "pounds", "rupiah", "euro", "euros").
 */
function moneyVocab(currency: string | undefined, locale: string | undefined): MoneyVocab {
  const code = currency?.toUpperCase();
  if (!code || !/^[A-Z]{3}$/.test(code)) return { suffix: MONEY_SUFFIX, prefix: MONEY_PREFIX };
  const key = `${code}|${locale ?? ""}`;
  const hit = vocabs.get(key);
  if (hit) return hit;
  const suffix = new Set(MONEY_SUFFIX);
  const prefix = new Set(MONEY_PREFIX);
  const add = (w: string | null, asPrefix: boolean) => {
    if (!w) return;
    suffix.add(w);
    if (asPrefix) prefix.add(w);
  };
  add(code.toLowerCase(), true);
  for (const loc of new Set([locale, "en"].filter((l): l is string => !!l))) {
    for (const display of ["symbol", "narrowSymbol"] as const) {
      try {
        const sym = new Intl.NumberFormat(loc, { style: "currency", currency: code, currencyDisplay: display }).formatToParts(1).find((x) => x.type === "currency")?.value.toLowerCase();
        // "$", "£", "rm", "rp"; "us$" or "s$" read as their "$".
        const sign = sym && [...sym].find((ch) => SIGNS.includes(ch));
        if (sign) add(sign, true);
        else if (sym && /^[a-zà-ɏ]+$/.test(sym)) add(sym, true);
      } catch {
        // An engine without this currency's data: the code still counts.
      }
    }
  }
  for (const w of currencyNames(code, locale)) add(w, false);
  for (const w of CURRENCY_WORDS[code] ?? []) add(w, false);
  // Never a currency on their own, whatever a name ends in.
  for (const w of ["a", "an", "the", "of", "k"]) {
    suffix.delete(w);
    prefix.delete(w);
  }
  const v = { suffix, prefix };
  vocabs.set(key, v);
  return v;
}

/**
 * The words the parser reads as a currency said before its number ("RM 5", "USD 12", "rp 5000"): the tenant currency's
 * code and symbols plus the built-in ones. The number-homophone repair reads it so it agrees with the parser on which
 * currency words open an amount.
 */
export function moneyPrefixes(currency: string | undefined, locale?: string): ReadonlySet<string> {
  return moneyVocab(currency, locale).prefix;
}

/**
 * Units a quantity can carry, mapped to a canonical key so a field's `options.unit` ("minutes", "km", "kg") can be
 * matched whatever was said ("minit", "mins", "kilometres").
 */
const UNITS: Record<string, string> = {
  k: "km", kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg",
  g: "g", gram: "g", grams: "g", gm: "g",
  km: "km", kms: "km", kilometer: "km", kilometers: "km", kilometre: "km", kilometres: "km",
  meter: "m", meters: "m", metre: "m", metres: "m", mile: "mi", miles: "mi",
  rep: "reps", reps: "reps", repetitions: "reps",
  set: "sets", sets: "sets",
  min: "min", mins: "min", minute: "min", minutes: "min", minit: "min",
  hour: "h", hours: "h", hr: "h", hrs: "h", jam: "h",
  x: "x", times: "x", kali: "x",
  l: "l", liter: "l", liters: "l", litre: "l", litres: "l", ml: "ml", mls: "ml", milliliter: "ml", milliliters: "ml", millilitre: "ml", millilitres: "ml",
  pcs: "pcs", piece: "pcs", pieces: "pcs", biji: "pcs", bungkus: "pack", pack: "pack", packs: "pack", packet: "pack", packets: "pack",
  cup: "cups", cups: "cups", cawan: "cups", gelas: "cups", glass: "cups", glasses: "cups",
  page: "pages", pages: "pages", step: "steps", steps: "steps", lap: "laps", laps: "laps",
};

/** One-word Malay quantities: "sejam" = one hour, "sekilo" = one kilo. */
const SE_UNITS: Record<string, [number, string]> = { sejam: [1, "h"], sekilo: [1, "kg"], seminit: [1, "min"] };

/** Canonical unit key for a said unit or a field's `options.unit`; unknown units are returned lowercased. */
export function canonicalUnit(unit: string | undefined | null): string | null {
  if (!unit) return null;
  const u = unit.trim().toLowerCase();
  return UNITS[u] ?? u;
}

/** The canonical unit a word names when it is a known unit word ("sets" → "sets", "reps" → "reps"), else null. */
export function knownUnit(word: string | undefined | null): string | null {
  if (!word) return null;
  return UNITS[word.trim().toLowerCase()] ?? null;
}

const EN_UNITS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const EN_TEENS: Record<string, number> = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const EN_TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const MS_UNITS: Record<string, number> = { kosong: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, sembilan: 9 };

type NumWord = { kind: "unit" | "teen" | "tens" | "hundred" | "thousand" | "puluh" | "belas" | "dozen"; n: number };

function numWord(w: string): NumWord | null {
  if (w in EN_UNITS) return { kind: "unit", n: EN_UNITS[w] };
  if (w in MS_UNITS) return { kind: "unit", n: MS_UNITS[w] };
  if (w in EN_TEENS) return { kind: "teen", n: EN_TEENS[w] };
  if (w in EN_TENS) return { kind: "tens", n: EN_TENS[w] };
  switch (w) {
    case "sepuluh": return { kind: "teen", n: 10 };
    case "sebelas": return { kind: "teen", n: 11 };
    case "puluh": return { kind: "puluh", n: 10 };
    case "belas": return { kind: "belas", n: 10 };
    case "hundred": case "ratus": return { kind: "hundred", n: 100 };
    case "seratus": return { kind: "hundred", n: -100 }; // "se-" = one hundred, never multiplies what came before
    case "thousand": case "ribu": return { kind: "thousand", n: 1000 };
    case "seribu": return { kind: "thousand", n: -1000 };
    case "dozen": return { kind: "dozen", n: 12 };
  }
  return null;
}

/** A spoken number word the parser reads ("five", "fifty", "hundred", "lima"). */
export const isNumberWord = (w: string): boolean => numWord(w) !== null;

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0, ahad: 0, monday: 1, mon: 1, isnin: 1, tuesday: 2, tue: 2, tues: 2, selasa: 2, wednesday: 3, wed: 3, rabu: 3,
  thursday: 4, thu: 4, thurs: 4, khamis: 4, friday: 5, fri: 5, jumaat: 5, jumat: 5, saturday: 6, sat: 6, sabtu: 6,
};
const MONTHS: Record<string, number> = {
  january: 1, jan: 1, januari: 1, february: 2, feb: 2, februari: 2, march: 3, mar: 3, mac: 3, april: 4, apr: 4,
  may: 5, mei: 5, june: 6, jun: 6, july: 7, jul: 7, julai: 7, august: 8, aug: 8, ogos: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, okt: 10, oktober: 10, november: 11, nov: 11, december: 12, dec: 12, dis: 12, disember: 12,
};
/** "may", "mar", "sat", "sun", "jam" etc. are also ordinary words; month names only count next to a day number. */

/** Words that make a bare number money: "spent 12", "bayar 30", "salary 4500". */
const MONEY_CUES = /\b(spent|spend|spending|paid|pay|paying|cost|costs|costing|bought|beli|bayar|belanja|harga|price|priced|charged|topup|top-up|reload|salary|gaji|income|earned|received|refund|bonus|allowance|elaun)\b/;
/** A question to the assistant, not an entry: never "looks like ingest" on its own. */
const QUESTION_START = /^\s*(how|what|when|where|which|who|why|did|do|does|is|are|was|were|can|could|show|list|tell|give|berapa|apa|bila|mana|siapa|kenapa|mengapa|adakah|boleh|tunjuk|senaraikan)\b/;
/** Words before "one" that make it a pronoun, not a number ("the first one", "that one"). */
const ONE_PRONOUN_BEFORE = new Set(["the", "that", "this", "which", "first", "second", "third", "last", "other", "each", "every", "any", "no", "another", "latest", "previous", "same"]);

// ---------- Tokens ----------

type Tok = { t: string; s: number; e: number; kind: "iso" | "dm" | "time" | "num" | "sym" | "word" };

const TOKEN_RE = new RegExp(`(\\d{4}-\\d{2}-\\d{2})|(\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)(?!\\d)|(\\d{1,2}:\\d{2})(?!\\d)|(\\d+(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)|([${SIGNS}])|([a-zÀ-ɏ]+)`, "g");

function tokenize(lower: string): Tok[] {
  const out: Tok[] = [];
  for (const m of lower.matchAll(TOKEN_RE)) {
    const kind = m[1] ? "iso" : m[2] ? "dm" : m[3] ? "time" : m[4] ? "num" : m[5] ? "sym" : "word";
    out.push({ t: m[0], s: m.index!, e: m.index! + m[0].length, kind });
  }
  return out;
}

// ---------- Dates ----------

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
function ymd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}
/**
 * A weekday relative to today. "last" → strictly before today; "next" → strictly after; bare → the most recent one,
 * today included, because an entry is mostly about something that happened ("gym on monday"). A to-do's "due friday"
 * is handled by the "due"/"by" cue, which makes it the next one.
 */
function weekdayDate(today: string, wd: number, mode: "last" | "next" | "bare" | "this"): string {
  const cur = weekdayOf(today);
  if (mode === "next") return addDays(today, ((wd - cur + 7) % 7) || 7);
  if (mode === "this") return addDays(today, (wd - cur + 7) % 7);
  const back = (cur - wd + 7) % 7;
  return addDays(today, -(mode === "last" ? back || 7 : back));
}

// ---------- Parser ----------

type Draft = Omit<Candidate, "key">;
type Num = { value: number; end: number };

export function parseValues(text: string, ctx: ParseContext): ParsedValues {
  try {
    return parse(text, ctx);
  } catch {
    return { candidates: [], looksLikeIngest: false };
  }
}

function parse(text: string, ctx: ParseContext): ParsedValues {
  const lower = text.toLowerCase();
  // toLowerCase can change the length of a few non-ASCII letters; spans then index the lowercased copy.
  const src = lower.length === text.length ? text : lower;
  const toks = tokenize(lower);
  const used = new Array<boolean>(toks.length).fill(false);
  const drafts: Draft[] = [];
  const times: { h: number; m: number; s: number; e: number }[] = [];
  const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(ctx.now)?.[1] ?? "Z";
  const year = Number(ctx.today.slice(0, 4));
  const { suffix: MONEY_SUFFIX, prefix: MONEY_PREFIX } = moneyVocab(ctx.currency, ctx.locale);
  // Said as money anywhere in the entry: a currency word or sign, or a money verb ("spent", "paid", "bayar").
  const moneySaid = MONEY_CUES.test(lower) || toks.some((x) => (x.kind === "word" || x.kind === "sym") && (MONEY_SUFFIX.has(x.t) || MONEY_PREFIX.has(x.t)));

  const w = (i: number) => (i >= 0 && i < toks.length && !used[i] ? toks[i].t : undefined);
  const isWord = (i: number, ...words: string[]) => {
    const x = w(i);
    return x !== undefined && words.includes(x);
  };
  const mark = (a: number, b: number) => {
    for (let k = a; k < b; k++) used[k] = true;
  };
  const span = (a: number, b: number): [number, number] => [toks[a].s, toks[b - 1].e];
  const push = (role: ValueRole, value: number | string, a: number, b: number, unit?: string) => {
    const [s, e] = span(a, b);
    drafts.push({ role, value, text: src.slice(s, e), span: [s, e], ...(unit ? { unit } : {}) });
    mark(a, b);
  };

  /** A number starting at token i: digits (with "k", "thousand", "ribu", "hundred") or number words, EN or Malay. */
  function readNumber(i: number): Num | null {
    const tok = toks[i];
    if (!tok || used[i]) return null;
    if (tok.kind === "num") {
      let value = Number(tok.t.replace(/,/g, ""));
      let end = i + 1;
      const nx = toks[end];
      if (nx && !used[end] && nx.kind === "word") {
        if (nx.t === "k" && nx.s === tok.e) {
          value *= 1000;
          end++;
        } else if (nx.t === "thousand" || nx.t === "ribu") {
          value *= 1000;
          end++;
        } else if (nx.t === "hundred" || nx.t === "ratus") {
          value *= 100;
          end++;
        }
      }
      return withHalf(value, end);
    }
    if (tok.kind !== "word") return null;
    let j = i;
    // "a hundred", "a dozen", "a half", "an hour" (no: "an" only before half/hundred/thousand/dozen)
    let lead = 0;
    if ((tok.t === "a" || tok.t === "an") && toks[i + 1] && !used[i + 1] && ["hundred", "thousand", "dozen", "half"].includes(toks[i + 1].t)) {
      lead = 1;
      j = i + 1;
    }
    if (toks[j].t === "half" || toks[j].t === "setengah" || toks[j].t === "separuh") {
      let end = j + 1;
      if (isWord(end, "a", "an") && toks[end + 1] && (toks[end + 1].t in UNITS)) end++; // "half an hour"
      return { value: 0.5, end };
    }
    if (toks[j].t === "one" && (ONE_PRONOUN_BEFORE.has(toks[i - 1]?.t ?? "") || toks[j + 1]?.t === "of")) return null;
    let total = 0;
    let group = lead;
    let last: NumWord["kind"] | null = lead ? "unit" : null;
    let lastUnit = lead;
    let end = j;
    for (let k = j; k < toks.length && !used[k] && toks[k].kind === "word"; k++) {
      const word = toks[k].t;
      if ((word === "and" || word === "dan") && (last === "hundred" || last === "thousand") && toks[k + 1] && numWord(toks[k + 1].t)?.kind && ["unit", "teen", "tens"].includes(numWord(toks[k + 1].t)!.kind)) continue;
      const nw = numWord(word);
      if (!nw) break;
      if (nw.kind === "unit") {
        if (last === "unit" || last === "teen" || last === "belas") break;
        if (last === "tens" && group % 10 !== 0) break;
        group += nw.n;
        lastUnit = nw.n;
      } else if (nw.kind === "teen" || nw.kind === "tens") {
        if (last === "unit" || last === "teen" || last === "tens" || last === "puluh" || last === "belas") break;
        group += nw.n;
      } else if (nw.kind === "puluh") {
        if (last !== "unit") break;
        group += lastUnit * 9;
      } else if (nw.kind === "belas") {
        if (last !== "unit") break;
        group += 10;
      } else if (nw.kind === "hundred") {
        if (nw.n < 0) {
          if (last !== null && last !== "thousand") break;
          group += 100;
        } else {
          if (last === "hundred" || last === null) break;
          group = (group || 1) * 100;
        }
      } else if (nw.kind === "thousand") {
        if (nw.n < 0) {
          if (last !== null) break;
          total += 1000;
        } else {
          if (last === null) break;
          total += (group || 1) * 1000;
          group = 0;
        }
      } else if (nw.kind === "dozen") {
        group = (group || 1) * 12;
        end = k + 1;
        last = "dozen";
        break;
      }
      last = nw.kind === "hundred" && nw.n < 0 ? "hundred" : nw.kind === "thousand" && nw.n < 0 ? "thousand" : nw.kind;
      end = k + 1;
    }
    if (last === null || end === i) return null;
    return withHalf(total + group, end);
  }

  /** "one and a half", "dua setengah": add the half. */
  function withHalf(value: number, end: number): Num {
    if (isWord(end, "and", "dan") && isWord(end + 1, "a") && isWord(end + 2, "half")) return { value: value + 0.5, end: end + 3 };
    if (isWord(end, "setengah", "half")) return { value: value + 0.5, end: end + 1 };
    return { value, end };
  }

  /** "12 ringgit 50 sen", "12 ringgit 50": the sen part after a whole amount. */
  function readCents(j: number): Num | null {
    let k = j;
    if (isWord(k, "and", "dan")) k++;
    const n = readNumber(k);
    if (!n || n.value >= 100 || !Number.isInteger(n.value)) return null;
    if (isWord(n.end, ...CENTS)) return { value: n.value / 100, end: n.end + 1 };
    return null;
  }

  /** True when token k is a currency said before its number ("RM", "MYR") and a number follows it: "RM5", "rm 30". */
  function startsPrefixedAmount(k: number): boolean {
    const t = w(k);
    return !!t && MONEY_PREFIX.has(t) && readNumber(k + 1) !== null;
  }

  /** "twelve fifty", "12 50" right after a money cue: ringgit and sen said without the words. */
  function readSpokenDecimal(first: Num): Num | null {
    if (!Number.isInteger(first.value) || first.value >= 1000) return null;
    const t = toks[first.end];
    if (!t || used[first.end]) return null;
    if (t.kind === "num" && !/^\d\d$/.test(t.t)) return null;
    const n = readNumber(first.end);
    if (!n || !Number.isInteger(n.value) || n.value < 10 || n.value > 99) return null;
    return { value: first.value + n.value / 100, end: n.end };
  }

  /** Hour (and minutes) at token i, as said after a time cue or with am/pm. */
  function readClock(i: number, cued: boolean): { h: number; m: number; end: number } | null {
    const tok = toks[i];
    if (!tok || used[i]) return null;
    let h: number;
    let m = 0;
    let end: number;
    let half = false;
    if (tok.kind === "time") {
      [h, m] = tok.t.split(":").map(Number);
      end = i + 1;
    } else if (tok.kind === "num" && /^\d{1,2}\.\d{2}$/.test(tok.t)) {
      if (!cued && !isWord(i + 1, "am", "pm")) return null;
      [h, m] = tok.t.split(".").map(Number);
      end = i + 1;
    } else {
      const n = readNumber(i);
      if (!n || !Number.isInteger(n.value)) return null;
      h = n.value;
      end = n.end;
      if (isWord(end, "o") && isWord(end + 1, "clock")) end += 2;
      else if (isWord(end, "setengah", "half")) {
        m = 30;
        end++;
      }
    }
    if (h > 23 || m > 59) return null;
    // am/pm or a Malay part of the day decides the half; without one a cue word is required.
    const ap = toks[end]?.t;
    if (ap === "pm" || ap === "petang" || ap === "malam" || (ap === "p" && toks[end + 1]?.t === "m")) {
      if (h < 12) h += 12;
      end += ap === "p" ? 2 : 1;
      half = true;
    } else if (ap === "am" || ap === "pagi" || (ap === "a" && toks[end + 1]?.t === "m" && toks[end + 1]?.s === toks[end].e + 1)) {
      if (h === 12) h = 0;
      end += ap === "a" ? 2 : 1;
      half = true;
    } else if (ap === "tengah" && toks[end + 1]?.t === "hari") {
      if (h < 6) h += 12;
      end += 2;
      half = true;
    } else if (!cued && tok.kind !== "time") return null;
    // "at 3", "jam 3" with no half of the day: 1 to 6 o'clock is the afternoon far more often than before dawn.
    else if (tok.kind !== "time" && h >= 1 && h <= 6) h += 12;
    // "at 40 ringgit", "jam 2 kg": a money word or unit after a bare number means it was not a time. Not when am/pm
    // already made it one ("at 1pm RM12"), nor when the word is a currency said before the next amount ("at 3 rm10").
    const after = toks[end]?.t;
    if (!half && after && (MONEY_SUFFIX.has(after) || after in UNITS) && !startsPrefixedAmount(end)) return null;
    return { h, m, end };
  }

  /** A date expression at token i. */
  function readDate(i: number): { date: string; end: number } | null {
    const tok = toks[i];
    const t = tok.t;
    const today = ctx.today;
    if (tok.kind === "iso") {
      const [y, m, d] = t.split("-").map(Number);
      const v = ymd(y, m, d);
      return v ? { date: v, end: i + 1 } : null;
    }
    if (tok.kind === "dm") {
      // Day/month(/year), unless the tenant's locale writes the month first (en-US).
      const [a, b, y] = t.split("/").map(Number);
      const [d, m] = monthFirst(ctx.locale) ? [b, a] : [a, b];
      const v = ymd(y ? (y < 100 ? 2000 + y : y) : year, m, d);
      return v ? { date: v, end: i + 1 } : null;
    }
    if (tok.kind === "num" || tok.kind === "word") {
      // "day before yesterday", "day after tomorrow"
      if (t === "day" && isWord(i + 1, "before") && isWord(i + 2, "yesterday")) return { date: addDays(today, -2), end: i + 3 };
      if (t === "day" && isWord(i + 1, "after") && isWord(i + 2, "tomorrow")) return { date: addDays(today, 2), end: i + 3 };
      if (t === "the" && isWord(i + 1, "day")) {
        if (isWord(i + 2, "before") && isWord(i + 3, "yesterday")) return { date: addDays(today, -2), end: i + 4 };
        if (isWord(i + 2, "after") && isWord(i + 3, "tomorrow")) return { date: addDays(today, 2), end: i + 4 };
      }
      switch (t) {
        case "today": case "tonight": case "harini": return { date: today, end: i + 1 };
        case "yesterday": case "semalam": return { date: addDays(today, -1), end: i + 1 };
        case "kelmarin": case "kemarin": return { date: addDays(today, -2), end: i + 1 };
        case "tomorrow": case "esok": case "besok": return { date: addDays(today, 1), end: i + 1 };
        case "lusa": return { date: addDays(today, 2), end: i + 1 };
      }
      if (t === "hari" && isWord(i + 1, "ini", "ni")) return { date: today, end: i + 2 };
      if (t === "this" && isWord(i + 1, "morning", "afternoon", "evening")) return { date: today, end: i + 2 };
      if (t === "last" && isWord(i + 1, "night")) return { date: addDays(today, -1), end: i + 2 };
      if (t === "malam" && isWord(i + 1, "tadi")) return { date: addDays(today, -1), end: i + 2 };
      if ((t === "pagi" || t === "petang" || t === "tengahari") && isWord(i + 1, "tadi", "ni", "ini")) return { date: today, end: i + 2 };
      if (t === "tengah" && isWord(i + 1, "hari") && isWord(i + 2, "tadi")) return { date: today, end: i + 3 };
      if (t === "tadi" && !(toks[i - 1]?.t === "pagi" || toks[i - 1]?.t === "petang")) return { date: today, end: i + 1 };
      // weekdays: "last monday", "next friday", "this saturday", "isnin lepas", "jumaat depan", "hari rabu", "due friday"
      if ((t === "last" || t === "next" || t === "this" || t === "on" || t === "hari" || t === "due" || t === "by" || t === "coming") && toks[i + 1] && !used[i + 1] && toks[i + 1].t in WEEKDAYS && !isAmbiguousDay(i + 1)) {
        const mode = t === "last" ? "last" : t === "next" || t === "due" || t === "by" || t === "coming" ? "next" : t === "this" ? "this" : "bare";
        return weekdayAt(i + 1, mode);
      }
      if (t in WEEKDAYS && !isAmbiguousDay(i)) return weekdayAt(i, "bare");
      // "N days ago", "N hari lepas"
      const n = readNumber(i);
      if (n && Number.isInteger(n.value) && n.value > 0 && n.value < 400) {
        if (isWord(n.end, "days", "day") && isWord(n.end + 1, "ago")) return { date: addDays(today, -n.value), end: n.end + 2 };
        if (isWord(n.end, "hari") && isWord(n.end + 1, "lepas", "lalu", "yang")) return { date: addDays(today, -n.value), end: n.end + (isWord(n.end + 1, "yang") ? 3 : 2) };
        // "3 oct", "3rd of october", "3 oktober 2026"
        if (n.value <= 31) {
          let k = n.end;
          if (isWord(k, "st", "nd", "rd", "th")) k++;
          if (isWord(k, "of")) k++;
          const mo = w(k);
          if (mo && mo in MONTHS) {
            const yr = toks[k + 1]?.kind === "num" && /^\d{4}$/.test(toks[k + 1].t) && !used[k + 1] ? Number(toks[k + 1].t) : null;
            const v = ymd(yr ?? year, MONTHS[mo], n.value);
            return v ? { date: v, end: yr ? k + 2 : k + 1 } : null;
          }
        }
      }
      // "october 3", "oct 3rd"
      if (t in MONTHS && toks[i + 1] && !used[i + 1] && toks[i + 1].kind === "num" && /^\d{1,2}$/.test(toks[i + 1].t)) {
        if (t === "may" || t === "mar" || t === "jun" || t === "dis") {
          // ordinary words too: only with an ordinal ("may 3rd") or a year after
          const after = toks[i + 2]?.t;
          if (!(after && ["st", "nd", "rd", "th"].includes(after))) return null;
        }
        let k = i + 2;
        if (isWord(k, "st", "nd", "rd", "th")) k++;
        const yr = toks[k]?.kind === "num" && /^\d{4}$/.test(toks[k].t) && !used[k] ? Number(toks[k].t) : null;
        const v = ymd(yr ?? year, MONTHS[t], Number(toks[i + 1].t));
        return v ? { date: v, end: yr ? k + 1 : k } : null;
      }
    }
    return null;
  }

  /** Short weekday names that are also ordinary words ("sat on", "sun"): only with a cue before them. */
  function isAmbiguousDay(k: number) {
    const t = toks[k].t;
    if (!["sat", "sun", "wed", "mon", "fri"].includes(t)) return false;
    const before = toks[k - 1]?.t;
    return !(before && ["last", "next", "this", "on", "hari", "due", "by", "coming"].includes(before));
  }

  function weekdayAt(k: number, mode: "last" | "next" | "this" | "bare") {
    const wd = WEEKDAYS[toks[k].t];
    let end = k + 1;
    // Malay order puts the cue after: "isnin lepas", "jumaat depan", "sabtu ni"
    if (isWord(end, "lepas", "lalu")) {
      mode = "last";
      end++;
    } else if (isWord(end, "depan")) {
      mode = "next";
      end++;
    } else if (isWord(end, "ni", "ini")) {
      mode = "this";
      end++;
    }
    return { date: weekdayDate(ctx.today, wd, mode), end };
  }

  // ---------- Scan ----------
  for (let i = 0; i < toks.length; i++) {
    if (used[i]) continue;
    const t = toks[i].t;

    // Times with a cue word: "at 3pm", "pukul 3 petang", "jam 3"
    if ((t === "at" || t === "pukul" || t === "jam" || t === "around" || t === "about") && !(t === "jam" && i > 0 && readNumberPeek(i - 1))) {
      const c = readClock(i + 1, t === "pukul" || t === "jam" || t === "at");
      if (c && (t !== "at" || c.h > 0)) {
        times.push({ h: c.h, m: c.m, s: toks[i].s, e: toks[c.end - 1].e });
        mark(i, c.end);
        i = c.end - 1;
        continue;
      }
    }
    // Times without a cue: "3pm", "3:30", "7.45am"
    if (toks[i].kind === "time" || toks[i].kind === "num" || numWord(t)) {
      const c = readClock(i, false);
      if (c) {
        times.push({ h: c.h, m: c.m, s: toks[i].s, e: toks[c.end - 1].e });
        mark(i, c.end);
        i = c.end - 1;
        continue;
      }
    }

    // Dates
    const d = readDate(i);
    if (d) {
      push("date", d.date, i, d.end);
      i = d.end - 1;
      continue;
    }

    // One-word Malay quantities: "sejam", "sekilo"
    if (t in SE_UNITS) {
      const [v, u] = SE_UNITS[t];
      push("quantity", v, i, i + 1, u === "h" ? "jam" : u);
      continue;
    }

    // Money with the currency first: "RM15", "$12.50", "rm twelve fifty"
    if (MONEY_PREFIX.has(t)) {
      const n = readNumber(i + 1);
      if (n) {
        const dec = Number.isInteger(n.value) ? readSpokenDecimal(n) : null;
        const end = (dec ?? n).end;
        let value = (dec ?? n).value;
        let e2 = end;
        const c = readCents(end);
        if (c) {
          value += c.value;
          e2 = c.end;
        }
        // "RM 40 ringgit" says the currency twice ("RM5 RM10" is two amounts, not one)
        if (isWord(e2, ...MONEY_SUFFIX) && !CENTS.has(toks[e2].t) && !startsPrefixedAmount(e2)) e2++;
        push("amount", round2(value), i, e2, toks[i].kind === "sym" ? toks[i].t : toks[i].t.toUpperCase());
        i = e2 - 1;
        continue;
      }
    }

    const n = readNumber(i);
    if (!n) continue;

    // Money with the currency after: "45 hinggit", "twelve bucks", "50 sen", "twelve fifty ringgit"
    const dec = readSpokenDecimal(n);
    const tryMoney = (num: Num): boolean => {
      const suf = w(num.end);
      if (!suf || !MONEY_SUFFIX.has(suf)) return false;
      // "for 2 RM 45.50", "kopi 2 RM5": the RM leads the next number, so the 2 before it is a count, not ringgit.
      if (startsPrefixedAmount(num.end)) return false;
      let value = num.value;
      let end = num.end + 1;
      if (CENTS.has(suf)) value = value / 100;
      else {
        const c = readCents(end);
        if (c) {
          value += c.value;
          end = c.end;
        } else {
          // "12 ringgit 50" with nothing after: the 50 is sen
          const tail = readNumber(end);
          if (tail && Number.isInteger(tail.value) && tail.value >= 10 && tail.value < 100 && tail.end === toks.length) {
            value += tail.value / 100;
            end = tail.end;
          }
        }
      }
      push("amount", round2(value), i, end, suf);
      i = end - 1;
      return true;
    };
    if (dec && tryMoney(dec)) continue;
    if (tryMoney(n)) continue;

    // A price said as two numbers with nothing after them: "fifteen sixty nine", "four fifty". In an entry said as
    // money it is the amount 15.69; otherwise a number that may still be two ("sixty twelve" = 60 kg, 12 reps): the
    // record builder splits it back into `parts` for a table with no money field.
    if (dec && wordsOnly(i, dec.end) && !(w(dec.end) && w(dec.end)! in UNITS)) {
      const whole = n.value;
      const cents = Math.round((dec.value - whole) * 100);
      const [s0, e0] = span(i, dec.end);
      drafts.push({ role: moneySaid ? "amount" : "number", value: round2(dec.value), text: src.slice(s0, e0), span: [s0, e0], parts: [whole, cents] });
      mark(i, dec.end);
      i = dec.end - 1;
      continue;
    }

    // Quantity with a unit: "5km", "3 sets", "45 minit", "2 jam", "3x", "half an hour"
    const u = w(n.end);
    if (u && u in UNITS && !(u === "x" && toks[n.end].s !== toks[n.end - 1].e && n.value > 20)) {
      // "g" and "l" are units only right after digits ("500g", "2l"): spoken alone they are letters.
      if (!((u === "g" || u === "l") && toks[n.end].s !== toks[n.end - 1].e)) {
        push("quantity", n.value, i, n.end + 1, u);
        i = n.end;
        continue;
      }
    }
    push("number", n.value, i, n.end);
    i = n.end - 1;
  }

  /** True when tokens a..b-1 are all words (number words, not digits). */
  function wordsOnly(a: number, b: number): boolean {
    for (let k = a; k < b; k++) if (toks[k].kind !== "word") return false;
    return true;
  }

  /** True when token k starts a number (so "2 jam" reads as two hours, not as the time cue "jam"). */
  function readNumberPeek(k: number): boolean {
    const tok = toks[k];
    return !!tok && (tok.kind === "num" || !!numWord(tok.t));
  }

  // Times become datetimes on the date said (the first one), else today.
  const firstDate = drafts.find((c) => c.role === "date")?.value as string | undefined;
  for (const tm of times) {
    const date = firstDate ?? ctx.today;
    const iso = `${date}T${String(tm.h).padStart(2, "0")}:${String(tm.m).padStart(2, "0")}:00${offset}`;
    drafts.push({ role: "datetime", value: iso, text: src.slice(tm.s, tm.e), span: [tm.s, tm.e] });
  }

  // Currency context: a money verb makes bare numbers amounts when nothing else was said as money.
  const moneyContext = drafts.some((c) => c.role === "amount") || moneySaid;
  if (!drafts.some((c) => c.role === "amount") && moneyContext) {
    for (const c of drafts) if (c.role === "number" && (c.value as number) > 0) c.role = "amount";
  }
  // Outside money, "5k" / "10k" is a run distance, not five thousand.
  if (!moneyContext) {
    for (const c of drafts) {
      const m = /^(\d+(?:\.\d+)?)k$/i.exec(c.text);
      if (c.role === "number" && m && Number(m[1]) <= 100) Object.assign(c, { role: "quantity", value: Number(m[1]), unit: "k" });
    }
  }

  drafts.sort((a, b) => a.span[0] - b.span[0]);
  const candidates: Candidate[] = drafts.map((c, k) => ({ key: `c${k}`, ...c }));
  return { candidates, looksLikeIngest: looksLikeIngest(lower, candidates) };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * Whether the text reads as an entry even without Jev: used to choose "clarify" over "hand to the LLM" when Jev fails.
 * A question to the assistant never counts ("how much did I spend on food this week"); otherwise an amount or a
 * quantity with a unit does, and so does a date or a bare number ("40", "lunch yesterday").
 */
export function looksLikeIngest(lower: string, candidates: Candidate[]): boolean {
  if (QUESTION_START.test(lower)) return false;
  if (candidates.some((c) => c.role === "amount" || c.role === "quantity")) return true;
  if (lower.includes("?")) return false;
  return candidates.length > 0;
}
