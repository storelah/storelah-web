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
 * Shared by the voice agent (agent/extract/parse.ts re-exports it, and its record builder fills rows from it) and the
 * web capture pipeline (src/lib/ai/pipeline.ts), which reads it only for routing scores and gates and the number check:
 * no value it reads is saved there (EXTRACT reads every web capture).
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
/** Minor-unit words every tenant reads as hundredths ("50 sen", "50 cents"), whatever its currency. */
const CENTS = new Set(["sen", "cent", "cents"]);
/** Currency signs the tokenizer reads as a token of their own (letters such as "RM" or "Rp" are words). */
const SIGNS = "$£€¥₹₩฿₱₫₺₦₽₪¢";

type MoneyVocab = { suffix: Set<string>; prefix: Set<string> };
const vocabs = new Map<string, MoneyVocab>();

type DisplayNamesCtor = new (l: string[], o: { type: string }) => { of(c: string): string | undefined };
const displayNames = () => (Intl as unknown as { DisplayNames?: DisplayNamesCtor }).DisplayNames;
/** Lowercase without accents, for comparing a currency qualifier with a region name ("México" → "mexico"). */
const fold = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const regionWordSets = new Map<string, Set<string>>();
/**
 * Every word of every region's name in `locale` and in English, folded ("malaysia", "indonesia", "brunei", "états-unis",
 * "pilipinas"): a currency name's word that is one of these is the country it belongs to, never the currency. Built
 * once per locale from Intl (all two-letter codes it names); empty in an engine without region names.
 */
function regionWords(locale: string | undefined): Set<string> {
  const key = locale ?? "";
  const hit = regionWordSets.get(key);
  if (hit) return hit;
  const out = new Set<string>();
  const DN = displayNames();
  for (const loc of new Set([locale, "en"].filter((l): l is string => !!l))) {
    try {
      const names = DN ? new DN([loc], { type: "region" }) : null;
      if (!names) break;
      for (let a = 65; a <= 90; a++) {
        for (let b = 65; b <= 90; b++) {
          const code = String.fromCharCode(a, b);
          if (code === "ZZ" || code === "XA" || code === "XB") continue;
          const name = names.of(code);
          if (name && name.toUpperCase() !== code) for (const w of name.split(/\s+/)) out.add(fold(w));
        }
      }
    } catch {
      // An engine without region names: no word is known to be a country.
    }
  }
  regionWordSets.set(key, out);
  return out;
}

/** Whether a word is a region's name or part of one in `locale` or English ("malaysia", "brunei"); see regionWords. */
export function isRegionWord(word: string, locale?: string): boolean {
  return regionWords(locale).has(fold(word));
}

/**
 * The currency noun of a currency's name, lowercased: "ringgit" of "Ringgit Malaysia", "rupiah" of "Rupiah Indonesia",
 * "dolar" of "Dolar Brunei", "pesos" of "Mexican pesos" and of "pesos mexicanos". A word is the country qualifier when
 * it is a region's name (any region, in `locale` or English), its region code ("US"), or shares its first four letters
 * with a word of the currency's own region's name ("Malaysian", "mexicano", "estadounidense", "Schweizer"). With the
 * qualifier last the noun is the first word, with it first the noun is the last word; an English name with no qualifier
 * found ("British pounds") ends in its noun. Otherwise, or for a name that is not words, null: no word beats a wrong one.
 */
function currencyNoun(name: string | undefined, code: string, locale: string): string | null {
  const words = name?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  if (!words.length) return null;
  const region = code.slice(0, 2);
  let own: string[] = [];
  try {
    const DN = displayNames();
    for (const loc of [locale, "en"]) {
      const n = DN ? new DN([loc], { type: "region" }).of(region) : undefined;
      if (n && n.toUpperCase() !== region) own = own.concat(n.split(/[\s-]+/).map(fold).filter((w) => w.length >= 4));
    }
  } catch {
    // No region names: only the region code marks a qualifier.
  }
  const qualifier = (w: string) => {
    const f = fold(w);
    if (isRegionWord(f, locale) || f === region.toLowerCase()) return true;
    return words.length > 1 && f.length >= 4 && own.some((r) => r.slice(0, 4) === f.slice(0, 4));
  };
  const first = words[0];
  const last = words[words.length - 1];
  let noun: string | null = null;
  if (words.length === 1) noun = qualifier(first) ? null : first;
  else if (qualifier(last) && !qualifier(first)) noun = first;
  else if (qualifier(first) && !qualifier(last)) noun = last;
  else if (!qualifier(first) && !qualifier(last) && /^en\b/i.test(locale)) noun = last;
  return noun && /^[a-zà-ɏ]+$/.test(noun) ? noun : null;
}

/**
 * Spoken names of currencies by ISO 4217 code, including the everyday ones Intl does not know ("quid", "bucks"):
 * generic locale data, not any one app's vocabulary. The parser and the key terms read it.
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

/**
 * The words for a currency's minor unit, by ISO 4217 code ("50 pence" is half a pound, "20 satang" a fifth of a baht):
 * generic locale data, read as the amount divided by the currency's minor-unit factor (minorFactor). "p" counts only
 * written against its digits ("80p"), never as a letter elsewhere ("page 80 p", "plan p").
 */
export const MINOR_UNIT_WORDS: Record<string, string[]> = {
  MYR: ["sen"],
  BND: ["sen"],
  SGD: ["cent", "cents"],
  USD: ["cent", "cents"],
  AUD: ["cent", "cents"],
  CAD: ["cent", "cents"],
  NZD: ["cent", "cents"],
  HKD: ["cent", "cents"],
  ZAR: ["cent", "cents"],
  EUR: ["cent", "cents", "céntimo", "céntimos", "centimo", "centimos", "centime", "centimes"],
  GBP: ["pence", "penny", "pennies", "p"],
  PHP: ["centavo", "centavos", "sentimo", "sentimos"],
  MXN: ["centavo", "centavos"],
  BRL: ["centavo", "centavos"],
  THB: ["satang"],
  INR: ["paisa", "paise"],
  CHF: ["rappen", "centime", "centimes"],
  CNY: ["fen"],
};

const factors = new Map<string, number>();
/**
 * How many minor units make one of `currency` (100 for most, 1 for the yen, 1000 for the dinar), from Intl's fraction
 * digits for it; 100 for no or an unknown currency.
 */
export function minorFactor(currency: string | undefined): number {
  const code = currency?.toUpperCase();
  if (!code || !/^[A-Z]{3}$/.test(code)) return 100;
  const hit = factors.get(code);
  if (hit !== undefined) return hit;
  let f = 100;
  try {
    f = 10 ** new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits!;
  } catch {
    // An unknown code or no Intl data: hundredths, as cents and sen are.
  }
  factors.set(code, f);
  return f;
}

/** The currency whose minor unit `word` names, and its factor, when only one currency in MINOR_UNIT_WORDS uses it. */
export function minorUnitOf(word: string): { code: string; factor: number } | null {
  const w = word.toLowerCase();
  const codes = Object.entries(MINOR_UNIT_WORDS).filter(([, ws]) => ws.includes(w)).map(([c]) => c);
  return codes.length === 1 ? { code: codes[0], factor: minorFactor(codes[0]) } : null;
}

/** Everyday qualifiers people put before a currency name that Intl's English names do not carry ("american dollars"). */
const QUALIFIER_ALIASES: Record<string, string> = { american: "USD", aussie: "AUD", sing: "SGD" };
let qualifiers: Map<string, string> | null = null;
/**
 * The words that say WHICH currency a shared name is ("US dollars", "Singapore dollars", "Hong Kong dollars",
 * "Japanese yen"), lower-cased, mapped to the ISO code: everything before the last word of each currency's English name
 * from Intl (and that phrase's last word alone, "korean" for "south korean"), plus a few everyday aliases. Built once.
 */
function currencyQualifiers(): Map<string, string> {
  if (qualifiers) return qualifiers;
  const out = new Map<string, string>(Object.entries(QUALIFIER_ALIASES));
  const DN = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined } }).DisplayNames;
  for (const code of Object.keys(CURRENCY_WORDS)) {
    try {
      const words = (DN ? new DN(["en"], { type: "currency" }).of(code) : undefined)?.toLowerCase().split(/\s+/) ?? [];
      if (words.length < 2 || !words.every((x) => /^[a-z]+$/.test(x))) continue;
      const q = words.slice(0, -1);
      if (!out.has(q.join(" "))) out.set(q.join(" "), code);
      const tail = q[q.length - 1];
      if (q.length > 1 && tail.length >= 4 && !out.has(tail)) out.set(tail, code);
    } catch {
      // No names in this engine: only the aliases count.
    }
  }
  qualifiers = out;
  return out;
}

