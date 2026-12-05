/**
 * A check of the model's numbers against what the entry said. It only DETECTS: no rule here rewrites, drops, nulls or
 * adds a value. When it flags a reading, the pipeline asks EXTRACT once more with a short note (NUMBER_CHECK_NOTE); if
 * the second reading is flagged too, the rows are kept as the model returned them and the entry is held for the person
 * ("Check the amounts.", held-reason.ts) instead of being saved (src/lib/ai/pipeline.ts). A false flag costs one extra call, so the
 * checks lean towards flagging.
 *
 *   unsaid     a value in a number or money field that the entry never said: not a said number, not one converted
 *              between units (2 weeks = 14 days, 5 lbs = 2.27 kg; minor units for money when a minor-unit word is said),
 *              not a product, quotient, sum or difference of said numbers, not a percentage of one. A value that is two
 *              separate said numbers joined into one decimal ("14 and 2" read as 14.2, "50 ringgit and 10" as 50.1) is
 *              always flagged. A number said in words the parser did not read joins the said numbers as its own value
 *              (unreadValues: "2 hundred" = 200, "an hour" = 1 hour), and so does a run of single digits ("three
 *              four eight" = 348, never two alone such as "five six": parse.ts digitRuns); no phrase ever turns the
 *              check off.
 *   dropped    an amount said with a currency word or sign that no row's money field holds and no row's money value is
 *              made from (a total, change, a split), when the entry says two or more such amounts. Not an amount whose
 *              own clause says its money goes the other way than the table's (direction.ts: "income 1500" beside
 *              "spent 30" in a table of spending), nor one whose clause names a context relation (CONTEXT: change,
 *              discount, balance, budget, refund, total): such an amount is often rightly in no row, and missing a
 *              flag only skips a second reading.
 *   duplicate  two rows identical in every field when the entry says that thing once (its name and its numbers once,
 *              and no "each" or count that makes several of them).
 *
 * The second reading is told which values looked wrong (numberCheckNote): only values the person said or the model
 * returned, never an example from any app.
 *
 * Pure: the transcript, the parsed values (parse.ts), the table's fields and its money direction in, the flags out
 * (agent/tests/number-check.test.ts).
 */
import type { Field } from "@/lib/db/schema";
import { clauseDirection, type MoneyDirection } from "./direction";
import { digitRuns, isEachShareWord, MINOR_UNIT_WORDS, minorFactor } from "./parse";
import type { ParsedValues } from "./types";
import type { NumberCheck } from "@storelah/shared/capture/held-reason";

type Row = Record<string, unknown>;

export type NumberFlagKind = "unsaid" | "dropped" | "duplicate";
export type NumberFlag = { kind: NumberFlagKind; field?: string; value?: number; joined?: boolean };

/** Appended to EXTRACT's prompt when the first reading was flagged: generic, no value or word from the entry (numberCheckNote adds the values). */
export const NUMBER_CHECK_NOTE =
  "Check the numbers: every number must be one the person said, each amount said with a currency belongs to one row (its own row, with no name when none is said), never join two separate numbers into one decimal, and never add a fraction or decimal the person did not say.";

/**
 * The flagged values listed back to the model after NUMBER_CHECK_NOTE, a line per kind: only values the person said
 * or the model returned. The rows are never edited; the model reads the entry again.
 */
export function numberCheckNote(flags: NumberFlag[]): string {
  const list = (pick: (f: NumberFlag) => boolean) => [...new Set(flags.filter(pick).map((f) => f.value).filter(isNum))].map(String).join(", ");
  const lines = [NUMBER_CHECK_NOTE];
  const unsaid = list((f) => f.kind === "unsaid" && !f.joined);
  const joined = list((f) => f.kind === "unsaid" && !!f.joined);
  const dropped = list((f) => f.kind === "dropped");
  const twice = list((f) => f.kind === "duplicate");
  if (unsaid) lines.push(`These numbers were not said: ${unsaid}.`);
  if (joined) lines.push(`These numbers join two separate said numbers into one decimal: ${joined}.`);
  if (dropped) lines.push(`These amounts said with a currency are in no row: ${dropped}. Each is its own row (its text fields null when the entry names nothing for it), unless it is a total of other rows or money that is not this table's.`);
  if (twice) lines.push(`These rows were said once but returned more than once (amount ${twice}).`);
  return lines.join("\n");
}

const numeric = (f: Pick<Field, "type">) => f.type === "currency" || f.type === "number";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Equal up to rounding: a hundredth, or a thousandth of the value for a converted one. */
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.006, Math.abs(b) * 0.002);

