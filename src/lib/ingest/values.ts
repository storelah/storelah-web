/**
 * Corrections to the rows a capture is about to save, from what the system can see for itself: the transcript, the
 * table's fields and the person's own earlier values. No model, no database (the pipeline reads the history and the
 * recent captures and passes them in), so every rule here is tested on its own (agent/tests/capture-values.test.ts).
 *
 *   splitEach        "X and Y, N each" / "both N" is one row per item with N each, never one row of the total
 *   collapseRepeats  the same sentence said again ("paid 300 today. paid 300 today.") is one row, not two
 *   recoverDecimals  "1569" heard for a price in a field whose amounts are 3 to 30 may be 15.69 (speech-to-text drops the
 *                    point); the pipeline holds such an entry to ask which reading, never saving either on a guess
 *   sameEntry        the identical entry accepted again seconds apart (a double tap) is the same entry sent twice
 *   groundNumbers    a number the entry never said is not copied from the person's earlier rows, two numbers said
 *                    apart are never fused into one decimal ("22 ringgit coffee, 5 ringgit" is not 22.05 or 22.5), and
 *                    a fraction nobody said is not added to a said number ("<item> 14 and a <item> 2" is not 14.5)
 *   oneTake          an utterance that is one take said again ("<item> ten, <item> ten") is read as that one take
 *   keepPlaced       the one value the record builder placed is kept when the model's one row dropped every number
 *   keepSaid         an amount said with its currency that the model left out of every row of a list is its own row
 *   measuresNotMoney a number said after a measurement word ("odometer 46000") is that reading, never money or a row
 *   nameFields       a field that names a thing or a person holds the noun phrase, not the action (names.ts)
 */
import type { Field } from "@/lib/db/schema";
import type { Candidate, ParsedValues } from "./types";
import { isNoteLike } from "./plan";
import { canonicalUnit, knownUnit, singular } from "./parse";
import { cleanTextSpan, cleanTextValue } from "./record";
import { nameFields, type SaidRows } from "./names";

type Row = Record<string, unknown>;
const numeric = (f: Pick<Field, "type">) => f.type === "currency" || f.type === "number";

// ---------- "each" / "both" ----------

/** A value said for every item: "N each", "each N", "both N", "N apiece", "N for each", Malay "setiap satu", "masing-masing". */
const EACH = /\b(each|both|apiece|per item|for each|every one|setiap satu|masing-masing|masing masing|satu-satu)\b/i;
/**
 * The words and signs that separate the items of a list. Never "with" or "plus": they join a part to its item
 * ("coffee with milk", "nasi lemak with egg") as often as they add another one.
 */
const LIST_SPLIT = /\s*(?:,|&|\band\b|\bdan\b|\bserta\b)\s*/i;
const LIST_WORDS = /\s*(?:&|\band\b|\bdan\b|\bserta\b)\s*/gi;

/**
 * "Fried rice and noodles, ten each" (or "both ten", "each ten") names k ≥ 2 items with one value N for every one. The
 * LLM tends to return one row of k × N (or of N); this returns one row per item, each with N in the numeric field that
 * held N or k × N and the item's own words in the first short text field. Rows that already match the items are
 * kept, with a k × N value corrected to N. Anything else (no list, no value next to the cue) is returned as it came.
 */
export function splitEach(transcript: string, parsed: ParsedValues, fields: Field[], rows: Row[]): Row[] {
  const cue = EACH.exec(transcript);
  if (!cue || rows.length === 0) return rows;
  const at = cue.index;
  const end = at + cue[0].length;
  // The value next to the cue: just before it ("10 each") or just after it ("each 10", "both 10").
  const near = (c: Candidate) => (c.span[1] <= at && transcript.slice(c.span[1], at).trim().split(/\s+/).filter(Boolean).length <= 1) || (c.span[0] >= end && transcript.slice(end, c.span[0]).trim().split(/\s+/).filter(Boolean).length <= 1);
  const value = parsed.candidates.find((c) => (c.role === "amount" || c.role === "number") && typeof c.value === "number" && near(c));
  if (!value) return rows;
  const n = value.value as number;
  // The items: the words around the values and the cue, split on list words ("and", ",", "dan").
  const words = cleanTextSpan(`${transcript.slice(0, at)} ${transcript.slice(end)}`, shift(parsed, at, end));
  const names = words.split(LIST_SPLIT).map((x) => x.trim()).filter((x) => x && /[a-zà-ɏ]/i.test(x));
  const k = names.length;
  if (k < 2) return rows;
  const num = fields.find((f) => numeric(f) && rows.some((r) => r[f.key] === n || r[f.key] === n * k));
  if (!num) return rows;
  const text = fields.find((f) => f.type === "text" && !isNoteLike(f));
  if (rows.length >= k) return rows.map((r) => (r[num.key] === n * k ? { ...r, [num.key]: n } : r));
  // More rows than the model gave only when the number of items is certain: the model's own total says k × N, "both"
  // says two, or the list has at most one joining word ("A, B and C"); a second "and" may sit inside a name
  // ("mac and cheese and fries"), so the model's rows stay, with a k × N value corrected to N.
  const joiners = words.match(LIST_WORDS)?.length ?? 0;
  const certain = rows.some((r) => r[num.key] === n * k) || (/^both$/i.test(cue[0]) && k === 2) || joiners <= 1;
  if (!certain) return rows;
  const base = rows.find((r) => r[num.key] === n * k || r[num.key] === n) ?? rows[0];
  return names.map((name) => ({ ...base, [num.key]: n, ...(text ? { [text.key]: name } : {}) }));
}