const names = new Map<string, string[]>();
/**
 * The spoken names of a currency from Intl, lower-cased: the noun of its singular and plural names in `locale` and in
 * English ("pound", "pounds", "zloty", "euros", "ringgit" of "Ringgit Malaysia"; never the country, see currencyNoun). Built once per currency and locale; empty for an unknown code or an
 * engine without the data. Shared by the parser and the speech-to-text key terms.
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
      for (const n of [1, 2]) add(currencyNoun(new Intl.NumberFormat(loc, { style: "currency", currency: code, currencyDisplay: "name" }).formatToParts(n).find((x) => x.type === "currency")?.value, code, loc));
      const DN = displayNames();
      if (DN) add(currencyNoun(new DN([loc], { type: "currency" }).of(code), code, loc));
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
 * ("usd"), the symbols Intl writes for it ("£", "rp", "kr"), and the noun of its singular and plural names
 * (currencyNoun) in the tenant's locale and in English ("pound", "pounds", "rupiah", "euro", "euros").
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
 * code and symbols plus the built-in ones.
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

/**
 * Units said with "a" or "an" for one of them ("an hour", "a kilo", "a km"): measures only, never a count word ("a
 * cup of", "a set of", "a page") where "a" is the article of a name.
 */
const A_UNITS = new Set(["hour", "hr", "minute", "kilo", "kilogram", "kg", "km", "kilometer", "kilometre", "mile", "liter", "litre", "meter", "metre", "gram"]);

/** Scale words after digits: "1.2 juta", "2 million", "3 bilion" ("k", "thousand", "ribu", "hundred" as well). */
const DIGIT_SCALES: Record<string, number> = { thousand: 1000, ribu: 1000, hundred: 100, ratus: 100, million: 1_000_000, juta: 1_000_000, billion: 1_000_000_000, bilion: 1_000_000_000 };

/** One-word Malay quantities: "sejam" = one hour, "sekilo" = one kilo. */
/** "Se-" scale words: one of the scale ("sejuta" = 1000000). */
const SE_SCALES: Record<string, number> = { seratus: 100, seribu: 1000, sejuta: 1_000_000 };
/** A scale word said after a number, digits or words: DIGIT_SCALES, "k" and "grand" ("fifty grand" = 50000). 0 for any other word. */
const scaleOf = (w: string): number => DIGIT_SCALES[w] ?? (w === "k" || w === "grand" ? 1000 : 0);
/** Scale words said first with a number after them, one of the scale: "hundred fifty" = 150, "thousand two hundred" = 1200. */
const LEAD_SCALES = new Set(["hundred", "thousand"]);
/**
 * The share words that say a value is for each person or thing, so several identical rows are expected ("15 ringgit
 * each", "both 12", "setiap orang 10", "masing-masing 15", "seorang 15 ringgit", "satu satu" is said as two words):
 * never a recurrence ("daily", "monthly") or a Malay se- classifier or unit ("sebotol", "sejam"), which say one of a
 * thing or how often, not several rows. A subset of SHARE_WORDS.
 */
export const EACH_SHARE_WORDS: ReadonlySet<string> = new Set([
  "per",
  "each",
  "apiece",
  "both",
  "every",
  "setiap",
  "tiap",
  "seorang",
  "sorang",
  "masing",
  "masing-masing",
]);
/**
 * The one list of share and per-unit words: a value said with one of them is for each person or unit, not the whole
 * ("lunch 30 half each", "3 coffees 5 ringgit per cup", "15 ringgit sorang", "3 ringgit hourly"). Used for a bare
 * "half" that is a share (parse) and a price per unit (plan); verify uses its EACH_SHARE_WORDS part. The Malay se-
 * forms on a classifier or unit ("secawan", "sebiji", "semeter", "sebulan") are SE_SHARE; "sekali" ("once") and
 * "semalam" ("last night") are not among them.
 */
export const SHARE_WORDS: ReadonlySet<string> = new Set([...EACH_SHARE_WORDS, "hourly", "daily", "weekly", "monthly", "yearly", "annually"]);
/**
 * Malay count classifiers: what a number counts ("2 orang", "6 biji", "2 kotak", "1 karung"), and with "se-" one of it
 * ("sebiji", "sekotak"). The one list SE_SHARE and plan's count classifiers are made from.
 */
const MS_CLASSIFIERS = [
  "orang", "biji", "keping", "ekor", "buah", "batang", "helai", "cawan", "gelas", "botol", "tin", "bungkus", "kotak",
  "mangkuk", "pinggan", "ikat", "paket", "pek", "papan", "karung", "unit", "pax", "set",
];
/** English count words, singular and plural ("2 cups", "kfc 2 piece", "3 pax"). */
const EN_CLASSIFIERS = [
  "pax", "people", "persons", "person", "cup", "cups", "glass", "glasses", "piece", "pieces", "pcs", "pack", "packs",
  "box", "boxes", "bottle", "bottles", "tin", "tins", "can", "cans",
];
/**
 * Count classifiers and count words, Malay and English: MS_CLASSIFIERS, EN_CLASSIFIERS and the unit words that count
 * rather than measure (UNITS read as pieces, packs or cups: "biji", "bungkus", "packet", "cawan"). A number followed by
 * one counts things; it is never a price.
 */
export const CLASSIFIER_WORDS: ReadonlySet<string> = new Set([
  ...MS_CLASSIFIERS,
  ...EN_CLASSIFIERS,
  ...Object.keys(UNITS).filter((w) => ["pcs", "pack", "cups"].includes(UNITS[w]) && w.length > 1),
]);
/** Malay units said with "se-" for one of them ("sekilo", "seliter", "sejam", "sebulan"). */
const SE_UNIT_WORDS = ["kilo", "kg", "liter", "litre", "meter", "jam", "minit", "hari", "minggu", "bulan", "tahun"];
/** A Malay se- classifier or unit word: one of it, so a price said with it is per unit ("2 ringgit secawan"). */
const SE_SHARE = new RegExp(`^se(?:${[...MS_CLASSIFIERS, ...SE_UNIT_WORDS].join("|")})$`);
/** Whether a word is a share or per-unit word: SHARE_WORDS or a Malay se- classifier or unit (SE_SHARE). */
export function isShareWord(word: string): boolean {
  const w = word.toLowerCase();
  return SHARE_WORDS.has(w) || SE_SHARE.test(w);
}
/** Whether a word says each person or thing gets the value (EACH_SHARE_WORDS: "each", "both", "setiap", "sorang"). */
export function isEachShareWord(word: string): boolean {
  return EACH_SHARE_WORDS.has(word.toLowerCase());
}

const SE_UNITS: Record<string, [number, string]> = { sejam: [1, "h"], sekilo: [1, "kg"], seminit: [1, "min"] };

/** A word without a plural "s" ("dollars" → "dollar", "kgs" → "kg"); words of three letters or fewer and "-ss" words stay. Case is kept. */
export function singular(w: string): string {
  return w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
}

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

/** Words that read 0. A lone one next to other words is part of a name ("kopi o kosong", "coke zero"), not a value. */
const ZERO_WORDS = new Set(["zero", "kosong"]);
/** Spoken fractions, English and Malay: "dua setengah", "two and a half", "three quarters of an hour", "suku jam". */
const HALF_WORDS = ["half", "setengah", "separuh"];
const QUARTER_WORDS = ["quarter", "quarters", "suku"];
/** Ordinal words for a day of the month ("by the thirtieth", "on the twenty first"). Units combine with twenty/thirty. */
const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17,
  eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30,
};
/**
 * Words said before a day of the month and which one they mean: "by the 30th" is the next 30th (a deadline), "on the
 * 1st" the most recent one (an entry is mostly about what happened, as with a bare weekday), "since the 5th" a past one.
 */
const DAY_CUES: Record<string, "next" | "bare"> = { on: "bare", pada: "bare", since: "bare", from: "bare", by: "next", due: "next", before: "next", until: "next", till: "next", sebelum: "next" };
/**
 * Words that can follow a day of the month in the same phrase ("the 15th at 3pm", "the 30th please"). Any other word
 * makes the ordinal a rank, not a date ("the 2nd floor", "the 3rd set").
 */
const AFTER_DAY = new Set(["at", "around", "about", "jam", "pukul", "morning", "afternoon", "evening", "night", "pagi", "petang", "malam", "this", "next", "and", "dan", "then", "please", "lah", "ok", "okay", "yeah", "ya"]);
/** Words that never belong to a name next to a number: function words, pronouns, money verbs and list words. */
const FUNCTION_WORDS = new Set([
  "and", "or", "dan", "atau", "the", "a", "an", "of", "for", "to", "at", "in", "on", "with", "by", "from", "untuk", "pada", "ke", "di", "dari", "dengan",
  "is", "was", "are", "i", "me", "my", "we", "you", "it", "saya", "aku", "each", "both", "per", "total", "about", "around", "only", "je", "jer", "lagi",
  "more", "another", "plus", "then", "also", "point", "said", "say",
]);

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
    case "million": case "juta": return { kind: "thousand", n: 1_000_000 };
    case "sejuta": return { kind: "thousand", n: -1_000_000 };
    case "billion": case "bilion": return { kind: "thousand", n: 1_000_000_000 };
    case "dozen": return { kind: "dozen", n: 12 };
  }
  return null;
}

