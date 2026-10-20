/**
 * The decisions of the web capture pipeline that need no model and no database, kept apart so they can be tested:
 *
 *   severalItems   does the utterance describe more than one row? (then the LLM extracts; the fast path fills one row)
 *   llmReason      for one row, why the fast path's record is not good enough (null = save the fast-path record)
 *   extractOrHold  EXTRACT's reading, or whether its failure holds the entry (a numeric reason) instead of saving
 *   tableScores    every real table's probability from Jev's routing answer, best first
 *   fillability    how well a table's fields can take the values the parsers found (a schema-only signal)
 *   fuseRoute      Jev's distribution combined with fill-ability and the person's own memory: the decision
 *   rescue         "none of these" won, but is this probably an entry anyway? (then hold it for confirmation)
 *   routeOutcome   what a decision comes to: saved in its table, held for a question, or failed
 *   captureScopes  the tables an entry is decided among: an in-app entry tries its app first, then all the person's
 */
import type { Field } from "@/lib/db/schema";
import { isBlankRecord } from "@/lib/registry/validate";
import type { BuiltRecord } from "./record";
import { cleanTextSpan, fieldUnit, isFillerWord, sameUnitKind, SPEAKER_VERBS } from "./record";
import { OPENING_VERBS } from "./homophones";
import type { CaptureConfig } from "./config";
import { canonicalUnit, CLASSIFIER_WORDS, isNumberWord, isShareWord, knownUnit, looksLikeIngest, singular } from "./parse";
import type { Candidate, JevAnswer, ParsedValues, RecordTable } from "./types";

/** The roles of parsed values that are numbers. */
const NUMERIC_ROLES = new Set(["amount", "number", "quantity"]);

/** Words that join items in a list: "nasi lemak and teh tarik", "roti dan kopi", "also", "then", "each". */
const LIST_WORDS = /\b(and|dan|also|plus|then|pastu|lepastu|lepas tu|serta|each|both|another|every one|all of them)\b/i;

/**
 * Whether the utterance describes several rows. Errs towards yes: a false "yes" only costs the LLM's latency, a false
 * "no" saves two items as one. Signals: two or more amounts; two or more quantities in the same unit ("3 sets … 4
 * sets"); a list word ("and", "dan", "also", "each") outside the values themselves.
 */
export function severalItems(transcript: string, parsed: ParsedValues): string | null {
  const amounts = parsed.candidates.filter((c) => c.role === "amount");
  if (amounts.length >= 2) return "several amounts";
  // "Nasi lemak, five ringgit. Cheesecake, 15.": the second price has no currency word, so it parses as a bare
  // number. An amount plus another value in a different sentence is a list said one sentence per item.
  if (amounts.length === 1) {
    const sentenceOf = (at: number) => (transcript.slice(0, at).match(/[.!?;]+\s/g) ?? []).length;
    const amountSentence = sentenceOf(amounts[0].span[0]);
    if (parsed.candidates.some((c) => c.role === "number" && sentenceOf(c.span[0]) !== amountSentence)) return "values in several sentences";
  }
  const units = parsed.candidates.filter((c) => c.role === "quantity").map((c) => (c.unit ?? "").toLowerCase());
  if (units.length !== new Set(units).size) return "several quantities in one unit";
  // The values are cut first: "one and a half", "dua setengah" are numbers, not lists.
  let rest = transcript;
  for (const c of [...parsed.candidates].sort((a, b) => b.span[0] - a.span[0])) rest = `${rest.slice(0, c.span[0])} ${rest.slice(c.span[1])}`;
  if (LIST_WORDS.test(rest)) return "list words";
  return null;
}

const NOTE_LIKE = /\b(note|notes|description|details?|remarks?|memo|comments?|content|body|journal|summary|reason|log)\b/i;

/** A text field that takes free prose (notes, description) rather than a short name (item, title, client). */
export function isNoteLike(f: Pick<Field, "key" | "label">): boolean {
  return NOTE_LIKE.test(f.key.replace(/_/g, " ")) || NOTE_LIKE.test(f.label);
}

/** A place named after a cue word: "at KLCC", "kat Mid Valley", "dekat Titiwangsa", "di Bangsar", "in Bangsar" (capitalised). */
const PLACE_CUE = /\b(?:at|kat|dekat|near|di)\s+\S/i;
const IN_PLACE = /\bin\s+\p{Lu}/u;

const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** A fraction said as its own word ("half", "separuh", "a quarter"), left over beside a price. */
const FRACTION_WORD = /^(?:a\s+)?(?:half|setengah|separuh|suku|quarter)$/i;

/**
 * Why one fast-path record should be replaced by the LLM's extraction, or null when it can be saved as built.
 *  - the parsers found several amounts / dates and Jev did not confidently pick one ("ambiguous amount")
 *  - the table has two or more money fields (target and saved, price and deposit) and an amount was said
 *  - an amount, number or quantity was said but went into no field while a numeric field of the table is still empty
 *  - a price said as two number words ("nineteen fifty") was read while another number went into no field
 *  - two number words kept as a year while the table has a money field (filled from another number or left empty)
 *  - a fraction word ("half", "separuh") went into no field while the table has a money field
 *  - the table has two or more text fields and the leftover words are more than a name ("Jeff owes me … invoice" has
 *    a client AND a project: only the LLM can split them)
 *  - the leftover words are too long for the first text field (more than CAPTURE_SPAN_WORDS for an item or title,
 *    CAPTURE_NOTE_WORDS for a note): a rambling sentence, not an item name
 *  - nothing at all was filled apart from dates that default to now
 *  - any doubt about the numbers (numericDoubt: a complex reading, a number word left in the text, a correction, a
 *    range, money said with no amount read) while the table has a numeric field. The safety net: no rule's reading of
 *    such a number is saved unchecked; EXTRACT reads it and numberCheck checks it.
 */
export function llmReason(table: RecordTable, transcript: string, parsed: ParsedValues, built: BuiltRecord, cfg: Pick<CaptureConfig, "spanWords" | "noteWords">): string | null {
  if (built.ambiguous.length) return `ambiguous ${built.ambiguous.join(", ")}`;
  // "target 500, saved 30": which money field an amount belongs to is a reading of the sentence, not a parse.
  const moneyFields = table.fields.filter((f) => f.type === "currency");
  if (moneyFields.length >= 2 && moneyFields.some((f) => built.data[f.key] != null)) return "several money fields";
  const numericEmpty = table.fields.some((f) => (f.type === "number" || f.type === "currency") && built.data[f.key] == null);
  if ((built.unused ?? []).length > 0 && numericEmpty) return "a value went into no field";
  // "dinner 80 ringgit, half each", "rent 1500 ringgit, half from Ali": a fraction said apart from the price may change
  // what is owed or paid; the fast path neither adds it to the price nor drops it.
  if (moneyFields.length > 0 && (built.unused ?? []).some((u) => FRACTION_WORD.test(u.text.trim()))) return "a fraction beside money";
  // Year-like number words held as a year in an entry with a money field, filled or not: beside another price ("paid
  // school fees twenty twenty six 500") the year may be the price; alone ("paid the plumber twenty twenty", "bought
  // shoes nineteen ninety") the price would be left empty with the amount in the item. Either way EXTRACT reads it.
  if (parsed.heldYear && moneyFields.length > 0) return "a year-like number beside money";
  // Two number words read as one price ("twenty twenty six" as 20.26) beside a number that went into no field: which
  // one is the price is a reading of the sentence, never a rule's guess.
  if ((built.unused ?? []).length > 0 && parsed.candidates.some((c) => c.parts && c.role === "amount")) return "a two-word price beside another number";
  const texts = table.fields.filter((f) => f.type === "text");
  const span = cleanTextSpan(transcript, parsed);
  if (texts.length >= 2 && words(span) > 3) return "several text fields";
  const first = texts[0];
  const filled = first ? String(built.data[first.key] ?? "") : "";
  if (first && words(filled) > (isNoteLike(first) ? cfg.noteWords : cfg.spanWords)) return "long text";
  // "ran 5 km at KLCC Park", "lunch kat Village Park": a place said for a table that keeps one. Only the LLM can tell
  // the place from the rest of the words (the fast path would put it all in the note).
  const place = table.fields.find((f) => f.type === "location");
  if (place && built.data[place.key] == null && (PLACE_CUE.test(span) || IN_PLACE.test(span))) return "place said";
  const meaningful = Object.fromEntries(
    table.fields.filter((f) => !((f.type === "date" || f.type === "datetime") && f.options.defaultNow)).map((f) => [f.key, built.data[f.key]]),
  );
  if (isBlankRecord(meaningful)) return "nothing parsed";
  return numericDoubt(table, transcript, parsed, built);
}