/**
 * Factors between units a number field may hold a said value in (time, weight, distance, volume, length). Money never
 * converts this way: a money field only converts between a currency and its minor unit, and only when one is said.
 */
const UNIT_FACTORS = [
  7, 24, 60, 3600, 12, 30, 52, 365, 1000, 100, // weeks/days, days/hours, minutes, seconds, months, years, kilo/milli, centi
  0.45359237, 28.349523, 0.0283495, // pounds/kg, ounces/g, ounces/kg
  1.609344, 0.3048, 0.9144, 2.54, // miles/km, feet/m, yards/m, inches/cm
  3.785411, 0.0295735, 29.5735, // gallons/l, fluid ounces/l, fluid ounces/ml
].flatMap((f) => [f, 1 / f]);

/**
 * Words that make an amount context rather than a thing bought or received: change, a discount, a balance, a budget, a
 * refund, a total. English and Malay grammar words, no app's own.
 */
const CONTEXT =
  /(?:^|[^\p{L}])(?:change|discount|discounts|discounted|balance|budget|budgeted|refund|refunded|refunds|total|subtotal|remaining|left\s+over|baki|diskaun|potongan|bajet|pulangan|bayaran\s+balik|duit\s+kecil|jumlah|sisa|semua\s+sekali)(?![\p{L}])/iu;

/** The clause around a span: cut at a sentence mark, a comma not inside a number, or a joining word. */
function clauseAt(transcript: string, [start, end]: [number, number]): string {
  const cut = /[;!?]|[.,](?!\d)|\s(?:and|but|then|plus|also|dan|tapi|lepas\s+tu|pastu|juga)\s/giu;
  let from = 0;
  let to = transcript.length;
  for (const m of transcript.matchAll(cut)) {
    const at = m.index ?? 0;
    if (at + m[0].length <= start) from = at + m[0].length;
    else if (at >= end) {
      to = at;
      break;
    }
  }
  return transcript.slice(from, to);
}

/**
 * Whether the entry says each person or thing gets the value (isEachShareWord: "N each", "both", "setiap orang",
 * "masing-masing", "per person", "sorang") or "satu satu": several identical rows are then expected. Never one of a thing
 * ("sebotol", "sebuah", "seekor") or how often ("daily", "monthly", "sejam"), and never a share word before a time word
 * ("tiap hari", "every month", "per day": how often again): two identical rows then are a duplicate.
 */
const saysEach = (transcript: string): boolean => {
  const words = transcript.toLowerCase().split(/[^\p{L}-]+/u).filter(Boolean);
  if (/\bsatu satu\b/i.test(transcript)) return true;
  return words.some((w, i) => isEachShareWord(w) && !PERIOD_WORD.test(words[i + 1] ?? ""));
};
/** A period of time said after a share word ("tiap hari", "every month", "per day"): a recurrence, not a share. */
const PERIOD_WORD = /^(?:hari|minggu|bulan|tahun|pagi|petang|malam|jam|minit|day|days|week|weeks|month|months|year|years|hour|hours|minute|minutes|morning|night|evening|time|kali)$/;

/**
 * The numbers the entry says: the parser's amounts, numbers and quantities (and a two-word price's parts), a run of
 * single digits as the one number it makes ("three four eight" = 348, as EXTRACT writes it; never two alone: digitRuns),
 * and any digits.
 */
function saidNumbers(transcript: string, parsed: ParsedValues): { values: number[]; separate: number[]; money: { value: number; span: [number, number] }[] } {
  const separate: number[] = [];
  const money: { value: number; span: [number, number] }[] = [];
  const values: number[] = [];
  for (const c of parsed.candidates) {
    if (c.role === "date" || c.role === "datetime" || !isNum(c.value)) continue;
    separate.push(c.value);
    values.push(c.value, ...(c.parts ?? []));
    // "5k" read as a distance outside money is also five thousand said (a "rent 1.5k" the model reads as 1500).
    if (c.unit === "k") values.push(c.value * 1000);
    if (c.role === "amount" && c.unit) money.push({ value: c.value, span: c.span });
  }
  for (const m of transcript.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const v = Number(m[0].replace(/,(?=\d{3}\b)/, "").replace(",", "."));
    if (Number.isFinite(v)) values.push(v);
  }
  for (const run of digitRuns(transcript, parsed)) values.push(run.value);
  return { values: [...new Set(values)], separate, money };
}