/** A spoken number word the parser reads ("five", "fifty", "hundred", "lima"). */
export const isNumberWord = (w: string): boolean => numWord(w) !== null;

/**
 * The number a word says on its own, in English or Malay: a digit word, a teen or a tens word ("thirty" = 30); null for
 * any other word (a scale word, "hundred", says nothing alone). For comparing two wordings of one value (change.ts):
 * read-only, never a value saved.
 */
export function wordNumber(w: string): number | null {
  const n = numWord(w);
  return n && (n.kind === "unit" || n.kind === "teen" || n.kind === "tens") ? n.n : null;
}

/** Words that say one digit: "zero" to "nine", "oh", "kosong" to "sembilan". */
const DIGIT_WORDS: Record<string, number> = { ...EN_UNITS, ...MS_UNITS, oh: 0 };
/** One digit, said or written ("0" to "9"). Own keys only: "constructor" is no digit. */
const digitOf = (w: string): number | null => (/^\d$/.test(w) ? Number(w) : Object.hasOwn(DIGIT_WORDS, w) ? DIGIT_WORDS[w] : null);

/**
 * Single digits said one after another as the one number they make, as a code, an ID or a phone number is said: three
 * or more ("three four eight" = 348), or two or more led by a zero ("zero one" = 1, "oh five" = 5, "zero one two five"
 * = 125). Two digits alone are no run: "five six ringgit", "dua tiga epal" say a range or two numbers in Malaysian
 * English and Malay. Only spaces join digits (a hyphen says a range: "2-3", "dua-tiga"), and a digit inside a date or
 * time the parser read is none ("at seven oh five"). parseValues reads each digit on its own; EXTRACT and CHANGE write
 * a run as one number (NUMBERS_AS_DIGITS), so the number check (verify.ts) and a spoken change (change.ts saidNumber)
 * count it as said too. Read-only: never a value saved.
 */
export function digitRuns(text: string, parsed: Pick<ParsedValues, "candidates">): { value: number; span: [number, number] }[] {
  const times = parsed.candidates.filter((c) => c.role === "date" || c.role === "datetime").map((c) => c.span);
  const runs: { digits: string; span: [number, number] }[] = [];
  for (const m of text.matchAll(/[\p{L}\d]+/gu)) {
    const at = m.index ?? 0;
    const end = at + m[0].length;
    const d = digitOf(m[0].toLowerCase());
    if (d === null || times.some(([from, to]) => at < to && end > from)) continue;
    const last = runs[runs.length - 1];
    if (last && /^\s+$/.test(text.slice(last.span[1], at))) {
      last.digits += d;
      last.span[1] = end;
    } else runs.push({ digits: String(d), span: [at, end] });
  }
  return runs
    .filter((r) => r.digits.length >= 3 || (r.digits.length >= 2 && r.digits[0] === "0"))
    .map((r) => ({ value: Number(r.digits), span: r.span }));
}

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
/** Words said right before a year ("in 2026", "for twenty twenty six", "class of nineteen ninety", "tahun 2025"). */
const YEAR_LEAD = new Set(["in", "since", "for", "of", "year", "until", "till", "from", "by", "before", "after", "tahun", "sejak", "pada", "class", "batch", "model"]);
/** A question to the assistant, not an entry: never "looks like ingest" on its own. */
const QUESTION_START = /^\s*(how|what|when|where|which|who|why|did|do|does|is|are|was|were|can|could|show|list|tell|give|berapa|apa|bila|mana|siapa|kenapa|mengapa|adakah|boleh|tunjuk|senaraikan)\b/;
/** Words before "one" that make it a pronoun, not a number ("the first one", "that one"). */
const ONE_PRONOUN_BEFORE = new Set(["the", "that", "this", "which", "first", "second", "third", "last", "other", "each", "every", "any", "no", "another", "latest", "previous", "same"]);

// ---------- Tokens ----------

type Tok = { t: string; s: number; e: number; kind: "iso" | "dm" | "time" | "num" | "sym" | "word" };

/** A number as written: "1,234.50", "12.5", "12". */
const NUM = "\\d+(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?";
const GROUP_SPACE = "[ \\u00a0\\u202f]";
/**
 * Thousands groups split by a space, a no-break space or a narrow no-break space ("1 200,50", "1 234,50 €", "€ 1 234"),
 * as fr-FR and others write them. Only exact groups of three with a decimal comma or a currency sign next to them, so
 * two numbers said one after the other ("2 3", "table 4 200 grams") stay two.
 */
const SPACED_NUM =
  `\\d{1,3}(?:${GROUP_SPACE}\\d{3})+(?:,\\d{1,2}(?!\\d)|(?=${GROUP_SPACE}?[${SIGNS}]))` +
  `|(?<=[${SIGNS}]${GROUP_SPACE}?)\\d{1,3}(?:${GROUP_SPACE}\\d{3})+(?![\\d.,]|${GROUP_SPACE}\\d)`;
/**
 * A number as a locale that writes its decimals after a comma writes it, read before NUM: "1.234,50",
 * "25.000" / "1.250.000" (the point is its thousands group, so dot groups of three with no comma after are a whole
 * number) and "3,5" / "2,50" (a comma then one or two digits; three digits stay a thousands group, as speech-to-text
 * writes them), and the space-grouped forms of SPACED_NUM.
 */
const COMMA_NUM = `${SPACED_NUM}|` + "\\d{1,3}(?:\\.\\d{3})+,\\d+|\\d{1,3}(?:\\.\\d{3})+(?![.,]?\\d)|\\d+,\\d{1,2}(?!\\d)";
const tokenRe = (num: string) => new RegExp(`(\\d{4}-\\d{2}-\\d{2})|(\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)(?!\\d)|(\\d{1,2}:\\d{2})(?!\\d)|(${num})|([${SIGNS}])|([a-zÀ-ɏ]+)`, "g");
const TOKEN_RE = tokenRe(NUM);
const COMMA_TOKEN_RE = tokenRe(`${COMMA_NUM}|${NUM}`);

const commaLocales = new Map<string, boolean>();
/** Whether `locale` writes decimals after a comma ("3,5" is three and a half in de-DE, fr-FR, id-ID), from Intl. */
export function decimalComma(locale: string | undefined): boolean {
  if (!locale) return false;
  const hit = commaLocales.get(locale);
  if (hit !== undefined) return hit;
  let comma = false;
  try {
    comma = new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === "decimal")?.value === ",";
  } catch {
    // An unknown tag or no Intl data: read the point as the decimal, as before.
  }
  commaLocales.set(locale, comma);
  return comma;
}