/** Zero words left in a name are part of it ("kopi o kosong", "coke zero"): never a value the fast path dropped. */
const ZERO_WORD = /^(?:zero|kosong)$/;
/** "grand" is a number word here too ("rent a grand"): a thousand the parser did not read. */
const leftNumberWord = (w: string) => !ZERO_WORD.test(w) && (isNumberWord(w) || w === "grand");
/**
 * Words that take back what was just said: "12, no sorry, 15", "I mean", "eh", "tak", "bukan", "correction", "wait",
 * "hmm", "oops", "salah", "make that", "scratch that", "change to", "tukar", "betulkan".
 */
const CORRECTION =
  /\b(?:no|nope|sorry|i mean|i meant|eh|tak|bukan|correction|actually|silap|wait|hm+|oops|make that|scratch that)\b/g;
/**
 * Correction words that are also everyday verbs ("tukar minyak 150 ringgit", "betulkan kereta 300 ringgit", "change to
 * new phone plan 50 ringgit", "salah beli 20 ringgit"): a correction only between two numbers ("12 ringgit tukar 15").
 */
const VERB_CORRECTION = /\b(?:salah|change to|tukar|betulkan)\b/g;
/** A multiplication said between two numbers: "12 x 2", "12 × 2", "12 times 2", "12 kali 2" (what is said before the second). */
const MULTIPLY = /(?:^|[^\p{L}])(?:x|×|\*|times|kali)\s*$/u;
/** The word said right after a number ("3 people", "6 cakes"), or null when none follows it (punctuation, the end). */
const wordAfter = (lower: string, c: Candidate) => /^\s*(\p{L}+)/u.exec(lower.slice(c.span[1]))?.[1] ?? null;
/**
 * Linking, total, extra-charge and time words said after a number ("100 with tip", "92 after service charge", "18
 * total", "15 dengan air", "18 semua", "20 tadi"): they say nothing about what the number counts. A word in this list
 * is never a counted noun, and a number followed by one is no count of its own.
 */
const NOT_COUNTED = new Set([
  "with", "w", "after", "before", "including", "include", "includes", "incl", "inclusive", "exclusive", "excluding", "excl",
  "total", "totally", "all", "altogether", "overall", "for", "plus", "and", "or", "then", "so", "but", "in", "on", "at",
  "to", "of", "from", "by", "the", "a", "an", "is", "was", "be", "it", "that", "this", "now", "just", "also", "too", "tapi",
  "more", "extra", "again", "back", "only", "each", "per", "already", "ago", "earlier", "today", "yesterday", "tonight",
  "tomorrow", "tip", "tips", "tax", "taxes", "gst", "sst", "service", "charge", "toll", "tolls", "fee", "fees",
  "dengan", "termasuk", "semua", "jumlah", "tadi", "lagi", "je", "jer", "sahaja", "saja", "aje", "lah", "la", "dah",
  "sudah", "pun", "juga", "untuk", "utk", "dan", "atau", "ni", "tu", "kan", "sekali", "campur", "tambah", "baru",
  "semalam", "kelmarin", "esok", "pagi", "petang", "malam", "ok", "okay",
]);
/** Who did it, said after a number that is then no count of it ("saya 50 dia 30 ringgit", "got 50 they paid 30"). */
const PRONOUNS = new Set(["i", "we", "he", "she", "they", "you", "me", "us", "saya", "aku", "dia", "kami", "kita", "mereka", "awak", "kau"]);
/** Words ending in "-ed" said before food, naming how it is made ("2 iced latte", "2 fried chicken"): no verb. */
const FOOD_ED = new Set(["iced", "fried", "grilled", "roasted", "steamed", "boiled", "baked", "salted", "smoked", "mixed", "minced", "sliced", "stuffed", "toasted"]);
/**
 * A verb said after a number: a past tense ("spent", "earned": "got 50 spent 30 ringgit"; FOOD_ED aside) or an opening
 * or money verb ("lost", "paid": OPENING_VERBS, MONEY_VERBS). It starts the next clause; it counts nothing.
 */
const verbAfter = (w: string) => OPENING_VERBS.has(w) || MONEY_VERBS.has(w) || (w.length > 3 && /ed$/.test(w) && !FOOD_ED.has(w));
/**
 * A word after a number that names something, loosely: anything but a linking, total or time word ("5 cakes", "3
 * cupcakes"), a time of day ("pagi 5 tengahari 12", "morning 8 evening 15": TIME_WORD, and "tengah" of "tengah hari"),
 * a pronoun or a verb ("saya 50 dia 30", "got 50 spent 30", "won 50 lost 30").
 */
const namesSomething = (w: string | null): w is string =>
  w !== null && !NOT_COUNTED.has(w) && !TIME_WORD.test(w) && w !== "tengah" && !PRONOUNS.has(w) && !verbAfter(w);
/** Units the parser reads that count things rather than measure them: a plural of one is still a counted noun. */
const COUNT_UNITS = new Set(["pcs", "pack", "cups", "pages", "steps", "laps", "sets", "reps"]);
/**
 * Words ending in "s" that are no counted plural: "-ss", "-us", "-is" and "-as" words (English "yes", "bus", "this", and
 * Malay "lepas", "selepas", "panas", "habis", "terus"), money ("cents"), time words ("days", "months", "seconds": a time,
 * not a count) and a few English adverbs.
 */