/** Scale words and what each multiplies by. */
const SCALES: Record<string, number> = { hundred: 100, ratus: 100, thousand: 1000, ribu: 1000, k: 1000, million: 1_000_000, juta: 1_000_000, billion: 1_000_000_000, bilion: 1_000_000_000 };
/** "Se-" scale words: one of the scale on their own ("sejuta" = 1000000). */
const SE_SCALES: Record<string, number> = { seratus: 100, seribu: 1000, sejuta: 1_000_000 };
/** Single number words that can say the number before a scale word ("two million", "dua juta"). */
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, sembilan: 9, sepuluh: 10,
};
/**
 * Measures said as one of them with "a", "an", "one" or "satu" ("an hour", "satu jam", "a kilo"): the value 1 in that
 * unit, converted to the field's unit by UNIT_FACTORS. Never a period ("a month", "one day", "a year"): those say how
 * often, not how much.
 */
const ONE_UNITS = ["hour", "hr", "minute", "kilo", "kilogram", "kg", "km", "kilometer", "kilometre", "mile", "liter", "litre", "meter", "metre", "gram", "jam", "minit"];
/** Periods read as one of a unit only for a field that counts in days or weeks ("away a week" as 7 days). */
const PERIOD_UNITS = ["day", "week", "hari", "minggu"];
const DAYS_OR_WEEKS = /^(?:days?|weeks?|hari|minggu)$/;

const SCALE_PHRASE = new RegExp(
  `(?:(\\d+(?:[.,]\\d+)?)\\s*|(?<![\\p{L}])(${Object.keys(NUMBER_WORDS).join("|")}|a)\\s+)?(?<![\\p{L}])(${[...Object.keys(SCALES), ...Object.keys(SE_SCALES)].join("|")})(?![\\p{L}])`,
  "giu",
);
const oneUnitPhrase = (units: string[]) => new RegExp(`(?<![\\p{L}])(?:a|an|one|satu)\\s+(?:${units.join("|")})s?(?![\\p{L}])`, "giu");
const ONE_UNIT = oneUnitPhrase(ONE_UNITS);
const ONE_PERIOD = oneUnitPhrase(PERIOD_UNITS);

/** A span the parser read into a value already: its number is among the said ones. */
const readByParser = (parsed: ParsedValues, at: number, len: number) => parsed.candidates.some((c) => c.span[0] <= at && at + len <= c.span[1]);

/**
 * The numbers said in words the parser did not read into a value, each as its own value: a scale word with its number
 * ("2 hundred" = 200, "a million" = 1000000; a bare "thousand", or one inside a capitalised name such as "Thousand
 * Island", says none), a "se-" scale word ("sejuta"), and one of a measure ("an hour" = 1 hour). They join the said
 * numbers; every other value is still checked. `periods` reads "a week"/"a day" as one of a unit too: only for a field
 * counting in days or weeks.
 */
function unreadValues(transcript: string, parsed: ParsedValues, periods: boolean): { values: number[]; units: number[] } {
  const values: number[] = [];
  const units: number[] = [];
  for (const m of transcript.matchAll(SCALE_PHRASE)) {
    const at = m.index ?? 0;
    if (readByParser(parsed, at, m[0].length)) continue;
    const word = m[3];
    const scaleAt = at + m[0].length - word.length;
    // "Thousand Island": a capitalised scale word not opening a sentence is part of a name.
    if (/^\p{Lu}/u.test(word) && scaleAt > 0 && !/[.!?]\s*$/.test(transcript.slice(0, scaleAt))) continue;
    const lower = word.toLowerCase();
    if (lower in SE_SCALES) {
      values.push(SE_SCALES[lower]);
      continue;
    }
    const scale = SCALES[lower];
    if (m[1]) {
      const n = Number(m[1].replace(",", "."));
      if (Number.isFinite(n)) values.push(n * scale);
    } else if (m[2]) {
      const w = m[2].toLowerCase();
      if (w === "a" || w === "one" ? scale === 1_000_000 : true) values.push((NUMBER_WORDS[w] ?? 1) * scale);
    }
  }
  const unitPhrases = periods ? [ONE_UNIT, ONE_PERIOD] : [ONE_UNIT];
  for (const re of unitPhrases) {
    for (const m of transcript.matchAll(re)) if (!readByParser(parsed, m.index ?? 0, m[0].length)) units.push(1);
  }
  return { values, units };
}

