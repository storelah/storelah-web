/**
 * Value extraction and text cleanup (src/lib/ingest/parse.ts, homophones.ts, names.ts, values.ts): spoken fractions,
 * a day of the month said as an ordinal, number words inside a name, currency names with a qualifier, "the blue one",
 * a homophone where the amount goes, name fields holding the noun phrase, and the model's numbers kept as it read them.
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
import { numberContext, repairNumberHomophones, repairPhraseEnd } from "@/lib/ingest/homophones";
import { learnedLeads, nameFields, namesPerson, namesThing, nounPhrase } from "@/lib/ingest/names";
import { keepPlaced, oneTake, polishRows } from "@/lib/ingest/values";
import { extractSystemPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/system";

const clock: Clock = { today: "2026-10-06", now: "2026-10-06T12:00:00+08:00" };
const ctx: ParseContext = { ...clock, timeZone: "Asia/Kuala_Lumpur", currency: "MYR", locale: "en-MY" };
const cfg = { label: 0.5, pick: 0.6 };

let n = 0;
function field(key: string, label: string, type: FieldType, options: FieldOptions = {}): Field {
  return { id: `f${++n}`, tenantId: "t", collectionId: "c", key, label, type, required: false, options, description: "", position: n };
}
const table = (fields: Field[]): RecordTable => ({ key: "c0", requiredFieldKeys: [], fields });

const HERBS = table([field("herb", "Herb", "text"), field("water_ml", "Water", "number", { unit: "ml" }), field("when", "When", "datetime", { defaultNow: true })]);
const POTS = table([field("pot", "Pot", "text"), field("goal", "Goal", "currency"), field("saved", "Saved", "currency")]);
const SHOP = table([field("product", "Product", "text"), field("price", "Price", "currency"), field("sold_on", "Sold on", "date", { defaultNow: true })]);
const BILLING = table([field("client", "Client", "text"), field("job", "Job", "text"), field("fee", "Fee", "currency")]);
const TODO = table([field("task", "Task", "text"), field("due", "Due", "date")]);
const BOOKS = table([field("title", "Book title", "text"), field("pages", "Pages", "number")]);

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

// ---------- a homophone where the amount goes ----------

const money = numberContext([{ type: "text" }, { type: "currency", options: { currency: "MYR" } }]);
const garden = numberContext([{ type: "text" }, { type: "number", options: { unit: "ml" } }]);
const fix = (text: string, c = money) => repairNumberHomophones(text, c).text;

test("a homophone that ends the phrase stays the word in what was heard: only the word after it makes it a number there", () => {
  for (const said of ["Bought Christmas tree", "Planted lemon tree", "Baby ate", "kaya toast tree", "Curry puff tree.", "we ate", "the puppy ate"]) assert.equal(fix(said), said);
  for (const said of ["pear tree"]) assert.equal(fix(said, garden), said);
  // Before a currency word it is still the number.
  assert.equal(fix("laksa ate ringgit, cendol two ringgit"), "laksa eight ringgit, cendol two ringgit");
});

const priced = { money: true, names: true };
const end = (said: string, table: { money: boolean; names: boolean; own?: string[] } = priced) => repairPhraseEnd(said, table).text;

test("phrase end: a bare item name then a strong homophone, in a table that takes a price and a name, is that price", () => {
  assert.equal(end("chicken rice tree"), "chicken rice three");
  assert.equal(end("Kaya toast tree."), "Kaya toast three.");
  assert.equal(end("Lunch today, beef noodle soup won"), "Lunch today, beef noodle soup one");
  assert.equal(end("pad thai ate"), "pad thai eight");
  assert.equal(end("Iced lemon tea tree"), "Iced lemon tea three", "an adjective that is not a verb form opens a name");
});

test("phrase end: never a verb's object, a subject's verb, a lone word, a sentence middle, or a table without a price", () => {
  // The false repairs a phrase-end rule made before: a verb or a determiner in front, a lone word, a pronoun.
  for (const said of ["Bought Christmas tree", "Planted lemon tree", "Decorating the tree", "Baby ate", "we ate", "the puppy ate", "Our team won", "lemon tree", "Christmas tree", "Climbed up the tree"]) {
    assert.equal(end(said), said, said);
  }
  // Another number said, or the homophone inside the sentence: the amount is elsewhere or it is the word.
  for (const said of ["chicken rice tree, teh tarik 2", "two coffees and a cake tree", "chicken rice tree yesterday", "rice tree free"]) assert.equal(end(said), said, said);
  // "free" says a price of nothing; "fire" is not read at the end either.
  for (const said of ["gift wrap free", "camp side fire"]) assert.equal(end(said), said, said);
  // The table: no money field, or no field that names a thing.
  assert.equal(end("chicken rice tree", { money: false, names: true }), "chicken rice tree");
  assert.equal(end("chicken rice tree", { money: true, names: false }), "chicken rice tree");
  // The person's own stored text holds the phrase: a grove log with "Meyer lemon tree" keeps it.
  assert.equal(end("Meyer lemon tree", { ...priced, own: ["Meyer lemon tree", "Fig"] }), "Meyer lemon tree");
  assert.deepEqual(repairPhraseEnd("mango sticky rice tree", priced).fixes, [{ from: "tree", to: "three", index: 18 }]);
});

// ---------- name fields ----------

test("which text fields name a thing or a person, from the field itself", () => {
  assert.equal(namesThing(HERBS.fields[0]), true);
  assert.equal(namesThing(TODO.fields[0]), false);
  assert.equal(namesThing(field("notes", "Notes", "text")), false);
  assert.equal(namesPerson(BILLING.fields[0]), true);
  assert.equal(namesPerson(BILLING.fields[1]), false);
});

test("a name field holds the noun phrase, not the action said about it", () => {
  const herb = HERBS.fields[0];
  assert.equal(nounPhrase("misted the fern", herb), "fern");
  assert.equal(nounPhrase("fed the orchid some fertiliser", herb), "orchid");
  assert.equal(nounPhrase("pruned all the roses", herb), "roses");
  assert.equal(nounPhrase("repotted my aloe into a bigger pot", herb), "aloe");
  assert.equal(nounPhrase("thai basil", herb), "thai basil");
  // A title keeps its article and its prepositions.
  assert.equal(nounPhrase("finished The Little Prince", BOOKS.fields[0]), "The Little Prince");
  assert.equal(nounPhrase("Into the Woods", BOOKS.fields[0]), "Into the Woods");
  // A time phrase is not an object: "rent the whole month" stays.
  assert.equal(nounPhrase("rent the whole month", SHOP.fields[0]), "rent the whole month");
  // A task keeps its verb.
  assert.equal(nounPhrase("submit the grant form", TODO.fields[0]), "submit the grant form");
});

test("a field that holds what to do keeps its verb: its description, its label, or a table that measures nothing", () => {
  const described = (key: string, label: string, description: string): Field => ({ ...field(key, label, "text"), description });
  // A job described as what needs doing, beside the thing it is done to and its cost.
  const UPKEEP = [described("thing", "Thing", "The thing looked after"), described("job", "Job", "What needs doing"), field("due", "Due", "date"), field("cost", "Cost", "currency")];
  assert.equal(namesThing(UPKEEP[1]), false);
  assert.equal(nameFields(UPKEEP, [{ thing: "car", job: "replace the brake pads" }])[0].job, "replace the brake pads");
  // A reminder is what to do.
  const REMIND = [field("reminder", "Reminder", "text"), field("when", "When", "datetime")];
  assert.equal(nameFields(REMIND, [{ reminder: "renew the passport" }])[0].reminder, "renew the passport");
  // A title in a table that measures nothing is the entry itself.
  const NOTES = [field("title", "Title", "text"), field("due", "Due", "date")];
  for (const v of ["call the plumber tomorrow", "finish the report for Ali"]) assert.equal(nameFields(NOTES, [{ title: v }])[0].title, v);
  // The person's own entries decide: stored as said, the action stays even where the table measures something.
  const LOG = [field("title", "Title", "text"), field("minutes", "Minutes", "number")];
  assert.equal(nameFields(LOG, [{ title: "call the bank" }], [], [{ title: "email the landlord" }])[0].title, "call the bank");
  // Written with a capital (a form, the model's own rows), they are still actions; a title is not.
  const JOBS = [field("item", "Item", "text"), field("cost", "Cost", "currency")];
  assert.equal(nameFields(JOBS, [{ item: "Fix the gate" }], [], [{ item: "Fix the fence" }, { item: "Paint the wall" }])[0].item, "Fix the gate");
  assert.equal(nameFields(JOBS, [{ item: "fix the gate" }], [], [{ item: "fix the fence" }])[0].item, "fix the gate");
  assert.equal(nameFields(JOBS, [{ item: "bought the gate" }], [], [{ item: "Read The Hobbit" }])[0].item, "gate");
  // Stored cut, they teach the cut even in a table that measures nothing.
  const cutBefore = [{ transcript: "visited the museum", rows: [{ title: "museum" }] }];
  assert.equal(nameFields(NOTES, [{ title: "toured the castle" }], cutBefore)[0].title, "castle");
});

test("one past entry is not a habit: a word said once in front of a value is not learned", () => {
  const once = [{ transcript: "iced latte 14", rows: [{ product: "latte" }] }];
  assert.deepEqual([...learnedLeads("product", once)], []);
  assert.equal(nameFields(SHOP.fields, [{ product: "iced chocolate" }], once)[0].product, "iced chocolate");
});

test("a person field holds the person's name", () => {
  const client = BILLING.fields[0];
  assert.equal(nounPhrase("Mei Ling owes me for the poster", client), "Mei Ling");
  assert.equal(nounPhrase("Paid Rahim", client), "Rahim");
  assert.equal(nounPhrase("mei ling owes me", client, { values: ["Mei Ling"] }), "mei ling");
  // Cut only before what is said about the person; a brand and its noun, or a multi-word name, is the whole name.
  assert.equal(nounPhrase("Grab food", client), "Grab food");
  assert.equal(nounPhrase("Shell station", client), "Shell station");
  assert.equal(nounPhrase("Tan Ah Kow", client), "Tan Ah Kow");
  assert.equal(nounPhrase("Jeff paid 50", client), "Jeff");
  assert.equal(nounPhrase("Ali booked the hall", client), "Ali");
  assert.equal(nounPhrase("Siti wants the logo redone", client), "Siti");
  assert.equal(nounPhrase("Ah Kow dah bayar", client), "Ah Kow");
});

test("the words a person always says before a value are learned from their own past entries", () => {
  const said = [
    { transcript: "siram pokok serai 300ml", rows: [{ herb: "pokok serai" }] },
    { transcript: "siram daun kari", rows: [{ herb: "daun kari" }] },
  ];
  assert.deepEqual([...learnedLeads("herb", said)], ["siram"]);
  const rows = nameFields(HERBS.fields, [{ herb: "siram pokok kunyit", water_ml: 200 }], said);
  assert.equal(rows[0].herb, "pokok kunyit");
  // Without that history the words are left as said.
  assert.equal(nameFields(HERBS.fields, [{ herb: "siram pokok kunyit" }])[0].herb, "siram pokok kunyit");
  // A lead cut leaves no determiner in front of the name.
  const misted = [{ transcript: "misted the fern", rows: [{ herb: "fern" }] }];
  assert.equal(nameFields(HERBS.fields, [{ herb: "misted all the orchids" }], misted)[0].herb, "orchids");
});

test("a first word the entry says right after a determiner is the thing named, not a verb", () => {
  const herb = HERBS.fields[0];
  // The record builder cut "gave the" already: "orchid" opens the value, and the entry says "the orchid".
  assert.equal(nounPhrase("orchid some fertiliser", herb, { transcript: "gave the orchid some fertiliser, about 50ml" }), "orchid");
  assert.equal(nameFields(HERBS.fields, [{ herb: "orchid some fertiliser" }], [], [], "gave the orchid some fertiliser")[0].herb, "orchid");
  // Said as a verb (no determiner before it), it is still cut as one.
  assert.equal(nounPhrase("misted the fern", herb, { transcript: "misted the fern" }), "fern");
  // A name with no determiner after its first word is left whole.
  assert.equal(nounPhrase("thai basil with lime", herb, { transcript: "bought a thai basil with lime" }), "thai basil with lime");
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
  // The fast path builds the whole amount, not a thousandth of it.
  assert.equal(built(SHOP, "kopi Rp25.000", at("id-ID", "IDR")).price, 25000);
  assert.equal(built(SHOP, "Kaffee 12.500 Euro", at("de-DE", "EUR")).price, 12500);
  // Two numbers said apart with a space after the comma are still two.
  assert.deepEqual(of("Kaffee 22 Euro, 5 Euro", "amount", at("de-DE", "EUR")), [22, 5]);
});

test("one take said again is read once; a number said twice or two things named alike are not a repeat", () => {
  assert.equal(oneTake("Soap ten, soap ten,"), "Soap ten");
  assert.equal(oneTake("Paid 300 today. Paid 300 today."), "Paid 300 today");
  assert.equal(oneTake("ten ten"), "ten ten");
  assert.equal(oneTake("a candle and a candle"), "a candle and a candle");
  assert.equal(oneTake("soap ten, soap ten, soap ten"), "soap ten");
  assert.equal(oneTake("soap ten soap"), "soap ten soap");
});

test("the value the record builder placed is kept when the model's one row dropped every number", () => {
  const t = "put thirty into the camera pot";
  const fast = built(POTS, t);
  // Of a goal and what was saved, an amount said on its own is what was saved.
  assert.equal(fast.saved, 30);
  assert.equal(fast.goal, null);
  assert.deepEqual(keepPlaced(POTS.fields, [{ pot: "camera", goal: null, saved: null }], fast), [{ pot: "camera", goal: null, saved: 30 }]);
  // A row with a number of its own, or several rows, are the model's reading.
  assert.deepEqual(keepPlaced(POTS.fields, [{ pot: "camera", goal: 500, saved: null }], fast), [{ pot: "camera", goal: 500, saved: null }]);
  const two = [{ pot: "camera", goal: null, saved: null }, { pot: "bike", goal: null, saved: null }];
  assert.deepEqual(keepPlaced(POTS.fields, two, fast), two);
});

test("polishRows applies the name checks to the model's rows", () => {
  const t = "uh watered the rosemary, about 250ml";
  const out = polishRows(t, HERBS.fields, [{ herb: "watered the rosemary", water_ml: 250, when: null }]);
  assert.equal(out[0].herb, "rosemary");
  assert.equal(out[0].water_ml, 250);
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
});

// ---------- one reading for the fast path and the LLM; no value nobody said ----------

test("the fast path builds the phrase-end reading: '<item> tree' is the item at 3, in any priced table", () => {
  const EXPENSES = table([field("item", "Item", "text"), field("amount", "Amount", "currency"), field("date", "Date", "date", { defaultNow: true })]);
  const cases: [RecordTable, string, string, string, number][] = [
    [EXPENSES, "chicken rice tree", "item", "chicken rice", 3],
    [EXPENSES, "mee goreng mamak ate", "item", "mee goreng mamak", 8],
    [SHOP, "nasi kandar ayam ate", "product", "nasi kandar ayam", 8],
    [SHOP, "Iced lemon tea tree.", "product", "Iced lemon tea", 3],
  ];
  for (const [t, said, name, item, amount] of cases) {
    const read = repairPhraseEnd(said, priced).text;
    const data = built(t, read);
    const money = t.fields.find((f) => f.type === "currency")!.key;
    assert.equal(data[money], amount, said);
    assert.equal(nameFields(t.fields, [data], [], [], read)[0][name], item, said);
  }
  // The narrow conditions hold for the fast path too: a verb first, the person's own text, no money field.
  for (const said of ["Bought Christmas tree", "Planted lemon tree"]) assert.equal(built(SHOP, repairPhraseEnd(said, priced).text).price ?? null, null, said);
  assert.equal(built(SHOP, repairPhraseEnd("dwarf lemon tree", { ...priced, own: ["dwarf lemon tree"] }).text).price ?? null, null);
  assert.equal(repairPhraseEnd("chicken rice tree", { money: false, names: true }).text, "chicken rice tree");
});

test("tree before an amount of its own is the tree: 'Bought Christmas tree 120 ringgit' keeps its item", () => {
  for (const said of ["Bought Christmas tree 120 ringgit", "lemon tree 20 ringgit", "Christmas tree 85, lights 20", "olive tree 45 dollars", "Bought Christmas tree 120"]) {
    assert.equal(fix(said), said, said);
  }
  // Two digits that can be the cents of "three <cents>", with nothing else said, are still the price.
  assert.equal(fix("Bread tree 20"), "Bread three 20");
  assert.equal(fix("Coffee tree fifty five"), "Coffee three fifty five");
  // The sentence already has its amount: a tens word after tree is the next word, not cents.
  assert.equal(fix("apple tree fifty ringgit, pot 12 ringgit"), "apple tree fifty ringgit, pot 12 ringgit");
  // The item keeps its tree (a leading verb may or may not be cut by the name rules).
  for (const [said, item, price] of [["Bought Christmas tree 120 ringgit", "Christmas tree", 120], ["Bought a bonsai tree 85 ringgit", "bonsai tree", 85]] as const) {
    const read = fix(said);
    const data = built(SHOP, read);
    assert.equal(data.price, price, said);
    assert.match(String(nameFields(SHOP.fields, [data], [], [], read)[0].product), new RegExp(`(?:^|\\s)${item}$`, "i"), said);
  }
});

test("polishRows never changes the model's numbers: totals, decimals, fractions, copies and lists are the model's reading", () => {
  const JARS = table([field("jar", "Jar", "text"), field("amount", "Amount", "currency")]);
  const FRUIT = table([field("item", "Item", "text"), field("qty", "Qty", "number"), field("price", "Price", "currency")]);
  const STUDY = table([field("subject", "Subject", "text"), field("hours", "Hours", "number", { unit: "h" })]);
  const CAR = table([field("job", "Job", "text"), field("cost", "Cost", "currency"), field("odometer", "Odometer", "number", { unit: "km" })]);
  const cases: [RecordTable, string, Record<string, unknown>[]][] = [
    [JARS, "put fifty into the holiday jar", [{ jar: "holiday", amount: 1250 }]],
    [SHOP, "Thirty one ringgit soap, six ringgit, and candles, nine.", [{ product: "soap", price: 31.06 }, { product: "candles", price: 9 }]],
    [SHOP, "candle 14 and a mug 2", [{ product: "candle", price: 14.5 }, { product: "mug", price: 2 }]],
    [POTS, "add twenty to the bike pot", [{ pot: "bike", goal: 800, saved: 20 }]],
    [FRUIT, "mangoes and apples, ten each", [{ item: "mangoes and apples", qty: null, price: 20 }]],
    [STUDY, "studied maths for 2 hours 30 minutes", [{ subject: "maths", hours: 2.5 }]],
    [CAR, "service RM 230, odometer 46000", [{ job: "service", cost: 46000, odometer: null }]],
  ];
  const nums = (rows: Record<string, unknown>[], t: RecordTable) => rows.map((r) => t.fields.filter((f) => f.type === "number" || f.type === "currency").map((f) => r[f.key] ?? null));
  for (const [t, said, rows] of cases) {
    const recent = rows.map((r) => ({ ...r }));
    for (const past of [{}, { recent }, { said: [{ transcript: said, rows: recent }], recent }]) {
      const out = polishRows(said, t.fields, rows, past);
      assert.deepEqual(nums(out, t), nums(rows, t), said);
    }
  }
});