const COMMA_WHOLE = new RegExp(`^(?:${COMMA_NUM})$`);
/** The value of a number token: a comma is a thousands group, unless the locale writes decimals after it. */
function numValue(raw: string, comma: boolean): number {
  const t = comma ? raw.replace(/[ \u00a0\u202f]/g, "") : raw;
  if (comma && COMMA_WHOLE.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  return Number(t.replace(/,/g, ""));
}

function tokenize(lower: string, comma = false): Tok[] {
  const out: Tok[] = [];
  for (const m of lower.matchAll(comma ? COMMA_TOKEN_RE : TOKEN_RE)) {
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

/**
 * The date of day `day` of a month near today: "next" is the first one on or after today (a deadline: "by the 30th"),
 * "bare" the most recent one on or before today. A month without that day (the 31st in a short month) is skipped.
 */
function dayOfMonth(today: string, day: number, mode: "next" | "bare"): string | null {
  const [y, m] = today.split("-").map(Number);
  for (let k = 0; k <= 12; k++) {
    const idx = m - 1 + (mode === "next" ? k : -k);
    const v = ymd(y + Math.floor(idx / 12), (((idx % 12) + 12) % 12) + 1, day);
    if (v && (mode === "next" ? v >= today : v <= today)) return v;
  }
  return null;
}

// ---------- Parser ----------

type Draft = Omit<Candidate, "key">;
/**
 * A number read and where it ends. `complex` when it was read through a construction a rule can misread: a scale word
 * (hundred, thousand, juta, k, grand), a fraction (half, quarter, setengah, suku), the Malay se- prefix, a price said as
 * two numbers ("seven fifty") or a minor-unit word (sen, cents, pence).
 */
type Num = { value: number; end: number; complex?: boolean };

/** Fraction words the parser cannot attach to a scale ("a third of a million", "two fifths of a million"). */
const LOOSE_FRACTIONS = new Set(["third", "thirds", "fourth", "fourths", "fifth", "fifths", "sixth", "sixths", "seventh", "sevenths", "eighth", "eighths", "ninth", "ninths", "tenth", "tenths", "halves"]);
/**
 * Currency names the Malay se- prefix ("one") is said with: "seringgit", "sesen", "sedolar", "serupiah". An explicit
 * list, never derived from the tenant's money words ("serial" is not one rial).
 */
const SE_CURRENCIES: Record<string, string> = { ringgit: "ringgit", sen: "sen", dolar: "dollar", dollar: "dollar", rupiah: "rupiah" };
/** Regions where Malay is spoken: a locale in one of them (or in ms / id) reads the se- currency words. */
const MALAY_REGIONS = new Set(["MY", "BN", "SG", "ID"]);
/** Whether `locale` is Malay-speaking (language ms or id, or a Malay-speaking region); absent is the app default, en-MY. */
function malayLocale(locale: string | undefined): boolean {
  const [lang, ...rest] = (locale ?? "en-MY").split(/[-_]/);
  if (/^(ms|id|in)$/i.test(lang)) return true;
  return rest.some((x) => MALAY_REGIONS.has(x.toUpperCase()));
}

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
  const comma = decimalComma(ctx.locale);
  const toks = tokenize(lower, comma);
  const used = new Array<boolean>(toks.length).fill(false);
  const drafts: Draft[] = [];
  /**
   * Times read. `sure` is false for a whole number and "malam" alone with no time cue before it ("hotel 2 malam"):
   * maybe a time, maybe a count of nights. Such a time is kept as read but never moves a past night onto the next day.
   */
  const times: { h: number; m: number; s: number; e: number; small: boolean; night: boolean; sure: boolean }[] = [];
  /**
   * Dates said as a past night: see the datetime step. True when the words name the night itself ("malam tadi", "last
   * night", "kelmarin malam", "semalam malam"); false for a bare "semalam", which more often just means "yesterday".
   */
  const pastNights = new Map<Draft, boolean>();
  const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(ctx.now)?.[1] ?? "Z";
  const year = Number(ctx.today.slice(0, 4));
  const { suffix: MONEY_SUFFIX, prefix: MONEY_PREFIX } = moneyVocab(ctx.currency, ctx.locale);
  // The tenant currency's minor-unit words ("pence", "satang") divide by its factor; the built-in "sen"/"cents" by 100.
  const ownMinor = new Set(MINOR_UNIT_WORDS[ctx.currency?.toUpperCase() ?? ""] ?? []);
  const ownFactor = minorFactor(ctx.currency);
  /** The minor-unit factor of the word at token k said right after a number, or 0 when it is not a minor-unit word. */
  const minorAt = (k: number): number => {
    const x = w(k);
    if (!x) return 0;
    // "p" only written against its digits ("80p"): "page 80 p", "plan p" stay words.
    if (x === "p") return ownMinor.has("p") && k > 0 && toks[k - 1].kind === "num" && toks[k].s === toks[k - 1].e ? ownFactor : 0;
    if (ownMinor.has(x)) return ownFactor;
    return CENTS.has(x) ? 100 : 0;
  };
  // Said as money anywhere in the entry: a currency word or sign, or a money verb ("spent", "paid", "bayar").
  const moneySaid = MONEY_CUES.test(lower) || toks.some((x) => (x.kind === "word" || x.kind === "sym") && (MONEY_SUFFIX.has(x.t) || MONEY_PREFIX.has(x.t)));

  /** Two number words kept as a year, money said or not (ParsedValues.heldYear). */
  let heldYear = false;
  /** A number read through a construction a rule can misread (Num.complex) or left unread beside one (ParsedValues.complexRead). */
  let complexRead = false;
  const complexDrafts = new Set<Draft>();

  const w = (i: number) => (i >= 0 && i < toks.length && !used[i] ? toks[i].t : undefined);
  const isWord = (i: number, ...words: string[]) => {
    const x = w(i);
    return x !== undefined && words.includes(x);
  };
  const mark = (a: number, b: number) => {
    for (let k = a; k < b; k++) used[k] = true;
  };
  const span = (a: number, b: number): [number, number] => [toks[a].s, toks[b - 1].e];
  const push = (role: ValueRole, value: number | string, a: number, b: number, unit?: string, complex = false) => {
    const [s, e] = span(a, b);
    const d: Draft = { role, value, text: src.slice(s, e), span: [s, e], ...(unit ? { unit } : {}) };
    drafts.push(d);
    if (complex) complexDrafts.add(d);
    mark(a, b);
  };

  /** A number starting at token i: digits (with "k", "thousand", "ribu", "hundred") or number words, EN or Malay. */
  function readNumber(i: number): Num | null {
    const tok = toks[i];
    if (!tok || used[i]) return null;
    if (tok.kind === "num") {
      let value = numValue(tok.t, comma);
      let end = i + 1;
      let complex = false;
      const nx = toks[end];
      if (nx && !used[end] && nx.kind === "word") {
        if (nx.t === "k" && nx.s === tok.e) {
          value *= 1000;
          end++;
          complex = true;
        } else if (nx.t in DIGIT_SCALES || (nx.t === "grand" && grandScale(end))) {
          value = Math.round(value * scaleOf(nx.t) * 100) / 100;
          end++;
          complex = true;
        } else if (nx.t === "grand") complexRead = true; // "won 2 grand slams": 2, but a reading to check
      }
      return withHalf(value, end, complex);
    }
    if (tok.kind !== "word") return null;
    let j = i;
    // "an hour", "a kilo": one of a measure (A_UNITS), the unit read after it as for "1 hour".
    if ((tok.t === "a" || tok.t === "an") && toks[i + 1] && !used[i + 1] && A_UNITS.has(toks[i + 1].t)) return { value: 1, end: i + 1 };
    // "a hundred", "a dozen", "a half", "a million"
    let lead = 0;
    if ((tok.t === "a" || tok.t === "an") && toks[i + 1] && !used[i + 1] && ["hundred", "thousand", "million", "billion", "dozen", "half", "quarter"].includes(toks[i + 1].t)) {
      // "a third of a million", "two fifths of a million": a fraction the parser cannot attach; the scale stays unread
      // (never one million) and the entry goes to the model.
      if (isWord(i - 1, "of") && LOOSE_FRACTIONS.has(toks[i - 2]?.t ?? "") && scaleAt(i + 1) > 1) {
        complexRead = true;
        return null;
      }
      lead = 1;
      j = i + 1;
    }
    if (toks[j].t === "half" || toks[j].t === "setengah" || toks[j].t === "separuh") {
      let end = j + 1;
      if (isWord(end, "a", "an") && toks[end + 1] && (toks[end + 1].t in UNITS)) end++; // "half an hour"
      // "setengah juta", "half a million", "half of a million": half of the scale said after it.
      else if (isWord(end, "a") && scaleAt(end + 1) > 1) return { value: 0.5 * scaleAt(end + 1), end: end + 2, complex: true };
      return { ...ofScale(0.5, ofAScale(end)), complex: true };
    }
    // "suku jam", "a quarter kilo", "a quarter of an hour": a quarter of the unit said after it (never alone); "suku
    // juta", "a quarter of a million": a quarter of the scale.
    if (toks[j].t === "suku" || toks[j].t === "quarter") {
      const end = ofA(j + 1);
      if (unitAt(end)) return { value: 0.25, end, complex: true };
      const s = ofAScale(j + 1);
      return scaleAt(s) ? { ...ofScale(0.25, s), complex: true } : null;
    }
    // "hundred fifty", "thousand two hundred", "hundred and fifty thousand": a scale word said first is one of the
    // scale, only with a number word after it ("thousand island" and a bare "hundred" stay words).
    if (!lead && LEAD_SCALES.has(toks[j].t)) {
      const k = isWord(j + 1, "and", "dan") ? j + 2 : j + 1;
      const nk = w(k) !== undefined && toks[k].kind === "word" ? numWord(toks[k].t) : null;
      if (nk && (nk.kind === "unit" || nk.kind === "teen" || nk.kind === "tens") && nk.n > 0) lead = 1;
    }
    // "the first one", "that one", "my blue one": a pronoun, never a number. Never when a number, a scale word or a
    // currency follows it in the same phrase ("my lunch one twenty", "my rent one thousand", "the one hundred ringgit"):
    // then it is the number, read with what follows (a two-word price, a scale), so a reading never drops its "one".
    if (toks[j].t === "one" && !numberAfterOne(j) && (ONE_PRONOUN_BEFORE.has(toks[i - 1]?.t ?? "") || toks[j + 1]?.t === "of" || (!lead && describedOne(i)))) return null;
    let total = 0;
    let group = lead;
    // A scale word or a lead "a": read through a scale (see Num.complex).
    let complex = lead > 0;
    let last: NumWord["kind"] | null = lead ? "unit" : null;
    let lastUnit = lead;
    let end = j;
    for (let k = j; k < toks.length && !used[k] && toks[k].kind === "word"; k++) {
      const word = toks[k].t;
      if ((word === "and" || word === "dan") && (last === "hundred" || last === "thousand") && toks[k + 1] && numWord(toks[k + 1].t)?.kind && ["unit", "teen", "tens"].includes(numWord(toks[k + 1].t)!.kind)) continue;
      // "fifty grand": a thousand, only after a number ("grand total" says none).
      if (word === "grand" && last !== null && last !== "thousand") {
        // "won two grand slams": a name, not a thousand; the number stays, the entry is checked.
        if (!grandScale(k)) {
          complexRead = true;
          break;
        }
        complex = true;
        total += (group || 1) * 1000;
        group = 0;
        last = "thousand";
        end = k + 1;
        continue;
      }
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
          total += -nw.n;
        } else {
          if (last === null) break;
          total += (group || 1) * nw.n;
          group = 0;
        }
      } else if (nw.kind === "dozen") {
        group = (group || 1) * 12;
        end = k + 1;
        last = "dozen";
        break;
      }
      last = nw.kind === "hundred" && nw.n < 0 ? "hundred" : nw.kind === "thousand" && nw.n < 0 ? "thousand" : nw.kind;
      if (nw.kind === "hundred" || nw.kind === "thousand") complex = true;
      end = k + 1;
    }
    if (last === null || end === i) return null;
    if (last === "dozen") complex = true;
    return withHalf(total + group, end, complex);
  }

  /**
   * "one and a half", "dua setengah", "two and a quarter": add the fraction. "three quarters of an hour", "tiga suku
   * jam": that many quarters of the unit said after them (only before a unit: "jam dua suku" is a quarter past two).
   * A scale word said after the fraction scales it: "dua setengah juta" = 2500000, "tiga suku juta" = 750000.
   */
  function withHalf(value: number, end: number, complex = false): Num {
    const plain = (n: Num): Num => (complex ? { ...n, complex } : n);
    // "lunch RM30, half", "lunch 30, half": a comma or full stop ends the number; the fraction after it is not its part.
    if (end > 0 && toks[end] && /[,.;:!?]/.test(lower.slice(toks[end - 1].e, toks[end].s))) return plain({ value, end });
    // After a scale word the fraction is of the scale: "dua juta setengah" = 2500000, "dua ribu setengah" = 2500.
    const last = toks[end - 1];
    const scale = last && last.kind === "word" ? (scaleOf(last.t) || SE_SCALES[last.t] || 1) : 1;
    // A scale word after the fraction, when none came before it: "two and a half million", "satu setengah ribu".
    const scaled = (v: number, e: number): Num => ({ ...(scale === 1 ? ofScale(v, e) : { value: v, end: e }), complex: true });
    if (isWord(end, "and", "dan") && isWord(end + 1, "a") && isWord(end + 2, "half", "quarter")) return scaled(value + (toks[end + 2].t === "half" ? 0.5 : 0.25) * scale, end + 3);
    // A bare half is the number's only where it ends the phrase or a unit, currency, scale or date follows it ("dua
    // ribu setengah", "dua setengah kg"). Followed by another word it says something else, as fractionAfter reads it:
    // "two thousand half price", "3k half from dad", "lunch 30 half each" keep the whole number, the half its own.
    if (isWord(end, "setengah", "half") && halfEnds(end + 1, scale > 1)) return scaled(value + 0.5 * scale, end + 1);
    if (Number.isInteger(value) && value >= 1 && value <= 3 && isWord(end, ...QUARTER_WORDS)) {
      const k = ofA(end + 1);
      if (unitAt(k)) return { value: value / 4, end: k, complex: true };
      // "tiga suku juta", "three quarters of a million": three quarters of the scale.
      const s = ofAScale(end + 1);
      if (scale === 1 && scaleAt(s)) return { ...ofScale(value / 4, s), complex: true };
    }
    // "two thirds of a million", "two fifths": a fraction the parser does not read; the number is checked.
    if (LOOSE_FRACTIONS.has(w(end) ?? "")) complexRead = true;
    return plain({ value, end });
  }

  /** The scale a scale word at token k says ("juta", "thousand", "k", "grand"), in the phrase of the token before it; else 0. */
  function scaleAt(k: number): number {
    const x = w(k);
    if (!x || toks[k].kind !== "word" || (k > 0 && /[,.;:!?]/.test(lower.slice(toks[k - 1].e, toks[k].s)))) return 0;
    if (x === "grand" && !grandScale(k)) return 0;
    return scaleOf(x);
  }

  /**
   * True when "grand" at token k is a thousand ("fifty grand", "5 grand ringgit", "2 grand for the car"): it ends the
   * phrase, or a currency, money word or "for" follows it. Before another word it is a name ("10 grand hotel", "won 2
   * grand slams").
   */
  function grandScale(k: number): boolean {
    const nx = toks[k + 1];
    if (!nx || used[k + 1] || /[,.;:!?]/.test(lower.slice(toks[k].e, nx.s))) return true;
    if (nx.kind === "sym" || nx.kind === "num") return nx.kind === "sym";
    const x = nx.t;
    return MONEY_SUFFIX.has(x) || MONEY_PREFIX.has(x) || minorAt(k + 1) > 0 || MONEY_CUES.test(x) || x === "for" || x === "untuk";
  }

  /** Past an "of a" / "of an" at k when a scale word follows it ("a quarter of a million"); else k. */
  function ofAScale(k: number): number {
    if (isWord(k, "of") && isWord(k + 1, "a", "an") && scaleAt(k + 2)) return k + 2;
    return k;
  }

  /** `value` times the scale word at token `end`, past it ("setengah juta" = 500000); `value` itself when none is there. */
  function ofScale(value: number, end: number): Num {
    const s = scaleAt(end);
    return s ? { value: Math.round(value * s * 100) / 100, end: end + 1 } : { value, end };
  }

  /**
   * True when a bare half before token k is a fraction of the number before it: nothing more in the phrase, or a unit,
   * currency, scale or date next. Never before a share word ("half each"). After a scale word (`strict`) any other
   * word makes it something else ("two thousand half price", "3k half from dad"); after a plain number only a word that
   * can be a name does ("dua setengah untuk Ali" keeps 2.5).
   */
  function halfEnds(k: number, strict: boolean): boolean {
    const nx = toks[k];
    if (!nx || used[k] || /[,.;:!?]/.test(lower.slice(toks[k - 1].e, nx.s))) return true;
    if (nx.kind !== "word") return false;
    const x = nx.t;
    if (x in UNITS || MONEY_SUFFIX.has(x) || minorAt(k) || scaleOf(x) || readDate(k)) return true;
    if (isShareWord(x) || strict) return false;
    return FUNCTION_WORDS.has(x) || AFTER_DAY.has(x);
  }

  /** Past an "of a" / "of an" at k ("a quarter of an hour"), when a unit follows it; else k. */
  function ofA(k: number): number {
    if (isWord(k, "of") && isWord(k + 1, "a", "an") && unitAt(k + 2)) return k + 2;
    return k;
  }

  /** True when token k is a unit word ("jam", "kg", "hour"). */
  function unitAt(k: number): boolean {
    const x = w(k);
    return x !== undefined && x in UNITS;
  }

  /**
   * "one" right after a describing word that follows a determiner ("the blue one", "a big one", "that other one"):
   * the pronoun, not the number.
   */
  function describedOne(i: number): boolean {
    const det = toks[i - 2]?.t;
    return !!det && ["the", "that", "this", "a", "an", "my", "your", "which", "another"].includes(det) && nameWordAt(i - 1, i);
  }

  /**
   * True when the token after a "one" at k, in the same phrase, says it counts: digits, a currency sign, a number or
   * scale word ("twenty", "thousand", "grand", "k") or a currency or minor-unit word ("ringgit", "sen").
   */
  function numberAfterOne(k: number): boolean {
    const nx = toks[k + 1];
    if (!nx || used[k + 1] || /[,.;:!?]/.test(lower.slice(toks[k].e, nx.s))) return false;
    if (nx.kind === "num" || nx.kind === "sym") return true;
    if (nx.kind !== "word") return false;
    const x = nx.t;
    return !!numWord(x) || scaleOf(x) > 0 || x in SE_SCALES || MONEY_SUFFIX.has(x) || MONEY_PREFIX.has(x) || minorAt(k + 1) > 0;
  }

  /**
   * A fraction said after a whole amount and its currency ("dua ringgit setengah" = 2.5, "five dollars and a quarter"),
   * unless a word follows it in the same phrase that it describes instead ("five dollars half price").
   */
  function fractionAfter(k: number, unit = false): Num | null {
    // "lunch 30 ringgit, half": a comma or full stop between the currency and the fraction word ends the amount; the
    // fraction then says something else (half each, half from Ali, half is mine) and is no part of the price.
    if (k > 0 && toks[k] && /[,.;:!?]/.test(lower.slice(toks[k - 1].e, toks[k].s))) return null;
    let value = 0;
    let end = k;
    let bare = false;
    if (isWord(k, ...HALF_WORDS)) [value, end, bare] = [0.5, k + 1, true];
    else if (isWord(k, "suku")) [value, end, bare] = [0.25, k + 1, true];
    else if (isWord(k, "and", "dan") && isWord(k + 1, "a") && isWord(k + 2, "half", "quarter")) [value, end] = [toks[k + 2].t === "half" ? 0.5 : 0.25, k + 3];
    else if (isWord(k, "dan") && isWord(k + 1, ...HALF_WORDS)) [value, end] = [0.5, k + 2];
    else return null;
    const nx = toks[end];
    // After a unit, a bare "half" is its fraction only at the end of the phrase ("satu jam setengah", "2 kg half."):
    // followed by more words it says something else ("8 hours half from home", "2 kg half for mum").
    if (unit && bare && nx && !/[,.;:!?]/.test(lower.slice(toks[end - 1].e, nx.s))) return null;
    // "30 ringgit half each": a share, not half a ringgit.
    if (bare && nx && !used[end] && isShareWord(nx.t) && !/[,.;:!?]/.test(lower.slice(toks[end - 1].e, nx.s))) return null;
    if (nx && !used[end] && nx.kind === "word" && !/[,.;:!?]/.test(lower.slice(toks[end - 1].e, nx.s)) && !FUNCTION_WORDS.has(nx.t) && !AFTER_DAY.has(nx.t) && !readDate(end)) return null;
    return { value, end };
  }

  /**
   * True when token k is a plain word that can be part of a name, in the same phrase as token `from` (no comma or full
   * stop between): not a number, unit, currency, function word or money verb.
   */
  function nameWordAt(k: number, from: number): boolean {
    const tok = toks[k];
    if (!tok || used[k] || tok.kind !== "word") return false;
    const [a, b] = k < from ? [toks[k].e, toks[from].s] : [toks[from].e, toks[k].s];
    if (/[,.;:!?]/.test(lower.slice(a, b))) return false;
    const x = tok.t;
    return !numWord(x) && !(x in UNITS) && !MONEY_SUFFIX.has(x) && !MONEY_PREFIX.has(x) && !FUNCTION_WORDS.has(x) && !MONEY_CUES.test(x) && !(x in ORDINALS) && !HALF_WORDS.includes(x) && !QUARTER_WORDS.includes(x);
  }

  /** "12 ringgit 50 sen", "12 ringgit 50": the sen part after a whole amount. */
  function readCents(j: number): Num | null {
    let k = j;
    if (isWord(k, "and", "dan")) k++;
    const n = readNumber(k);
    if (!n || !Number.isInteger(n.value)) return null;
    const f = minorAt(n.end);
    if (f > 1 && n.value < f) return { value: n.value / f, end: n.end + 1 };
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

  /**
   * The part of the day said at token `end` after an hour, and how it maps that hour onto the 24-hour clock. Twelve is
   * the odd one out in every language: "12 am", "12 pagi", "12 malam", "12 tengah malam" and "12 midnight" are 00:00,
   * "12 pm", "12 petang", "12 tengah hari" and "12 noon" are 12:00. Malay "malam" runs from the evening into the small
   * hours, so "8 malam" is 20:00 but "2 malam" is 02:00. Midnight is the start of the day said, as "12 am" is: "12 malam"
   * with no date is 00:00 today, not 00:00 tomorrow. Every other reading of am/pm, pagi, petang, malam and tengah hari
   * is the one this parser always had ("8 petang" is 20:00, "6 malam" 18:00, "13 pagi" 13:00); only "tengahari", said
   * as one word, is new and takes just the midday hours, so a price said before it stays a number: "nasi campur 8
   * tengahari" is RM8 at midday, not 08:00. `night` is set when the word itself names the night ("malam", "tengah
   * malam", "midnight").
   */
  function dayPart(end: number, h: number): { h: number; end: number; night?: boolean; bare?: boolean } | null {
    const w = toks[end]?.t;
    const next = toks[end + 1]?.t;
    const twelveIsZero = h === 12 ? 0 : h;
    const afternoon = h < 12 ? h + 12 : h;
    if (w === "am") return { h: twelveIsZero, end: end + 1 };
    if (w === "a" && next === "m" && toks[end + 1].s === toks[end].e + 1) return { h: twelveIsZero, end: end + 2 };
    if (w === "pm") return { h: afternoon, end: end + 1 };
    if (w === "p" && next === "m") return { h: afternoon, end: end + 2 };
    // pagi like am: "12 pagi" is midnight, any other hour as said.
    if (w === "pagi") return { h: twelveIsZero, end: end + 1 };
    // petang like pm: "12 petang" is noon, 1 to 11 petang 13:00 to 23:00.
    if (w === "petang") return { h: afternoon, end: end + 1 };
    // tengah hari (two words): 0 to 5 after midday, any other hour as said.
    if (w === "tengah" && next === "hari") return { h: h < 6 ? h + 12 : h, end: end + 2 };
    // tengahari (one word): midday only, 11 and 12, and 1 to 4 after it (13:00 to 16:00).
    if (w === "tengahari") {
      const midday = h === 11 || h === 12 || (h >= 13 && h <= 16) ? h : h >= 1 && h <= 4 ? h + 12 : null;
      return midday === null ? null : { h: midday, end: end + 1 };
    }
    if (w === "tengah" && next === "malam" && h === 12) return { h: 0, end: end + 2, night: true };
    // malam: "12 malam" is midnight and "1 malam" to "4 malam" the small hours after it; any other hour like pm
    // ("5 malam" 17:00, "11 malam" 23:00).
    // `bare`: "malam" alone after the hour, which can also be a count of nights ("hotel 2 malam").
    if (w === "malam") return { h: h === 12 ? 0 : h >= 1 && h <= 4 ? h : afternoon, end: end + 1, night: true, bare: true };
    // "12 midnight", "12 noon": only twelve is said this way; "3 noon" is not a time.
    if (w === "midnight" && h === 12) return { h: 0, end: end + 1, night: true };
    if (w === "noon" && h === 12) return { h: 12, end: end + 1 };
    return null;
  }

  /** Hour (and minutes) at token i, as said after a time cue or with am/pm. */
  function readClock(i: number, cued: boolean): { h: number; m: number; end: number; small: boolean; night: boolean; bareNight: boolean } | null {
    const tok = toks[i];
    if (!tok || used[i]) return null;
    let h: number;
    let m = 0;
    let end: number;
    let half = false;
    let night = false;
    let bareNight = false;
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
      } else if (isWord(end, "suku")) {
        m = 15;
        end++;
      }
    }
    if (h > 23 || m > 59) return null;
    // am/pm, "noon"/"midnight" or a Malay part of the day decides the half; without one a cue word is required.
    const said = dayPart(end, h);
    if (said) {
      h = said.h;
      end = said.end;
      half = true;
      night = !!said.night;
      // A whole number and "malam" alone ("2 malam", "dua malam"), not "2.30 malam": a time or a count of nights.
      bareNight = !!said.bare && tok.kind !== "time" && !/^\d{1,2}\.\d{2}$/.test(tok.t);
    } else if (!cued && tok.kind !== "time") return null;
    // "at 3", "jam 3" with no half of the day: 1 to 6 o'clock is the afternoon far more often than before dawn.
    else if (tok.kind !== "time" && h >= 1 && h <= 6) h += 12;
    // "at 40 ringgit", "jam 2 kg": a money word or unit after a bare number means it was not a time. Not when am/pm
    // already made it one ("at 1pm RM12"), nor when the word is a currency said before the next amount ("at 3 rm10").
    const after = toks[end]?.t;
    if (!half && after && (MONEY_SUFFIX.has(after) || after in UNITS) && !startsPrefixedAmount(end)) return null;
    // The small hours, said as such ("1 malam", "2 am", "12 tengah malam") or on the 24-hour clock ("00:30"): 00:00 to
    // 04:59 with its part of the day or its leading zero hour.
    return { h, m, end, small: (half || tok.kind === "time") && h <= 4, night, bareNight };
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
      // A day of the month: "by the 30th", "on the 1st", "due the twenty first", "the 15th at 3pm", "30 haribulan".
      const dm = dayOfMonthAt(i);
      if (dm) return dm;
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

  /** A day of the month said as an ordinal at token k: "30th", "1st", "thirtieth", "twenty first". */
  function readOrdinalDay(k: number): { day: number; end: number } | null {
    const tok = toks[k];
    if (!tok || used[k]) return null;
    if (tok.kind === "num") {
      const sfx = toks[k + 1];
      if (!/^\d{1,2}$/.test(tok.t) || !sfx || used[k + 1] || sfx.s !== tok.e || !["st", "nd", "rd", "th"].includes(sfx.t)) return null;
      const day = Number(tok.t);
      return day >= 1 && day <= 31 ? { day, end: k + 2 } : null;
    }
    if (tok.kind !== "word") return null;
    if (tok.t in ORDINALS) return { day: ORDINALS[tok.t], end: k + 1 };
    const next = w(k + 1);
    if ((tok.t === "twenty" || tok.t === "thirty") && next && ORDINALS[next] <= 9) {
      const day = EN_TENS[tok.t] + ORDINALS[next];
      return day <= 31 ? { day, end: k + 2 } : null;
    }
    return null;
  }

  /**
   * A day of the month at token i, with the month it is in: after a cue ("by the 30th", "on the 1st", "due the
   * twentieth"), "the" and digits ("the 15th"), or Malay "30 haribulan" / "30 hb". A month said after it is used ("on
   * the 3rd of october"); otherwise the cue decides which month (DAY_CUES). Only where a date can end the phrase: "the
   * 2nd floor" and "the 3rd set" are ranks.
   */
  function dayOfMonthAt(i: number): { date: string; end: number } | null {
    const t = toks[i].t;
    let od: { day: number; end: number } | null = null;
    let mode: "next" | "bare" = "bare";
    if (t in DAY_CUES) {
      od = readOrdinalDay(isWord(i + 1, "the") ? i + 2 : i + 1);
      mode = DAY_CUES[t];
    } else if (t === "the" && toks[i + 1]?.kind === "num") od = readOrdinalDay(i + 1);
    else if (toks[i].kind === "num" && /^\d{1,2}$/.test(t)) {
      const day = Number(t);
      const end = isWord(i + 1, "haribulan", "hb") ? i + 2 : isWord(i + 1, "hari") && isWord(i + 2, "bulan") ? i + 3 : 0;
      if (end && day >= 1 && day <= 31) od = { day, end };
    }
    if (!od) return null;
    let k = od.end;
    if (isWord(k, "of")) k++;
    const mo = w(k);
    if (mo && mo in MONTHS) {
      const yr = toks[k + 1]?.kind === "num" && /^\d{4}$/.test(toks[k + 1].t) && !used[k + 1] ? Number(toks[k + 1].t) : null;
      const v = ymd(yr ?? year, MONTHS[mo], od.day);
      return v ? { date: v, end: yr ? k + 2 : k + 1 } : null;
    }
    const nx = toks[od.end];
    if (nx && nx.kind === "word" && !used[od.end] && !/[,.;:!?]/.test(lower.slice(toks[od.end - 1].e, nx.s)) && !AFTER_DAY.has(nx.t) && !MONEY_PREFIX.has(nx.t) && !MONEY_SUFFIX.has(nx.t)) return null;
    const date = dayOfMonth(ctx.today, od.day, mode);
    return date ? { date, end: od.end } : null;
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

  /**
   * What follows a whole amount and its currency word at token `end`: a fraction ("dua ringgit setengah"), the sen
   * ("12 ringgit 50 sen", "seringgit lima puluh") or nothing. `complex` when any was read.
   */
  function afterCurrency(value: number, end: number): Num {
    const f = fractionAfter(end);
    // "dua ringgit setengah": two and a half ringgit.
    if (f) return { value: value + f.value, end: f.end, complex: true };
    const c = readCents(end);
    if (c) return { value: value + c.value, end: c.end, complex: true };
    // "12 ringgit 50" with nothing after: the 50 is sen
    const tail = readNumber(end);
    if (tail && Number.isInteger(tail.value) && tail.value >= 10 && tail.value < 100 && tail.end === toks.length) return { value: value + tail.value / 100, end: tail.end, complex: true };
    return { value, end };
  }

  /**
   * "US dollars", "Singapore dollars", "Japanese yen" at token k: a qualifier that names the currency (currencyQualifiers)
   * and then a currency word, read as one currency word of that code.
   */
  function qualifiedAt(k: number): { code: string; end: number } | null {
    const Q = currencyQualifiers();
    for (const len of [2, 1]) {
      const words = toks.slice(k, k + len);
      if (words.length < len || words.some((x, d) => used[k + d] || x.kind !== "word")) continue;
      const code = Q.get(words.map((x) => x.t).join(" "));
      const name = w(k + len);
      if (!code || !name) continue;
      const own = new Set([...currencyNames(code, "en"), ...(CURRENCY_WORDS[code] ?? [])]);
      if (MONEY_SUFFIX.has(name) || own.has(name)) return { code, end: k + len + 1 };
    }
    return null;
  }

  // Said with a currency word or sign (not only made money by a money verb): what the lone-number rule below reads.
  let explicitAmount = false;
  // Plain numbers read from one number word, with their token: maybe part of a name ("kopi o kosong") after all.
  const lone: { d: Draft; k: number }[] = [];

  // ---------- Scan ----------
  for (let i = 0; i < toks.length; i++) {
    if (used[i]) continue;
    const t = toks[i].t;

    // Times with a cue word: "at 3pm", "pukul 3 petang", "jam 3"
    if ((t === "at" || t === "pukul" || t === "jam" || t === "around" || t === "about") && !(t === "jam" && i > 0 && readNumberPeek(i - 1))) {
      const c = readClock(i + 1, t === "pukul" || t === "jam" || t === "at");
      if (c && (t !== "at" || c.h > 0)) {
        // "pukul", "jam" and "at" say a time; "around" / "about" alone do not ("around 2 malam" may be nights).
        const sure = !c.bareNight || t === "pukul" || t === "jam" || t === "at";
        times.push({ h: c.h, m: c.m, s: toks[i].s, e: toks[c.end - 1].e, small: c.small, night: c.night, sure });
        mark(i, c.end);
        i = c.end - 1;
        continue;
      }
    }
    // Times without a cue: "3pm", "3:30", "7.45am"
    if (toks[i].kind === "time" || toks[i].kind === "num" || numWord(t)) {
      const c = readClock(i, false);
      if (c) {
        // "pada 2 malam" ("at 2 at night") is said as a time.
        const sure = !c.bareNight || (i > 0 && toks[i - 1].t === "pada");
        times.push({ h: c.h, m: c.m, s: toks[i].s, e: toks[c.end - 1].e, small: c.small, night: c.night, sure });
        mark(i, c.end);
        i = c.end - 1;
        continue;
      }
    }

    // Dates
    const d = readDate(i);
    if (d) {
      const nightAfter = toks[d.end]?.t === "malam" && !used[d.end];
      const night =
        (t === "last" && toks[i + 1]?.t === "night") ||
        (t === "malam" && toks[i + 1]?.t === "tadi") ||
        ((t === "kelmarin" || t === "kemarin" || t === "semalam") && nightAfter) ||
        (t === "semalam" && toks[i - 1]?.t === "malam" && !used[i - 1]);
      push("date", d.date, i, d.end);
      if (night || t === "semalam") pastNights.set(drafts[drafts.length - 1], night);
      i = d.end - 1;
      continue;
    }

    // "the 2nd floor", "3rd set": a rank is part of the words, not a value (a date said this way was read above).
    if (toks[i].kind === "num" && /^\d+$/.test(t) && toks[i + 1]?.s === toks[i].e && ["st", "nd", "rd", "th"].includes(toks[i + 1].t)) {
      i++;
      continue;
    }

    // One-word Malay quantities: "sejam", "sekilo"
    if (t in SE_UNITS) {
      const [v, u] = SE_UNITS[t];
      push("quantity", v, i, i + 1, u === "h" ? "jam" : u, true);
      continue;
    }

    // "seringgit", "sesen", "seringgit lima puluh": Malay "se-" is one, so one of the currency said after it, with its
    // sen read as after any "<n> <currency>". Only in a Malay-speaking locale and only for the currency names the
    // prefix is said with (SE_CURRENCIES): "serial" is never one rial.
    if (toks[i].kind === "word" && t.startsWith("se") && t.slice(2) in SE_CURRENCIES && malayLocale(ctx.locale)) {
      const raw = t.slice(2);
      const cur = SE_CURRENCIES[raw];
      if (MONEY_SUFFIX.has(cur) || MONEY_SUFFIX.has(raw) || ownMinor.has(raw)) {
        const f = ownMinor.has(raw) ? ownFactor : CENTS.has(raw) ? 100 : 1;
        const rest = f === 1 ? afterCurrency(1, i + 1) : { value: 1 / f, end: i + 1 };
        explicitAmount = true;
        push("amount", round2(rest.value), i, rest.end, cur, true);
        i = rest.end - 1;
        continue;
      }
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
        if (isWord(e2, ...MONEY_SUFFIX) && !minorAt(e2) && !startsPrefixedAmount(e2)) e2++;
        // "US$20", "S$5": the qualifier written against the sign names the currency.
        const q = toks[i].kind === "sym" && i > 0 && !used[i - 1] && toks[i - 1].e === toks[i].s ? currencyQualifiers().get(toks[i - 1].t) : undefined;
        explicitAmount = true;
        push("amount", round2(value), q ? i - 1 : i, e2, q ?? (toks[i].kind === "sym" ? toks[i].t : toks[i].t.toUpperCase()), !!(n.complex || dec || c));
        i = e2 - 1;
        continue;
      }
    }

    const n = readNumber(i);
    if (!n) continue;

    // Money with the currency after: "45 hinggit", "twelve bucks", "50 sen", "twelve fifty ringgit"
    const dec = readSpokenDecimal(n);
    const tryMoney = (num: Num): boolean => {
      let suf = w(num.end);
      let end = num.end + 1;
      // "20 US dollars", "50 Singapore dollars": the qualifier and the name are one currency word of that code.
      const q = suf && !MONEY_SUFFIX.has(suf) ? qualifiedAt(num.end) : null;
      if (q) {
        suf = q.code;
        end = q.end;
      } else if (!suf || (!MONEY_SUFFIX.has(suf) && !minorAt(num.end))) return false;
      // "for 2 RM 45.50", "kopi 2 RM5": the RM leads the next number, so the 2 before it is a count, not ringgit.
      else if (startsPrefixedAmount(num.end)) return false;
      const minor = q ? 0 : minorAt(num.end);
      const read = minor ? { value: num.value / minor, end, complex: true } : afterCurrency(num.value, end);
      explicitAmount = true;
      push("amount", round2(read.value), i, read.end, suf, !!(num.complex || num === dec || read.complex));
      i = read.end - 1;
      return true;
    };
    if (dec && tryMoney(dec)) continue;
    if (tryMoney(n)) continue;

    // A price said as two numbers with nothing after them: "fifteen sixty nine", "four fifty". In an entry said as
    // money it is the amount 15.69; otherwise a number that may still be two ("sixty twelve" = 60 kg, 12 reps, "slept
    // seven thirty"): the record builder splits it back into `parts` for a table with no money field (splitParts).
    // Two words that say a year ("road tax twenty twenty six", "born nineteen ninety") are no value: they stay in the
    // entry's words. They are a price only when nothing else can be: they are the entry's only number AND sit right
    // against the money ("paid nineteen ninety nine", "it cost nineteen fifty", "nineteen ninety nine ringgit"). Money
    // said elsewhere in the entry is not enough ("paid school fees twenty twenty six 500" is a year and 500).
    if (dec && wordsOnly(i, dec.end) && !(w(dec.end) && w(dec.end)! in UNITS)) {
      const whole = n.value;
      const cents = Math.round((dec.value - whole) * 100);
      const yearLike = (whole === 19 || whole === 20) && whole * 100 + cents >= year - 100 && whole * 100 + cents <= year + 10;
      if (yearLike && (YEAR_LEAD.has(toks[i - 1]?.t ?? "") || !(onlyNumber(i, dec.end) && moneyAgainst(i, dec.end)))) {
        heldYear = true;
        mark(i, dec.end);
        i = dec.end - 1;
        continue;
      }
      const [s0, e0] = span(i, dec.end);
      const two: Draft = { role: moneySaid ? "amount" : "number", value: round2(dec.value), text: src.slice(s0, e0), span: [s0, e0], parts: [whole, cents] };
      drafts.push(two);
      complexDrafts.add(two);
      mark(i, dec.end);
      i = dec.end - 1;
      continue;
    }

    // Quantity with a unit: "5km", "3 sets", "45 minit", "2 jam", "3x", "half an hour"
    const u = w(n.end);
    if (u && u in UNITS && !(u === "x" && toks[n.end].s !== toks[n.end - 1].e && n.value > 20)) {
      // "g" and "l" are units only right after digits ("500g", "2l"): spoken alone they are letters.
      if (!((u === "g" || u === "l") && toks[n.end].s !== toks[n.end - 1].e)) {
        // "1.5 k", "3 k": a thousand or a kilometre, a reading to check (glued "1.5k" is complex in readNumber).
        if (u === "k") complexRead = true;
        // "an hour and a half", "satu jam setengah", "2 hours and a half": the fraction said after the unit.
        const f = fractionAfter(n.end + 1, true);
        push("quantity", f ? n.value + f.value : n.value, i, f ? f.end : n.end + 1, u, !!(n.complex || f));
        i = (f ? f.end : n.end + 1) - 1;
        continue;
      }
    }
    push("number", n.value, i, n.end, undefined, !!n.complex);
    if (n.end === i + 1 && toks[i].kind === "word") lone.push({ d: drafts[drafts.length - 1], k: i });
    i = n.end - 1;
  }

  // A number word inside a name is part of the name, not a value: a zero word next to a name word ("kopi o kosong",
  // "coke zero"), and, when the entry says its amount with a currency, any lone number word with name words on both
  // sides (a name that starts with one, "seven up", is not caught). Its words stay in the text.
  for (const { d, k } of lone) {
    const inName = ZERO_WORDS.has(toks[k].t) ? nameWordAt(k - 1, k) || nameWordAt(k + 1, k) : explicitAmount && nameWordAt(k - 1, k) && nameWordAt(k + 1, k);
    if (inName) drafts.splice(drafts.indexOf(d), 1);
  }

  /** True when no token outside a..b-1 is a number (digits or a number word). */
  function onlyNumber(a: number, b: number): boolean {
    return toks.every((x, k) => (k >= a && k < b) || (x.kind !== "num" && !(x.kind === "word" && numWord(x.t))));
  }

  /** True when the money is said right against tokens a..b-1: a money verb or currency just before, a currency just after. */
  function moneyAgainst(a: number, b: number): boolean {
    const before = toks[a - 1];
    const after = toks[b];
    const isCurrency = (x: Tok | undefined) => !!x && (x.kind === "word" || x.kind === "sym") && (MONEY_SUFFIX.has(x.t) || MONEY_PREFIX.has(x.t) || (x.kind === "sym" && SIGNS.includes(x.t)));
    return (!!before && before.kind === "word" && MONEY_CUES.test(before.t)) || isCurrency(before) || isCurrency(after);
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
  //
  // A past night and its small hours: "semalam 1 malam", "supper semalam pukul 2 malam", "malam tadi pukul 1 malam",
  // "last night at 1 am", "kelmarin malam 3 pagi". A night runs on past midnight, so the speaker means the early hours
  // AFTER that night, on the next calendar day: "semalam" is yesterday, and its night's 1 malam is 01:00 today. Only a
  // time said in the small hours (00:00 to 04:59, with "malam", "am", "pagi", "tengah malam", "midnight", or on the
  // 24-hour clock: "last night at 00:30") moves; "last night 8 pm" stays on yesterday. A bare "semalam" usually means
  // just "yesterday", so after it only a time said as the night ("semalam 1 malam", "semalam 12 tengah malam") moves;
  // "semalam pukul 4 pagi" is 04:00 yesterday. "semalam malam" names the night and moves like "malam tadi". Never into the future: when the next day's hour is still
  // ahead of when it was said (said at 00:30, "semalam 1 malam"), the earlier night's small hours are kept (the date
  // said, as before). The night's date itself then names that next day too, so a date-only field saves the same day as a
  // datetime field ("supper semalam pukul 2 malam" is 6 Oct in both); it stays when any time kept the night's own date
  // ("semalam 8 malam").
  //
  // Only small hours said unambiguously as a time move: with a cue before the hour ("pukul", "jam", "at", "pada") or a
  // clock form after it ("am", "pagi", "tengah malam", "midnight", "02:15", "2.30 malam"). A whole number and "malam"
  // alone beside a past night is often a count of nights ("semalam sewa chalet 2 malam 600 ringgit", "hotel 2 malam
  // semalam"): nothing moves, the date said stays, and `nightsOrTime` sends the entry to EXTRACT.
  let nightsOrTime = false;
  const firstDraft = drafts.find((c) => c.role === "date");
  const firstDate = firstDraft?.value as string | undefined;
  const nowMs = Date.parse(ctx.now);
  const at = (date: string, tm: { h: number; m: number }) => `${date}T${String(tm.h).padStart(2, "0")}:${String(tm.m).padStart(2, "0")}:00${offset}`;
  let movedTo: string | null = null;
  let kept = false;
  for (const tm of times) {
    let date = firstDate ?? ctx.today;
    const nightSaid = firstDraft ? pastNights.get(firstDraft) : undefined;
    if (nightSaid !== undefined && tm.small && !tm.sure) nightsOrTime = true;
    else if (nightSaid !== undefined && tm.small && (nightSaid || tm.night)) {
      const after = addDays(date, 1);
      if (!(Date.parse(at(after, tm)) > nowMs)) date = after;
    }
    if (date !== firstDate) movedTo = date;
    else kept = true;
    const iso = at(date, tm);
    drafts.push({ role: "datetime", value: iso, text: src.slice(tm.s, tm.e), span: [tm.s, tm.e] });
  }
  if (firstDraft && movedTo && !kept) firstDraft.value = movedTo;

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
  if (heldYear || drafts.some((d) => complexDrafts.has(d))) complexRead = true;
  // A currency word or sign, or "grand", said anywhere: money was said, whether or not a number was read with it.
  const moneyWord = toks.some((x) => (x.kind === "word" || x.kind === "sym") && (MONEY_SUFFIX.has(x.t) || MONEY_PREFIX.has(x.t) || x.t === "grand" || SIGNS.includes(x.t)));
  return {
    candidates,
    looksLikeIngest: looksLikeIngest(lower, candidates),
    ...(heldYear ? { heldYear } : {}),
    ...(complexRead ? { complexRead } : {}),
    ...(moneyWord ? { moneyWord } : {}),
    ...(nightsOrTime ? { nightsOrTime } : {}),
  };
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