/** True when a number field counts in days or weeks: its unit, key or label. */
const countsDaysOrWeeks = (f: Field) =>
  [f.options?.unit, f.key, f.label].some((u) => typeof u === "string" && DAYS_OR_WEEKS.test(u.trim().toLowerCase()));

/** The factors a money field may hold a said amount in: its minor unit, when the entry names one ("50 pence", "80 sen"). */
function minorFactors(transcript: string): number[] {
  const lower = transcript.toLowerCase();
  const out = new Set<number>();
  for (const [code, words] of Object.entries(MINOR_UNIT_WORDS)) {
    const said = words.some((w) => (w === "p" ? /\d\s*p\b/.test(lower) : new RegExp(`(?<![\\p{L}])${w}(?![\\p{L}])`, "u").test(lower)));
    if (said) {
      const f = minorFactor(code);
      out.add(f).add(1 / f);
    }
  }
  return [...out];
}

/** "14" and "2" read as 14.2, "50" and "10" as 50.1: a value that is two separate said numbers joined at a point. */
function joinsTwo(v: number, separate: number[]): boolean {
  for (let i = 0; i < separate.length; i++) {
    for (let j = 0; j < separate.length; j++) {
      if (i === j) continue;
      const [a, b] = [separate[i], separate[j]];
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= 0) continue;
      if (near(v, Number(`${a}.${b}`)) && !near(v, a)) return true;
    }
  }
  return false;
}

/** Every value the said numbers make by one step: each other's sum, difference, product or quotient, a percentage, a subset's sum. */
function derived(said: number[], factors: number[]): number[] {
  const out: number[] = [];
  const n = said.length;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const [a, b] = [said[i], said[j]];
      out.push(a + b, a - b, a * b, a * (1 + b / 100), a * (1 - b / 100), (a * b) / 100);
      if (b !== 0) out.push(a / b);
      // "1 hour 30" as 1.5 or 90, "2 weeks and 3 days" as 17: one value converted, the other added.
      for (const f of factors) out.push(a * f + b, a + b * f);
    }
  }
  if (n <= 10) {
    for (let mask = 1; mask < 1 << n; mask++) {
      if ((mask & (mask - 1)) === 0) continue;
      let s = 0;
      for (let k = 0; k < n; k++) if (mask & (1 << k)) s += said[k];
      out.push(s);
    }
  }
  return out;
}

/** Time units a number field may hold two said numbers in together ("1 hour 30" as 1.5 or 90). */
const MIXED_UNITS = [60, 24, 7, 12].flatMap((f) => [f, 1 / f]);

const rowKey = (r: Row) => JSON.stringify(Object.keys(r).sort().map((k) => [k, typeof r[k] === "string" ? (r[k] as string).trim().toLowerCase() : r[k]]));

const occurrences = (text: string, phrase: string) => {
  const p = phrase.trim().toLowerCase();
  if (!p) return 0;
  return text.toLowerCase().split(p).length - 1;
};

/**
 * What looks wrong about the model's numbers in these rows, given what the entry said; empty when nothing does.
 * Never changes the rows.
 */