const NOT_PLURAL =
  /(?:ss|us|is|as|'s)$|^(?:yes|does|always|perhaps|sometimes|thanks|unless|cents|sens|ringgits|seconds|secs|minutes|mins|hours|hrs|days|nights|weeks|months|years|times)$/;
/** A word that takes back or hedges what was said: a correction word ("sorry", "actually") or a filler ("uh", "like"). */
const hedgeWord = (w: string) => isFillerWord(w) || new RegExp(`^(?:${CORRECTION.source})$`).test(w) || new RegExp(`^(?:${VERB_CORRECTION.source})$`).test(w);
/** The words a table's fields are named by: key and label words and the unit, singular and lowercased ("laps", "lap"). */
const fieldWords = (table: RecordTable) =>
  new Set(
    table.fields.flatMap((f) => [...f.key.split(/[^\p{L}]+/u), ...f.label.split(/[^\p{L}]+/u), fieldUnit(f) ?? ""]).filter((w) => w.length > 1).map((w) => singular(w.toLowerCase())),
  );
/** Whether the number is followed by a count classifier ("2 orang", "4 pax", "30 biji", "2 piece") or "of us" / "of kami". */
function classifierAfter(lower: string, c: Candidate): boolean {
  const w = wordAfter(lower, c);
  if (w === "of") return /^\s*of\s+(?:us|kami)\b/u.test(lower.slice(c.span[1]));
  return w !== null && CLASSIFIER_WORDS.has(w);
}
/** Verbs that share a bill out: "split", "shared", "divide", "bahagi", "kongsi", "belah". */
const SHARE_VERB = String.raw`(?:split|splits|splitting|share|shares|shared|sharing|divide|divides|divided|dividing|bahagi|dibahagi|bahagikan|kongsi|berkongsi|belah)`;
/** Said between a share verb and the count: "split between 4", "shared by 4", "split it among 4", "bahagi dengan 4". */
const SHARE_PREP = String.raw`(?:between|among|amongst|by|with|into|dengan|antara|untuk|kepada)`;
const SHARE_BEFORE = new RegExp(String.raw`(?:^|[^\p{L}])${SHARE_VERB}\s+(?:it\s+)?(?:${SHARE_PREP}\s+)?$`, "u");
const SHARE_AFTER = new RegExp(String.raw`^\s*(?:of\s+(?:us|kami)|\p{L}+)\s+${SHARE_VERB}(?![\p{L}])`, "u");
/**
 * Whether a count is the number of people a bill is shared by: a share verb said right before it (a preposition between
 * allowed: "split 4 ways", "split between 4 people", "shared by 4 people", "bahagi 4 orang", "kongsi dengan 4 orang") or
 * right after its noun ("4 people split", "4 of us shared"). The amount said may then be the whole bill or each share,
 * and only EXTRACT can tell which: never decided on the fast path. A count with no share verb beside it ("lunch 20
 * ringgit 3 people", "dinner 4 pax 120 ringgit", "for 3 of us") is not one.
 */
function sharedCount(lower: string, c: Candidate): boolean {
  return SHARE_BEFORE.test(lower.slice(0, c.span[0])) || SHARE_AFTER.test(lower.slice(c.span[1]));
}
/**
 * Whether the word said right after an unused bare number said AFTER the values that went into fields names what it
 * counts, so the number may stay on the fast path. An allow rule (anything else, unknown words included, goes to
 * EXTRACT): never a linking, total, time, hedge, correction or filler word; else a word naming one of the table's
 * fields ("5 laps" for a laps field), a count classifier ("2 orang", "3 pax", "2 cups", "2 piece"), "of us" / "of kami"
 * ("for 3 of us"), or an English plural noun that is not a unit the parser measures in ("3 people", "2 tickets", "400
 * calories"; not "hours", "litres").
 */
function countedNoun(lower: string, c: Candidate, table: RecordTable): boolean {
  const w = wordAfter(lower, c);
  if (w === null) return false;
  if (classifierAfter(lower, c)) return true;
  if (w === "of" || NOT_COUNTED.has(w) || hedgeWord(w)) return false;
  if (fieldWords(table).has(singular(w))) return true;
  const unit = knownUnit(w);
  if (unit && !COUNT_UNITS.has(unit)) return false;
  return /^\p{L}{3,}s$/u.test(w) && !NOT_PLURAL.test(w);
}
/**
 * When it happened: "yesterday", "tonight", "morning", "lunchtime", a weekday, "semalam", "tadi", "pagi", "tengahari".
 * Said before a count it may open the entry; said after a number it names nothing.
 */
const TIME_WORD =
  /^(?:today|yesterday|tonight|tomorrow|earlier|morning|afternoon|evening|night|noon|lunchtime|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tadi|semalam|kelmarin|esok|pagi|petang|malam|tengahari|isnin|selasa|rabu|khamis|jumaat|sabtu|ahad)$/;
/** Said before a time word: "this morning", "on monday", "last night", "pada hari isnin", "hari ini". */
const TIME_LEAD = /^(?:this|on|last|pada|hari|ni|ini)$/;
/** Verbs whose object is money ("paid 12", "spent 50", "bayar 10"): a number right after one is a price, never a count. */
const MONEY_VERBS = new Set(["paid", "pay", "spent", "spend", "bayar", "belanja"]);
/**
 * Words said before a count that open the entry: who did it ("i", "we", "saya", "kami"), what was done (the speaker
 * verbs and opening verbs the text cleaner already knows: "had", "ate", "drank", "ordered", "bought", "makan", "minum";
 * and "tapau", "ambil", "order") or what it is for ("for", "untuk"). Money verbs are left out: "paid 12 drinks 5
 * ringgit" may say a price, so they count only before "for" ("paid for 2 tickets").
 */
const COUNT_LEAD = new Set(
  [
    ...OPENING_VERBS,
    ...SPEAKER_VERBS.split("|").map((v) => v.replace(/\(\?:[^)]*\)\??/g, "").trim()).filter((v) => /^\p{L}+$/u.test(v)),
    ...["buy", "ambil", "order", "tapau", "for", "with", "untuk", "dengan", "i", "we", "saya", "aku", "kami"],
  ].filter((w) => !MONEY_VERBS.has(w)),
);
/**
 * Whether an unused bare number said BEFORE (or between) the values that went into fields opens a count, so it may
 * stay on the fast path: by its position, not by the shape of the noun after it. It opens the entry or its clause
 * when only fillers ("uh", "like"), a purchase or count lead ("beli", "bought", "got", "order", "for", "untuk") or a
 * clause boundary (the start, a comma or other punctuation, "and" / "dan") stand between it and the clause's start,
 * and a word naming something follows it, any noun, Malay or singular included ("2 roti canai 3 ringgit", "3 teh 6
 * ringgit", "beli 3 kopi 6 ringgit", "bought 2 burgers 20 ringgit"). A number said after an item or content word
 * ("lunch 12 drinks 5 ringgit", "kopi 2 roti 3 ringgit", "breakfast 8 lunch 15 ringgit") is an earlier item's price
 * with the currency said once at the end, whatever noun follows it. A count classifier ("dinner 4 pax 120 ringgit",
 * "telur 30 biji 15 ringgit", "kfc 2 piece 15") opens a count in any position: a classifier is never a price.
 */