/** The candidates with spans moved for a transcript whose [at, end) was replaced by one space. */
function shift(parsed: ParsedValues, at: number, end: number): ParsedValues {
  const cut = end - at - 1;
  const candidates = parsed.candidates
    .filter((c) => c.span[1] <= at || c.span[0] >= end)
    .map((c) => (c.span[0] >= end ? { ...c, span: [c.span[0] - cut, c.span[1] - cut] as [number, number] } : c));
  return { ...parsed, candidates };
}

// ---------- text values ----------

/** Every text value of the rows as a person would type it (record.ts cleanTextValue); a note-like field keeps its prose. */
export function cleanTextFields(fields: Field[], rows: Row[]): Row[] {
  const texts = fields.filter((f) => f.type === "text");
  if (texts.length === 0) return rows;
  return rows.map((r) => {
    const out = { ...r };
    for (const f of texts) if (typeof out[f.key] === "string") out[f.key] = cleanTextValue(out[f.key] as string, isNoteLike(f));
    return out;
  });
}

/**
 * The person's earlier entries of the table, as the pipeline read them for the EXTRACT context (memory.ts): the similar
 * entries and the newest rows (their wording, for the name fields), and the rows EXTRACT was shown with their numbers
 * (memory.ts shownEntries), the only past numbers the model can have copied.
 */
export type TablePast = { said?: SaidRows[]; recent?: Row[]; shown?: Row[] };

/**
 * The LLM's rows made right where the transcript can tell: text values cleaned and name fields cut to their noun
 * phrase, numbers the entry never said dropped or unfused, "each" lists split, repeated takes folded.
 */
export function polishRows(transcript: string, parsed: ParsedValues, fields: Field[], rows: Row[], past: TablePast = {}): Row[] {
  const ground = groundNumbers(fields, cleanTextFields(fields, rows), parsed, past.shown ?? [], transcript);
  // An amount the model fused with a later one and that was read as corrected by it stays out (groundNumbers "fused").
  const corrected = ground.fixes.filter((f) => f.why === "fused").map((f) => Math.trunc(f.from));
  const grounded = measuresNotMoney(transcript, parsed, fields, keepSaid(transcript, parsed, fields, ground.rows, corrected));
  return collapseRepeats(transcript, splitEach(transcript, parsed, fields, nameFields(fields, grounded, past.said, past.recent, transcript)));
}

// ---------- values the model dropped ----------

/**
 * The value the record builder placed from what the entry said, kept when the model's one row holds no number at all
 * ("put <amount> into <a goal>" read with every money field empty): the model may leave out a value it was not shown,
 * never one the entry says. Several rows, or a row with any number, are the model's reading and stay as they are.
 */
export function keepPlaced(fields: Field[], rows: Row[], built: Row): Row[] {
  if (rows.length !== 1) return rows;
  const nums = fields.filter(numeric);
  if (nums.some((f) => rows[0][f.key] != null)) return rows;
  const placed = nums.filter((f) => typeof built[f.key] === "number" && Number.isFinite(built[f.key]));
  if (placed.length === 0) return rows;
  return [{ ...rows[0], ...Object.fromEntries(placed.map((f) => [f.key, built[f.key]])) }];
}

/** Discourse words that take back what was just said ("no", "sorry", "I mean", "actually"), English and Malay. */
const CORRECTION = /\b(?:no|nope|sorry|i mean|actually|wait|correction|scratch that|tak|bukan|eh silap|silap)\b/i;
/** Where a clause ends: a comma, a full stop and the like. */
const CLAUSE_END = /[,.;:!?]/;
const SENTENCE_END = /[.;!?]/;

/**
 * An amount said as money (with its currency) that the model left out of every row is kept as a row of its own
 * ("<amount> on <thing>. I also did <thing> about <amount>" read as the second row only; "<amount> <item>, <amount>,
 * and <item>, <amount>" read without the middle one). Rows the model returned are never removed or changed here; one
 * is only added, and only for a value the entry said as money that is:
 *  - not in any row already (in any numeric field), not the total of the rows or of the other amounts said, and not
 *    the whole or the cents of a row's value;
 *  - not taken back: no correction word ("no", "sorry", "I mean") between it and the next value said;
 *  - its own entry: the model read a list (two rows or more), or it is in a sentence of its own, apart from every
 *    amount the rows hold ("paid <amount>, change <amount>" stays one row).
 * `corrected`: amounts already read as taken back (the whole part of a value the model fused with a later one).
 * Only for a table with one money field, whose rows hold only amounts the entry said, and never in an "each" list
 * (splitEach decides those rows). The new row takes the words of its own clause as its name, when they name
 * something no row already does, and the model's first row's other values (a date, a choice said once for all).
 */