export function numberCheck(transcript: string, parsed: ParsedValues, fields: Field[], rows: Row[], direction: MoneyDirection | null = null): NumberFlag[] {
  const flags: NumberFlag[] = [];
  const said = saidNumbers(transcript, parsed);
  const minor = minorFactors(transcript);
  // Numbers said in words the parser did not read ("2 hundred", "an hour"), each as its own value: they join the said
  // numbers, and every value is still checked against them.
  const plain = unreadValues(transcript, parsed, false);
  const withPeriods = unreadValues(transcript, parsed, true);
  const saidFor = (f: Field): number[] => {
    if (f.type === "currency") return [...said.values, ...plain.values];
    const extra = countsDaysOrWeeks(f) ? withPeriods : plain;
    return [...new Set([...said.values, ...extra.values, ...extra.units])];
  };
  // Worked out from what was said, once per set of said numbers: money never mixes units.
  const comboCache = new Map<string, number[]>();
  const combos = (f: Field, values: number[]) => {
    const key = `${f.type}:${values.join(",")}`;
    let c = comboCache.get(key);
    if (!c) comboCache.set(key, (c = derived(values, f.type === "currency" ? [] : MIXED_UNITS)));
    return c;
  };
  const nums = fields.filter(numeric);
  const money = fields.filter((f) => f.type === "currency");

  // unsaid: each numeric value once per field.
  const seen = new Set<string>();
  for (const r of rows) {
    for (const f of nums) {
      const v = r[f.key];
      if (!isNum(v) || seen.has(`${f.key}:${v}`)) continue;
      seen.add(`${f.key}:${v}`);
      const factors = f.type === "currency" ? minor : UNIT_FACTORS;
      const values = saidFor(f);
      const direct = v === 0 || v === 1 || values.some((s) => near(v, s) || factors.some((k) => near(v, s * k)));
      if (direct) continue;
      if (joinsTwo(v, said.separate)) {
        flags.push({ kind: "unsaid", field: f.key, value: v, joined: true });
        continue;
      }
      if (!combos(f, values).some((c) => near(v, c))) flags.push({ kind: "unsaid", field: f.key, value: v });
    }
  }

  // dropped: an amount said as money that no row holds, nor any row's money is made from.
  if (money.length && said.money.length >= 2) {
    const held = rows.flatMap((r) => money.map((f) => r[f.key]).filter(isNum));
    for (const { value: amount, span } of said.money) {
      if (held.some((h) => near(h, amount) || minor.some((k) => near(h, amount * k)))) continue;
      // A total, change or split worked out from it ("paid 50, change 3" saved as 47) keeps it in the reading.
      const others = said.values.filter((s) => !near(s, amount));
      const madeFrom = held.some((h) => others.some((o) => [amount + o, amount - o, o - amount, amount * o, o !== 0 ? amount / o : NaN].some((c) => near(h, c))));
      if (madeFrom) continue;
      // Money going the other way than the table's, or context (change, a discount, a balance): rightly in no row.
      const clause = clauseAt(transcript, span);
      const otherWay = direction && clauseDirection(clause) && clauseDirection(clause) !== direction;
      if (!otherWay && !CONTEXT.test(clause)) flags.push({ kind: "dropped", value: amount });
    }
  }

  // duplicate: identical rows for a thing said once.
  if (rows.length >= 2 && !saysEach(transcript)) {
    const groups = new Map<string, Row[]>();
    for (const r of rows) groups.set(rowKey(r), [...(groups.get(rowKey(r)) ?? []), r]);
    for (const group of groups.values()) {
      const copies = group.length;
      if (copies < 2) continue;
      const r = group[0];
      const texts = fields.filter((f) => f.type === "text" && typeof r[f.key] === "string" && (r[f.key] as string).trim());
      const values = nums.map((f) => r[f.key]).filter(isNum);
      const textOnce = texts.some((f) => occurrences(transcript, r[f.key] as string) < copies);
      const numberOnce = values.some((v) => said.separate.filter((s) => near(s, v)).length < copies);
      // A count said for them ("2 coffees", "three of them") makes several identical rows the reading.
      const counted = said.separate.some((s) => Number.isInteger(s) && s >= copies && s <= 20 && !values.some((v) => near(v, s)));
      if ((textOnce || numberOnce) && !counted) flags.push({ kind: "duplicate", ...(values[0] != null ? { value: values[0] } : {}) });
    }
  }
  return flags;
}

/** The kinds of the flags, each once, in a fixed order: what the capture's decision records (`decision.numberCheck`). */
export const flagKinds = (flags: NumberFlag[]): NumberFlagKind[] => (["unsaid", "dropped", "duplicate"] as const).filter((k) => flags.some((f) => f.kind === k));

/** What the capture's decision records (`decision.numberCheck`): the first reading's kinds, and the second's when held. */
export type NumberCheckRecord = NumberCheck & { kinds: NumberFlagKind[]; still?: NumberFlagKind[] };

/**
 * The model's rows checked, and read once more when they look wrong: `first` is the first reading, `again` asks EXTRACT
 * with the first reading's flags (numberCheckNote) and returns its rows (null when that call failed). The rows returned are a reading as the
 * model gave it, never edited: the second one when it was had (it saw the note), else the first. `record` is null
 * when the first reading was not flagged; `record.held` is true when the second reading is flagged too (or could not
 * be had), so the entry is held for the person.
 */
export async function checkedReading(
  check: (rows: Row[]) => NumberFlag[],
  first: Row[],
  again: (flags: NumberFlag[]) => Promise<Row[] | null>,
): Promise<{ rows: Row[]; record: NumberCheckRecord | null }> {
  const flags = check(first);
  if (!flags.length) return { rows: first, record: null };
  const kinds = flagKinds(flags);
  const second = await again(flags);
  if (!second) return { rows: first, record: { kinds, held: true, still: kinds } };
  const still = check(second);
  return { rows: second, record: still.length ? { kinds, held: true, still: flagKinds(still) } : { kinds, held: false } };
}
