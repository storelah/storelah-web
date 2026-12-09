/**
 * What the parsers and the record builder read (src/lib/ingest/parse.ts, record.ts; routing scores and the voice
 * agent use them, the web pipeline saves EXTRACT's rows only): spoken fractions, a day of the month said as an
 * ordinal, number words inside a name, currency names with a qualifier, "the blue one", and the EXTRACT prompt's
 * general rules, which read what speech-to-text and filler words leave in the transcript.
 *
 * The tables are made up for the test and deliberately varied (a herb garden, a savings pot, a corner shop, freelance
 * billing, a to-do list, a reading log, a travel wallet): every rule must hold for any table, not for one app.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Field, FieldOptions, FieldType } from "@/lib/db/schema";
import { parseValues, type ParseContext } from "@/lib/ingest/parse";
import { buildRecord, cleanTextSpan, cleanTextValue, type Clock } from "@/lib/ingest/record";
import type { RecordTable } from "@/lib/ingest/types";
import { extractSystemPrompt, NOTE_MARKS } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/system";
import { fieldBrief } from "@/lib/ingest/read-entry";
import { describeFields } from "@/lib/registry/fields";

const clock: Clock = { today: "2026-10-06", now: "2026-10-06T12:00:00+08:00" };
const ctx: ParseContext = { ...clock, timeZone: "Asia/Kuala_Lumpur", currency: "MYR", locale: "en-MY" };
const cfg = { label: 0.5, pick: 0.6 };

let n = 0;
function field(key: string, label: string, type: FieldType, options: FieldOptions = {}): Field {
  return { id: `f${++n}`, tenantId: "t", collectionId: "c", key, label, type, required: false, options, description: "", position: n };
}
const table = (fields: Field[]): RecordTable => ({ key: "c0", requiredFieldKeys: [], fields });

const SHOP = table([field("product", "Product", "text"), field("price", "Price", "currency"), field("sold_on", "Sold on", "date", { defaultNow: true })]);
const TODO = table([field("task", "Task", "text"), field("due", "Due", "date")]);

const cands = (text: string, c: ParseContext = ctx) => parseValues(text, c).candidates.map((x) => ({ role: x.role, value: x.value, ...(x.unit ? { unit: x.unit } : {}) }));
const of = (text: string, role: string, c: ParseContext = ctx) => parseValues(text, c).candidates.filter((x) => x.role === role).map((x) => x.value);
const built = (t: RecordTable, text: string, c: ParseContext = ctx) => buildRecord(t, text, parseValues(text, c), null, cfg, clock).data;

// ---------- spoken fractions ----------

test("a fraction said after the currency, or after the number, adds to the amount (English and Malay)", () => {
  assert.deepEqual(of("tol empat ringgit setengah", "amount"), [4.5]);
  assert.deepEqual(of("laundry seven ringgit half", "amount"), [7.5]);
  assert.deepEqual(of("ice cream 3 dollars and a half", "amount"), [3.5]);
  assert.deepEqual(of("stamps two dollars and a quarter", "amount"), [2.25]);
  assert.deepEqual(of("roti tiga setengah ringgit", "amount"), [3.5]);
  // A fraction that describes the next word is not added: "half price" is a kind of price.
  assert.deepEqual(of("scarf ten ringgit half price", "amount"), [10]);
});

test("quarters are a fraction of the unit said after them, and a quarter past on a clock", () => {
  assert.deepEqual(cands("stretching suku jam"), [{ role: "quantity", value: 0.25, unit: "jam" }]);
  assert.deepEqual(cands("plank tiga suku jam"), [{ role: "quantity", value: 0.75, unit: "jam" }]);
  assert.deepEqual(cands("meditated three quarters of an hour"), [{ role: "quantity", value: 0.75, unit: "hour" }]);
  assert.deepEqual(cands("flour a quarter kilo"), [{ role: "quantity", value: 0.25, unit: "kilo" }]);
  assert.deepEqual(of("class pukul empat suku", "datetime"), ["2026-10-06T16:15:00+08:00"]);
  // A tenant table in minutes takes the quarter hour as 15.
  const YOGA = table([field("pose", "Pose", "text"), field("minutes", "Minutes", "number", { unit: "minutes" })]);
  assert.equal(built(YOGA, "headstand suku jam").minutes, 15);
});

// ---------- a day of the month said as an ordinal ----------

test("an ordinal day after a deadline cue is the next such day, and leaves the task text whole", () => {
  assert.deepEqual(of("renew the passport by the 12th", "date"), ["2026-10-12"]);
  // The 3rd has passed this month: the next one is in November.
  assert.deepEqual(of("call the plumber by the 3rd", "date"), ["2026-11-03"]);
  assert.deepEqual(of("file the claim before the twenty first", "date"), ["2026-10-21"]);
  // A month without that day is skipped.
  assert.deepEqual(of("pay the deposit by the 31st", "date", { ...ctx, today: "2026-11-10" }), ["2026-12-31"]);
  const row = built(TODO, "renew the passport by the 12th");
  assert.equal(row.task, "renew the passport");
  assert.equal(row.due, "2026-10-12");
});

test("an ordinal day said with 'on', 'the' or a month is a date; one that ranks a thing stays in the words", () => {
  assert.deepEqual(of("paid the water bill on the 2nd", "date"), ["2026-10-02"]);
  assert.deepEqual(of("dentist on the fourth of november", "date"), ["2026-11-04"]);
  assert.deepEqual(of("haircut the 5th at 3pm", "date"), ["2026-10-05"]);
  assert.deepEqual(of("bayar yuran 2 haribulan", "date"), ["2026-10-02"]);
  // Ranks: "the 4th shelf", "2nd round" are not dates and not values.
  assert.deepEqual(cands("glue from the 4th shelf RM9"), [{ role: "amount", value: 9, unit: "RM" }]);
  assert.equal(built(SHOP, "glue from the 4th shelf RM9").product, "glue from the 4th shelf");
  assert.deepEqual(cands("2nd round of darts"), []);
});

// ---------- number words inside a name ----------

test("a zero word next to a name is part of the name, not the number 0", () => {
  assert.deepEqual(cands("teh o kosong RM1.90"), [{ role: "amount", value: 1.9, unit: "RM" }]);
  assert.equal(built(SHOP, "teh o kosong RM1.90").product, "teh o kosong");
  assert.equal(built(SHOP, "Pepsi zero 2 ringgit").product, "Pepsi zero");
  assert.equal(built(SHOP, "Pepsi zero 2 ringgit").price, 2);
});

test("a lone number word between name words is part of the name when the amount is said with its currency", () => {
  assert.equal(built(SHOP, "nasi ayam dua pinggan RM14").product, "nasi ayam dua pinggan");
  assert.equal(built(SHOP, "nasi ayam dua pinggan RM14").price, 14);
  // A count right before the price stays a count.
  assert.deepEqual(of("kuih dua RM3", "number"), [2]);
  // Without a currency the number word is the value ("bagel three" is three ringgit or three bagels, not a name).
  assert.deepEqual(of("bagel three", "number"), [3]);
});

test("'one' after a describing word is the pronoun: 'the green one' says no number", () => {
  assert.deepEqual(cands("the green one"), []);
  assert.deepEqual(cands("a smaller one"), []);
  assert.deepEqual(of("one coffee", "number"), [1]);
  assert.deepEqual(of("a hundred and one ringgit", "amount"), [101]);
});

// ---------- a currency named with a qualifier ----------

test("'<N> US dollars', 'Australian dollars', 'US$': the qualifier belongs to the amount, not to the text", () => {
  assert.deepEqual(cands("15 Australian dollars museum ticket"), [{ role: "amount", value: 15, unit: "AUD" }]);
  assert.equal(built(SHOP, "15 Australian dollars museum ticket").product, "museum ticket");
  assert.deepEqual(cands("40 hong kong dollars for dim sum"), [{ role: "amount", value: 40, unit: "HKD" }]);
  assert.equal(built(SHOP, "9 US dollars for a music subscription").product, "music subscription");
  assert.deepEqual(cands("US$12 for cloud storage"), [{ role: "amount", value: 12, unit: "USD" }]);
  assert.equal(built(SHOP, "US$12 for cloud storage").product, "cloud storage");
});

test("a hedge goes with its value, a reminder's preamble is not the task, punctuation alone names nothing", () => {
  const span = (t: string) => cleanTextSpan(t, parseValues(t, ctx));
  assert.equal(span("misted the fern, about 200ml"), "misted the fern");
  assert.equal(span("candle almost twenty ringgit"), "candle");
  assert.equal(span("don't forget to renew the parking permit tomorrow"), "renew the parking permit");
  assert.equal(span("jangan lupa hantar borang esok"), "hantar borang");
  assert.equal(span("To-"), "");
  assert.equal(cleanTextValue("Don't forget to renew the parking permit"), "renew the parking permit");
  assert.equal(cleanTextValue("remind me to call the plumber"), "call the plumber");
  assert.equal(cleanTextValue("-"), "");
  // "about" inside a name, away from a value, stays.
  assert.equal(span("book about birds 12 ringgit"), "book about birds");
});

// ---------- the model's numbers kept as it read them ----------

test("a decimal written after a comma is one number, read in the tenant's locale", () => {
  const at = (locale: string, currency: string): ParseContext => ({ ...ctx, locale, currency });
  const cases: [string, ParseContext, number][] = [
    ["Kartoffeln 3,5 kg", at("de-DE", "EUR"), 3.5],
    ["Kaffee 2,5 Euro", at("de-DE", "EUR"), 2.5],
    ["kopi 2,50 €", at("id-ID", "EUR"), 2.5],
    ["Miete 1.234,50 €", at("de-DE", "EUR"), 1234.5],
    // The point is that locale's thousands group: dot groups of three with no comma after are one whole number.
    ["kopi Rp25.000", at("id-ID", "IDR"), 25000],
    ["Kaffee 12.500 Euro", at("de-DE", "EUR"), 12500],
    ["sewa 1.250.000 rupiah", at("id-ID", "IDR"), 1250000],
  ];
  for (const [text, c, v] of cases) assert.ok(parseValues(text, c).candidates.some((x) => x.value === v), `${text}: parsed as one number`);
  // A point locale reads the comma as thousands, as before; three digits after a comma stay thousands everywhere.
  assert.deepEqual(of("rent 1,234 ringgit", "amount"), [1234]);
  assert.deepEqual(of("Miete 1,500 Euro", "amount", at("de-DE", "EUR")), [1500]);
  assert.deepEqual(of("Miete 12.5 Euro", "amount", at("de-DE", "EUR")), [12.5]);
  // The record builder reads the whole amount, not a thousandth of it.
  assert.equal(built(SHOP, "kopi Rp25.000", at("id-ID", "IDR")).price, 25000);
  assert.equal(built(SHOP, "Kaffee 12.500 Euro", at("de-DE", "EUR")).price, 12500);
  // Two numbers said apart with a space after the comma are still two.
  assert.deepEqual(of("Kaffee 22 Euro, 5 Euro", "amount", at("de-DE", "EUR")), [22, 5]);
});

test("the EXTRACT prompt states the value rules for any table", () => {
  const prompt = extractSystemPrompt(clock.now, { timeZone: "Asia/Kuala_Lumpur", currency: "MYR", currencyName: "Malaysian ringgits", monthFirst: false });
  assert.match(prompt, /never join them into one decimal/);
  assert.match(prompt, /spoken fraction adds to the number before it/);
  assert.match(prompt, /holds only the noun phrase that names it/);
  assert.match(prompt, /ordinal .* is a date/);
  assert.match(prompt, /never take a value from the earlier entries/);
  assert.match(prompt, /is the amount said, not the new balance/);
  assert.match(prompt, /N each for k things is k rows of N/);
  assert.match(prompt, /measurement word .* never to a money field/);
  // Founder, 5 Dec: a number said in words is digits in every field, text too; digits said one by one are one number.
  assert.match(prompt, /Numbers as digits in every field, text included, whatever language the number words are in/);
  assert.match(prompt, /Writing a number in digits is not changing the person's words/);
  assert.match(prompt, /written another way only when the person asks for it \(in words, or in a format they name\) or when its words are part of a name/);
  assert.match(prompt, /"three four eight" is 348, "zero one two" is 012/);
  // Round 93: a code or a ticket is no name, its number words digits too; letters spelled one by one are one code; text
  // and an action are the person's words with their numbers in digits, never "as said".
  assert.match(prompt, /A code, an ID, a ticket, a reference or a phone number keeps every digit as said, leading zeros included, and its number words are digits too \(a code is not a name\); a number or money field holds the number/);
  assert.match(prompt, /in a note or a name too and when they are said on their own: "three four eight" is 348/);
  assert.match(prompt, /Letters spelled out one at a time \("T P I", "A\. B\. C\."\) are one word or code, written together in capitals \(TPI\)/);
  assert.match(prompt, /Text: the person's own words for the thing \(never translated or paraphrased\), with every number in them in digits: keeping words never keeps a number word/);
  assert.match(prompt, /holds the action with its verb, in the person's words with its numbers in digits/);
  assert.doesNotMatch(prompt, /, as said/);
  // A rewrite rule broke titles in trials ("TPI 3032"): never sent.
  assert.doesNotMatch(prompt, /Never rewrite a value only to write it another way/);
  assert.match(prompt, /part of a name .* stays in the text as written/);
  // Two digits said before what they count, or with a hyphen, are a range ("two three": two or three), never one number.
  assert.match(prompt, /Two digit words said together right before a unit, a currency or the things counted \("two three" of them, or with a hyphen between\) are a range or two numbers, never one number: never join them/);
  // A price's units and hundredths take a second word of ten to ninety-nine: never a run of single digits.
  assert.match(prompt, /each word zero to nine/);
  assert.match(prompt, /the second between ten and ninety-nine, are units and hundredths/);
});

test("the EXTRACT prompt reads the raw transcript: the field's context, misheard number words, a repeated take, a leading verb", () => {
  const prompt = extractSystemPrompt(clock.now, { timeZone: "Asia/Kuala_Lumpur", currency: "MYR", currencyName: "Malaysian ringgits", monthFirst: false });
  assert.match(prompt, /exactly what speech-to-text heard or the person typed, not cleaned up/);
  assert.match(prompt, /The description is the field's meaning: fill each field with what its description asks for/);
  assert.match(prompt, /a word that sounds like it .*next to a currency, a unit or a scale word, where only a number makes sense, it is that number/);
  assert.match(prompt, /the whole entry said again \(one take repeated\) is one row/);
  assert.match(prompt, /hesitations and filler words/);
  // What the speaker says they did before the thing is left out of its name: one general rule, not a list of verbs.
  assert.match(prompt, /what the person says they did to or about the thing \(whoever did it, any verb in any language, tense or form, with the preposition that ties it to the thing/);
  assert.doesNotMatch(prompt, /spend on|spent on|paid for/);
  // General rules only: no app, currency or place named in the fixed wording.
  const fixed = prompt.replace(/Malaysian ringgits \(MYR\)|Asia\/Kuala_Lumpur/g, "");
  assert.doesNotMatch(fixed, /ringgit|nasi|lemak|RM\d|KLCC/i);
});

test("round 97: a note may be laid out with the note's marks, the person's words kept; no other field takes marks", () => {
  const prompt = extractSystemPrompt(clock.now, { timeZone: "Asia/Kuala_Lumpur", currency: "MYR", currencyName: "Malaysian ringgits", monthFirst: false });
  assert.ok(prompt.includes(NOTE_MARKS));
  assert.match(prompt, /\*\*bold\*\* around a fact the person stresses/);
  assert.match(prompt, /\*italic\* around the name of a document, a file or a title they refer to/);
  assert.match(prompt, /<u>underline<\/u> only when they ask for it/);
  assert.match(prompt, /Laying out is never rewording: never add, drop, reorder or reword a word for it, and its numbers stay in digits/);
  assert.match(prompt, /A note with no list and nothing stressed has no marks/);
  // Only a note's field says so: a name or a task's text never does.
  const notes = field("notes", "Notes", "text");
  const details = field("trip_details", "Trip details", "text");
  const task = field("task", "Task", "text");
  assert.match(fieldBrief(notes), /A note: the person's words, laid out with the note marks/);
  assert.match(fieldBrief(details), /A note: the person's words/);
  assert.doesNotMatch(fieldBrief(task), /note marks/);
  assert.doesNotMatch(fieldBrief(field("at", "At", "text", { clock: true })), /note marks/);
  const described = describeFields([task, notes]);
  assert.match(described, /- notes \(text\): Notes\. A note: its words may carry the note marks/);
  assert.doesNotMatch(described.split("\n")[0]!, /note marks/);
});