export function keepSaid(transcript: string, parsed: ParsedValues, fields: Field[], rows: Row[], corrected: number[] = []): Row[] {
  const money = fields.filter((f) => f.type === "currency");
  if (money.length !== 1 || rows.length === 0 || EACH.test(transcript)) return rows;
  const m = money[0];
  const held = rows.map((r) => r[m.key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (held.length === 0 || held.some((v) => !said(v, parsed))) return rows;
  const values = parsed.candidates
    .filter((c) => typeof c.value === "number" && (c.role === "amount" || c.role === "number" || c.role === "quantity"))
    .sort((a, b) => a.span[0] - b.span[0]);
  const amounts = values.filter((c) => c.role === "amount" && (c.value as number) > 0);
  if (amounts.length < 2) return rows;
  // Only an amount said WITH its currency (a word or a sign) is kept as a row of its own: a bare number the parser read
  // as money from a money verb may be a reading of something else ("paid 230, odometer 46000").
  const withCurrency = (c: Candidate) => !!c.unit && !reading(transcript, c, measureFieldWords(fields));
  const close = (a: number, b: number) => Math.abs(a - b) < 0.005;
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const inRows = (v: number) => rows.some((r) => fields.some((f) => numeric(f) && typeof r[f.key] === "number" && close(r[f.key] as number, v)));
  const sentenceOf = (c: Candidate) => {
    let from = c.span[0];
    while (from > 0 && !SENTENCE_END.test(transcript[from - 1])) from--;
    let to = c.span[1];
    while (to < transcript.length && !SENTENCE_END.test(transcript[to])) to++;
    return [from, to] as const;
  };
  const text = fields.find((f) => f.type === "text" && !isNoteLike(f));
  const named = (words: string) => rows.some((r) => text && typeof r[text.key] === "string" && (r[text.key] as string).toLowerCase().includes(words.toLowerCase()));
  const out = [...rows];
  for (const c of amounts) {
    const v = c.value as number;
    if (!withCurrency(c) || inRows(v) || corrected.some((x) => close(x, v))) continue;
    const others = amounts.filter((o) => o !== c).map((o) => o.value as number);
    if (close(v, sum(held)) || close(v, sum(others))) continue;
    if (held.some((h) => close(Math.trunc(h), v) || close(Math.round((h - Math.trunc(h)) * 100), v))) continue;
    const next = values.find((o) => o.span[0] >= c.span[1]);
    if (CORRECTION.test(transcript.slice(c.span[1], next ? next.span[0] : undefined))) continue;
    const [s0, s1] = sentenceOf(c);
    const alone = !amounts.some((o) => o !== c && inRows(o.value as number) && o.span[0] >= s0 && o.span[1] <= s1);
    if (rows.length < 2 && !alone) continue;
    // Its own clause: from the previous value or clause mark to the next one.
    let from = c.span[0];
    while (from > 0 && !CLAUSE_END.test(transcript[from - 1]) && !values.some((o) => o !== c && o.span[1] === from)) from--;
    let to = c.span[1];
    while (to < transcript.length && !CLAUSE_END.test(transcript[to]) && !values.some((o) => o !== c && o.span[0] === to)) to++;
    const clause = transcript.slice(from, to);
    const inner = { ...parsed, candidates: parsed.candidates.filter((o) => o.span[0] >= from && o.span[1] <= to).map((o) => ({ ...o, span: [o.span[0] - from, o.span[1] - from] as [number, number] })) };
    const words = cleanTextSpan(clause, inner);
    const row: Row = Object.fromEntries(Object.entries(rows[0]).filter(([k]) => !fields.some((f) => f.key === k && (numeric(f) || f.type === "text"))));
    row[m.key] = v;
    if (text && words && /\p{L}/u.test(words) && !named(words)) row[text.key] = words;
    // In the order said: before the first row whose amount was said after this one.
    const at = out.findIndex((r) => {
      const said = typeof r[m.key] === "number" ? values.find((o) => close(o.value as number, r[m.key] as number)) : undefined;
      return !!said && said.span[0] > c.span[0];
    });
    out.splice(at < 0 ? out.length : at, 0, row);
  }
  return out;
}

// ---------- a measurement is not money ----------

/**
 * Words that name a measurement read off something, said right before its number ("odometer 46000", "weight 72",
 * "page 120"): the number is that reading, never a price. Grammar of measuring, English and Malay, not anyone's items;
 * the table's own number fields (their key, label and unit) and the parser's unit words count too.
 */
const MEASURE_WORDS = new Set([
  "odometer", "odo", "mileage", "milage", "weight", "bodyweight", "weighed", "height", "distance", "page", "pages", "pg", "calorie", "calories",
  "kcal", "temperature", "pulse", "bpm", "km", "kms", "kilometre", "kilometres", "kilometer", "kilometers", "mile", "miles", "berat", "jarak",
  "halaman", "tinggi",
]);
/** Words of a number field that say money, not a reading ("Price per kg"): never a measurement word. */
const MONEY_WORDS = new Set(["price", "cost", "fee", "amount", "total", "paid", "pay", "spent", "harga", "bayar", "jumlah", "per"]);

const wordsOf = (s: string) => s.toLowerCase().match(/\p{L}+/gu) ?? [];

/** The words a number field is named by (its key, label and unit), money words left out. */
const fieldWords = (f: Field) =>
  new Set([...wordsOf(f.key.replace(/_/g, " ")), ...wordsOf(f.label ?? ""), ...wordsOf((f.options as { unit?: string } | null)?.unit ?? "")].map(singular).filter((w) => !MONEY_WORDS.has(w)));
/** The words of all the table's number fields: each names a measurement said before its number. */
const measureFieldWords = (fields: Field[]) => new Set(fields.filter((f) => f.type === "number").flatMap((f) => [...fieldWords(f)]));

/**
 * The measurement word said right before `c` in its clause ("odometer 46000", "odometer reading: 46000"), or the
 * non-currency unit said with it ("46000 km"); null when none. `extra`: more words that name a measurement (the
 * table's number fields).
 */
function measureLabel(transcript: string, c: Candidate, extra: ReadonlySet<string> = new Set()): string | null {
  const isMeasure = (w: string) => MEASURE_WORDS.has(w) || extra.has(w) || extra.has(singular(w));
  if (c.role === "quantity" && c.unit && (isMeasure(c.unit.toLowerCase()) || knownUnit(c.unit))) return c.unit.toLowerCase();
  // Up to two words before the number, in the same clause, with nothing but a colon or "is"/"at" between.
  const before = transcript.slice(0, c.span[0]);
  const m = /(\p{L}+)(?:\s+(\p{L}+))?\s*(?:[:=]|\s(?:is|at|was|now|of)\b)?\s*$/u.exec(before);
  if (!m) return null;
  for (const w of [m[2], m[1]].filter((x): x is string => !!x).map((x) => x.toLowerCase())) if (isMeasure(w)) return w;
  return null;
}

/** The measurement `c` is a reading of (measureLabel), or null; an amount said with its currency is never one. */
function reading(transcript: string, c: Candidate, extra: ReadonlySet<string>): string | null {
  if (c.role === "amount" && c.unit && !knownUnit(c.unit)) return null;
  return measureLabel(transcript, c, extra);
}

/**
 * A number said as a reading of something ("<service> RM 230, odometer 46000", "<pass> RM 15, weight 72", "<book>
 * RM 45, page 120") is never a money amount, and never a row of its own:
 *  - it is a number said without a currency, right after a measurement word (MEASURE_WORDS, a unit word, or a word
 *    of one of the table's number fields: its key, label or unit) or with a non-currency unit;
 *  - a money field holding it becomes null; when the table has a number field that word names and no row holds the
 *    reading, the reading goes there (on that row, or on the first row when that row is only the reading);
 *  - a row left with no number and nothing named but the measurement word ("odometer") is dropped, when other rows
 *    remain: the model split the reading into a row of its own.
 * Only when the entry says some amount with its currency, so the money it means is known. Unchanged otherwise.
 */
export function measuresNotMoney(transcript: string, parsed: ParsedValues, fields: Field[], rows: Row[]): Row[] {
  const money = fields.filter((f) => f.type === "currency");
  if (money.length === 0 || rows.length === 0) return rows;
  if (!parsed.candidates.some((c) => c.role === "amount" && !!c.unit && typeof c.value === "number")) return rows;
  const numbers = fields.filter((f) => f.type === "number");
  const extra = measureFieldWords(fields);
  const close = (a: number, b: number) => Math.abs(a - b) < 0.005;
  const readings = parsed.candidates
    .filter((c) => typeof c.value === "number")
    .map((c) => ({ value: c.value as number, label: reading(transcript, c, extra) }))
    .filter((r): r is { value: number; label: string } => !!r.label);
  if (readings.length === 0) return rows;
  const text = fields.find((f) => f.type === "text" && !isNoteLike(f));
  const target = (label: string) => numbers.find((f) => fieldWords(f).has(singular(label)) || (!!knownUnit(label) && canonicalUnit((f.options as { unit?: string } | null)?.unit) === knownUnit(label)));
  // The row names nothing but the reading: its text is the measurement word, a word of the field it belongs to, or none.
  const onlyLabel = (r: Row, label: string, nf: Field | undefined) => {
    const t = text && typeof r[text.key] === "string" ? wordsOf(r[text.key] as string) : [];
    const own = nf ? fieldWords(nf) : new Set<string>();
    return t.every((w) => singular(w) === singular(label) || MEASURE_WORDS.has(w) || own.has(singular(w)) || w === "reading");
  };
  const hasNumber = (r: Row) => fields.some((f) => numeric(f) && typeof r[f.key] === "number");
  let out = rows.map((r) => ({ ...r }));
  const drop = new Set<Row>();
  for (const { value, label } of readings) {
    const nf = target(label);
    for (const r of out) {
      for (const m of money) {
        if (typeof r[m.key] !== "number" || !close(r[m.key] as number, value)) continue;
        r[m.key] = null;
        const held = nf && out.some((x) => typeof x[nf.key] === "number" && close(x[nf.key] as number, value));
        if (nf && !held) {
          const home = out.length > 1 && onlyLabel(r, label, nf) ? (out.find((x) => x !== r && x[nf.key] == null) ?? r) : r;
          home[nf.key] = value;
        }
      }
      if (out.length > 1 && !hasNumber(r) && onlyLabel(r, label, nf)) drop.add(r);
    }
  }
  if (drop.size && drop.size < out.length) out = out.filter((r) => !drop.has(r));
  return out;
}

// ---------- numbers the entry never said ----------

/**
 * A spoken decimal point or a fraction right after a number ("point five", "perpuluhan lima", "1/2", "½"), or its
 * decimals written onto it: a comma or point then one or two digits, no space ("3,5", "2,50"). That is one number
 * however the parser split it (a locale it was not told reads decimals after a comma).
 */
const DECIMAL_AFTER = /^(?:\s*(?:point|perpuluhan|titik|dot|half|quarter|setengah|suku|[½¼¾]|\d+\/\d+)|[.,]\d{1,2}(?!\d))/i;

/** A fraction said anywhere: a fraction word, a fraction sign or a slash fraction ("and a half", "three quarter", "½", "1/2"). */
const FRACTION = /\b(?:half|halves|quarters?|thirds?|setengah|separuh|suku)\b|[½¼¾⅓⅔]|\d+\s*\/\s*\d+/i;

/**
 * The counts said in words the parser does not read as a number ("a couple of", "a pair of", "half a dozen", "twice"):
 * a plain number field holding one of them was said, whatever the earlier rows hold. Grammar words, not items. Each
 * word names its own count only, so "double espresso" says 2 and nothing about a price.
 */
const HALF_DOZEN = /\b(?:half|setengah|separuh)\s+(?:a\s+)?dozens?\b/gi;
const COUNT_WORDS: [RegExp, number][] = [
  [/\b(?:couple|pairs?|both|double|twice|twins?|sepasang|pasang)\b/i, 2],
  [/\b(?:thrice|triple)\b/i, 3],
  [/\b(?:dozens?|sedozen)\b/i, 12],
  [/\b(?:half|setengah|separuh)\b/i, 0.5],
];

function countsSaid(transcript: string): Set<number> {
  const counts = new Set<number>();
  const rest = transcript.replace(HALF_DOZEN, " ");
  if (rest !== transcript) counts.add(6);
  for (const [re, n] of COUNT_WORDS) if (re.test(rest)) counts.add(n);
  return counts;
}

/** How many of the smaller unit make one of the larger one in a compound measure ("2 h 30 min", "3 kg 200 g", "5 ft 6 in"). */
const SUBUNITS = [60, 100, 1000, 12, 16];

/** Unit conversions a field may apply to a said number (ml/l, g/kg, m/km, min/h, km/mi, cents): still that number. */
const FACTORS = [1, 1000, 1 / 1000, 60, 1 / 60, 3600, 1 / 3600, 100, 1 / 100, 1.609344, 1 / 1.609344];

/** Whether `v` is a number the entry said (a parsed candidate or one of its parts), possibly in another unit. */
function said(v: number, parsed: ParsedValues): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
  return parsed.candidates.some(
    (c) => (typeof c.value === "number" && FACTORS.some((f) => near(c.value as number, v / f) || near((c.value as number) * f, v))) || (c.parts ?? []).some((p) => near(p, v)),
  );
}

export type NumberFix = { field: string; from: number; to: number | null; why: "copied" | "fused" | "fraction" | "unsaid" };

/**
 * The LLM's numbers checked against what the entry says, for the two mistakes it makes from its context:
 *  - copied: a number the entry never says (in any unit) that is the same field's value in one of the earlier rows the
 *    model was shown (`past`) is that row's value, not this entry's ("put 50 into the trip jar" keeping the jar's old
 *    target and balance): it becomes null. Not a plain number field holding the count a word the parser does not
 *    read names ("a couple of" 2, "half a dozen" 6): small counts repeat in a table, and the model's reading of it is
 *    what was said. A money field, or any other value, is still checked ("double espresso" says no price);
 *  - fused: a number with hundredths or tenths that is two numbers said apart, its whole part and its decimals as
 *    separate values ("22 ringgit coffee, 5 ringgit" read as 22.05 or 22.5): it becomes the later one said, as a
 *    correction replaces what it corrects. A price said as one ("twelve fifty", "two and a half") is one parsed value
 *    already and is never touched;
 *  - fraction: a number whose whole part was said, and which no row holds, plus a fraction nobody said ("<item> 14
 *    and a <item> 2" read as 14.5): it becomes the number said. A fraction said after the whole part, up to the end of
 *    the next value said, is the model's to add, however the parser read it ("<N> <unit> and a half" as N and 0.5,
 *    "<N> and three quarter <unit>" as N and 0.75, "<N> and 1/2" as a date, "<N> and ½" as nothing).
 *  - unsaid: any other number the entry never said, in any unit, that is not worked out from what it said (a per-item
 *    split or a k × N total of two said numbers, a count word's split, a percentage, the total of the amounts said) nor
 *    a plain number field's count word, and whose whole part was not said either (that is a decimal, above): a running
 *    total or a balance the model computed ("put fifty into the trip jar" saved as 1250, the jar's 1200 plus 50). It
 *    becomes the one said value that fits the field (an amount or a bare number for money, a number for a number field,
 *    not one another field of the row holds), or null when several fit (or none, for money). An entry that says no
 *    number at all, or none a number field can hold, keeps the model's reading: it read the value from words ("an
 *    hour", "a week"). The value written with other separators ("1.234,50" read by a parser told another locale) is
 *    said;
 * A compound measure in a number field (a number, then right after it a smaller count of a smaller unit: "2 hours 30
 * minutes" = 2.5, "3 kg 200 g" = 3.2) is said as the model reads it and is never touched.
 */
export function groundNumbers(fields: Field[], rows: Row[], parsed: ParsedValues, past: Row[] = [], transcript = ""): { rows: Row[]; fixes: NumberFix[] } {
  const fixes: NumberFix[] = [];
  const nums = parsed.candidates.filter((c) => typeof c.value === "number" && (c.role === "amount" || c.role === "number" || c.role === "quantity"));
  // A number said with its decimals or fraction right after it ("one point five", "1 1/2", "3,5") that the parser read
  // apart: the model's decimal is what was said.
  const decimalAfter = (c: Candidate) => DECIMAL_AFTER.test(transcript.slice(c.span[1]));
  // The next number said right after `a` (at most a unit word or "and" between, no comma) in a smaller unit, read
  // together with it as one measure: `v` is a's whole plus that count of the smaller unit.
  // Money is not a measure here: "<units> <currency> <cents> sen" the parser reads as one amount already.
  const compound = (f: Field, a: Candidate, v: number) => {
    if (f.type !== "number" || a.role === "amount") return false;
    const b = nums.filter((c) => c.span[0] >= a.span[1]).sort((x, y) => x.span[0] - y.span[0])[0];
    if (!b || b.role === "amount" || (a.unit && b.unit && a.unit.toLowerCase() === b.unit.toLowerCase())) return false;
    const gap = transcript.slice(a.span[1], b.span[0]).trim();
    if (/[,;:.!?]/.test(gap) || gap.split(/\s+/).filter(Boolean).length > (/\b(?:and|dan)\b/i.test(gap) ? 2 : 1)) return false;
    const n = b.value as number;
    return SUBUNITS.some((k) => n > 0 && n < k && Math.abs((a.value as number) + n / k - v) <= 1e-6 * Math.max(1, Math.abs(v)));
  };
  // A fraction said after `a`, before the end of the next value said: its own parsed value, or a fraction the parser
  // read as something else (a date for "1/2") or not at all.
  const fractionAfter = (a: Candidate, frac: number) => {
    const next = parsed.candidates.filter((c) => c.span[0] >= a.span[1]).sort((x, y) => x.span[0] - y.span[0])[0];
    if (next && typeof next.value === "number" && Math.abs(next.value - frac) <= 1e-9) return true;
    return FRACTION.test(transcript.slice(a.span[1], next ? next.span[1] : undefined));
  };
  const counts = countsSaid(transcript);
  const close = (x: number, y: number) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y));
  const saidValues = nums.map((c) => c.value as number).filter((x) => x > 0);
  const amounts = nums.filter((c) => c.role === "amount" && (c.value as number) > 0).map((c) => c.value as number);
  // A reading said after a measurement word ("odometer 46000") is never money: not a total's part, not the amount lost.
  const measures = measureFieldWords(fields);
  const readings = new Set(nums.filter((c) => reading(transcript, c, measures)).map((c) => c.value as number));
  const heldElsewhere = (f: Field, row: Row, x: number) => fields.some((g) => g.key !== f.key && numeric(g) && typeof row[g.key] === "number" && close(row[g.key] as number, x));
  // A value worked out from what was said, which the model may write: a per-item split or a k × N total of two said
  // numbers ("3 books for 30" as 10 each), a count word's split ("a couple for 10" as 5), a percentage of a said amount,
  // or the total of the amounts said.
  // A total counts only over values no other field of the row holds ("target 800, put 25" is not 825 added).
  const derived = (v: number, f: Field, row: Row) => {
    // A reading ("odometer 46000") adds to no money total.
    const free = (xs: number[]) => xs.filter((x) => !heldElsewhere(f, row, x) && !(f.type === "currency" && readings.has(x)));
    const total = (xs: number[]) => xs.length > 1 && close(v, xs.reduce((x, y) => x + y, 0));
    if (total(free(amounts)) || total(free(saidValues)) || written(v)) return true;
    // The parser's values and the numbers written as digits, whatever role the parser gave them ("at 2.50 each" as a time).
    const xs = [...saidValues, ...digits];
    const by = [...xs, ...[...counts].filter((k) => k >= 2)];
    return xs.some((x, i) => by.some((y, j) => j !== i && (close(v, x / y) || close(v, x * y) || close(v, (x * y) / 100))));
  };
  // The value as written in the entry with other separators ("1.234,50" read by a parser told a point locale): said.
  const runs = (transcript.match(/\d[\d.,']*\d|\d/g) ?? []).map((r) => r.replace(/\D/g, ""));
  const digits = (transcript.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).filter((x) => x > 0 && !saidValues.some((y) => close(x, y)));
  const written = (v: number) => {
    const [whole, dec = ""] = String(v).split(".");
    return runs.some((r) => r === whole + dec || (dec.length === 1 && r === `${whole}${dec}0`));
  };
  // The one said value a field can hold, in place of a value nobody said ("put fifty into the trip jar" read as the jar's
  // running total 1250): a money field takes an amount or a bare number, a number field a number or a quantity; a value
  // another numeric field of the row already holds is that field's. One such value: it; several, or none for money: null.
  // An entry that says no number at all, or none a number field can hold, leaves the model's reading (undefined): it
  // read the value from words ("an hour", "mangoes" as a count).
  const saidFor = (f: Field, row: Row): number | null | undefined => {
    if (saidValues.length === 0) return undefined;
    const held = (x: number) => heldElsewhere(f, row, x);
    const fits = new Set(
      nums
        .filter((c) => (c.value as number) > 0 && (f.type === "currency" ? (c.role === "amount" || (c.role === "number" && !c.unit)) && !reading(transcript, c, measures) : c.role !== "amount"))
        .map((c) => c.value as number)
        .filter((x) => !held(x)),
    );
    if (fits.size === 1) return [...fits][0];
    // Nothing said fits a number field ("mangoes RM5" with a count): its count is the model's reading of the words.
    return fits.size === 0 && f.type === "number" ? undefined : null;
  };
  const out = rows.map((r) => {
    let row = r;
    for (const f of fields) {
      const v = r[f.key];
      // 0 is the model's reading of "free" or "none", not a copy.
      if (!numeric(f) || typeof v !== "number" || !Number.isFinite(v) || v === 0 || said(v, parsed)) continue;
      const countSaid = f.type === "number" && counts.has(v);
      if (!countSaid && past.some((p) => p[f.key] === v)) {
        row = { ...row, [f.key]: null };
        fixes.push({ field: f.key, from: v, to: null, why: "copied" });
        continue;
      }
      const whole = Math.trunc(v);
      const cents = Math.round((v - whole) * 100);
      const a = nums.find((c) => c.value === whole);
      if (cents <= 0 || Math.abs(whole + cents / 100 - v) > 1e-9 || !a) {
        // Not a said number with decimals added: a value the model worked out itself.
        const to = a || countSaid || derived(v, f, row) ? undefined : saidFor(f, row);
        if (to !== undefined) {
          row = { ...row, [f.key]: to };
          fixes.push({ field: f.key, from: v, to, why: "unsaid" });
        }
        continue;
      }
      if (decimalAfter(a) || compound(f, a, v)) continue;
      // The decimals as said apart: hundredths ("22 … 5" as 22.05) or tenths ("22 … 5" as 22.5).
      const b = nums.find((c) => c.key !== a?.key && (c.value === cents || (cents % 10 === 0 && c.value === cents / 10)));
      if (a && b) {
        const later = a.span[0] > b.span[0] ? a : b;
        row = { ...row, [f.key]: later.value };
        fixes.push({ field: f.key, from: v, to: later.value as number, why: "fused" });
        continue;
      }
      // A fraction nobody said added to a said number that no row holds as it was said.
      if (a && !fractionAfter(a, v - whole) && !rows.some((x) => fields.some((g) => numeric(g) && x[g.key] === whole))) {
        row = { ...row, [f.key]: whole };
        fixes.push({ field: f.key, from: v, to: whole, why: "fraction" });
      }
    }
    return row;
  });
  return { rows: out, fixes };
}

// ---------- repeats ----------

/** Lowercase words with punctuation and hesitations gone: what two takes of the same sentence share. */
export function normalizeTranscript(text: string): string {
  return text
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/[^\p{L}\p{N}.\s]+/gu, " ")
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ")
    .replace(/\b(?:uh+|um+|umm+|erm+|er|hmm+|mm+|ah+|eh+)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The shortest run of words the normalised text is that run repeated ("paid 300 today paid 300 today" → "paid 300 today"). */
function period(words: string[]): string[] {
  for (let p = 1; p <= words.length / 2; p++) {
    if (words.length % p !== 0) continue;
    if (words.every((w, i) => w === words[i % p])) return words.slice(0, p);
  }
  return words;
}

/**
 * The first take of an utterance that is one take said again ("<item> ten, <item> ten", "Paid 300 today. Paid 300
 * today."), as it was said (its case and inner punctuation kept); the utterance itself otherwise. A take is at least two
 * words and one of them has letters, so "ten ten" or "one one" (a number said twice) is left alone. Read before the
 * values are parsed, so the repeated number is not taken for a second value (a second item, a second money field).
 */
export function oneTake(transcript: string): string {
  const toks: { word: string; end: number }[] = [];
  const re = /\S+/g;
  for (let m = re.exec(transcript); m; m = re.exec(transcript)) {
    const word = normalizeTranscript(m[0]);
    if (word) for (const w of word.split(" ")) toks.push({ word: w, end: m.index + m[0].length });
  }
  const take = period(toks.map((t) => t.word));
  if (take.length === toks.length || take.length < 2 || !take.some((w) => /\p{L}/u.test(w))) return transcript;
  // The take must end at a token boundary of the original (a word split by normalising stays whole).
  if (toks[take.length - 1].end === toks[take.length]?.end) return transcript;
  return transcript.slice(0, toks[take.length - 1].end).replace(/[\s,;:.!?-]+$/u, "").trim() || transcript;
}

/**
 * The same sentence said several times ("Paid 300 today. Paid 300 today.") describes one row: identical rows are
 * folded to one when the transcript is a repetition of one take. Two identical rows from a transcript that names two
 * things ("a coffee and a coffee") are left alone.
 */
export function collapseRepeats(transcript: string, rows: Row[]): Row[] {
  if (rows.length < 2) return rows;
  const words = normalizeTranscript(transcript).split(" ").filter(Boolean);
  if (period(words).length === words.length) return rows;
  const seen = new Set<string>();
  return rows.filter((r) => {
    const key = JSON.stringify(Object.keys(r).sort().map((k) => [k, r[k]]));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---------- resent captures ----------

/**
 * Whether two transcripts are the same entry sent again (a double tap on Send, the same text submitted twice): the same
 * words once case, punctuation and hesitations are gone. Nothing looser: a near-identical entry a minute later is as
 * likely a second entry the person meant (another set of the same exercise, another glass of water, another latte
 * sold), so it is saved. Never for an empty transcript.
 */
export function sameEntry(a: string, b: string): boolean {
  const na = normalizeTranscript(a);
  return na !== "" && na === normalizeTranscript(b);
}

// ---------- decimals lost by speech-to-text ----------

export type DecimalFix = { field: string; from: number; to: number };

function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/** Numeric fields of the rows holding a whole number recoverDecimals could read as a price: worth reading the history for. */
export function decimalSuspects(fields: Field[], rows: Row[], transcript: string): string[] {
  return fields
    .filter((f) => numeric(f) && rows.some((r) => suspect(r[f.key], transcript)))
    .map((f) => f.key);
}

/** A whole number of 3 to 5 digits, not a round hundred, said as those very digits (no separator, no point, no "k"). */
function suspect(v: unknown, transcript: string): v is number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 100 || v >= 100_000 || v % 100 === 0) return false;
  return new RegExp(`(?<![\\d.,])${v}(?![\\d.,]|\\s*k\\b)`, "i").test(transcript);
}

/**
 * Speech-to-text writes "fifteen sixty nine" as 1569 as often as 15.69. A spoken whole number is read as hundredths
 * when the person's own history for that field says so: at least `minHistory` earlier values, the number above ten
 * times their 90th percentile, and the number / 100 inside their usual range (a third of the 10th percentile to
 * three times the 90th). A genuinely large amount in a field that usually holds large amounts is never touched, nor
 * one whose cents reading would itself be unusual. Returns the rows (with the hundredths reading) and what was changed.
 * A real large amount ("rent 1850", a new phone) passes the same test, so a change here is only ever a second reading:
 * the pipeline holds the entry and asks which one (held-reason.ts amountQuestion).
 */
export function recoverDecimals(fields: Field[], rows: Row[], transcript: string, history: Record<string, number[]>, minHistory = 5): { rows: Row[]; fixes: DecimalFix[] } {
  const fixes: DecimalFix[] = [];
  const out = rows.map((r) => {
    let row = r;
    for (const f of fields) {
      const v = r[f.key];
      if (!numeric(f) || !suspect(v, transcript)) continue;
      const h = (history[f.key] ?? []).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
      if (h.length < minHistory) continue;
      const p10 = quantile(h, 0.1);
      const p90 = quantile(h, 0.9);
      const cents = Math.round(v) / 100;
      if (v > 10 * p90 && cents >= p10 / 3 && cents <= p90 * 3) {
        row = { ...row, [f.key]: cents };
        fixes.push({ field: f.key, from: v, to: cents });
      }
    }
    return row;
  });
  return { rows: out, fixes };
}