function opensCount(lower: string, u: Candidate, dateSpans: readonly (readonly [number, number])[]): boolean {
  if (classifierAfter(lower, u)) return true;
  const w = wordAfter(lower, u);
  if (!namesSomething(w) || hedgeWord(w) || isNumberWord(w)) return false;
  const unit = knownUnit(w);
  if (unit && !COUNT_UNITS.has(unit)) return false;
  // Walk back from the number: fillers, leads and when it happened ("yesterday", "this morning", "on monday",
  // "semalam", "tadi": a word inside a parsed date's span or a time word) may stand before it; a boundary ends the
  // clause; any other word (an item, a content word, another number) means the number follows something it may be
  // the price of.
  const before = [...lower.slice(0, u.span[0]).matchAll(/[\p{L}\p{N}']+|[,.;:!?]/gu)];
  let afterTime = false;
  let next: string | null = null;
  for (let k = before.length - 1; k >= 0; k--) {
    const t = before[k][0];
    const said = next;
    next = t;
    const at = before[k].index;
    if (/^[,.;:!?]$/.test(t) || t === "and" || t === "dan") return true;
    const inDate = dateSpans.some(([a, b]) => at >= a && at + t.length <= b);
    if (inDate || TIME_WORD.test(t) || (afterTime && TIME_LEAD.test(t))) {
      afterTime = true;
      continue;
    }
    afterTime = false;
    if (isFillerWord(t) || COUNT_LEAD.has(t) || (MONEY_VERBS.has(t) && said === "for")) continue;
    return false;
  }
  return true;
}
/**
 * A time of day said right before a number read as a time ("tengahari 12 malam 15 ringgit", "morning 8 noon 15"): the
 * number is more likely that meal's price than a second time of day, so the time read is in doubt. Group 1 is the part
 * of the day said.
 */
const DAY_PART_BEFORE = /(?:^|[^\p{L}])(pagi|tengahari|tengah\s+hari|petang|malam|morning|afternoon|evening|night|noon|lunchtime)\s*,?\s*$/u;
/** am / pm said right after the number of a time ("8 pm", "8pm", "8 p.m."). Group 1 is "a" or "p". */
const AM_PM_AFTER = /^\d{1,2}(?:[:.]\d{2})?\s*([ap])\.?\s*m\b\.?/;
/** A 24-hour clock ("20:00", "08:30", "0:15"): the hour alone says the half of the day. */
const CLOCK_24H = /^(?:0\d|1[3-9]|2[0-3]|0):[0-5]\d(?!\s*[ap]\.?\s*m\b)/;
/** The hours each part of the day said before a time covers (24-hour clock); a time outside them conflicts with it. */
const DAY_PART_HOURS: [RegExp, (h: number) => boolean][] = [
  [/^(?:pagi|morning)$/, (h) => h < 12],
  [/^(?:tengahari|tengah\s+hari|afternoon|noon|lunchtime)$/, (h) => h >= 12],
  [/^(?:petang|evening)$/, (h) => h >= 12],
  // The night runs on into the small hours: "last night 1 am" agrees, "last night 8 am" does not.
  [/^(?:malam|night)$/, (h) => h > 12 || h <= 4],
];
/**
 * Whether a time read right after a part of the day said before it is in doubt (DAY_PART_BEFORE). When the time names
 * its own half of the day with am / pm or a 24-hour clock, it is a time and nothing else: in doubt only when that half
 * conflicts with the part of the day before it ("this morning 8 pm", "last night 8 am"; "last night 1 am" is the small
 * hours of that night), and it stays fast when they agree ("dinner last night 8 pm 40 ringgit", "breakfast this
 * morning 8 am 6 ringgit", "makan malam 8 pm 30 ringgit"). When its half came only from a Malay part of the day said
 * after it or was not said at all, it may be a price ("tengahari 12 malam 15 ringgit"): in doubt.
 */
function dayPartDoubt(lower: string, c: Candidate): boolean {
  const said = lower.slice(c.span[0]);
  if (!/^\d/.test(said)) return false;
  const before = DAY_PART_BEFORE.exec(lower.slice(0, c.span[0]));
  if (!before) return false;
  const explicit = AM_PM_AFTER.test(said) || CLOCK_24H.test(said);
  if (!explicit || c.role !== "datetime") return true;
  const h = Number(/T(\d{2}):/.exec(String(c.value))?.[1]);
  const part = before[1].replace(/\s+/g, " ");
  const agrees = DAY_PART_HOURS.find(([re]) => re.test(part))?.[1];
  return !agrees || !agrees(h);
}
/** Seconds said after a duration ("28 min 45 seconds"): the parser reads no unit, so the value is a bare number. */
const SECONDS = /^(?:s|sec|secs|second|seconds|saat)$/;
/** Units a duration is said in. */
const TIME_UNITS = new Set(["min", "h"]);
/** What stands between two numbers said as a range or as alternatives: "15 or 20", "15 to 20", "15-20", "15 atau 20". */
const RANGE_JOIN = /^(?:-|–|—|~|or|to|atau|hingga|sampai|ke|until|till)$/;
/** Said before "<n> and <m>" for a range: "between 15 and 20", "antara 15 dan 20". */
const RANGE_LEAD = /\b(?:between|antara)\s*$/;

/**
 * Why the fast path's numbers are in doubt, or null when they are not: any reading a rule can get wrong, so the entry
 * goes to EXTRACT, and is held (never saved) when EXTRACT fails. Only for a table with a number or money field.
 *  - a number read through a construction a rule can misread (ParsedValues.complexRead: scale words, fractions, the
 *    Malay se- prefix, two-word prices, minor-unit words, year-like readings, "1.5 k")
 *  - two number words kept as a year in a table with a money field (ParsedValues.heldYear)
 *  - a whole number and "malam" with no time cue beside a past night (ParsedValues.nightsOrTime: "semalam hotel 2
 *    malam 300 ringgit"), a count of nights or the small hours
 *  - a number word left unread in a text field's value ("my rent one thousand" kept in the item)
 *  - a correction said before a number ("12 ringgit, sorry, 15", "I mean 20", "eh 15", "bukan 12")
 *  - a range or alternatives between two numbers ("15 or 20", "15 to 20", "15-20", "antara 15 dan 20")
 *  - a multiplication between two numbers ("12 x 2", "12 times 2", "12 kali 2")
 *  - money said ("rent a grand", "lunch a dollar") while every money field is empty
 *  - a number read as a time of day right after another time of day, beside money (dayPartDoubt: "tengahari 12 malam
 *    15 ringgit"), unless its own am / pm or 24-hour clock agrees with it ("last night 8 pm 40 ringgit" stays fast)
 *  - a price or value per unit, or a multiplier, said with a value that went into a field (perUnitDoubt: "3 coffees 5
 *    ringgit per cup", "RM5 a cup", "2 ringgit secawan", "5 ringgit each", "seorang 15 ringgit"), with another number it
 *    would multiply, or a multiplier ("coffee 5 ringgit 2 times", "500 ml 3x")
 *  - a number that went into no field while others did (unusedNumberDoubt: a later bare number with no counted noun
 *    after it, an earlier one that does not open a count, one in a comma list, or of the same kind as one of them)
 * The pipeline passes it to extractOrHold on its own, so a text reason that sent the entry first ("long text", "list
 * words") never hides it.
 */
export function numericDoubt(table: RecordTable, transcript: string, parsed: ParsedValues, built: BuiltRecord): string | null {
  if (!table.fields.some((f) => f.type === "number" || f.type === "currency")) return null;
  const moneyFields = table.fields.filter((f) => f.type === "currency");
  if (parsed.complexRead) return "a number said in words that needs reading";
  if (parsed.nightsOrTime) return "a count of nights or a time";
  if (parsed.heldYear && moneyFields.length > 0) return "a year-like number beside money";
  const texts = table.fields.filter((f) => f.type === "text").map((f) => String(built.data[f.key] ?? "").toLowerCase());
  if (texts.some((t) => t.split(/[^\p{L}]+/u).some(leftNumberWord))) return "a number word left in the text";
  const lower = transcript.toLowerCase();
  const numeric = parsed.candidates.filter((c) => NUMERIC_ROLES.has(c.role)).sort((a, b) => a.span[0] - b.span[0]);
  for (const m of lower.matchAll(CORRECTION)) {
    if (numeric.some((c) => c.span[0] >= m.index + m[0].length)) return "a correction before a number";
  }
  for (const m of lower.matchAll(VERB_CORRECTION)) {
    if (numeric.some((c) => c.span[1] <= m.index) && numeric.some((c) => c.span[0] >= m.index + m[0].length)) return "a correction before a number";
  }
  for (let k = 1; k < numeric.length; k++) {
    const between = lower.slice(numeric[k - 1].span[1], numeric[k].span[0]).trim();
    if (RANGE_JOIN.test(between) || (/^(?:and|dan)$/.test(between) && RANGE_LEAD.test(lower.slice(0, numeric[k - 1].span[0])))) return "a range of numbers";
  }
  for (let k = 1; k < numeric.length; k++) {
    if (MULTIPLY.test(lower.slice(numeric[k - 1].span[0], numeric[k].span[0]))) return "a multiplication of numbers";
  }
  if (parsed.moneyWord && moneyFields.length > 0 && moneyFields.every((f) => built.data[f.key] == null)) return "money said but no amount read";
  const dateSpans = parsed.candidates.filter((c) => c.role === "date" || c.role === "datetime").map((c) => c.span);
  const dated = parsed.candidates.filter((c) => c.role === "date" || c.role === "datetime");
  if (moneyFields.length > 0 && dated.some((c) => dayPartDoubt(lower, c))) return "a time of day said after another";
  const perUnit = perUnitDoubt(lower, built.placed ?? [], built.priced, numeric, dateSpans);
  if (perUnit) return perUnit;
  return unusedNumberDoubt(table, lower, numeric, built, dateSpans);
}

/** The word said first after a value (a comma between allowed), with a hyphen kept ("masing-masing"). */
const WORD_AFTER = /^(\s*,?\s*)(\p{L}+(?:-\p{L}+)*)/u;
/** The word said last before a value (a comma between allowed). */
const WORD_BEFORE = /(?:^|[^\p{L}-])(\p{L}+(?:-\p{L}+)*)\s*,?\s*$/u;
/** A slash and a word right after a value: "5 ringgit/cup". */
const SLASH_AFTER = /^\s*\/\s*\p{L}+/u;
/**
 * One of a unit said right after a price: "a" / "an" / "one" / "satu" / "1" and a word ("RM5 a cup", "2.50 a cup", "3
 * an hour", "5 ringgit one cup", "8 ringgit 1 can", "30 ringgit a head"). Never a time of day ("12 ringgit 1 pm", "1
 * p.m.", "1 o'clock", "1 petang").
 */
const A_UNIT_AFTER = /^\s*,?\s*(?:an?|one|satu|1)\s+(?!(?:am|pm|a\.\s*m|p\.\s*m|o'?\s*clock|pagi|petang|malam|tengahari|tengah\s+hari)\b)\p{L}+/u;
/** "@" said before a price: "3 coffees @ RM5". */
const AT_PRICE_BEFORE = /@\s*$/;
/**
 * A multiplier said after a value that went into a field: "<n> times", "<n>x", "x<n>", "kali", "twice" ("coffee 5
 * ringgit 2 times", "coffee 5 ringgit 2x", "water 500 ml 3 times", "5 ringgit kali 2"). "kali ni" ("this time") is none.
 */
const MULTIPLIER_AFTER = /\b(?:times|twice|thrice)\b|\bkali\b(?!\s+(?:ni|ini)\b)|\d\s*[x×](?![\p{L}\p{N}])|(?:^|[^\p{L}\p{N}])[x×]\s*\d/u;

/**
 * Where a per-unit cue is said beside a value that went into a field, or null: a share or per-unit word right after it
 * (isShareWord, the one list parse and plan use: "5 ringgit per cup", "15 ringgit sorang", "15 ringgit
 * masing-masing", "3 ringgit hourly", "2 ringgit secawan", "10 ringgit semeter") or a slash ("5 ringgit/cup"); and for a
 * price or a measure said with its unit (`each`), one of a unit after it (A_UNIT_AFTER: "500 ml a bottle", "200 ml a
 * cup"; after a measure never one of another measure, "10 km 1 hour"), or a share word or "@" right before it ("seorang 15 ringgit", "sebiji 10 ringgit", "secawan 2 ringgit", "@ RM5").
 */
function perUnitCue(lower: string, c: Candidate, each: "price" | "measure" | null): [number, number] | null {
  const rest = lower.slice(c.span[1]);
  const after = WORD_AFTER.exec(rest);
  if (after && isShareWord(after[2])) return [c.span[1] + after[1].length, c.span[1] + after[0].length];
  const slash = SLASH_AFTER.exec(rest);
  if (slash) return [c.span[1], c.span[1] + slash[0].length];
  if (!each) return null;
  const one = A_UNIT_AFTER.exec(rest);
  // After a measure, one of another measure is a second value, not a unit ("10 km 1 hour"): "500 ml a bottle" is.
  const measured = (w: string) => !!knownUnit(w) && !COUNT_UNITS.has(knownUnit(w)!);
  if (one && !(each === "measure" && measured(/\p{L}+$/u.exec(one[0])![0]))) return [c.span[1], c.span[1] + one[0].length];
  const head = lower.slice(0, c.span[0]);
  const before = WORD_BEFORE.exec(head);
  if (before && isShareWord(before[1])) return [head.length - before[0].length, c.span[0]];
  if (AT_PRICE_BEFORE.test(head)) return [head.lastIndexOf("@"), c.span[0]];
  return null;
}

/**
 * Whether a value that went into a field may be a price or measure per unit, or one to multiply: the fast path would
 * save the unit price as the total ("3 coffees 5 ringgit per cup" saved as 5), so EXTRACT reads it, whatever else went
 * into no field. A per-unit cue beside a placed value (perUnitCue; a price is whatever went into the money field, an
 * amount or a bare number: "coffee 2 cups 2.50 a cup", "parking 2 hours 3 an hour"; a measure with its unit takes the
 * same cues: "water 2 bottles 500 ml a bottle", "3 glasses water 250 ml a glass") counts only when the entry says
 * another amount, number or quantity, one the per-unit value would multiply ("2 tiket wayang 15 ringgit sorang", "beli
 * 4 durian sebiji 10 ringgit"): a single number said per month or per unit is the value meant ("rent 1200 ringgit a
 * month", "gaji 5000 ringgit sebulan", "2 litres a day") and stays fast. A number inside the cue ("a litre", "sejam") or a time of day
 * ("1 pm") is none. A multiplier anywhere after a placed value (MULTIPLIER_AFTER) always counts.
 */
function perUnitDoubt(lower: string, placed: readonly Candidate[], priced: Candidate | undefined, numeric: readonly Candidate[], dateSpans: readonly (readonly [number, number])[]): string | null {
  if (!placed.length) return null;
  const overlaps = (x: readonly [number, number], y: readonly [number, number]) => x[0] < y[1] && y[0] < x[1];
  for (const c of placed) {
    const each = c.role === "amount" || c.key === priced?.key ? "price" : c.role === "quantity" && c.unit ? "measure" : null;
    const cue = perUnitCue(lower, c, each);
    if (!cue) continue;
    if (dateSpans.some((d) => overlaps(d, cue))) continue;
    if (numeric.some((o) => o !== c && !overlaps(o.span, c.span) && !overlaps(o.span, cue) && !dateSpans.some((d) => overlaps(d, o.span)))) return "a price or value per unit";
  }
  const firstPlaced = Math.min(...placed.map((c) => c.span[1]));
  if (MULTIPLIER_AFTER.test(lower.slice(firstPlaced))) return "a value said with a multiplier";
  return null;
}

/**
 * A number that went into no field while others did, when it may be the one meant: never dropped on the fast path.
 *  - said after the last value that went into a field, unless the word after it is a counted noun (countedNoun: "lunch
 *    20 ringgit 3 people", "coffee 12 ringgit 2 cups", "for 3 of us", "5 km 30 min 2 laps"): a later number followed by
 *    anything else (nothing, punctuation, a linking, total, time, hedge or correction word, an unknown word) may be a
 *    total or a corrected price ("80 ringgit 100 with tip", "12 ringgit 18 total", "12 ringgit, 15 actually", "80
 *    ringgit 92 nett", "12 ringgit 15 sebenarnya")
 *  - a second item's count where the table holds an item and its count ("sold 5 cakes 50 ringgit, 3 cupcakes")
 *  - a count the bill is shared by (sharedCount: "dinner 120 ringgit split 4 ways", "kongsi 4 orang", "4 people split"):
 *    the amount may be the whole bill or each share
 *  - seconds beside a duration ("28 min 45 seconds")
 *  - in a list of numbers, said with commas or one after another ("3 sets 10, 10, 8 reps", "3 sets 12 10 8 reps")
 *  - of the same kind as a value that went into a field: money beside money, minutes beside an hour ("1 hour 5
 *    minutes"), kg beside kg, or the same word counted ("5 cakes … 6 cakes")
 *  - a bare number said before (or between) the values that went into fields, unless it opens a count (opensCount:
 *    "3 coffees 15 ringgit", "yesterday 2 coffees 10 ringgit", "semalam beli 3 kopi 6 ringgit", "2 roti canai 3 ringgit", "beli 3 kopi 6 ringgit", or a classifier anywhere: "dinner 4
 *    pax 120 ringgit"): a number said after an item or content word may be an earlier item's price with the currency
 *    said once at the end ("breakfast 8 lunch 15 ringgit", "kopi 2 roti 3 ringgit", "lunch 12 drinks 5 ringgit",
 *    "nasi lemak 5, teh tarik 2 ringgit", "petrol 50 toll 10 ringgit")
 * A count said with its unit before the values ("2 piece kfc 15", "beli 3 kg ayam 30 ringgit", "telur 30 biji 15
 * ringgit", "petrol 40 litres 80") is a quantity, not a bare number, and stays fast unless a rule above names it.
 */
function unusedNumberDoubt(table: RecordTable, lower: string, numeric: Candidate[], built: BuiltRecord, dateSpans: readonly (readonly [number, number])[]): string | null {
  const unused = built.unused ?? [];
  const placed = built.placed ?? [];
  if (!unused.length || !placed.length) return null;
  const lastPlaced = Math.max(...placed.map((c) => c.span[1]));
  const moneyFilled = table.fields.some((f) => f.type === "currency" && built.data[f.key] != null);
  const placedWords = new Set(placed.filter((c) => c.role === "number").map((c) => wordAfter(lower, c)).filter((w) => w !== null));
  const numberFields = table.fields.filter((f) => f.type === "number");
  const duration = placed.some((c) => TIME_UNITS.has(canonicalUnit(c.unit) ?? "")) || numberFields.some((f) => TIME_UNITS.has(fieldUnit(f) ?? ""));
  /** What a count names: its unit when read ("2 cups"), else the word said after it ("5 cakes"). */
  const noun = (c: Candidate) => (c.role === "quantity" && c.unit ? c.unit.toLowerCase() : wordAfter(lower, c));
  const itemCounts = table.fields.some((f) => f.type === "text") && numberFields.some((f) => !fieldUnit(f));
  const countedItem = itemCounts ? placed.filter((c) => c.role !== "amount" && namesSomething(noun(c))) : [];
  const bare = (c: Candidate) => c.role === "number" && !c.unit;
  const gapOnlySpace = (x: Candidate, y: Candidate) => /^\s+$/.test(lower.slice(x.span[1], y.span[0]));
  for (const u of unused) {
    const after = wordAfter(lower, u);
    if (u.role === "amount" && moneyFilled) return "a second amount went into no field";
    if (u.role === "quantity" && (placed.some((c) => sameUnitKind(c.unit, u.unit)) || numberFields.some((f) => built.data[f.key] != null && sameUnitKind(fieldUnit(f) ?? undefined, u.unit)))) {
      return "a value of the same kind went into no field";
    }
    if (bare(u) && after !== null && SECONDS.test(after) && duration) return "a value of the same kind went into no field";
    if (u.role === "number" && after !== null && placedWords.has(after)) return "a value of the same kind went into no field";
    if (u.role === "number" && numeric.some((c) => c !== u && /^\s*,\s*$/.test(lower.slice(u.span[1], c.span[0])))) return "a list of numbers went into no field";
    if (bare(u) && numeric.some((c) => c !== u && (gapOnlySpace(u, c) || (bare(c) && gapOnlySpace(c, u))))) return "a list of numbers went into no field";
    if (u.role === "number" && sharedCount(lower, u)) return "a bill shared by a count";
    if (u.span[0] >= lastPlaced && u.role === "amount") return "a later number went into no field";
    if (u.role === "number" && u.span[0] >= lastPlaced && !countedNoun(lower, u, table)) return "a later number went into no field";
    if (u.role === "number" && u.span[0] < lastPlaced && !opensCount(lower, u, dateSpans)) return "an earlier number went into no field";
    if (namesSomething(noun(u)) && countedItem.some((c) => c.span[1] <= u.span[0])) return "a second item's count went into no field";
  }
  return null;
}

/**
 * The reasons (severalItems, llmReason) that are about the entry's numbers. When EXTRACT was asked for one of these and
 * failed, the fast path's record is the very reading that was doubted: it is held for the person to check, never saved.
 * The rest ("several text fields", "long text", "list words", "missing required", "nothing parsed", an ambiguous date or
 * text) keep the fast-path record as the fallback.
 */
const TEXT_REASONS = new Set(["several text fields", "long text", "list words", "missing required", "nothing parsed"]);
export function numericReason(reason: string | null): boolean {
  if (!reason || TEXT_REASONS.has(reason)) return false;
  if (reason.startsWith("ambiguous ")) return reason.slice("ambiguous ".length).split(", ").some((r) => NUMERIC_ROLES.has(r));
  return true;
}

/**
 * Whether an entry whose EXTRACT failed is held (its fast-path record kept as the suggestion) rather than saved: any of
 * the reasons it was sent there for (severalItems' and llmReason's, both, since "half each" is a list word and a
 * fraction beside money) is about its numbers, in a table with a number or money field.
 */
export function holdsOnExtractFailure(reasons: readonly (string | null)[], fields: Pick<Field, "type">[]): boolean {
  return reasons.some(numericReason) && fields.some((f) => f.type === "number" || f.type === "currency");
}

/**
 * EXTRACT's reading, or what to do when it fails: `hold` when the entry went to EXTRACT for its numbers in a table
 * that has a numeric field (holdsOnExtractFailure), so the fast path's record is only a suggestion.
 */
export async function extractOrHold<T>(
  extract: () => Promise<T>,
  reasons: readonly (string | null)[],
  fields: Pick<Field, "type">[],
): Promise<{ read: T } | { error: Error; hold: boolean }> {
  try {
    return { read: await extract() };
  } catch (e) {
    return { error: e instanceof Error ? e : new Error(String(e)), hold: holdsOnExtractFailure(reasons, fields) };
  }
}

/** Option key meaning "no table fits", offered on the routing question (re-exported by DECIDE/questions.ts as NONE). */
export const NONE_KEY = "none_of_these";

/** The routing shape `tableScores` reads: apps (keys a0, a1, …) and their tables (keys c0, c1, …). */
export type RoutingApps = { key: string; tables: { key: string }[] }[];

export type TableScore = { appKey: string; tableKey: string; p: number };

/**
 * Each real table's probability, best first. From the joint `route` question (every table of every app plus "none of
 * these", one distribution) when it was asked; else, for decisions stored before it existed, P(app) × P(table | app)
 * from the `app` and `table:<app>` answers (with one app P(app) = 1). A table with no answer scores 0.
 */
export function tableScores(apps: RoutingApps, answers: Record<string, JevAnswer>): TableScore[] {
  const out: TableScore[] = [];
  const route = answers.route;
  for (const a of apps) {
    const pApp = apps.length > 1 ? (answers.app?.probabilities[a.key] ?? 0) : 1;
    const t = answers[`table:${a.key}`];
    for (const x of a.tables) {
      const p = route ? (route.probabilities[x.key] ?? 0) : pApp * (t?.probabilities[x.key] ?? 0);
      out.push({ appKey: a.key, tableKey: x.key, p: Math.round(p * 100) / 100 });
    }
  }
  return out.sort((x, y) => y.p - x.p);
}

/** How much each kind of parsed value counts towards fill-ability: a date word ("today") is often incidental. */
const SIGNAL_WEIGHT: Record<string, number> = { amount: 1, number: 1, quantity: 1, date: 0.5, datetime: 0.5, text: 1 };

/**
 * How well a table's fields can take what the utterance carries, 0..1, from the schema alone: every parsed value (an
 * amount, a number, a quantity with its unit, a date) and the leftover words (`span`) is a signal, scored by the best
 * field for it (an amount fits a money field fully and a plain number field partly; a quantity fits a number field
 * in the same unit fully; words fit a text field). "Fried rice three" (a number and two words) fits a table with a
 * money and a text field fully, and a text-only table half. Null when there is nothing to fit (no values, no words).
 */
export function fillability(fields: Pick<Field, "key" | "label" | "type" | "options">[], parsed: ParsedValues, span: string): number | null {
  const has = (type: Field["type"]) => fields.some((f) => f.type === type);
  const signals: { w: number; s: number }[] = [];
  // A number field that counts in a unit (its own, or the one its name says: "Pages", "Reps") takes a bare number only
  // partly: the record builder never puts one there ("450" could be pages or anything else), the LLM may.
  const unitless = fields.some((f) => f.type === "number" && !fieldUnit(f));
  for (const c of parsed.candidates) {
    let s = 0;
    if (c.role === "amount") s = has("currency") ? 1 : has("number") ? 0.6 : 0;
    else if (c.role === "number") s = has("currency") || unitless ? 1 : has("number") ? 0.5 : 0;
    else if (c.role === "quantity") {
      const numbers = fields.filter((f) => f.type === "number");
      // The same unit as the record builder reads it (buildRecord): the canonical unit said against the field's own.
      const said = canonicalUnit(c.unit);
      s = numbers.some((f) => !!said && fieldUnit(f) === said) ? 1 : numbers.some((f) => !fieldUnit(f)) ? 0.7 : numbers.length ? 0.4 : has("currency") ? 0.2 : 0;
    } else s = has("date") || has("datetime") ? 1 : 0;
    signals.push({ w: SIGNAL_WEIGHT[c.role] ?? 1, s });
  }
  if (span.trim()) signals.push({ w: SIGNAL_WEIGHT.text, s: has("text") ? 1 : has("select") ? 0.5 : 0 });
  const w = signals.reduce((a, x) => a + x.w, 0);
  return w > 0 ? Math.round((signals.reduce((a, x) => a + x.w * x.s, 0) / w) * 100) / 100 : null;
}

export type RouteEvidence = {
  /** Option key (table or NONE_KEY) -> Jev's probability. */
  jev: Record<string, number>;
  /** Table key -> fill-ability (null: nothing to fit). */
  fill: Record<string, number | null>;
  /** Table key -> share of the person's similar past entries filed there (memory.ts memoryShares). */
  memory: Record<string, number>;
  /**
   * Table key -> share of the person's past entries said in the same shape (the same kinds of values, with or without
   * words: "<words> <bare number>") filed there (memory.ts habitShares). Optional: absent means no such history.
   */
  habit?: Record<string, number>;
  /** Table key -> share of the person's own records whose text reads like this entry's words (memory.ts affinityShares). */
  affinity?: Record<string, number>;
  /**
   * Table key -> a factor for what the table cannot store at all, 1 when it can (said-currency.ts currencyFit: an
   * amount in a currency its money field is not in and no currency field records).
   */
  fit?: Record<string, number>;
  /** The utterance carries values (an amount, a number, a quantity, a date) and is not a question. */
  entryLike: boolean;
};

export type FusedRoute = {
  /** Option key -> fused probability (sums to 1), best first. */
  probabilities: Record<string, number>;
  /** "None of these" was discounted because some table can take every value said. */
  noneDiscounted: boolean;
};

/**
 * The routing decision as a product of experts, renormalised. Each table's Jev probability is multiplied by its
 * fill-ability factor, 1 + CAPTURE_FILL_WEIGHT × (fill − 0.5) (0.5 to 1.5 at weight 1), and by the person's own data:
 * 1 + CAPTURE_MEMORY_WEIGHT × share of their similar past entries, 1 + CAPTURE_HABIT_WEIGHT × share of their past
 * entries said in the same shape, 1 + CAPTURE_AFFINITY_WEIGHT × share of their records whose text reads like these
 * words; and by its fit (what it cannot store at all, such as money in a currency it does not record). "None of
 * these" is multiplied by CAPTURE_NONE_DISCOUNT when the utterance carries values and some table can take all of them
 * (a plain entry is not vetoed for being short or verbless), and by 1 − share/2 of the best memory or affinity match
 * (the person filed entries like this before). Greetings, questions and tests carry no values and match no past
 * entry, so for them "none" keeps Jev's weight.
 */
export function fuseRoute(ev: RouteEvidence, cfg: Pick<CaptureConfig, "fillWeight" | "memoryWeight" | "noneDiscount"> & Partial<Pick<CaptureConfig, "habitWeight" | "affinityWeight">>): FusedRoute {
  const raw: Record<string, number> = {};
  const fills = Object.values(ev.fill).filter((f): f is number => f != null);
  const maxFill = fills.length ? Math.max(...fills) : 0;
  // Words the person has filed before (similar entries, or their records' own text) say this is an entry as well.
  const maxMemory = Math.max(0, ...Object.values(ev.memory), ...Object.values(ev.affinity ?? {}));
  const habitWeight = cfg.habitWeight ?? 0;
  const affinityWeight = cfg.affinityWeight ?? 0;
  const noneDiscounted = ev.entryLike && maxFill >= 0.99 && cfg.noneDiscount < 1;
  for (const [key, p] of Object.entries(ev.jev)) {
    if (key === NONE_KEY) {
      raw[key] = p * (noneDiscounted ? cfg.noneDiscount : 1) * (1 - maxMemory / 2);
      continue;
    }
    const fill = ev.fill[key];
    const fillFactor = fill == null ? 1 : Math.max(0.05, 1 + cfg.fillWeight * (fill - 0.5));
    const person = (1 + cfg.memoryWeight * (ev.memory[key] ?? 0)) * (1 + habitWeight * (ev.habit?.[key] ?? 0)) * (1 + affinityWeight * (ev.affinity?.[key] ?? 0));
    raw[key] = p * fillFactor * person * (ev.fit?.[key] ?? 1);
  }
  const total = Object.values(raw).reduce((a, b) => a + b, 0);
  const probabilities = Object.fromEntries(
    Object.entries(raw)
      .map(([k, v]) => [k, total > 0 ? Math.round((v / total) * 1000) / 1000 : 0] as const)
      .sort((a, b) => b[1] - a[1]),
  );
  return { probabilities, noneDiscounted };
}

/** A question still held for confirmation only when its best table got at least this (vs "none of these"). */
const QUESTION_RESCUE = 0.5;

/**
 * A question to the assistant, by the parsers' own rule (parse.ts looksLikeIngest: a question never looks like an entry,
 * even with an amount in it). Probed with a stand-in amount so the question words stay defined in one place.
 */
export function isQuestion(transcript: string): boolean {
  const probe: Candidate = { key: "q", role: "amount", value: 1, text: "", span: [0, 0] };
  return !looksLikeIngest(transcript.toLowerCase(), [probe]);
}

/**
 * "None of these" won. Hold the capture for confirmation (instead of failing it) when the best real table still got
 * CAPTURE_RESCUE_TABLE (0.2), or when the utterance looks like an entry (an amount, a quantity, a date, a number, and
 * not a question) and the best table got at least CAPTURE_RESCUE_FLOOR (0.05). Chit-chat ("thank you", "can you hear
 * me?") has no values and near-zero tables, so it still fails.
 */
export function rescue(best: number, parsed: ParsedValues, cfg: Pick<CaptureConfig, "rescueTable" | "rescueFloor">, transcript?: string): boolean {
  // A question to the assistant is not held as an entry unless a table was nearly as likely as "none": the joint route
  // question gives tables more mass than app × table did, and "what did I read yesterday" is not an entry to confirm.
  if (transcript !== undefined && isQuestion(transcript)) return best >= QUESTION_RESCUE;
  if (best >= cfg.rescueTable) return true;
  return parsed.looksLikeIngest && best >= cfg.rescueFloor;
}

/**
 * A question that asks about the person's data instead of telling it: an interrogative opening a question ("how much
 * …", "what did …", "when is …", "berapa …"). "When I get home, call mum" and "when I have time, …" open a clause, not a
 * question, and "can you add …" is a request; none of them counts.
 */
const ASKS =
  /^\s*(?:how\s+(?:much|many|often|long|far)\b|(?:what|when|where|which|who|why|how)\s+(?:(?!(?:i|we|you|he|she|they|it)\b)[\p{L}'’]+\s+)?(?:is|are|was|were|did|do|does|have|has|had|will|would|should|can|could)\b|(?:berapa|siapa|kenapa|mengapa)\b)/iu;

/**
 * An utterance phrased as a question with no value in it to store ("how much did I spend this week", "who is picking
 * up the kids on friday"). It may ask about the person's data, or be a question they keep as an entry (a table of free
 * text takes it), so the decision model and the schema choose: never auto-saved, held in the table that won, failed
 * when "none of these" did (routeOutcome).
 */
export function asksWithoutValue(transcript: string, parsed: ParsedValues): boolean {
  return ASKS.test(transcript) && !parsed.candidates.some((c) => c.role === "amount" || c.role === "number" || c.role === "quantity");
}

/**
 * An utterance that gives nothing to record: no value (amount, number, quantity, date) and no word that names anything
 * once fillers, pronouns and punctuation are gone ("uh, it", "yes", a lone "-"). Not an entry, however sure a table looks.
 */
export function nothingToRecord(transcript: string, parsed: ParsedValues): boolean {
  return parsed.candidates.length === 0 && subjectWords(cleanTextSpan(transcript, parsed)).length === 0;
}

/**
 * What a capture's decision comes to: "routed" (a table won with calibrated confidence CAPTURE_AUTOSAVE_THRESHOLD or
 * more: saved there), "held" (no table clearly won, but the best one is worth asking about: a winner under the
 * threshold, or `rescue`; or a table won a question with no value in it, `asksWithoutValue`) or "none" (fails: also
 * whatever gives nothing to record, `nothingToRecord`, and such a question when "none of these" won). `best` is the
 * best real table's fused score (0 when there is none).
 */
export function routeOutcome(
  d: { target: boolean; targetConfidence: number; best: number },
  parsed: ParsedValues,
  cfg: Pick<CaptureConfig, "autosave" | "rescueTable" | "rescueFloor">,
  transcript?: string,
): "routed" | "held" | "none" {
  if (transcript !== undefined && nothingToRecord(transcript, parsed)) return "none";
  if (transcript !== undefined && asksWithoutValue(transcript, parsed)) return d.target ? "held" : "none";
  const unsure = d.target && d.targetConfidence < cfg.autosave && d.best > 0;
  if (d.target && !unsure) return "routed";
  return d.best > 0 && (unsure || rescue(d.best, parsed, cfg, transcript)) ? "held" : "none";
}

/**
 * The tables an entry is decided among, in order. Recording inside an app only biases where the entry goes: its app's
 * tables are tried first, then every table of the person's when none of the app's fit (the pipeline asks again only
 * when the first decision would fail). An app with no tables, or one deleted before a queued entry went out, goes
 * straight to all of them. Without `appId` (or when the app holds every table) there is one scope.
 */
export function captureScopes<T extends { appId: string }>(all: T[], appId?: string | null): T[][] {
  const inApp = appId ? all.filter((c) => c.appId === appId) : [];
  return inApp.length > 0 && inApp.length < all.length ? [inApp, all] : [all];
}

/** Determiners that make a following "one" a stand-in for a thing ("the blue one", "this one", "the other ones"). */
const DETERMINER = /^(?:the|this|that|these|those|which|another|other|each|every|any|my|your|his|her|its|our|their|same|ini|itu)$/i;
/** How many words (adjectives) may stand between the determiner and its "one". */
const PROFORM_GAP = 2;

/**
 * The parsed values without a "one" that stands in for a thing instead of counting it: "the blue one", "that one",
 * "the other ones". Its determiner comes at most PROFORM_GAP words before it, with no punctuation between.
 */
export function withoutProformOnes(transcript: string, parsed: ParsedValues): ParsedValues {
  const candidates = parsed.candidates.filter((c) => {
    if (c.role !== "number" || !/^ones?$/i.test(c.text.trim())) return true;
    const before = transcript.slice(0, c.span[0]);
    const clause = before.split(/[,.;:!?]/).pop() ?? "";
    const ws = clause.trim().split(/\s+/).filter(Boolean);
    return !ws.slice(-(PROFORM_GAP + 1)).some((w) => DETERMINER.test(w));
  });
  if (candidates.length === parsed.candidates.length) return parsed;
  return { ...parsed, candidates, looksLikeIngest: candidates.length > 0 && parsed.looksLikeIngest };
}

/** Words that stand in for a thing or a person without naming it. A phrase ending in one names nothing ("the blue one"). */
const PROFORM = /^(?:one|ones|it|this|that|these|those|thing|things|stuff|something|anything|everything|whatever|them|ini|itu|benda|tu|ni)$/i;
/** Words that carry no subject of their own: pronouns, articles, particles, and the speaker's "me" / "I". */
const EMPTY = new Set(
  "i me my mine you your we us our he him his she her they their it its a an the some any this that these those of for to on in at with and or but is was are were be been do did does just also again more another other same yes no not yeah okay ok please thanks thank one ones thing things stuff something anything everything whatever them saya aku kita dia ini itu tu ni yang dan untuk je pun lah"
    .split(" "),
);

/**
 * Whether the words of an entry (its text span: the values, fillers and leading command already cut) name what the entry
 * is about: at least one word that is not a pronoun, article or particle, and the phrase does not end in a stand-in
 * ("the blue one", "that thing"). "three" (no words), "the blue one", "it" and "this one" name nothing; "fried rice",
 * a person's name, a book title do.
 */
export function namesSubject(span: string): boolean {
  const ws = span.toLowerCase().split(/[^\p{L}\p{N}'-]+/u).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (ws.length === 0) return false;
  if (PROFORM.test(ws[ws.length - 1])) return false;
  return ws.some((w) => !EMPTY.has(w));
}

/** The words of a span that name something (not pronouns, articles or particles; a word has a letter), lower-cased, in order. */
export function subjectWords(span: string): string[] {
  return span.toLowerCase().split(/[^\p{L}\p{N}'-]+/u).filter((w) => w && /\p{L}/u.test(w) && !EMPTY.has(w) && !/^\d/.test(w));
}

/** A text field that names what an entry is (item, title, client, plant): short text, not prose (notes, details). */
export function subjectFields<F extends Pick<Field, "key" | "label" | "type">>(fields: F[]): F[] {
  return fields.filter((f) => f.type === "text" && !isNoteLike(f));
}

/** A word without a plural "s", lower-cased: "Invoices" and "invoice" are one word. */
const stem = (w: string) => singular(w.toLowerCase());

/**
 * Why an entry routed to `fields` must not be saved without a question, or null when it may be. An entry has to say
 * what it is about: when the table names its entries (a short text field: an item, a title, a client), the words must
 * name something (`namesSubject`) other than the place it goes (`places`: the table's own name and its app's, which
 * would only end up as the entry's name), unless the person's own rows in that table (`own`: its newest rows, the
 * similar entries saved there) hold that word in a field that names the entry, as a table named after the one thing
 * it tracks does; and the rows to be saved must not hold a stand-in there ("blue one"). A table
 * that names nothing (only numbers, dates, choices) takes values that carry their own meaning: a quantity in one of
 * its units, an amount said with its currency, a date; a bare number alone ("three") is not enough anywhere.
 */
export function subjectGate(
  fields: Pick<Field, "key" | "label" | "type" | "options">[],
  span: string,
  parsed: ParsedValues,
  rows: Record<string, unknown>[] = [],
  places: readonly string[] = [],
  own: readonly Record<string, unknown>[] = [],
): "no subject" | null {
  const named = subjectFields(fields);
  // Only the names of the place it goes ("<app>, <table>"): the entry says where, not what. A place word the person
  // has saved as an entry's name in this table names what it is.
  const place = new Set(places.flatMap(subjectWords).map(stem));
  const owned = new Set(own.flatMap((r) => named.map((f) => r[f.key])).filter((v): v is string => typeof v === "string").flatMap(subjectWords).map(stem));
  const onlyPlace = place.size > 0 && subjectWords(span).every((w) => place.has(stem(w)) && !owned.has(stem(w)));
  if (named.length > 0) {
    // A unit the table counts in names what was measured ("500ml" for a table with a drink and an amount in ml).
    const units = fields.filter((f) => f.type === "number").map(fieldUnit).filter((u): u is string => !!u);
    const measured = parsed.candidates.some((c) => c.role === "quantity" && units.includes(canonicalUnit(c.unit) ?? ""));
    if ((!namesSubject(span) || onlyPlace) && !measured) return "no subject";
    for (const row of rows) {
      const said = named.map((f) => row[f.key]).filter((v): v is string => typeof v === "string" && v.trim() !== "");
      if (said.length > 0 && !said.some(namesSubject)) return "no subject";
    }
    return null;
  }
  if (namesSubject(span)) return null;
  const meaningful = parsed.candidates.some((c) => c.role === "quantity" || c.role === "date" || c.role === "datetime" || (c.role === "amount" && !!c.unit));
  return meaningful ? null : "no subject";
}

/**
 * An entry too thin to save on the routing alone: one bare number (no currency, no unit) and a single word that names
 * something, a word none of the person's records or similar past entries hold. "<word> 300" is a price, a page count or
 * a sum someone owes depending on what the word is, and nothing in the person's own data says which. Two or more
 * words, a familiar word, or a number said with its currency or unit is not thin.
 */
export function thinEntry(parsed: ParsedValues, span: string, seen: { affinity: Record<string, number>; similar: { transcript: string }[] }): boolean {
  const values = parsed.candidates.filter((c) => c.role !== "date" && c.role !== "datetime");
  if (values.length !== 1 || values[0].role !== "number") return false;
  const words = subjectWords(span);
  if (words.length !== 1) return false;
  if (Object.values(seen.affinity).some((v) => v > 0)) return false;
  return !seen.similar.some((e) => e.transcript.toLowerCase().split(/[^\p{L}\p{N}'-]+/u).includes(words[0]));
}

/**
 * Whether the person's habits point away from the table that won: most of their past entries said in this shape (at
 * least half) went to another table, and the winner got under half of that table's share. For a thin entry the
 * decision model's certainty is then a guess against the person's own record ("<name> 300" filed as money owed to
 * them by a person who files that shape as their spending), so it is asked, not saved.
 */
export function habitDisagrees(habit: Record<string, number> | undefined, winner: string): boolean {
  const shares = Object.entries(habit ?? {});
  if (shares.length === 0) return false;
  const [top, share] = shares.reduce((a, b) => (b[1] > a[1] ? b : a));
  return top !== winner && share >= 0.5 && (habit?.[winner] ?? 0) < share / 2;
}
